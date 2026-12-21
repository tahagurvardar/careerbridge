import { defineConfig } from "@playwright/test";

import { browserChannel } from "./e2e/support/browser";

// Browser E2E suite. Run through `npm run test:e2e` (scripts/run-e2e.ts), which
// provisions the isolated environment and sets the E2E_* variables below.
// The suite is one ordered journey over shared synthetic state, so it runs
// serially in a single worker.
export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "e2e-report" }],
    ["json", { outputFile: "e2e-report/results.json" }],
  ],
  outputDir: "test-results",
  use: {
    baseURL: process.env.E2E_BASE_URL,
    channel: browserChannel(),
    headless: true,
    ignoreHTTPSErrors: true,
    locale: "en-US",
    timezoneId: "UTC",
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
