import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function workflow(name: string) {
  return readFileSync(
    path.resolve(".github", "workflows", name),
    "utf8",
  ).replace(/\r\n?/g, "\n");
}

function integrationJob(ci: string) {
  const start = ci.indexOf("\n  integration:");
  expect(start).toBeGreaterThan(-1);
  return ci.slice(start);
}

function e2eJob(ci: string) {
  const start = ci.indexOf("\n  e2e:");
  const end = ci.indexOf("\n  integration:");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return ci.slice(start, end);
}

describe("deployment workflow contracts", () => {
  it("runs the authenticated browser suite in an isolated, secret-free job", () => {
    const ci = workflow("ci.yml");
    const e2e = e2eJob(ci);

    expect(e2e).toContain("npm run test:e2e");
    expect(e2e).toContain("npx playwright install --with-deps chromium");
    expect(e2e).toContain("E2E_BROWSER_CHANNEL: bundled");
    // Disposable service container, synthetic loopback database, health check.
    expect(e2e).toContain("image: postgres:16-alpine");
    expect(e2e).toContain(
      "E2E_EXTERNAL_DATABASE_URL: postgresql://careerbridge_test:careerbridge_test@localhost:5432/careerbridge_test?sslmode=disable",
    );
    expect(e2e).toContain(
      '--health-cmd "pg_isready -U careerbridge_test -d careerbridge_test"',
    );
    // The synthetic-database guard runs before the suite migrates anything.
    expect(e2e.indexOf("scripts/synthetic-test-database.ts")).toBeGreaterThan(
      -1,
    );
    expect(e2e.indexOf("scripts/synthetic-test-database.ts")).toBeLessThan(
      e2e.indexOf("npm run test:e2e"),
    );
    // No secrets, remote databases, production hosts or real mail credentials.
    expect(e2e).not.toMatch(/secrets\./);
    expect(e2e).not.toMatch(/neon\.tech|neondb|vercel\.app|resend/i);
    expect(e2e).not.toMatch(/EMAIL_RESEND_API_KEY|VERCEL_TOKEN/);
    expect(e2e).not.toContain("continue-on-error: true");
    expect(e2e).not.toContain("|| true");
    expect(e2e).toContain("timeout-minutes: 30");
    // Artifacts are uploaded even when the suite fails, and never from main's tree.
    expect(e2e).toContain("if: ${{ !cancelled() }}");
    expect(e2e).toContain(
      "E2E_SCREENSHOT_ROOT: ${{ runner.temp }}/e2e-artifacts",
    );
    // Least privilege is inherited from the workflow-level read-only default.
    expect(e2e).not.toMatch(/permissions:/);
    expect(ci).toContain("permissions:\n  contents: read");
  });

  it("keeps CI triggers, permissions, cancellation, and audit gates explicit", () => {
    const ci = workflow("ci.yml");
    expect(ci).toContain("pull_request:");
    expect(ci).toContain("branches:\n      - main");
    expect(ci).toContain("contents: read");
    expect(ci).toContain("cancel-in-progress: true");
    expect(ci).toContain("npm audit --audit-level=high");
    expect(ci).toContain('RUN_DATABASE_INTEGRATION_TESTS: "true"');
    expect(ci).not.toMatch(/^\s+DATABASE_URL:.*TEST_DATABASE_URL/m);
  });

  it("never depends on an external test database or GitHub test database secret", () => {
    const ci = workflow("ci.yml");
    const integration = integrationJob(ci);

    expect(ci).not.toContain("secrets.TEST_DATABASE_URL");
    expect(integration).not.toMatch(/neon\.tech|neondb/i);
    expect(integration).toContain(
      "TEST_DATABASE_URL: postgresql://careerbridge_test:careerbridge_test@localhost:5432/careerbridge_test?sslmode=disable",
    );
    // Every TEST_DATABASE_URL assignment must be the inline synthetic local
    // service-container URL; no secret or remote host is allowed.
    const assignments = ci.match(/^\s*TEST_DATABASE_URL:.*$/gm) ?? [];
    expect(assignments.length).toBe(1);
    // The isolated test database must never be exposed as DATABASE_URL.
    expect(integration).not.toMatch(/^\s+DATABASE_URL:/m);
  });

  it("runs a temporary PostgreSQL service container with a health check", () => {
    const integration = integrationJob(workflow("ci.yml"));

    expect(integration).toContain("services:\n      postgres:");
    expect(integration).toContain("image: postgres:16-alpine");
    expect(integration).toContain("POSTGRES_DB: careerbridge_test");
    expect(integration).toContain("ports:\n          - 5432:5432");
    expect(integration).toContain(
      '--health-cmd "pg_isready -U careerbridge_test -d careerbridge_test"',
    );
    expect(integration).toContain("--health-interval 5s");
    expect(integration).toContain("--health-retries 10");
  });

  it("guards migrations so only the synthetic local test database is migrated", () => {
    const integration = integrationJob(workflow("ci.yml"));
    const guard = integration.indexOf(
      "node --import tsx scripts/synthetic-test-database.ts",
    );
    const migrate = integration.indexOf("npx prisma migrate deploy");

    expect(guard).toBeGreaterThan(-1);
    expect(migrate).toBeGreaterThan(guard);
    expect(integration).toContain("DIRECT_URL: ${{ env.TEST_DATABASE_URL }}");
    expect(integration).not.toMatch(/^\s+run:.*migrate deploy.*--force/m);
  });

  it("prevents the integration suite from silently skipping", () => {
    const ci = workflow("ci.yml");
    const integration = integrationJob(ci);

    expect(integration).toContain('RUN_DATABASE_INTEGRATION_TESTS: "true"');
    expect(integration).toContain(
      "--outputFile=${{ runner.temp }}/integration-results.json",
    );
    expect(integration).toContain(
      'node scripts/assert-integration-results.mjs "${{ runner.temp }}/integration-results.json"',
    );
    expect(integration).not.toContain("continue-on-error: true");
    expect(integration).not.toContain("|| true");
  });

  it("provides synthetic CI-only auth values to the integration job", () => {
    const integration = integrationJob(workflow("ci.yml"));

    expect(integration).toContain("BETTER_AUTH_URL: https://ci.example.test");
    expect(integration).toContain(
      "BETTER_AUTH_SECRET: ci-only-secret-that-is-never-used-000000000000",
    );
    expect(integration).toContain('RUN_DATABASE_INTEGRATION_TESTS: "true"');
  });

  it("builds before migrating and deploys only the prebuilt artifact", () => {
    const deploy = workflow("deploy-production.yml");
    const build = deploy.indexOf("vercel@${VERCEL_CLI_VERSION} build");
    const migrate = deploy.indexOf("npm run prisma:migrate:deploy");
    const prebuilt = deploy.indexOf("deploy --prebuilt --prod");
    const smoke = deploy.indexOf("npm run smoke:production");

    expect(deploy).toContain("workflow_dispatch:");
    expect(deploy).toContain("environment: production");
    expect(deploy).toContain("cancel-in-progress: false");
    expect(build).toBeGreaterThan(-1);
    expect(migrate).toBeGreaterThan(build);
    expect(prebuilt).toBeGreaterThan(migrate);
    expect(smoke).toBeGreaterThan(prebuilt);
  });

  it("maps and validates the Vercel automation bypass secret", () => {
    const deploy = workflow("deploy-production.yml");

    expect(deploy).toContain(
      "VERCEL_AUTOMATION_BYPASS_SECRET: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}",
    );
    expect(deploy).toContain(
      "for name in VERCEL_TOKEN VERCEL_ORG_ID VERCEL_PROJECT_ID VERCEL_AUTOMATION_BYPASS_SECRET DIRECT_URL; do",
    );
  });
});
