// Shared server-side pagination rules. Pure and database-free so every edge
// case is unit tested; data functions pass their own count and page queries.

/**
 * Hard ceiling on the page number a URL can request. With the page sizes used
 * in the app this caps the OFFSET at a few tens of thousands of rows, so a
 * hostile `?page=` can never ask the database for an unbounded scan.
 */
export const MAX_PAGE = 1000;

export type PageResult<T> = {
  items: T[];
  total: number;
  /** The page actually returned (clamped into 1..pageCount). */
  page: number;
  pageCount: number;
  pageSize: number;
};

type SearchValue = string | string[] | undefined;

/** Parses a `?page=` value; anything that is not a sane integer becomes 1. */
export function parsePageParam(value: SearchValue | number): number {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 1 ? Math.min(raw, MAX_PAGE) : 1;
  }
  if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw.trim())) return 1;
  const parsed = Number.parseInt(raw, 10);
  return parsed >= 1 ? Math.min(parsed, MAX_PAGE) : 1;
}

export function pageCountFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function pageWindow(page: number, pageSize: number) {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

/**
 * Runs the count and the page query together. If the requested page is past
 * the end (a stale link, or a list that shrank), the last page is fetched
 * instead, so a URL never lands on an empty page while results exist.
 */
export async function paginate<T>({
  page,
  pageSize,
  count,
  fetchPage,
}: {
  page: number;
  pageSize: number;
  count: () => Promise<number>;
  fetchPage: (window: { skip: number; take: number }) => Promise<T[]>;
}): Promise<PageResult<T>> {
  const requested = Math.min(Math.max(1, Math.trunc(page) || 1), MAX_PAGE);
  const [total, firstTry] = await Promise.all([
    count(),
    fetchPage(pageWindow(requested, pageSize)),
  ]);
  const pageCount = pageCountFor(total, pageSize);

  if (requested <= pageCount) {
    return { items: firstTry, total, page: requested, pageCount, pageSize };
  }

  return {
    items: await fetchPage(pageWindow(pageCount, pageSize)),
    total,
    page: pageCount,
    pageCount,
    pageSize,
  };
}
