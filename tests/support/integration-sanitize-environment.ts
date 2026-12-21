import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { applySyntheticIntegrationEnvironment } from "../../scripts/integration-environment";
import { assertSyntheticTestDatabaseUrl } from "../../scripts/synthetic-test-database";

// Setup files run before each integration test module, including before its
// `import "dotenv/config"`. Pointing dotenv at an empty fixture and stripping
// denied variables prevents a developer `.env` or shell from leaking real
// application, auth, email, storage, or deployment configuration into tests.
if (process.env.RUN_DATABASE_INTEGRATION_TESTS !== "true") {
  throw new Error(
    "Integration tests require RUN_DATABASE_INTEGRATION_TESTS=true.",
  );
}

const testDatabaseUrl = assertSyntheticTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
);

applySyntheticIntegrationEnvironment(process.env, {
  testDatabaseUrl,
  dotenvConfigPath: fileURLToPath(
    new URL("./empty-dotenv.fixture", import.meta.url),
  ),
  localStorageRoot: path.join(
    os.tmpdir(),
    `careerbridge-integration-storage-${process.pid}`,
  ),
});
