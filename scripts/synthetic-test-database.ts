import path from "node:path";
import { fileURLToPath } from "node:url";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const SYNTHETIC_DATABASE_PATTERN = /^[a-z0-9][a-z0-9_]*_test$/;

/**
 * Refuses to let Prisma CLI or integration tests target anything other than a
 * disposable, loopback-only PostgreSQL database whose name ends in `_test`.
 * This keeps migrations away from production or shared remote databases.
 */
export function assertSyntheticTestDatabaseUrl(rawValue: unknown): string {
  if (typeof rawValue !== "string" || rawValue.trim() === "") {
    throw new Error(
      "A synthetic test database URL is required (expected a loopback PostgreSQL URL whose database name ends in _test).",
    );
  }

  let url: URL;
  try {
    url = new URL(rawValue);
  } catch {
    throw new Error("The test database URL is not a valid URL.");
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error(
      "The test database URL must use the postgres or postgresql protocol.",
    );
  }

  const hostname = url.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(hostname)) {
    throw new Error(
      `Refusing to use a non-loopback test database host: "${url.hostname}". Only disposable local or CI service-container PostgreSQL is allowed.`,
    );
  }

  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!SYNTHETIC_DATABASE_PATTERN.test(databaseName)) {
    throw new Error(
      `Refusing to use non-synthetic test database name "${databaseName || "(empty)"}". Database names must end in _test.`,
    );
  }

  return rawValue.trim();
}

const isCliEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  try {
    const value = assertSyntheticTestDatabaseUrl(
      process.env.DIRECT_URL ?? process.env.TEST_DATABASE_URL,
    );
    const url = new URL(value);
    console.log(
      `Synthetic test database verified: ${url.hostname}${url.port ? `:${url.port}` : ""}${url.pathname}`,
    );
  } catch (error) {
    console.error(
      `::error::${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
