import "dotenv/config";

import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { CareerBridgeAuth } from "@/lib/auth-config";
import type { createPrismaClientForConnectionString } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

// Evidence for the database-backed auth rate limiter: it must admit exactly
// the configured number of requests under concurrency, key on a client address
// an attacker cannot choose, and not accumulate rows forever.

type Prisma = ReturnType<typeof createPrismaClientForConnectionString>;

const ORIGIN = process.env.BETTER_AUTH_URL ?? "https://ci.example.test";
const databaseIntegrationEnabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "true" &&
  Boolean(process.env.TEST_DATABASE_URL);
const databaseDescribe = databaseIntegrationEnabled
  ? describe.sequential
  : describe.skip;

// Documentation-range addresses with a per-run block so reruns never collide.
const block = Math.floor(Math.random() * 200) + 20;
const ip = (last: number) => `203.0.${block}.${last}`;
const ENDPOINT = "/request-password-reset";
const LIMIT = 5; // configured: 5 per 15 minutes per client and path

let prisma: Prisma;
let defaultA: CareerBridgeAuth;
let defaultB: CareerBridgeAuth;
let behindProxy: CareerBridgeAuth;
let customHeader: CareerBridgeAuth;
const prefix = `cb-rl-${randomBytes(4).toString("hex")}`;

