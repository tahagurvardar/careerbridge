import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { RouteLocale } from "@/i18n/config";
import type { CommonDictionary } from "@/i18n/dictionary";
import { formatInteger } from "@/i18n/formatter";
import { localizeInternalPath } from "@/i18n/paths";
import { formatMessage } from "@/i18n/translate";

/** Builds a same-page URL for `page`, preserving every other filter. */
export function buildPageHref(
  pathname: string,
  page: number,
  search: Record<string, string>,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value !== "" && key !== "page") params.set(key, value);
  }
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * Previous/Next control for server-paginated lists. Links are plain
 * navigations (no client state), so every page is a shareable, crawlable URL
 * that the server re-authorizes and re-queries.
 */
export function ListPagination({
  pathname,
  page,
  pageCount,
  search,
  locale,
  labels,
}: {
  pathname: string;
  page: number;
  pageCount: number;
  search: Record<string, string>;
  locale: RouteLocale;
  labels: CommonDictionary["pagination"];
}) {
  if (pageCount <= 1) return null;
  const href = (target: number) =>
    localizeInternalPath(buildPageHref(pathname, target, search), locale);

  return (
    <nav
      aria-label={labels.aria}
      className="mt-8 flex items-center justify-between gap-4"
    >
      {page > 1 ? (
        <Button variant="outline" asChild>
          <Link href={href(page - 1)} rel="prev">
            {labels.previous}
          </Link>
        </Button>
      ) : (
        <Button variant="outline" disabled>
          {labels.previous}
        </Button>
      )}
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {formatMessage(labels.pageOf, {
          current: formatInteger(locale, page),
          total: formatInteger(locale, pageCount),
        })}
      </p>
      {page < pageCount ? (
        <Button variant="outline" asChild>
          <Link href={href(page + 1)} rel="next">
            {labels.next}
          </Link>
        </Button>
      ) : (
        <Button variant="outline" disabled>
          {labels.next}
        </Button>
      )}
    </nav>
  );
}
