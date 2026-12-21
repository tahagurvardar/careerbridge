import { describe, expect, it, vi } from "vitest";

import {
  MAX_PAGE,
  pageCountFor,
  pageWindow,
  paginate,
  parsePageParam,
} from "@/lib/pagination";

describe("parsePageParam", () => {
  it.each([
    ["1", 1],
    ["2", 2],
    [" 7 ", 7],
    [["3", "9"], 3],
    [3, 3],
  ])("accepts %j", (input, expected) => {
    expect(parsePageParam(input as never)).toBe(expected);
  });

  it.each([
    undefined,
    "",
    "0",
    "-1",
    "1.5",
    "abc",
    "1e9",
    "99999999999",
    "0x10",
    "１２",
    NaN,
    -4,
    2.5,
  ])("falls back to page 1 for %j", (input) => {
    expect(parsePageParam(input as never)).toBe(1);
  });

  it("caps the page so the offset stays bounded", () => {
    expect(parsePageParam("5000")).toBe(MAX_PAGE);
    expect(parsePageParam(MAX_PAGE + 1)).toBe(MAX_PAGE);
    expect(pageWindow(MAX_PAGE, 25).skip).toBe(24_975);
  });
});

describe("pageCountFor / pageWindow", () => {
  it("always has at least one page and rounds up", () => {
    expect(pageCountFor(0, 25)).toBe(1);
    expect(pageCountFor(25, 25)).toBe(1);
    expect(pageCountFor(26, 25)).toBe(2);
    expect(pageWindow(1, 25)).toEqual({ skip: 0, take: 25 });
    expect(pageWindow(3, 25)).toEqual({ skip: 50, take: 25 });
  });
});

describe("paginate", () => {
  const rows = Array.from({ length: 57 }, (_, index) => index + 1);
  const run = (page: number) => {
    const fetchPage = vi.fn(
      async ({ skip, take }: { skip: number; take: number }) =>
        rows.slice(skip, skip + take),
    );
    return {
      fetchPage,
      result: paginate({
        page,
        pageSize: 25,
        count: async () => rows.length,
        fetchPage,
      }),
    };
  };

  it("returns the requested page and totals", async () => {
    const { result, fetchPage } = run(2);
    expect(await result).toMatchObject({
      total: 57,
      page: 2,
      pageCount: 3,
      pageSize: 25,
    });
    expect((await result).items).toEqual(rows.slice(25, 50));
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("returns a partial last page", async () => {
    expect((await run(3).result).items).toEqual(rows.slice(50));
  });

  it("serves the last page when the requested page is out of range", async () => {
    const { result, fetchPage } = run(900);
    const page = await result;
    expect(page.page).toBe(3);
    expect(page.items).toEqual(rows.slice(50));
    // Bounded work: one overshooting query plus one corrected query.
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("handles an empty list", async () => {
    const page = await paginate({
      page: 4,
      pageSize: 25,
      count: async () => 0,
      fetchPage: async () => [] as number[],
    });
    expect(page).toMatchObject({ items: [], total: 0, page: 1, pageCount: 1 });
  });

  it("never requests more than one page of rows", async () => {
    const { result, fetchPage } = run(1);
    await result;
    for (const [window] of fetchPage.mock.calls) expect(window.take).toBe(25);
  });
});
