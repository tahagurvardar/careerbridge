import "dotenv/config";

import { randomBytes } from "node:crypto";

import { SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { EmailProviderMessage } from "@/features/email/server/provider";
import type { CareerBridgeAuth } from "@/lib/auth-config";
import type { createPrismaClientForConnectionString } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

type Prisma = ReturnType<typeof createPrismaClientForConnectionString>;

// Synthetic mail adapter: captures what would be sent. Nothing leaves the
// process, so no real email is ever delivered.
const outbox: EmailProviderMessage[] = [];
const syntheticProvider = {
  name: "synthetic-capture",
  async send(message: EmailProviderMessage) {
    outbox.push(message);
    return { provider: "synthetic-capture", providerMessageId: null };
  },
};

const testPrefix = `cb-recovery-${Date.now()}-${randomBytes(4).toString("hex")}`;
const originalPassword = `${randomBytes(18).toString("base64url")}Aa1!`;
const ORIGIN = process.env.BETTER_AUTH_URL ?? "https://ci.example.test";

const databaseIntegrationEnabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "true" &&
  Boolean(process.env.TEST_DATABASE_URL);
const databaseDescribe = databaseIntegrationEnabled
  ? describe.sequential
  : describe.skip;

let auth: CareerBridgeAuth;
let secondInstance: CareerBridgeAuth;
let prisma: Prisma;

const email = (label: string) => `${testPrefix}-${label}@example.test`;
let nameCounter = 0;

// Every request gets its own documentation-range client IP unless a test pins
// one, so tests do not drain each other's rate-limit buckets.
let ipCounter = 0;
function nextIp() {
  ipCounter += 1;
  return `198.51.100.${(ipCounter % 250) + 1}`;
}

function postJson(
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  return new Request(`${ORIGIN}/api/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      "x-forwarded-for": nextIp(),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function register(label: string) {
  nameCounter += 1;
  const address = email(label);
  const result = await auth.api.signUpEmail({
    body: {
      email: address,
      password: originalPassword,
      name: `Recovery Test ${nameCounter}`,
      role: "CANDIDATE",
    },
  });
  return { id: result.user.id, email: address };
}

async function flushMail() {
  // Account emails are sent in the background; yield until the adapter ran.
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function lastMailTo(address: string) {
  return [...outbox].reverse().find((message) => message.to === address);
}

function allMailTo(address: string) {
  return outbox.filter((message) => message.to === address);
}

function resetTokenFrom(message: EmailProviderMessage) {
  const link = message.text.match(/https?:\/\/\S+/)?.[0];
  expect(link).toBeDefined();
  const url = new URL(link!);
  expect(url.pathname).toBe("/en/reset-password");
  const token = url.searchParams.get("token");
  expect(token).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  return token!;
}

function verifyLinkFrom(message: EmailProviderMessage) {
  const link = message.text.match(/https?:\/\/\S+/)?.[0];
  expect(link).toBeDefined();
  return new URL(link!);
}

async function requestReset(address: string, headers = {}) {
  return auth.handler(
    postJson("/request-password-reset", { email: address }, headers),
  );
}

async function resetWith(token: string, newPassword: string) {
  return auth.handler(postJson("/reset-password", { token, newPassword }));
}

async function signIn(address: string, password: string) {
  return auth.handler(postJson("/sign-in/email", { email: address, password }));
}

databaseDescribe(
  databaseIntegrationEnabled
    ? "Account recovery and email verification"
    : "Account recovery and email verification (skipped: set TEST_DATABASE_URL and RUN_DATABASE_INTEGRATION_TESTS=true)",
  () => {
    beforeAll(async () => {
      const [{ createAuth }, prismaModule] = await Promise.all([
        import("@/lib/auth-config"),
        import("@/lib/prisma"),
      ]);
      prisma = prismaModule.createPrismaClientForConnectionString(
        process.env.TEST_DATABASE_URL!,
      );
      auth = createAuth({
        enableNextCookies: false,
        prismaClient: prisma,
        accountEmailProvider: syntheticProvider,
      });
      // A separate instance models another warm serverless instance.
      secondInstance = createAuth({
        enableNextCookies: false,
        prismaClient: prisma,
        accountEmailProvider: syntheticProvider,
      });
    }, 30_000);

    afterAll(async () => {
      if (!prisma) return;
      await prisma.verification.deleteMany({});
      await prisma.user.deleteMany({
        where: { email: { startsWith: testPrefix } },
      });
      await prisma.rateLimit.deleteMany({
        where: {
          OR: [
            { key: { startsWith: "203.0.113." } },
            { key: { startsWith: "198.51.100." } },
          ],
        },
      });
      await prisma.$disconnect();
    }, 30_000);

    describe("email verification", () => {
      it("sends one verification email on sign-up and verifies on the link", async () => {
        const user = await register("verify");
        await flushMail();

        const mail = allMailTo(user.email);
        expect(mail).toHaveLength(1);
        expect(mail[0].subject).toBeTruthy();
        expect(mail[0].html).toContain("verify-email?token=");

        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
            .emailVerified,
        ).toBe(false);

        const link = verifyLinkFrom(mail[0]);
        expect(link.pathname).toBe("/api/auth/verify-email");
        expect(link.searchParams.get("callbackURL")).toBe("/en/email-verified");

        const response = await auth.handler(
          new Request(link, { method: "GET" }),
        );
        expect(response.status).toBe(302);
        const location = response.headers.get("location") ?? "";
        expect(location).toContain("/en/email-verified");
        expect(location).not.toContain("error=");
        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
            .emailVerified,
        ).toBe(true);
      });

      it("treats a replayed verification link as an idempotent no-op", async () => {
        const user = await register("verify-replay");
        await flushMail();
        const link = verifyLinkFrom(lastMailTo(user.email)!);

        await auth.handler(new Request(link, { method: "GET" }));
        const before = await prisma.user.findUniqueOrThrow({
          where: { id: user.id },
          select: { emailVerified: true, role: true, email: true },
        });
        const replay = await auth.handler(new Request(link, { method: "GET" }));
        const after = await prisma.user.findUniqueOrThrow({
          where: { id: user.id },
          select: { emailVerified: true, role: true, email: true },
        });

        // Verification tokens are stateless signed values bound to the
        // address; replay cannot change anything beyond what the first use did.
        expect(replay.status).toBe(302);
        expect(after).toEqual(before);
        expect(after.emailVerified).toBe(true);
      });

      it("rejects tampered, foreign-signed, and expired verification tokens", async () => {
        const user = await register("verify-bad");
        await flushMail();
        const link = verifyLinkFrom(lastMailTo(user.email)!);
        const good = link.searchParams.get("token")!;

        const secret = new TextEncoder().encode(process.env.BETTER_AUTH_SECRET);
        const wrongSecret = new TextEncoder().encode("x".repeat(48));
        const claims = { email: user.email, userId: user.id };
        const expired = await new SignJWT(claims)
          .setProtectedHeader({ alg: "HS256" })
          .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
          .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
          .sign(secret);
        const foreign = await new SignJWT(claims)
          .setProtectedHeader({ alg: "HS256" })
          .setIssuedAt()
          .setExpirationTime("1h")
          .sign(wrongSecret);

        for (const [label, token] of [
          ["tampered", `${good}x`],
          ["foreign-signed", foreign],
          ["expired", expired],
          ["garbage", "not-a-token"],
        ] as const) {
          const response = await auth.handler(
            new Request(
              `${ORIGIN}/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent("/en/email-verified")}`,
              { method: "GET" },
            ),
          );
          expect(response.status, label).toBe(302);
          expect(response.headers.get("location"), label).toContain("error=");
        }

        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
            .emailVerified,
        ).toBe(false);
      });

      it("rejects a callbackURL pointing at another origin", async () => {
        const user = await register("verify-redirect");
        await flushMail();
        const link = verifyLinkFrom(lastMailTo(user.email)!);
        link.searchParams.set("callbackURL", "https://evil.example.test/steal");

        const response = await auth.handler(
          new Request(link, { method: "GET" }),
        );

        // Refused outright or bounced to the error callback: either way the
        // visitor is never sent to the foreign origin and nothing is verified.
        expect([302, 403]).toContain(response.status);
        expect(response.headers.get("location") ?? "").not.toContain("evil");
        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
            .emailVerified,
        ).toBe(false);
      });

      it("does not lock out an unverified account (verification is not enforced)", async () => {
        const user = await register("unverified-signin");
        const response = await signIn(user.email, originalPassword);
        expect(response.status).toBe(200);
      });
    });

    describe("password reset", () => {
      it("answers identically for known and unknown addresses and only mails real accounts", async () => {
        const user = await register("enum");
        await flushMail();
        const before = allMailTo(user.email).length;

        const known = await requestReset(user.email);
        const unknown = await requestReset(email("does-not-exist"));
        await flushMail();

        expect(known.status).toBe(200);
        expect(unknown.status).toBe(200);
        expect(await known.json()).toEqual(await unknown.json());
        expect(allMailTo(user.email)).toHaveLength(before + 1);
        expect(allMailTo(email("does-not-exist"))).toHaveLength(0);
      });

      it("emails a single-use link and changes the password exactly once", async () => {
        const user = await register("reset");
        await flushMail();
        await requestReset(user.email);
        await flushMail();
        const token = resetTokenFrom(lastMailTo(user.email)!);
        const newPassword = `${randomBytes(18).toString("base64url")}Bb2!`;

        const reset = await resetWith(token, newPassword);
        expect(reset.status).toBe(200);

        expect((await signIn(user.email, originalPassword)).status).toBe(401);
        expect((await signIn(user.email, newPassword)).status).toBe(200);

        // Replay of the consumed token fails and cannot change the password.
        const attackerPassword = `${randomBytes(18).toString("base64url")}Cc3!`;
        const replay = await resetWith(token, attackerPassword);
        expect(replay.status).toBe(400);
        expect((await signIn(user.email, attackerPassword)).status).toBe(401);
        expect((await signIn(user.email, newPassword)).status).toBe(200);
      });

      it("stores reset tokens hashed, never in plaintext", async () => {
        const user = await register("hashed");
        await flushMail();
        await requestReset(user.email);
        await flushMail();
        const token = resetTokenFrom(lastMailTo(user.email)!);

        const rows = await prisma.verification.findMany({
          where: { value: user.id },
        });
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
          expect(row.identifier).not.toContain(token);
          expect(row.identifier).not.toBe(`reset-password:${token}`);
        }
      });

      it("rejects expired, unknown, malformed and short-password resets", async () => {
        const user = await register("reset-bad");
        await flushMail();
        await requestReset(user.email);
        await flushMail();
        const token = resetTokenFrom(lastMailTo(user.email)!);
        const newPassword = `${randomBytes(18).toString("base64url")}Dd4!`;

        expect(
          (await resetWith("unknown-token-value-000000", newPassword)).status,
        ).toBe(400);
        expect(
          (await resetWith("", newPassword)).status,
        ).toBeGreaterThanOrEqual(400);
        // A too-short password is refused and must not burn the token.
        expect((await resetWith(token, "short")).status).toBe(400);

        await prisma.verification.updateMany({
          where: { value: user.id },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });
        expect((await resetWith(token, newPassword)).status).toBe(400);
        expect((await signIn(user.email, newPassword)).status).toBe(401);
        expect((await signIn(user.email, originalPassword)).status).toBe(200);
      });

      it("revokes every existing session when the password is reset", async () => {
        const user = await register("revoke");
        await flushMail();
        // Two live sessions (two devices).
        expect((await signIn(user.email, originalPassword)).status).toBe(200);
        expect((await signIn(user.email, originalPassword)).status).toBe(200);
        expect(
          await prisma.session.count({ where: { userId: user.id } }),
        ).toBeGreaterThanOrEqual(2);

        await requestReset(user.email);
        await flushMail();
        const token = resetTokenFrom(lastMailTo(user.email)!);
        const reset = await resetWith(
          token,
          `${randomBytes(18).toString("base64url")}Ee5!`,
        );

        expect(reset.status).toBe(200);
        expect(await prisma.session.count({ where: { userId: user.id } })).toBe(
          0,
        );
      });

      it("invalidates other outstanding reset links once one is used", async () => {
        const user = await register("outstanding");
        await flushMail();
        await requestReset(user.email);
        await flushMail();
        const first = resetTokenFrom(lastMailTo(user.email)!);
        await requestReset(user.email);
        await flushMail();
        const second = resetTokenFrom(lastMailTo(user.email)!);
        expect(second).not.toBe(first);

        const firstPassword = `${randomBytes(18).toString("base64url")}Ff6!`;
        expect((await resetWith(first, firstPassword)).status).toBe(200);
        expect(
          (
            await resetWith(
              second,
              `${randomBytes(18).toString("base64url")}Gg7!`,
            )
          ).status,
        ).toBe(400);
        expect((await signIn(user.email, firstPassword)).status).toBe(200);
      });

      it("lets only one of two concurrent resets with the same token win", async () => {
        const user = await register("concurrent");
        await flushMail();
        await requestReset(user.email);
        await flushMail();
        const token = resetTokenFrom(lastMailTo(user.email)!);
        const passwords = [
          `${randomBytes(18).toString("base64url")}Hh8!`,
          `${randomBytes(18).toString("base64url")}Ii9!`,
        ];

        const responses = await Promise.all(
          passwords.map((password) => resetWith(token, password)),
        );

        expect(responses.map(({ status }) => status).sort()).toEqual([
          200, 400,
        ]);
        const winner =
          passwords[responses.findIndex(({ status }) => status === 200)];
        const loser =
          passwords[responses.findIndex(({ status }) => status === 400)];
        expect((await signIn(user.email, winner)).status).toBe(200);
        expect((await signIn(user.email, loser)).status).toBe(401);
      });

      it("does not let a reset restore access to a suspended account", async () => {
        const user = await register("suspended");
        await flushMail();
        await requestReset(user.email);
        await flushMail();
        const token = resetTokenFrom(lastMailTo(user.email)!);
        await prisma.user.update({
          where: { id: user.id },
          data: {
            accountStatus: "SUSPENDED",
            suspendedAt: new Date(),
            moderationVersion: { increment: 1 },
          },
        });
        const newPassword = `${randomBytes(18).toString("base64url")}Jj1!`;

        await resetWith(token, newPassword);

        expect((await signIn(user.email, newPassword)).status).toBe(403);
        expect(await prisma.session.count({ where: { userId: user.id } })).toBe(
          0,
        );
      });

      it("never exposes the reset link or token in the HTTP response", async () => {
        const user = await register("no-leak");
        await flushMail();
        const response = await requestReset(user.email);
        await flushMail();
        const token = resetTokenFrom(lastMailTo(user.email)!);
        const text = await response.text();
        expect(text).not.toContain(token);
        expect(response.headers.get("location")).toBeNull();
        expect(text).not.toContain(user.id);
      });
    });

    describe("rate limiting", () => {
      it("limits password-reset requests per client IP, shared across instances", async () => {
        const ip = "203.0.113.10";
        const address = email("ratelimit");
        const statuses: number[] = [];
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const response = await auth.handler(
            postJson(
              "/request-password-reset",
              { email: address },
              {
                "x-forwarded-for": ip,
              },
            ),
          );
          statuses.push(response.status);
        }
        expect(statuses).toEqual([200, 200, 200, 200, 200]);

        // A different server instance must see the same counter (database
        // storage, not per-instance memory).
        const blocked = await secondInstance.handler(
          postJson(
            "/request-password-reset",
            { email: address },
            {
              "x-forwarded-for": ip,
            },
          ),
        );
        expect(blocked.status).toBe(429);
        expect(blocked.headers.get("x-retry-after")).toBeTruthy();

        // Another client is unaffected.
        const other = await auth.handler(
          postJson(
            "/request-password-reset",
            { email: address },
            {
              "x-forwarded-for": "203.0.113.11",
            },
          ),
        );
        expect(other.status).toBe(200);
      });

      it("stores one transient row per client IP and path, and resets it after the window expires", async () => {
        const ip = "203.0.113.30";
        const key = `${ip}|/request-password-reset`;
        const hit = () =>
          auth.handler(
            postJson(
              "/request-password-reset",
              { email: email("ratelimit-expiry") },
              { "x-forwarded-for": ip },
            ),
          );

        for (let attempt = 0; attempt < 5; attempt += 1) await hit();
        const stored = await prisma.rateLimit.findUniqueOrThrow({
          where: { key },
        });
        // Key is "<ip>|<path>" and holds only counters: no email, token or user id.
        expect(stored.count).toBe(5);
        expect(Number(stored.lastRequest)).toBeGreaterThan(Date.now() - 60_000);
        expect((await hit()).status).toBe(429);

        // Age the row beyond the 15-minute window: the next request is allowed
        // and the counter restarts instead of staying locked.
        await prisma.rateLimit.update({
          where: { key },
          data: { lastRequest: BigInt(Date.now() - 16 * 60 * 1000) },
        });
        expect((await hit()).status).toBe(200);
        const reset = await prisma.rateLimit.findUniqueOrThrow({
          where: { key },
        });
        expect(reset.count).toBe(1);
      });

      it("limits sign-in attempts per client IP, shared across instances", async () => {
        const ip = "203.0.113.20";
        const address = email("ratelimit-signin");
        for (let attempt = 0; attempt < 10; attempt += 1) {
          const response = await auth.handler(
            postJson(
              "/sign-in/email",
              { email: address, password: "wrong-password-123" },
              {
                "x-forwarded-for": ip,
              },
            ),
          );
          expect(response.status).toBe(401);
        }

        const blocked = await secondInstance.handler(
          postJson(
            "/sign-in/email",
            { email: address, password: "wrong-password-123" },
            {
              "x-forwarded-for": ip,
            },
          ),
        );
        expect(blocked.status).toBe(429);
      });
    });

    describe("enforced verification rollout", () => {
      let enforced: CareerBridgeAuth;

      beforeAll(async () => {
        const { createAuth } = await import("@/lib/auth-config");
        enforced = createAuth({
          enableNextCookies: false,
          prismaClient: prisma,
          accountEmailProvider: syntheticProvider,
          enforceEmailVerification: true,
        });
      });

      const signInEnforced = (address: string, password: string) =>
        enforced.handler(
          postJson("/sign-in/email", { email: address, password }),
        );

      it("answers a duplicate sign-up like a new one and leaves the existing account untouched", async () => {
        const existing = await register("enum-signup");
        await flushMail();
        const mailBefore = allMailTo(existing.email).length;
        const before = await prisma.user.findUniqueOrThrow({
          where: { id: existing.id },
          include: { accounts: true },
        });

        const duplicate = await enforced.api.signUpEmail({
          body: {
            email: existing.email,
            password: `${randomBytes(18).toString("base64url")}Zz9!`,
            name: "Attacker Name",
            role: "RECRUITER",
          },
        });
        const fresh = await enforced.api.signUpEmail({
          body: {
            email: email("enum-signup-new"),
            password: originalPassword,
            name: "Brand New",
            role: "CANDIDATE",
          },
        });
        await flushMail();

        // Same shape for both: no session, a user object, no error.
        expect(duplicate.token).toBeNull();
        expect(fresh.token).toBeNull();
        expect(Object.keys(duplicate).sort()).toEqual(
          Object.keys(fresh).sort(),
        );
        expect(Object.keys(duplicate.user).sort()).toEqual(
          Object.keys(fresh.user).sort(),
        );

        const after = await prisma.user.findUniqueOrThrow({
          where: { id: existing.id },
          include: { accounts: true },
        });
        expect(after).toEqual(before);
        expect(allMailTo(existing.email)).toHaveLength(mailBefore);
        expect((await signIn(existing.email, originalPassword)).status).toBe(
          200,
        );
        expect(allMailTo(email("enum-signup-new"))).toHaveLength(1);
      });

      it("blocks an unverified sign-in with a distinct code and mails a fresh link, then admits after verification", async () => {
        const user = await register("enforced-flow");
        await flushMail();
        const sessionsBefore = await prisma.session.count({
          where: { userId: user.id },
        });
        const before = allMailTo(user.email).length;

        const blocked = await signInEnforced(user.email, originalPassword);
        expect(blocked.status).toBe(403);
        expect(await blocked.json()).toMatchObject({
          code: "EMAIL_NOT_VERIFIED",
        });
        await flushMail();
        expect(allMailTo(user.email)).toHaveLength(before + 1);
        expect(await prisma.session.count({ where: { userId: user.id } })).toBe(
          sessionsBefore,
        );

        // A wrong password never reveals verification state.
        const wrong = await signInEnforced(user.email, "wrong-password-123");
        expect(wrong.status).toBe(401);

        const link = verifyLinkFrom(lastMailTo(user.email)!);
        await enforced.handler(new Request(link, { method: "GET" }));
        expect(
          (await signInEnforced(user.email, originalPassword)).status,
        ).toBe(200);
      });

      it("never blocks already-verified existing accounts", async () => {
        const user = await register("enforced-verified");
        await prisma.user.update({
          where: { id: user.id },
          data: { emailVerified: true },
        });
        expect(
          (await signInEnforced(user.email, originalPassword)).status,
        ).toBe(200);
      });

      it("reports aggregate rollout counts without personal data", async () => {
        const { summarizeVerificationRollout } =
          await import("@/features/auth/server/verification-rollout");
        const summary = await summarizeVerificationRollout(prisma);

        expect(Object.keys(summary).sort()).toEqual([
          "activeUsers",
          "unverified",
          "unverifiedPercent",
          "verified",
        ]);
        expect(summary.verified + summary.unverified).toBe(summary.activeUsers);
        expect(summary.unverified).toBeGreaterThan(0);
        expect(summary.unverifiedPercent).toBeGreaterThan(0);
      });
    });

    describe("resend verification", () => {
      const resend = (address: string, headers = {}) =>
        auth.handler(
          postJson("/send-verification-email", { email: address }, headers),
        );

      it("mails only unverified accounts and answers identically for everyone else", async () => {
        const unverified = await register("resend-unverified");
        const verified = await register("resend-verified");
        await prisma.user.update({
          where: { id: verified.id },
          data: { emailVerified: true },
        });
        await flushMail();
        const counts = {
          unverified: allMailTo(unverified.email).length,
          verified: allMailTo(verified.email).length,
        };

        const responses = await Promise.all([
          resend(unverified.email),
          resend(verified.email),
          resend(email("resend-nobody")),
        ]);
        await flushMail();

        const bodies = await Promise.all(responses.map((r) => r.json()));
        expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
        expect(bodies[0]).toEqual(bodies[1]);
        expect(bodies[1]).toEqual(bodies[2]);
        expect(allMailTo(unverified.email)).toHaveLength(counts.unverified + 1);
        expect(allMailTo(verified.email)).toHaveLength(counts.verified);
        expect(allMailTo(email("resend-nobody"))).toHaveLength(0);
      });

      it("issues a link that verifies the account", async () => {
        const user = await register("resend-works");
        await flushMail();
        await resend(user.email);
        await flushMail();
        const link = verifyLinkFrom(lastMailTo(user.email)!);
        await auth.handler(new Request(link, { method: "GET" }));
        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
            .emailVerified,
        ).toBe(true);
      });

      it("is rate limited per client IP", async () => {
        const ip = "203.0.113.40";
        const statuses: number[] = [];
        for (let attempt = 0; attempt < 6; attempt += 1) {
          statuses.push(
            (await resend(email("resend-limit"), { "x-forwarded-for": ip }))
              .status,
          );
        }
        expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
      });
    });

    describe("origin protection", () => {
      it("rejects state-changing auth requests from an untrusted origin", async () => {
        const user = await register("csrf");
        await flushMail();
        const before = allMailTo(user.email).length;
        const response = await auth.handler(
          new Request(`${ORIGIN}/api/auth/request-password-reset`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "https://evil.example.test",
              // Better Auth's CSRF origin check applies to requests carrying
              // ambient credentials, i.e. a cookie.
              cookie: "careerbridge.session_token=forged",
              "x-forwarded-for": nextIp(),
            },
            body: JSON.stringify({ email: user.email }),
          }),
        );
        expect(response.status).toBe(403);
        await flushMail();
        expect(allMailTo(user.email)).toHaveLength(before);
      });
    });
  },
);
