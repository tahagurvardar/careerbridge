import "dotenv/config";

import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import type {
  PublicJobSearch,
  RecruiterJobFilters,
} from "@/features/jobs/schemas";

vi.mock("server-only", () => ({}));

// Real server-side pagination for the three lists that used to be unbounded
// (recruiter jobs, public job search, public company directory). Every test
// walks the pages against PostgreSQL and compares with the database: nothing
// is lost, duplicated, reordered, or reachable by the wrong actor, however
// deep the page.

const prefix = `cb-page-${Date.now()}-${randomBytes(4).toString("hex")}`;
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
let otherOwnerId: string;

const COMPANIES = 60; // all published and visible, owned by `owner`
const JOBS_PER_COMPANY = 4; // 240 owned jobs -> 10 recruiter pages of 25
const PUBLISHED_PER_COMPANY = 2; // the rest are drafts/closed: not public

const none: RecruiterJobFilters = { q: "", status: "", companyId: "" };
const anySearch: PublicJobSearch = {
  q: "",
  location: "",
  employmentType: "",
  workplaceType: "",
  experienceLevel: "",
};

const companyId = (index: number) =>
  `${prefix}-c${String(index).padStart(3, "0")}`;

async function allPages<T extends { id?: string; slug?: string }>(
  fetchPage: (
    page: number,
  ) => Promise<{ items: T[]; pageCount: number; page: number }>,
) {
  const first = await fetchPage(1);
  const rows = [...first.items];
  for (let page = 2; page <= first.pageCount; page += 1) {
    const next = await fetchPage(page);
    expect(next.page).toBe(page);
    rows.push(...next.items);
  }
  return { rows, pageCount: first.pageCount };
}

