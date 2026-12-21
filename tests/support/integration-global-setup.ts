import "dotenv/config";

import { assertSyntheticTestDatabaseUrl } from "../../scripts/synthetic-test-database";

/**
 * Runs once around the integration Vitest project. Integration tests must
 * never silently pass as "skipped" when the synthetic database is missing.
 */
export default function requireSyntheticIntegrationDatabase() {
  if (process.env.RUN_DATABASE_INTEGRATION_TESTS !== "true") {
    throw new Error(
      "Database integration tests require explicit opt-in. Set RUN_DATABASE_INTEGRATION_TESTS=true and TEST_DATABASE_URL, or run `npm run test:integration:local` to use the disposable Docker PostgreSQL container.",
    );
  }

  const url = assertSyntheticTestDatabaseUrl(process.env.TEST_DATABASE_URL);

  if ([process.env.DATABASE_URL, process.env.DIRECT_URL].includes(url)) {
    throw new Error(
      "TEST_DATABASE_URL must not match an application database URL.",
    );
  }
}