function request(headers: Record<string, string>) {
  return new Request(`${ORIGIN}/api/auth${ENDPOINT}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: JSON.stringify({ email: `${prefix}-nobody@example.test` }),
  });
}

async function statuses(
  instance: CareerBridgeAuth,
  headers: Record<string, string>,
  count: number,
) {
  const out: number[] = [];
  for (let attempt = 0; attempt < count; attempt += 1) {
    out.push((await instance.handler(request(headers))).status);
  }
  return out;
}

const rowFor = (key: string) =>
  prisma.rateLimit.findUnique({ where: { key: `${key}|${ENDPOINT}` } });

databaseDescribe("Database rate limiter", () => {
  beforeAll(async () => {
    const [{ createAuth }, prismaModule] = await Promise.all([
      import("@/lib/auth-config"),
      import("@/lib/prisma"),
    ]);
    prisma = prismaModule.createPrismaClientForConnectionString(
      process.env.TEST_DATABASE_URL!,
    );
    const base = { enableNextCookies: false, prismaClient: prisma } as const;
    defaultA = createAuth(base);
    defaultB = createAuth(base);
    behindProxy = createAuth({
      ...base,
      clientIp: {
        ipAddressHeaders: ["x-forwarded-for"],
        trustedProxies: ["10.0.0.0/8"],
      },
    });
    customHeader = createAuth({
      ...base,
      clientIp: {
        ipAddressHeaders: ["x-platform-client-ip"],
        trustedProxies: [],
      },
    });
  }, 30_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.rateLimit.deleteMany({
      where: { key: { startsWith: `203.0.${block}.` } },
    });
    await prisma.rateLimit.deleteMany({
      where: { key: { startsWith: prefix } },
    });
    await prisma.$disconnect();
  }, 30_000);

  describe("concurrency", () => {
    it("admits exactly the configured number of simultaneous requests, across instances", async () => {
      const headers = { "x-forwarded-for": ip(1) };
      const responses = await Promise.all(
        Array.from({ length: 40 }, (_, index) =>
          (index % 2 === 0 ? defaultA : defaultB).handler(request(headers)),
        ),
      );
      const codes = responses.map(({ status }) => status);

      expect(codes.filter((code) => code === 200)).toHaveLength(LIMIT);
      expect(codes.filter((code) => code === 429)).toHaveLength(40 - LIMIT);
      expect((await rowFor(ip(1)))?.count).toBe(LIMIT);
    });
  });

  describe("client address trust", () => {
    it("with defaults, a forged single address only moves the attacker into their own bucket", async () => {
      // A platform that overwrites the header makes this safe; one that does
      // not would let a client pick buckets at will. This documents the
      // dependency: the header MUST be set by the platform.
      expect(
        await statuses(defaultA, { "x-forwarded-for": ip(2) }, LIMIT + 1),
      ).toEqual([...Array(LIMIT).fill(200), 429]);
      expect(await statuses(defaultA, { "x-forwarded-for": ip(3) }, 1)).toEqual(
        [200],
      );
    });

    it("with defaults, a multi-address chain is not trusted and falls into one shared bucket", async () => {
      // Two different clients behind a proxy that appends to the header.
      const a = { "x-forwarded-for": `${ip(10)}, 10.0.0.1` };
      const b = { "x-forwarded-for": `${ip(11)}, 10.0.0.1` };
      expect(await statuses(defaultA, a, LIMIT)).toEqual(
        Array(LIMIT).fill(200),
      );
      // Client B is throttled by client A's traffic: the failure mode of an
      // unconfigured proxy chain (everyone shares a bucket).
      expect(await statuses(defaultA, b, 1)).toEqual([429]);
      expect(await rowFor(ip(10))).toBeNull();
    });

    it("with trusted proxies, the client is the first untrusted hop from the right, so forged left entries do nothing", async () => {
      const client = ip(20);
      const headersFor = (forged: string) => ({
        "x-forwarded-for": `${forged}, ${client}, 10.0.0.7`,
      });
      expect(await statuses(behindProxy, headersFor("9.9.9.9"), LIMIT)).toEqual(
        Array(LIMIT).fill(200),
      );
      // Rotating the forged leftmost value does not buy a fresh bucket.
      expect(await statuses(behindProxy, headersFor("8.8.8.8"), 1)).toEqual([
        429,
      ]);
      expect((await rowFor(client))?.count).toBe(LIMIT);

      // A different real client is unaffected.
      expect(
        await statuses(
          behindProxy,
          { "x-forwarded-for": `${ip(21)}, 10.0.0.7` },
          1,
        ),
      ).toEqual([200]);
    });

    it("with a configured platform header, x-forwarded-for is ignored", async () => {
      const real = ip(30);
      const send = (forwarded: string) =>
        customHeader.handler(
          request({
            "x-platform-client-ip": real,
            "x-forwarded-for": forwarded,
          }),
        );
      const results: number[] = [];
      for (let attempt = 0; attempt < LIMIT + 1; attempt += 1) {
        results.push((await send(ip(100 + attempt))).status);
      }
      expect(results).toEqual([...Array(LIMIT).fill(200), 429]);
      expect(await rowFor(ip(100))).toBeNull();
    });
  });

  describe("retention", () => {
    const longAgo = BigInt(Date.now() - 3 * 60 * 60 * 1000);

    it("prunes old rows only when some other key's window rolls over (opportunistic)", async () => {
      await prisma.rateLimit.createMany({
        data: [
          { key: `${ip(50)}|${ENDPOINT}`, count: 3, lastRequest: longAgo },
          {
            key: `${ip(51)}|${ENDPOINT}`,
            count: 1,
            lastRequest: BigInt(Date.now() - 60_000),
          },
        ],
      });

      // Unrelated traffic from fresh keys does NOT remove the old row.
      await statuses(defaultA, { "x-forwarded-for": ip(52) }, 1);
      expect(await rowFor(ip(50))).not.toBeNull();

      // A window rollover on any key triggers the background prune.
      await prisma.rateLimit.create({
        data: {
          key: `${ip(53)}|${ENDPOINT}`,
          count: 2,
          lastRequest: BigInt(Date.now() - 20 * 60 * 1000),
        },
      });
      await statuses(defaultA, { "x-forwarded-for": ip(53) }, 1);
      for (let wait = 0; wait < 50 && (await rowFor(ip(50))); wait += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      expect(await rowFor(ip(50))).toBeNull(); // 3 h old: pruned
      expect(await rowFor(ip(51))).not.toBeNull(); // 1 min old: kept
      expect((await rowFor(ip(53)))?.count).toBe(1); // window reset
    });

    it("the scheduled job removes everything that can no longer matter, and nothing else", async () => {
      const { pruneExpiredAuthState } =
        await import("@/features/auth/server/maintenance");
      const user = await prisma.user.create({
        data: {
          id: `${prefix}-user`,
          name: "Retention",
          email: `${prefix}-user@example.test`,
          role: "CANDIDATE",
        },
        select: { id: true },
      });
      const past = new Date(Date.now() - 86_400_000);
      const future = new Date(Date.now() + 86_400_000);
      await prisma.session.createMany({
        data: [
          {
            id: `${prefix}-s-old`,
            token: `${prefix}-t1`,
            userId: user.id,
            expiresAt: past,
          },
          {
            id: `${prefix}-s-new`,
            token: `${prefix}-t2`,
            userId: user.id,
            expiresAt: future,
          },
        ],
      });
      await prisma.verification.createMany({
        data: [
          {
            id: `${prefix}-v-old`,
            identifier: `${prefix}-i1`,
            value: user.id,
            expiresAt: past,
          },
          {
            id: `${prefix}-v-new`,
            identifier: `${prefix}-i2`,
            value: user.id,
            expiresAt: future,
          },
        ],
      });
      await prisma.rateLimit.createMany({
        data: [
          { key: `${prefix}-rl-old`, count: 1, lastRequest: longAgo },
          {
            key: `${prefix}-rl-new`,
            count: 1,
            lastRequest: BigInt(Date.now() - 30_000),
          },
        ],
      });

      const result = await pruneExpiredAuthState(prisma);

      expect(result.rateLimits).toBeGreaterThanOrEqual(1);
      expect(result.verifications).toBeGreaterThanOrEqual(1);
      expect(result.sessions).toBeGreaterThanOrEqual(1);
      expect(
        await prisma.rateLimit.findUnique({
          where: { key: `${prefix}-rl-old` },
        }),
      ).toBeNull();
      expect(
        await prisma.rateLimit.findUnique({
          where: { key: `${prefix}-rl-new` },
        }),
      ).not.toBeNull();
      expect(
        await prisma.verification.findUnique({
          where: { id: `${prefix}-v-old` },
        }),
      ).toBeNull();
      expect(
        await prisma.verification.findUnique({
          where: { id: `${prefix}-v-new` },
        }),
      ).not.toBeNull();
      expect(
        await prisma.session.findUnique({ where: { id: `${prefix}-s-old` } }),
      ).toBeNull();
      expect(
        await prisma.session.findUnique({ where: { id: `${prefix}-s-new` } }),
      ).not.toBeNull();
    });

    it("deletes by lastRequest through the index on a large table", async () => {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "rateLimit"(id, key, count, "lastRequest")
         SELECT 'bulk-${prefix}-'||g, 'bulk-${prefix}-'||g, 1, $1::bigint + g
           FROM generate_series(1, 30000) g`,
        BigInt(Date.now() - 6 * 60 * 60 * 1000),
      );
      await prisma.$executeRawUnsafe(`ANALYZE "rateLimit"`);
      const plan = (await prisma.$queryRawUnsafe(
        `EXPLAIN DELETE FROM "rateLimit" WHERE "lastRequest" < $1::bigint`,
        BigInt(Date.now() - 3_600_000 * 7),
      )) as { "QUERY PLAN": string }[];

      expect(plan.map((row) => row["QUERY PLAN"]).join("\n")).toMatch(
        /rateLimit_lastRequest_idx/,
      );
      await prisma.rateLimit.deleteMany({
        where: { key: { startsWith: `bulk-${prefix}` } },
      });
    });
  });
});
