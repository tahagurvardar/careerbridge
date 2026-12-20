import "dotenv/config";

import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";

vi.mock("server-only", () => ({}));

// Phase 4 regression: two list queries had no row limit, so their cost (and
// page size) grew with the data — the public company directory (reachable by
// anyone) and a recruiter's own job list. Measured on 400 companies / 1,500
// owned jobs: 3.1 MB / 142 ms and 17.8 MB / 720 ms per page before the bound.

const prefix = `cb-bounds-${Date.now()}-${randomBytes(4).toString("hex")}`;
const databaseIntegrationEnabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "true" &&
  Boolean(process.env.TEST_DATABASE_URL);
const databaseDescribe = databaseIntegrationEnabled
  ? describe.sequential
  : describe.skip;

let prisma: PrismaClient;
let jobData: typeof import("@/features/jobs/server/data");
let companyData: typeof import("@/features/recruiter-company/server/data");
let ownerId: string;

const COMPANY_COUNT = 75;
const JOBS_PER_COMPANY = 3;

databaseDescribe("Bounded list queries", () => {
  beforeAll(async () => {
    const [prismaModule, jobs, companies] = await Promise.all([
      import("@/lib/prisma"),
      import("@/features/jobs/server/data"),
      import("@/features/recruiter-company/server/data"),
    ]);
    prisma = prismaModule.createPrismaClientForConnectionString(
      process.env.TEST_DATABASE_URL!,
    );
    jobData = jobs;
    companyData = companies;

    const owner = await prisma.user.create({
      data: {
        id: `${prefix}-owner`,
        name: "Bounds Owner",
        email: `${prefix}-owner@example.test`,
        role: "RECRUITER",
      },
      select: { id: true },
    });
    ownerId = owner.id;

    const ids = Array.from({ length: COMPANY_COUNT }, (_, index) => index);
    await prisma.company.createMany({
      data: ids.map((index) => ({
        id: `${prefix}-c${String(index).padStart(3, "0")}`,
        name: `${prefix} Company ${String(index).padStart(3, "0")}`,
        slug: `${prefix}-company-${index}`,
        isPublished: true,
      })),
    });
    await prisma.companyMembership.createMany({
      data: ids.map((index) => ({
        userId: ownerId,
        companyId: `${prefix}-c${String(index).padStart(3, "0")}`,
        role: "OWNER" as const,
      })),
    });
    await prisma.job.createMany({
      data: ids.flatMap((index) =>
        Array.from({ length: JOBS_PER_COMPANY }, (_, job) => ({
          id: `${prefix}-j${index}-${job}`,
          companyId: `${prefix}-c${String(index).padStart(3, "0")}`,
          title: `${prefix} Role ${index}-${job}`,
          slug: `${prefix}-job-${index}-${job}`,
          status: "DRAFT" as const,
          createdAt: new Date(Date.now() - (index * 10 + job) * 60_000),
        })),
      ),
    });
  }, 90_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.company.deleteMany({
      where: { name: { startsWith: prefix } },
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.$disconnect();
  }, 60_000);

  it("caps a recruiter's job list at the limit, newest first", async () => {
    const jobs = await jobData.getRecruiterJobs(prisma, ownerId, {
      q: "",
      status: undefined,
      companyId: undefined,
    } as never);

    expect(COMPANY_COUNT * JOBS_PER_COMPANY).toBeGreaterThan(
      jobData.RECRUITER_JOB_LIST_LIMIT,
    );
    expect(jobs).toHaveLength(jobData.RECRUITER_JOB_LIST_LIMIT);
    const times = jobs.map((job) => job.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    // The newest job is the first company's first job.
    expect(jobs[0].title).toBe(`${prefix} Role 0-0`);
  });

  it("still returns a small filtered list in full", async () => {
    const jobs = await jobData.getRecruiterJobs(prisma, ownerId, {
      q: `${prefix} Role 3-`,
      status: undefined,
      companyId: undefined,
    } as never);

    expect(jobs).toHaveLength(JOBS_PER_COMPANY);
  });

  it("caps the public company directory and keeps alphabetical order", async () => {
    const companies = await companyData.getPublishedCompanies(prisma, {
      q: prefix,
      industry: "",
      headquarters: "",
    });

    expect(COMPANY_COUNT).toBeGreaterThan(
      companyData.PUBLIC_COMPANY_LIST_LIMIT,
    );
    expect(companies).toHaveLength(companyData.PUBLIC_COMPANY_LIST_LIMIT);
    const names = companies.map((company) => company.name);
    expect(names).toEqual([...names].sort());
    expect(names[0]).toBe(`${prefix} Company 000`);
  });
});
