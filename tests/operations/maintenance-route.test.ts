import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { GET } from "@/app/api/internal/maintenance/cron/route";

afterEach(() => vi.unstubAllEnvs());

describe("maintenance cron route authorization", () => {
  const call = (authorization?: string) =>
    GET(
      new Request("https://app.example.test/api/internal/maintenance/cron", {
        headers: authorization ? { authorization } : {},
      }),
    );

  it("rejects requests without the cron secret before touching the database", async () => {
    vi.stubEnv("CRON_SECRET", "a-synthetic-cron-secret-value");
    for (const header of [
      undefined,
      "Bearer wrong",
      "a-synthetic-cron-secret-value",
      "Basic abc",
    ]) {
      const response = await call(header);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ ok: false });
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
  });

  it("is closed when no secret is configured, even for an empty bearer", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer anything")).status).toBe(401);
  });
});