databaseDescribe("Server-side pagination", () => {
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

    for (const [label, assign] of [
      ["owner", (id: string) => (ownerId = id)],
      ["other", (id: string) => (otherOwnerId = id)],
    ] as const) {
      const user = await prisma.user.create({
        data: {
          id: `${prefix}-${label}`,
          name: `Pagination ${label}`,
          email: `${prefix}-${label}@example.test`,
          role: "RECRUITER",
          emailVerified: true,
        },
        select: { id: true },
      });
      assign(user.id);
    }

    const indexes = Array.from({ length: COMPANIES }, (_, index) => index);
    await prisma.company.createMany({
      data: [
        ...indexes.map((index) => ({
          id: companyId(index),
          name: `${prefix} Company ${String(index).padStart(3, "0")}`,
          slug: `${prefix}-company-${index}`,
          isPublished: true,
          industry: index % 2 === 0 ? "Software" : "Logistics",
        })),
        // Not public: unpublished, and published-but-hidden by moderation.
        {
          id: `${prefix}-unpublished`,
          name: `${prefix} Unpublished`,
          slug: `${prefix}-unpublished`,
          isPublished: false,
        },
        {
          id: `${prefix}-hidden`,
          name: `${prefix} Hidden`,
          slug: `${prefix}-hidden`,
          isPublished: true,
          moderationStatus: "HIDDEN" as const,
          moderatedAt: new Date(),
        },
        // Owned by another recruiter, with its own jobs.
        {
          id: `${prefix}-other`,
          name: `${prefix} Other Company`,
          slug: `${prefix}-other`,
          isPublished: true,
        },
      ],
    });
    await prisma.companyMembership.createMany({
      data: [
        ...indexes.map((index) => ({
          userId: ownerId,
          companyId: companyId(index),
          role: "OWNER" as const,
        })),
        {
          userId: otherOwnerId,
          companyId: `${prefix}-other`,
          role: "OWNER" as const,
        },
      ],
    });

    const sameInstant = new Date("2026-01-01T00:00:00.000Z");
    const ownedJobs = indexes.flatMap((index) =>
      Array.from({ length: JOBS_PER_COMPANY }, (_, job) => ({
        id: `${prefix}-j${String(index).padStart(3, "0")}-${job}`,
        companyId: companyId(index),
        title: `${prefix} Role ${index}-${job}`,
        slug: `${prefix}-job-${index}-${job}`,
        location: index % 3 === 0 ? "Baku" : "Remote",
        status:
          job < PUBLISHED_PER_COMPANY
            ? ("PUBLISHED" as const)
            : ("DRAFT" as const),
        publishedAt:
          job < PUBLISHED_PER_COMPANY
            ? // Many identical timestamps: ordering must still be total.
              index % 5 === 0
              ? sameInstant
              : new Date(sameInstant.getTime() - index * 60_000)
            : null,
        createdAt:
          index % 5 === 0
            ? sameInstant
            : new Date(sameInstant.getTime() - index * 60_000 - job),
      })),
    );
    await prisma.job.createMany({ data: ownedJobs });
    await prisma.job.createMany({
      data: [
        {
          id: `${prefix}-other-job`,
          companyId: `${prefix}-other`,
          title: `${prefix} Other Recruiter Job`,
          slug: `${prefix}-other-job`,
          status: "PUBLISHED" as const,
          publishedAt: sameInstant,
        },
        // Published job of a hidden and of an unpublished company: never public.
        {
          id: `${prefix}-hidden-job`,
          companyId: `${prefix}-hidden`,
          title: `${prefix} Hidden Company Job`,
          slug: `${prefix}-hidden-job`,
          status: "PUBLISHED" as const,
          publishedAt: sameInstant,
        },
        {
          id: `${prefix}-unpublished-job`,
          companyId: `${prefix}-unpublished`,
          title: `${prefix} Unpublished Company Job`,
          slug: `${prefix}-unpublished-job`,
          status: "PUBLISHED" as const,
          publishedAt: sameInstant,
        },
        // A moderated-hidden job in a public company.
        {
          id: `${prefix}-hidden-listing`,
          companyId: companyId(0),
          title: `${prefix} Hidden Listing`,
          slug: `${prefix}-hidden-listing`,
          status: "PUBLISHED" as const,
          moderationStatus: "HIDDEN" as const,
          moderatedAt: new Date(),
          publishedAt: sameInstant,
        },
      ],
    });
  }, 120_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.company.deleteMany({
      where: { name: { startsWith: prefix } },
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.$disconnect();
  }, 60_000);

  describe("recruiter jobs", () => {
    it("reaches every owned job through the pages exactly once, newest first", async () => {
      const { rows, pageCount } = await allPages((page) =>
        jobData.getRecruiterJobsPage(prisma, ownerId, none, page),
      );

      expect(pageCount).toBe(
        Math.ceil(
          (COMPANIES * JOBS_PER_COMPANY) / jobData.RECRUITER_JOB_PAGE_SIZE,
        ),
      );
      expect(pageCount).toBeGreaterThan(5);
      const ids = rows.map((row) => row.id);
      expect(new Set(ids).size).toBe(ids.length);

      const owned = await prisma.job.findMany({
        where: {
          company: {
            memberships: { some: { userId: ownerId, role: "OWNER" } },
          },
        },
        select: { id: true },
      });
      expect([...ids].sort()).toEqual(owned.map((job) => job.id).sort());

      // Same order as the database's total order (createdAt desc, id desc).
      const expected = await prisma.job.findMany({
        where: { id: { in: ids } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true },
      });
      expect(ids).toEqual(expected.map((job) => job.id));
    });

    it("never shows another recruiter's jobs on any page, even by filter", async () => {
      const { rows } = await allPages((page) =>
        jobData.getRecruiterJobsPage(prisma, ownerId, none, page),
      );
      expect(rows.some((row) => row.id === `${prefix}-other-job`)).toBe(false);

      // Filtering by a company the actor does not own yields nothing, on every page.
      const foreign = await jobData.getRecruiterJobsPage(
        prisma,
        ownerId,
        { ...none, companyId: `${prefix}-other` },
        1,
      );
      expect(foreign.total).toBe(0);
      expect(foreign.items).toEqual([]);

      // And the other recruiter sees only their own single job.
      const theirs = await jobData.getRecruiterJobsPage(
        prisma,
        otherOwnerId,
        none,
        1,
      );
      expect(theirs.items.map((job) => job.id)).toEqual([
        `${prefix}-other-job`,
      ]);
    });

    it("applies filters across pages and reports the filtered total", async () => {
      const drafts = await allPages((page) =>
        jobData.getRecruiterJobsPage(
          prisma,
          ownerId,
          { ...none, status: "DRAFT" },
          page,
        ),
      );
      expect(drafts.rows).toHaveLength(
        COMPANIES * (JOBS_PER_COMPANY - PUBLISHED_PER_COMPANY),
      );
      expect(drafts.rows.every((row) => row.status === "DRAFT")).toBe(true);

      const titled = await jobData.getRecruiterJobsPage(
        prisma,
        ownerId,
        { ...none, q: `${prefix} Role 7-` },
        1,
      );
      expect(titled.total).toBe(JOBS_PER_COMPANY);
    });

    it("serves the last page for out-of-range requests and never exceeds the page size", async () => {
      const last = await jobData.getRecruiterJobsPage(
        prisma,
        ownerId,
        none,
        9999,
      );
      const direct = await jobData.getRecruiterJobsPage(
        prisma,
        ownerId,
        none,
        last.pageCount,
      );
      expect(last.page).toBe(last.pageCount);
      expect(last.items.map((job) => job.id)).toEqual(
        direct.items.map((job) => job.id),
      );
      for (const page of [1, 2, last.pageCount]) {
        const result = await jobData.getRecruiterJobsPage(
          prisma,
          ownerId,
          none,
          page,
        );
        expect(result.items.length).toBeLessThanOrEqual(
          jobData.RECRUITER_JOB_PAGE_SIZE,
        );
      }
    });
  });

  describe("public job search", () => {
    const publicIds = async () =>
      (
        await prisma.job.findMany({
          where: {
            id: { startsWith: prefix },
            status: "PUBLISHED",
            moderationStatus: "VISIBLE",
            company: { isPublished: true, moderationStatus: "VISIBLE" },
          },
          select: { id: true },
        })
      ).map((job) => job.id);

    it("pages through exactly the publicly visible jobs, with no duplicates or omissions", async () => {
      const search = { ...anySearch, q: prefix };
      const { rows, pageCount } = await allPages((page) =>
        jobData.getPublishedJobsPage(prisma, search, page),
      );

      const expected = await publicIds();
      expect(pageCount).toBe(
        Math.ceil(expected.length / jobData.PUBLIC_JOB_PAGE_SIZE),
      );
      expect(pageCount).toBeGreaterThan(3);
      const slugs = rows.map((row) => row.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
      expect(slugs).toHaveLength(expected.length);
      // Nothing hidden, unpublished, draft or another-visibility ever leaks in.
      for (const forbidden of [
        "hidden-job",
        "unpublished-job",
        "hidden-listing",
      ]) {
        expect(slugs).not.toContain(`${prefix}-${forbidden}`);
      }
    });

    it("keeps a stable total order across equal publish timestamps", async () => {
      const search = { ...anySearch, q: prefix };
      const { rows } = await allPages((page) =>
        jobData.getPublishedJobsPage(prisma, search, page),
      );
      const slugs = rows.map((row) => row.slug);
      const expected = await prisma.job.findMany({
        where: { slug: { in: slugs } },
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        select: { slug: true },
      });
      expect(slugs).toEqual(expected.map((job) => job.slug));
    });

    it("applies filters across pages and a deep page is reachable directly", async () => {
      const baku = { ...anySearch, q: prefix, location: "Baku" };
      const filtered = await allPages((page) =>
        jobData.getPublishedJobsPage(prisma, baku, page),
      );
      expect(filtered.rows.length).toBeGreaterThan(0);
      expect((await publicIds()).length).toBeGreaterThan(filtered.rows.length);
      expect(filtered.rows.every((row) => row.location === "Baku")).toBe(true);

      const deep = await jobData.getPublishedJobsPage(
        prisma,
        { ...anySearch, q: prefix },
        3,
      );
      expect(deep.page).toBe(3);
      expect(deep.items.length).toBeGreaterThan(0);
    });

    it("clamps abusive page numbers without an empty page", async () => {
      const overshoot = await jobData.getPublishedJobsPage(
        prisma,
        { ...anySearch, q: prefix },
        1_000_000,
      );
      expect(overshoot.page).toBe(overshoot.pageCount);
      expect(overshoot.items.length).toBeGreaterThan(0);
    });
  });

  describe("public company directory", () => {
    it("pages through exactly the public companies alphabetically", async () => {
      const search = { q: prefix, industry: "", headquarters: "" };
      const { rows, pageCount } = await allPages((page) =>
        companyData.getPublishedCompaniesPage(prisma, search, page),
      );

      // 60 + the other recruiter's company; unpublished and hidden are excluded.
      expect(rows).toHaveLength(COMPANIES + 1);
      expect(pageCount).toBe(
        Math.ceil((COMPANIES + 1) / companyData.PUBLIC_COMPANY_PAGE_SIZE),
      );
      const names = rows.map((row) => row.name);
      expect(new Set(names).size).toBe(names.length);
      expect(names).not.toContain(`${prefix} Unpublished`);
      expect(names).not.toContain(`${prefix} Hidden`);
      expect(names).toEqual([...names].sort());
    });

    it("filters across pages and clamps out-of-range pages", async () => {
      const software = { q: prefix, industry: "Software", headquarters: "" };
      const { rows } = await allPages((page) =>
        companyData.getPublishedCompaniesPage(prisma, software, page),
      );
      expect(rows).toHaveLength(COMPANIES / 2);

      const overshoot = await companyData.getPublishedCompaniesPage(
        prisma,
        software,
        500,
      );
      expect(overshoot.page).toBe(overshoot.pageCount);
      expect(overshoot.items.length).toBeGreaterThan(0);
    });
  });
});
