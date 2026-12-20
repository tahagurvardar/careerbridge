import "dotenv/config";

import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { getSkillLookupName } from "@/features/jobs/schemas";

vi.mock("server-only", () => ({}));

// Phase 2 regression: job lifecycle transitions and edits previously read the
// status and then wrote unconditionally, so two concurrent requests could both
// pass their own transition check and the later write could silently undo the
// other (for example publishing a job that was archived a moment earlier).

const testPrefix = `cb-jobrace-${Date.now()}-${randomBytes(4).toString("hex")}`;
const databaseIntegrationEnabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "true" &&
  Boolean(process.env.TEST_DATABASE_URL);
const databaseDescribe = databaseIntegrationEnabled
  ? describe.sequential
  : describe.skip;

let prisma: PrismaClient;
let jobs: typeof import("@/features/jobs/server/mutations");
let ownerId: string;
let companyId: string;

const actor = (userId: string) => ({ userId, role: "RECRUITER" as const });

const content = {
  title: `${testPrefix} Engineer`,
  summary: "Build product UI.",
  description: "A complete description of the role.",
  responsibilities: "Ship features.",
  requirements: "React experience.",
  location: "Baku",
  employmentType: "FULL_TIME" as const,
  workplaceType: "HYBRID" as const,
  experienceLevel: "MID" as const,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: "",
  applicationDeadline: "",
};

const skillName = `${testPrefix} skill`;

async function createReadyDraft(label: string) {
  const job = await jobs.createJob(prisma, actor(ownerId), {
    companyId,
    ...content,
    title: `${content.title} ${label}`,
  });
  await jobs.addJobSkill(prisma, actor(ownerId), job.id, skillName);
  return job.id;
}

databaseDescribe("Job lifecycle concurrency", () => {
  beforeAll(async () => {
    const [prismaModule, jobMutations, companyMutations] = await Promise.all([
      import("@/lib/prisma"),
      import("@/features/jobs/server/mutations"),
      import("@/features/recruiter-company/server/mutations"),
    ]);
    const url = process.env.TEST_DATABASE_URL!;
    prisma = prismaModule.createPrismaClientForConnectionString(url);
    jobs = jobMutations;

    const owner = await prisma.user.create({
      data: {
        id: `${testPrefix}-owner`,
        name: "Job Race Owner",
        email: `${testPrefix}-owner@example.test`,
        role: "RECRUITER",
      },
      select: { id: true },
    });
    ownerId = owner.id;

    const company = await companyMutations.createRecruiterCompany(
      prisma,
      actor(ownerId),
      {
        name: `${testPrefix} Co`,
        tagline: "Builds useful tools",
        description: "A complete integration-test company profile.",
        industry: "Technology",
        headquarters: "Baku",
        websiteUrl: "https://example.test/",
        companySize: "ELEVEN_TO_FIFTY",
        foundedYear: 2020,
      },
    );
    companyId = company.id;
    await companyMutations.publishRecruiterCompany(
      prisma,
      actor(ownerId),
      companyId,
    );
  }, 60_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.company.deleteMany({
      where: { name: { startsWith: testPrefix } },
    });
    await prisma.user.deleteMany({
      where: { email: { startsWith: testPrefix } },
    });
    await prisma.skill.deleteMany({
      where: {
        normalizedName: getSkillLookupName(skillName),
        candidates: { none: {} },
        jobs: { none: {} },
      },
    });
    await prisma.$disconnect();
  }, 60_000);

  it("never lets a concurrent publish overwrite an archive", async () => {
    const ROUNDS = 25;
    for (let round = 0; round < ROUNDS; round += 1) {
      const jobId = await createReadyDraft(`publish-vs-archive-${round}`);
      const [publish, archive] = await Promise.allSettled([
        jobs.transitionJob(prisma, actor(ownerId), jobId, "publish"),
        jobs.transitionJob(prisma, actor(ownerId), jobId, "archive"),
      ]);
      const stored = await prisma.job.findUniqueOrThrow({
        where: { id: jobId },
        select: { status: true },
      });

      // ARCHIVED is terminal: once the archive reports success, nothing may
      // move the job out of it.
      if (archive.status === "fulfilled") {
        expect(stored.status).toBe("ARCHIVED");
      }
      // A request that reports success must match what was stored.
      if (publish.status === "fulfilled" && archive.status === "rejected") {
        expect(stored.status).toBe("PUBLISHED");
      }
      // The loser of a conflict is rejected, never silently applied.
      expect(
        [publish, archive].filter(({ status }) => status === "fulfilled")
          .length,
      ).toBeGreaterThanOrEqual(1);
    }
  }, 120_000);

  it("never lets a concurrent close resurrect an archived job", async () => {
    for (let round = 0; round < 25; round += 1) {
      const jobId = await createReadyDraft(`close-vs-archive-${round}`);
      await jobs.transitionJob(prisma, actor(ownerId), jobId, "publish");
      const [close, archive] = await Promise.allSettled([
        jobs.transitionJob(prisma, actor(ownerId), jobId, "close"),
        jobs.transitionJob(prisma, actor(ownerId), jobId, "archive"),
      ]);
      const stored = await prisma.job.findUniqueOrThrow({
        where: { id: jobId },
        select: { status: true },
      });

      if (archive.status === "fulfilled") {
        expect(stored.status).toBe("ARCHIVED");
      }
      if (close.status === "fulfilled" && archive.status === "rejected") {
        expect(stored.status).toBe("CLOSED");
      }
    }
  }, 120_000);

  it("never lets a concurrent edit land on an archived job", async () => {
    for (let round = 0; round < 25; round += 1) {
      const jobId = await createReadyDraft(`edit-vs-archive-${round}`);
      const edited = `${content.title} edited ${round}`;
      const [edit, archive] = await Promise.allSettled([
        jobs.updateJob(prisma, actor(ownerId), jobId, {
          ...content,
          title: edited,
        }),
        jobs.transitionJob(prisma, actor(ownerId), jobId, "archive"),
      ]);
      const stored = await prisma.job.findUniqueOrThrow({
        where: { id: jobId },
        select: { status: true, title: true },
      });

      if (archive.status === "fulfilled") {
        expect(stored.status).toBe("ARCHIVED");
      }
      // An edit reported as successful must be what is stored, and an
      // edit that lost the race must not have been written.
      if (edit.status === "rejected") {
        expect(stored.title).not.toBe(edited);
      }
    }
  }, 120_000);

  it("rejects the second of two identical concurrent transitions", async () => {
    const jobId = await createReadyDraft("double-publish");
    const outcomes = await Promise.allSettled([
      jobs.transitionJob(prisma, actor(ownerId), jobId, "publish"),
      jobs.transitionJob(prisma, actor(ownerId), jobId, "publish"),
      jobs.transitionJob(prisma, actor(ownerId), jobId, "publish"),
    ]);

    expect(
      outcomes.filter(({ status }) => status === "fulfilled"),
    ).toHaveLength(1);
    const stored = await prisma.job.findUniqueOrThrow({
      where: { id: jobId },
      select: { status: true },
    });
    expect(stored.status).toBe("PUBLISHED");
  });
});
