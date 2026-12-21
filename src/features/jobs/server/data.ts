import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type {
  JobStatusValue,
  PublicJobSearch,
  RecruiterJobFilters,
} from "@/features/jobs/schemas";
import { PUBLIC_JOB_VISIBILITY_WHERE } from "@/features/admin/moderation";
import { buildPublishedJobWhere } from "@/features/jobs/search";
import { paginate, type PageResult } from "@/lib/pagination";

/** Rows per page on the public job search. */
export const PUBLIC_JOB_PAGE_SIZE = 24;
/** Rows per page on the recruiter job list. */
export const RECRUITER_JOB_PAGE_SIZE = 25;

/**
 * Every recruiter-facing query is scoped to companies the user OWNS. This is
 * the single ownership boundary that prevents cross-recruiter job access.
 */
function ownerScope(userId: string): Prisma.JobWhereInput {
  return { company: { memberships: { some: { userId, role: "OWNER" } } } };
}

const skillInclude = {
  include: { skill: true },
  orderBy: { skill: { normalizedName: "asc" as const } },
} satisfies Prisma.Job$skillsArgs;

function emptyStatusCounts(): Record<JobStatusValue, number> {
  return { DRAFT: 0, PUBLISHED: 0, CLOSED: 0, ARCHIVED: 0 };
}

export function getOwnedCompaniesForRecruiter(
  prisma: PrismaClient,
  userId: string,
) {
  return prisma.company.findMany({
    where: { memberships: { some: { userId, role: "OWNER" } } },
    select: {
      id: true,
      name: true,
      isPublished: true,
      moderationStatus: true,
    },
    orderBy: { name: "asc" },
  });
}

function recruiterJobWhere(
  userId: string,
  filters: RecruiterJobFilters,
): Prisma.JobWhereInput {
  // Ownership is part of the predicate for the count and for every page, so
  // no page number can reach another recruiter's jobs.
  return {
    ...ownerScope(userId),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.companyId ? { companyId: filters.companyId } : {}),
    ...(filters.q
      ? { title: { contains: filters.q, mode: "insensitive" as const } }
      : {}),
  };
}

/** First page only; navigation uses {@link getRecruiterJobsPage}. */
export async function getRecruiterJobs(
  prisma: PrismaClient,
  userId: string,
  filters: RecruiterJobFilters,
) {
  return (await getRecruiterJobsPage(prisma, userId, filters, 1)).items;
}

export function getRecruiterJobsPage(
  prisma: PrismaClient,
  userId: string,
  filters: RecruiterJobFilters,
  page: number,
) {
  const where = recruiterJobWhere(userId, filters);
  return paginate({
    page,
    pageSize: RECRUITER_JOB_PAGE_SIZE,
    count: () => prisma.job.count({ where }),
    fetchPage: ({ skip, take }) => recruiterJobRows(prisma, where, skip, take),
  });
}

function recruiterJobRows(
  prisma: PrismaClient,
  where: Prisma.JobWhereInput,
  skip: number,
  take: number,
) {
  return prisma.job.findMany({
    where,
    skip,
    take,
    select: {
      id: true,
      title: true,
      status: true,
      moderationStatus: true,
      location: true,
      employmentType: true,
      workplaceType: true,
      createdAt: true,
      publishedAt: true,
      company: {
        select: {
          id: true,
          name: true,
          isPublished: true,
          moderationStatus: true,
        },
      },
      _count: { select: { skills: true, applications: true } },
    },
    // The id tie-break makes the order total, so rows never repeat or
    // vanish across page boundaries.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export type RecruiterJobsPage = PageResult<
  Awaited<ReturnType<typeof recruiterJobRows>>[number]
>;

export async function getRecruiterJobStatusCounts(
  prisma: PrismaClient,
  userId: string,
) {
  const grouped = await prisma.job.groupBy({
    by: ["status"],
    where: ownerScope(userId),
    _count: { _all: true },
  });

  const counts = emptyStatusCounts();
  for (const row of grouped) {
    counts[row.status] = row._count._all;
  }
  return counts;
}

export function getRecruiterJob(
  prisma: PrismaClient,
  userId: string,
  jobId: string,
) {
  return prisma.job.findFirst({
    where: { id: jobId, ...ownerScope(userId) },
    include: {
      company: {
        select: {
          id: true,
          name: true,
          slug: true,
          isPublished: true,
          moderationStatus: true,
        },
      },
      skills: skillInclude,
    },
  });
}

export async function getCompanyJobsOverview(
  prisma: PrismaClient,
  userId: string,
  companyId: string,
) {
  const where: Prisma.JobWhereInput = { companyId, ...ownerScope(userId) };
  const [grouped, recentJobs] = await Promise.all([
    prisma.job.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    }),
    prisma.job.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        moderationStatus: true,
        createdAt: true,
        publishedAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
    }),
  ]);

  const statusCounts = emptyStatusCounts();
  let total = 0;
  for (const row of grouped) {
    statusCounts[row.status] = row._count._all;
    total += row._count._all;
  }

  return { statusCounts, total, recentJobs };
}

