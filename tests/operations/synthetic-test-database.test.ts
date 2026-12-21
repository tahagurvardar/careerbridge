import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { assertSyntheticTestDatabaseUrl } from "../../scripts/synthetic-test-database";
import requireSyntheticIntegrationDatabase from "../support/integration-global-setup";

const ENV_KEYS = [
  "RUN_DATABASE_INTEGRATION_TESTS",
  "TEST_DATABASE_URL",
  "DATABASE_URL",
  "DIRECT_URL",
] as const;

const initialEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
) as Record<(typeof ENV_KEYS)[number], string | undefined>;

function setEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string>>) {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(values)) {
    process.env[key] = value;
  }
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = initialEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

describe("synthetic test database guard", () => {
  it("accepts loopback PostgreSQL URLs with a _test database name", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      const url = `postgresql://careerbridge_test:careerbridge_test@${host}:5432/careerbridge_test?sslmode=disable`;
      expect(assertSyntheticTestDatabaseUrl(url)).toBe(url);
    }
  });

  it("rejects missing, malformed, and non-PostgreSQL URLs", () => {
    expect(() => assertSyntheticTestDatabaseUrl(undefined)).toThrow();
    expect(() => assertSyntheticTestDatabaseUrl("")).toThrow();
    expect(() => assertSyntheticTestDatabaseUrl("not a url")).toThrow();
    expect(() =>
      assertSyntheticTestDatabaseUrl(
        "mysql://careerbridge_test:careerbridge_test@localhost:3306/careerbridge_test",
      ),
    ).toThrow(/postgres/);
  });

  it("rejects remote database hosts", () => {
    expect(() =>
      assertSyntheticTestDatabaseUrl(
        "postgresql://user:pass@ep-example.eu-central-1.aws.neon.tech/careerbridge_test?sslmode=require",
      ),
    ).toThrow(/non-loopback/);
    expect(() =>
      assertSyntheticTestDatabaseUrl(
        "postgresql://user:pass@db.internal.example/careerbridge_test",
      ),
    ).toThrow(/non-loopback/);
  });

  it("rejects database names that are not synthetic _test databases", () => {
    expect(() =>
      assertSyntheticTestDatabaseUrl(
        "postgresql://user:pass@localhost:5432/careerbridge",
      ),
    ).toThrow(/_test/);
    expect(() =>
      assertSyntheticTestDatabaseUrl(
        "postgresql://user:pass@localhost:5432/production",
      ),
    ).toThrow(/_test/);
    expect(() =>
      assertSyntheticTestDatabaseUrl("postgresql://user:pass@localhost:5432/"),
    ).toThrow(/_test/);
  });
});

describe("integration suite opt-in global setup", () => {
  it("fails loudly when integration tests are not explicitly enabled", () => {
    setEnv({});
    expect(() => requireSyntheticIntegrationDatabase()).toThrow(
      /RUN_DATABASE_INTEGRATION_TESTS=true/,
    );
  });

  it("fails loudly when the test database URL is missing or unsafe", () => {
    setEnv({ RUN_DATABASE_INTEGRATION_TESTS: "true" });
    expect(() => requireSyntheticIntegrationDatabase()).toThrow();
    setEnv({
      RUN_DATABASE_INTEGRATION_TESTS: "true",
      TEST_DATABASE_URL:
        "postgresql://user:pass@ep-example.eu-central-1.aws.neon.tech/careerbridge_test",
    });
    expect(() => requireSyntheticIntegrationDatabase()).toThrow(/non-loopback/);
  });

  it("refuses to reuse an application database URL", () => {
    const url =
      "postgresql://careerbridge_test:careerbridge_test@localhost:5432/careerbridge_test";
    setEnv({
      RUN_DATABASE_INTEGRATION_TESTS: "true",
      TEST_DATABASE_URL: url,
      DIRECT_URL: url,
    });
    expect(() => requireSyntheticIntegrationDatabase()).toThrow(
      /must not match an application database URL/,
    );
  });

  it("accepts an explicit loopback synthetic test database", () => {
    setEnv({
      RUN_DATABASE_INTEGRATION_TESTS: "true",
      TEST_DATABASE_URL:
        "postgresql://careerbridge_test:careerbridge_test@127.0.0.1:55432/careerbridge_test?sslmode=disable",
    });
    expect(() => requireSyntheticIntegrationDatabase()).not.toThrow();
  });
});

describe("reproducible local integration database", () => {
  it("wires the mandatory global setup into the integration Vitest config", () => {
    const config = readFileSync(
      path.resolve("vitest.integration.config.mts"),
      "utf8",
    );
    expect(config).toContain(
      'globalSetup: ["./tests/support/integration-global-setup.ts"]',
    );
  });

  it("defines a loopback-only disposable PostgreSQL container with a health check", () => {
    const compose = readFileSync(path.resolve("compose.yaml"), "utf8");
    expect(compose).toContain("image: postgres:16-alpine");
    expect(compose).toContain("POSTGRES_DB: careerbridge_test");
    expect(compose).toContain(
      "127.0.0.1:${CAREERBRIDGE_TEST_DB_PORT:-55432}:5432",
    );
    expect(compose).toContain("pg_isready -U careerbridge_test");
    expect(compose).toContain("/var/lib/postgresql/data");
  });
});
