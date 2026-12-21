import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { PUBLIC_COMPANY_VISIBILITY_WHERE } from "@/features/admin/moderation";
import type { PublicCompanySearch } from "@/features/recruiter-company/schemas";
import { paginate } from "@/lib/pagination";

const publicCompanySelect = {
  id: true,
  name: true,
  slug: true,
  tagline: true,
  description: true,
  industry: true,
  headquarters: true,
  websiteUrl: true,
  companySize: true,
  foundedYear: true,
  isPublished: true,
} satisfies Prisma.CompanySelect;

export function getRecruiterProfile(prisma: PrismaClient, userId: string) {
  return prisma.recruiterProfile.findUnique({ where: { userId } });
}

export function getRecruiterCompanies(prisma: PrismaClient, userId: string) {
  return prisma.companyMembership.findMany({
    where: { userId },
    include: { company: true },
    orderBy: { company: { name: "asc" } },
  });
}

export function getRecruiterProfileWorkspace(
  prisma: PrismaClient,
  userId: string,
) {
  return Promise.all([
    getRecruiterProfile(prisma, userId),
    getRecruiterCompanies(prisma, userId),
  ]);
}

export function getCompanyWorkspace(
  prisma: PrismaClient,
  userId: string,
  companyId: string,
) {
  return prisma.companyMembership.findUnique({
    where: { userId_companyId: { userId, companyId } },
    include: { company: true },
  });
}

export function getOwnedCompany(
  prisma: PrismaClient,
  userId: string,
  companyId: string,
) {
  return prisma.company.findFirst({
    where: {
      id: companyId,
      memberships: { some: { userId, role: "OWNER" } },
    },
  });
}

/** Rows per page in the public company directory. */
export const PUBLIC_COMPANY_PAGE_SIZE = 24;

function publishedCompanyWhere(
  search: PublicCompanySearch,
): Prisma.CompanyWhereInput {
  return {
    ...PUBLIC_COMPANY_VISIBILITY_WHERE,
    ...(search.q
      ? { name: { contains: search.q, mode: "insensitive" as const } }
      : {}),
    ...(search.industry
      ? {
          industry: {
            contains: search.industry,
            mode: "insensitive" as const,
          },
        }
      : {}),
    ...(search.headquarters
      ? {
          headquarters: {
            contains: search.headquarters,
            mode: "insensitive" as const,
          },
        }
      : {}),
  };
}

/** First page only; navigation uses {@link getPublishedCompaniesPage}. */
export async function getPublishedCompanies(
  prisma: PrismaClient,
  search: PublicCompanySearch,
) {
  return (await getPublishedCompaniesPage(prisma, search, 1)).items;
}

export function getPublishedCompaniesPage(
  prisma: PrismaClient,
  search: PublicCompanySearch,
  page: number,
) {
  const where = publishedCompanyWhere(search);
  return paginate({
    page,
    pageSize: PUBLIC_COMPANY_PAGE_SIZE,
    count: () => prisma.company.count({ where }),
    fetchPage: ({ skip, take }) =>
      prisma.company.findMany({
        where,
        select: publicCompanySelect,
        skip,
        take,
        // The id tie-break keeps the order total across page boundaries.
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
  });
}

export function getPublishedCompanyBySlug(prisma: PrismaClient, slug: string) {
  return prisma.company.findFirst({
    where: { slug, ...PUBLIC_COMPANY_VISIBILITY_WHERE },
    select: publicCompanySelect,
  });
}