const publicJobCardSelect = {
  slug: true,
  title: true,
  summary: true,
  location: true,
  employmentType: true,
  workplaceType: true,
  experienceLevel: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  publishedAt: true,
  company: { select: { name: true, slug: true } },
  skills: {
    select: { skill: { select: { name: true } } },
    orderBy: { skill: { normalizedName: "asc" as const } },
    take: 6,
  },
} satisfies Prisma.JobSelect;

const publicJobDetailSelect = {
  slug: true,
  title: true,
  summary: true,
  description: true,
  responsibilities: true,
  requirements: true,
  location: true,
  employmentType: true,
  workplaceType: true,
  experienceLevel: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  applicationDeadline: true,
  publishedAt: true,
  company: { select: { name: true, slug: true } },
  skills: {
    select: { skill: { select: { name: true } } },
    orderBy: { skill: { normalizedName: "asc" as const } },
  },
} satisfies Prisma.JobSelect;

export type PublicJobCard = Prisma.JobGetPayload<{
  select: typeof publicJobCardSelect;
}>;
export type PublicJobDetail = Prisma.JobGetPayload<{
  select: typeof publicJobDetailSelect;
}>;

/** First page only; navigation uses {@link getPublishedJobsPage}. */
export async function getPublishedJobs(
  prisma: PrismaClient,
  search: PublicJobSearch,
) {
  return (await getPublishedJobsPage(prisma, search, 1)).items;
}

export function getPublishedJobsPage(
  prisma: PrismaClient,
  search: PublicJobSearch,
  page: number,
) {
  const where = buildPublishedJobWhere(search);
  return paginate({
    page,
    pageSize: PUBLIC_JOB_PAGE_SIZE,
    count: () => prisma.job.count({ where }),
    fetchPage: ({ skip, take }) =>
      prisma.job.findMany({
        where,
        select: publicJobCardSelect,
        skip,
        take,
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      }),
  });
}

/** Upper bound on jobs rendered on one public company profile. */
const MAX_COMPANY_PROFILE_JOBS = 20;

/**
 * Published jobs of one published company, for its public profile. Uses the
 * same visibility predicate as discovery, so hidden, unpublished, draft and
 * closed jobs never appear.
 */
export function getPublishedJobsForCompany(
  prisma: PrismaClient,
  companySlug: string,
) {
  return prisma.job.findMany({
    where: {
      AND: [PUBLIC_JOB_VISIBILITY_WHERE, { company: { slug: companySlug } }],
    },
    select: publicJobCardSelect,
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: MAX_COMPANY_PROFILE_JOBS,
  });
}

export function getFeaturedPublishedJobs(prisma: PrismaClient, take = 3) {
  return prisma.job.findMany({
    where: PUBLIC_JOB_VISIBILITY_WHERE,
    select: publicJobCardSelect,
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take,
  });
}

export function getPublishedJobBySlug(prisma: PrismaClient, slug: string) {
  return prisma.job.findFirst({
    where: { slug, ...PUBLIC_JOB_VISIBILITY_WHERE },
    select: publicJobDetailSelect,
  });
}
