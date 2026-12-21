import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  validateIntegrationReport,
  validateIntegrationReportFile,
} from "../../scripts/assert-integration-results.mjs";
import {
  applySyntheticIntegrationEnvironment,
  buildIsolatedTestEnvironment,
  buildSyntheticIntegrationEnvironment,
  isDeniedApplicationEnvKey,
  isSafeSystemEnvKey,
  SYNTHETIC_APP_BASE_URL,
  SYNTHETIC_AUTH_SECRET,
} from "../../scripts/integration-environment";
import {
  assertLoopbackPortAvailable,
  createComposeProjectName,
  parseConfiguredPort,
  resolveLoopbackPort,
  runLocalIntegrationTests,
  type LocalIntegrationRunnerOptions,
  type SpawnCommand,
} from "../../scripts/run-local-integration-tests";

const tempDirectories: string[] = [];

function makeTempDirectory(): string {
  const directory = mkdtempSync(
    path.join(os.tmpdir(), "careerbridge-tooling-test-"),
  );
  tempDirectories.push(directory);
  return directory;
}

afterEach(() => {
  while (tempDirectories.length > 0) {
    rmSync(tempDirectories.pop()!, { recursive: true, force: true });
  }
});

const SYNTHETIC_TEST_DATABASE_URL =
  "postgresql://careerbridge_test:careerbridge_test@127.0.0.1:55432/careerbridge_test?sslmode=disable";

const SOURCE_ENV: Record<string, string | undefined> = {
  PATH: "/usr/bin",
  HOME: "/home/tester",
  npm_execpath: "/path/to/npm-cli.js",
  DATABASE_URL: "postgresql://prod:secret@prod.example/db",
  DIRECT_URL: "postgresql://prod-direct:secret@prod.example/db",
  APP_BASE_URL: "https://prod.example",
  BETTER_AUTH_URL: "https://prod.example",
  BETTER_AUTH_SECRET: "production-auth-secret",
  EMAIL_DELIVERY_DRIVER: "resend",
  EMAIL_RESEND_API_KEY: "re_prod",
  EMAIL_FROM_ADDRESS: "prod@example.com",
  DOCUMENT_STORAGE_DRIVER: "s3",
  DOCUMENT_STORAGE_S3_SECRET_ACCESS_KEY: "s3-secret",
  ADMIN_BOOTSTRAP_PASSWORD: "admin-password",
  VERCEL_TOKEN: "vercel-token",
  STRIPE_SECRET_KEY: "stripe-secret",
  UNRELATED_VAR: "not-app-config",
};

describe("synthetic integration environment isolation", () => {
  it("keeps only safe system variables and drops production configuration", () => {
    const isolated = buildIsolatedTestEnvironment({
      ...SOURCE_ENV,
      CAREERBRIDGE_TEST_DB_PORT: "55432",
      npm_config__authToken: "npm-token",
    });

    expect(isolated.PATH).toBe("/usr/bin");
    expect(isolated.HOME).toBe("/home/tester");
    expect(isolated.npm_execpath).toBe("/path/to/npm-cli.js");
    for (const key of [
      "DATABASE_URL",
      "DIRECT_URL",
      "APP_BASE_URL",
      "BETTER_AUTH_URL",
      "BETTER_AUTH_SECRET",
      "EMAIL_DELIVERY_DRIVER",
      "EMAIL_RESEND_API_KEY",
      "EMAIL_FROM_ADDRESS",
      "DOCUMENT_STORAGE_DRIVER",
      "DOCUMENT_STORAGE_S3_SECRET_ACCESS_KEY",
      "ADMIN_BOOTSTRAP_PASSWORD",
      "VERCEL_TOKEN",
      "STRIPE_SECRET_KEY",
      "UNRELATED_VAR",
      "CAREERBRIDGE_TEST_DB_PORT",
      "npm_config__authToken",
    ]) {
      expect(isolated).not.toHaveProperty(key);
    }
  });

  it("classifies safe system keys and denied application keys explicitly", () => {
    expect(isSafeSystemEnvKey("Path")).toBe(true);
    expect(isSafeSystemEnvKey("HOME")).toBe(true);
    expect(isSafeSystemEnvKey("DATABASE_URL")).toBe(false);
    expect(isDeniedApplicationEnvKey("DATABASE_URL")).toBe(true);
    expect(isDeniedApplicationEnvKey("DIRECT_URL")).toBe(true);
    expect(isDeniedApplicationEnvKey("BETTER_AUTH_SECRET")).toBe(true);
    expect(isDeniedApplicationEnvKey("EMAIL_RESEND_API_KEY")).toBe(true);
    expect(isDeniedApplicationEnvKey("VERCEL_TOKEN")).toBe(true);
  });

  it("builds only synthetic application values for the Vitest child", () => {
    const synthetic = buildSyntheticIntegrationEnvironment(SOURCE_ENV, {
      testDatabaseUrl: SYNTHETIC_TEST_DATABASE_URL,
      dotenvConfigPath: "/tmp/empty-dotenv.fixture",
      localStorageRoot: "/tmp/storage",
    });

    expect(synthetic).toMatchObject({
      PATH: "/usr/bin",
      NODE_ENV: "test",
      RUN_DATABASE_INTEGRATION_TESTS: "true",
      TEST_DATABASE_URL: SYNTHETIC_TEST_DATABASE_URL,
      APP_BASE_URL: SYNTHETIC_APP_BASE_URL,
      BETTER_AUTH_URL: SYNTHETIC_APP_BASE_URL,
      BETTER_AUTH_SECRET: SYNTHETIC_AUTH_SECRET,
      EMAIL_DELIVERY_DRIVER: "log",
      EMAIL_FROM_ADDRESS: "no-reply@ci.example.test",
      EMAIL_APP_BASE_URL: SYNTHETIC_APP_BASE_URL,
      DOCUMENT_STORAGE_DRIVER: "local",
      DOCUMENT_STORAGE_LOCAL_ROOT: "/tmp/storage",
      ADMIN_BOOTSTRAP_ENABLED: "false",
      DOTENV_CONFIG_PATH: "/tmp/empty-dotenv.fixture",
    });
    for (const key of [
      "DATABASE_URL",
      "DIRECT_URL",
      "EMAIL_RESEND_API_KEY",
      "DOCUMENT_STORAGE_S3_SECRET_ACCESS_KEY",
      "ADMIN_BOOTSTRAP_PASSWORD",
      "VERCEL_TOKEN",
      "STRIPE_SECRET_KEY",
      "UNRELATED_VAR",
    ]) {
      expect(synthetic).not.toHaveProperty(key);
    }
  });

  it("sanitizes an in-process test environment without losing system variables", () => {
    const target: Record<string, string | undefined> = {
      ...SOURCE_ENV,
      NODE_ENV: "production",
    };

    applySyntheticIntegrationEnvironment(target, {
      testDatabaseUrl: SYNTHETIC_TEST_DATABASE_URL,
      dotenvConfigPath: "/tmp/empty-dotenv.fixture",
      localStorageRoot: "/tmp/storage",
    });

    expect(target.PATH).toBe("/usr/bin");
    expect(target.NODE_ENV).toBe("test");
    expect(target.RUN_DATABASE_INTEGRATION_TESTS).toBe("true");
    expect(target.TEST_DATABASE_URL).toBe(SYNTHETIC_TEST_DATABASE_URL);
    expect(target.BETTER_AUTH_SECRET).toBe(SYNTHETIC_AUTH_SECRET);
    expect(target.EMAIL_DELIVERY_DRIVER).toBe("log");
    expect(target.DOCUMENT_STORAGE_DRIVER).toBe("local");
    expect(target.DOTENV_CONFIG_PATH).toBe("/tmp/empty-dotenv.fixture");
    for (const key of [
      "DATABASE_URL",
      "DIRECT_URL",
      "EMAIL_RESEND_API_KEY",
      "DOCUMENT_STORAGE_S3_SECRET_ACCESS_KEY",
      "ADMIN_BOOTSTRAP_PASSWORD",
      "VERCEL_TOKEN",
      "STRIPE_SECRET_KEY",
    ]) {
      expect(target).not.toHaveProperty(key);
    }
  });

  it("wires environment sanitization into the integration Vitest config", () => {
    const config = readFileSync(
      path.resolve("vitest.integration.config.mts"),
      "utf8",
    );
    expect(config).toContain(
      'setupFiles: ["./tests/support/integration-sanitize-environment.ts"]',
    );
    expect(config).toContain(
      'globalSetup: ["./tests/support/integration-global-setup.ts"]',
    );
  });
});

describe("local integration runner safety", () => {
  it("creates unique, Docker-Compose-safe project names per run", () => {
    const first = createComposeProjectName(123, 1000, "deadbeef");
    const second = createComposeProjectName(123, 1000, "cafebabe");
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[a-z0-9][a-z0-9_-]*$/);
    const generated = new Set(
      Array.from({ length: 5 }, () => createComposeProjectName()),
    );
    expect(generated.size).toBe(5);
  });

  it("validates configured port values", () => {
    expect(parseConfiguredPort(undefined)).toBeUndefined();
    expect(parseConfiguredPort("  ")).toBeUndefined();
    expect(parseConfiguredPort(" 55432 ")).toBe(55432);
    for (const value of ["0", "65536", "-1", "abc", "55432.5"]) {
      expect(() => parseConfiguredPort(value)).toThrow(
        /CAREERBRIDGE_TEST_DB_PORT/,
      );
    }
  });

  it("detects an occupied loopback port without touching the existing listener", async () => {
    const server = net.createServer();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port: 0 }, () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      await expect(assertLoopbackPortAvailable(port)).rejects.toThrow(
        /already in use/,
      );
      await expect(resolveLoopbackPort(String(port))).rejects.toThrow(
        /already in use/,
      );
      expect(server.listening).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("auto-selects a loopback port when none is configured", async () => {
    await expect(
      resolveLoopbackPort(undefined, { findPort: async () => 43210 }),
    ).resolves.toBe(43210);
    const port = await resolveLoopbackPort(undefined);
    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThan(0);
    expect(port).toBeLessThan(65536);
  });

  it("never calls process.exit so cleanup always runs", () => {
    const source = readFileSync(
      path.resolve("scripts/run-local-integration-tests.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/\bprocess\.exit\s*\(/);
  });

  function fakeSpawn(failWhen?: (command: string, args: string[]) => boolean) {
    const calls: Array<{
      command: string;
      args: string[];
      env: Record<string, string | undefined>;
      shell?: boolean;
    }> = [];
    const spawn: SpawnCommand = (command, args, options) => {
      calls.push({
        command,
        args,
        env: options.env,
        shell: options.shell,
      });
      if (failWhen?.(command, args)) {
        return { status: 7 };
      }
      return { status: 0 };
    };
    return { calls, spawn };
  }

  async function runWithFakeSpawn(
    failWhen?: (command: string, args: string[]) => boolean,
    overrides: Partial<LocalIntegrationRunnerOptions> = {},
  ) {
    const fake = fakeSpawn(failWhen);
    const logs: string[] = [];
    const errors: string[] = [];
    const exitCode = await runLocalIntegrationTests({
      env: SOURCE_ENV,
      argv: [],
      cwd: process.cwd(),
      spawn: fake.spawn,
      log: (message) => logs.push(message),
      errorLog: (message) => errors.push(message),
      findPort: async () => 55432,
      createProjectName: () => "careerbridge-it-test-123",
      ...overrides,
    });
    return { exitCode, calls: fake.calls, logs, errors };
  }

  it("runs the suite with synthetic configuration and tears down its own project", async () => {
    const { exitCode, calls } = await runWithFakeSpawn();
    expect(exitCode).toBe(0);
    expect(calls).toHaveLength(6);

    const [up, generate, migrate, vitest, assertResults, down] = calls;
    expect(up.command).toBe("docker");
    expect(up.args).toEqual(
      expect.arrayContaining([
        "compose",
        "--project-name",
        "careerbridge-it-test-123",
        "--env-file",
        path.resolve("tests", "support", "empty-dotenv.fixture"),
        "up",
        "--detach",
        "--wait",
        "postgres",
      ]),
    );
    expect(generate.command).toBe(process.execPath);
    expect(generate.args).toEqual([
      "/path/to/npm-cli.js",
      "run",
      "prisma:generate",
    ]);
    expect(migrate.args).toEqual([
      "/path/to/npm-cli.js",
      "run",
      "prisma:migrate:deploy",
    ]);
    expect(vitest.command).toBe(process.execPath);
    expect(vitest.args).toEqual(
      expect.arrayContaining([
        "run",
        "--config",
        "vitest.integration.config.mts",
        "--reporter=verbose",
        "--reporter=json",
      ]),
    );
    expect(assertResults.command).toBe(process.execPath);
    expect(assertResults.args).toEqual(
      expect.arrayContaining([
        path.resolve("scripts", "assert-integration-results.mjs"),
      ]),
    );
    expect(down.command).toBe("docker");
    expect(down.args).toEqual(
      expect.arrayContaining([
        "compose",
        "--project-name",
        "careerbridge-it-test-123",
        "down",
        "--volumes",
        "--remove-orphans",
      ]),
    );

    for (const call of calls) {
      expect(call.env).not.toHaveProperty("DATABASE_URL");
      expect(call.env).not.toHaveProperty("VERCEL_TOKEN");
      expect(call.env).not.toHaveProperty("STRIPE_SECRET_KEY");
      expect(call.env).not.toHaveProperty("UNRELATED_VAR");
    }
    for (const call of [up, generate, migrate, assertResults, down]) {
      expect(call.env).not.toHaveProperty("BETTER_AUTH_SECRET");
      expect(call.env).not.toHaveProperty("BETTER_AUTH_URL");
      expect(call.env).not.toHaveProperty("EMAIL_RESEND_API_KEY");
      expect(call.env).not.toHaveProperty("EMAIL_DELIVERY_DRIVER");
      expect(call.env).not.toHaveProperty("APP_BASE_URL");
    }
    expect(generate.env).toMatchObject({
      NODE_ENV: "test",
      DOTENV_CONFIG_PATH: path.resolve(
        "tests",
        "support",
        "empty-dotenv.fixture",
      ),
    });
    expect(generate.env).not.toHaveProperty("DIRECT_URL");
    expect(migrate.env.DIRECT_URL).toBe(SYNTHETIC_TEST_DATABASE_URL);
    expect(migrate.env).not.toHaveProperty("DATABASE_URL");

    expect(vitest.env).toMatchObject({
      NODE_ENV: "test",
      RUN_DATABASE_INTEGRATION_TESTS: "true",
      TEST_DATABASE_URL: SYNTHETIC_TEST_DATABASE_URL,
      APP_BASE_URL: SYNTHETIC_APP_BASE_URL,
      BETTER_AUTH_URL: SYNTHETIC_APP_BASE_URL,
      BETTER_AUTH_SECRET: SYNTHETIC_AUTH_SECRET,
      EMAIL_DELIVERY_DRIVER: "log",
      DOCUMENT_STORAGE_DRIVER: "local",
      DOTENV_CONFIG_PATH: path.resolve(
        "tests",
        "support",
        "empty-dotenv.fixture",
      ),
    });
    expect(vitest.env).not.toHaveProperty("DIRECT_URL");
    expect(vitest.env).not.toHaveProperty("DATABASE_URL");
    expect(vitest.env).not.toHaveProperty("EMAIL_RESEND_API_KEY");
    expect(vitest.env.BETTER_AUTH_SECRET).not.toBe("production-auth-secret");
    expect(vitest.env.DOCUMENT_STORAGE_LOCAL_ROOT).toContain(
      "careerbridge-integration-",
    );
  });

  it.each([
    [
      "migration",
      (_command: string, args: string[]) =>
        args.includes("prisma:migrate:deploy"),
    ],
    [
      "integration tests",
      (_command: string, args: string[]) =>
        args.some((arg) => arg.endsWith("vitest.mjs")),
    ],
    [
      "result assertion",
      (_command: string, args: string[]) =>
        args.some((arg) => arg.endsWith("assert-integration-results.mjs")),
    ],
  ])(
    "removes its own Docker project when %s fails",
    async (_stage, failWhen) => {
      const { exitCode, calls, errors } = await runWithFakeSpawn(failWhen);
      expect(exitCode).toBe(7);
      expect(errors.join("\n")).toContain("exit code 7");

      const up = calls.find(
        (call) => call.command === "docker" && call.args.includes("up"),
      );
      const down = calls.find(
        (call) => call.command === "docker" && call.args.includes("down"),
      );
      expect(up).toBeDefined();
      expect(down).toBeDefined();
      expect(down!.args).toEqual(
        expect.arrayContaining([
          "compose",
          "--project-name",
          "careerbridge-it-test-123",
          "down",
          "--volumes",
          "--remove-orphans",
        ]),
      );
      expect(
        calls.filter(
          (call) => call.command === "docker" && call.args.includes("down"),
        ),
      ).toHaveLength(1);
    },
  );

  it("removes its project on failure even when --keep was requested", async () => {
    const { exitCode, calls, logs } = await runWithFakeSpawn(
      (_command, args) => args.includes("prisma:migrate:deploy"),
      { argv: ["--keep"] },
    );
    expect(exitCode).toBe(7);
    expect(
      calls.some(
        (call) => call.command === "docker" && call.args.includes("down"),
      ),
    ).toBe(true);
    expect(logs.join("\n")).toContain("despite --keep");
  });

  it("keeps the project only on a successful --keep run", async () => {
    const { exitCode, calls, logs } = await runWithFakeSpawn(undefined, {
      argv: ["--keep"],
    });
    expect(exitCode).toBe(0);
    expect(
      calls.some(
        (call) => call.command === "docker" && call.args.includes("down"),
      ),
    ).toBe(false);
    expect(logs.join("\n")).toContain("Keeping the disposable PostgreSQL");
  });

  it("cleans up its own project when docker compose up fails", async () => {
    const { exitCode, calls } = await runWithFakeSpawn(
      (command, args) => command === "docker" && args.includes("up"),
    );
    expect(exitCode).toBe(7);
    const down = calls.find(
      (call) => call.command === "docker" && call.args.includes("down"),
    );
    expect(down).toBeDefined();
    expect(down!.args).toContain("careerbridge-it-test-123");
  });

  it("fails before touching Docker when the configured port is occupied", async () => {
    const fake = fakeSpawn();
    const errors: string[] = [];
    const exitCode = await runLocalIntegrationTests({
      env: { ...SOURCE_ENV, CAREERBRIDGE_TEST_DB_PORT: "55432" },
      argv: [],
      cwd: process.cwd(),
      spawn: fake.spawn,
      log: () => {},
      errorLog: (message) => errors.push(message),
      assertPortAvailable: async () => {
        throw new Error(
          "Port 55432 on 127.0.0.1 is already in use. Other containers and databases were not modified.",
        );
      },
      createProjectName: () => "careerbridge-it-test-123",
    });

    expect(exitCode).toBe(1);
    expect(fake.calls).toHaveLength(0);
    expect(errors.join("\n")).toContain("already in use");
  });
});

describe("integration result report validation", () => {
  const expectedFile = path.resolve("tests/example.integration.test.ts");

  function validReport(overrides: Record<string, unknown> = {}) {
    return {
      numTotalTestSuites: 1,
      numPassedTestSuites: 1,
      numFailedTestSuites: 0,
      numPendingTestSuites: 0,
      numTotalTests: 1,
      numPassedTests: 1,
      numFailedTests: 0,
      numPendingTests: 0,
      numTodoTests: 0,
      success: true,
      testResults: [
        {
          name: expectedFile,
          status: "passed",
          message: "",
          assertionResults: [
            {
              fullName: "example suite passes",
              title: "passes",
              status: "passed",
            },
          ],
        },
      ],
      ...overrides,
    };
  }

  function validate(report: unknown) {
    return validateIntegrationReport(report, {
      cwd: process.cwd(),
      expectedFiles: [expectedFile],
    });
  }

  it("accepts a complete, consistent report", () => {
    expect(validate(validReport())).toEqual([]);
  });

  it("rejects missing, non-object, and malformed reports", () => {
    for (const value of [null, [], "report", 42]) {
      expect(validate(value).join("\n")).toContain("JSON object");
    }
    expect(validate(validReport({ testResults: "nope" })).join("\n")).toContain(
      'field "testResults" must be an array',
    );
    expect(validate(validReport({ testResults: [] })).join("\n")).toContain(
      "did not execute",
    );
    expect(validate(validReport({ testResults: [null] })).join("\n")).toContain(
      "must be an object",
    );
    expect(
      validate(
        validReport({
          testResults: [
            {
              ...validReport().testResults[0],
              assertionResults: "nope",
            },
          ],
        }),
      ).join("\n"),
    ).toContain("assertionResults must be an array");
    expect(
      validate(
        validReport({
          testResults: [
            {
              ...validReport().testResults[0],
              assertionResults: [null],
            },
          ],
        }),
      ).join("\n"),
    ).toContain("must be an object");
    expect(
      validate(
        validReport({
          testResults: [
            {
              ...validReport().testResults[0],
              assertionResults: [{ status: "passed" }],
            },
          ],
        }),
      ).join("\n"),
    ).toContain("missing a non-empty fullName");
    expect(
      validate(
        validReport({
          testResults: [
            {
              ...validReport().testResults[0],
              assertionResults: [{ fullName: "x", status: "mystery" }],
            },
          ],
        }),
      ).join("\n"),
    ).toContain("unknown status");
  });

  it("rejects missing, negative, fractional, or inconsistent counts", () => {
    const withoutPassedCount = { ...validReport() } as Record<string, unknown>;
    delete withoutPassedCount.numPassedTests;
    expect(validate(withoutPassedCount).join("\n")).toContain(
      'field "numPassedTests" must be a non-negative integer',
    );
    expect(validate(validReport({ numPassedTests: -1 })).join("\n")).toContain(
      "non-negative integer",
    );
    expect(validate(validReport({ numTotalTests: 1.5 })).join("\n")).toContain(
      "non-negative integer",
    );
    expect(
      validate(validReport({ numPassedTestSuites: 0 })).join("\n"),
    ).toContain("Inconsistent suite counts");
    expect(
      validate(
        validReport({
          numTotalTests: 2,
          numPassedTests: 2,
        }),
      ).join("\n"),
    ).toContain("does not match the 1 passed assertion");
    expect(
      validate(validReport({ numTotalTests: 0, numPassedTests: 0 })).join("\n"),
    ).toContain("zero tests");
    expect(validate(validReport({ success: false })).join("\n")).toContain(
      "did not mark the run as successful",
    );
  });

  it("rejects missing, duplicate, and unexpected files", () => {
    expect(validate(validReport({ testResults: [] })).join("\n")).toContain(
      "Integration test file did not execute",
    );

    const duplicate = validReport().testResults[0];
    expect(
      validate(
        validReport({
          testResults: [duplicate, duplicate],
        }),
      ).join("\n"),
    ).toContain("reported more than once");

    expect(
      validate(
        validReport({
          testResults: [
            {
              ...duplicate,
              name: path.resolve("tests/unexpected.integration.test.ts"),
            },
          ],
        }),
      ).join("\n"),
    ).toContain("Unexpected file was included");
  });

  it("rejects skipped, pending, todo, failed, and non-passing file results", () => {
    const base = validReport().testResults[0];
    const cases = [
      {
        status: "skipped",
        counts: {
          numPassedTests: 0,
          numPendingTests: 1,
        },
        expected: "(skipped)",
      },
      {
        status: "pending",
        counts: {
          numPassedTests: 0,
          numPendingTests: 1,
        },
        expected: "(pending)",
      },
      {
        status: "todo",
        counts: {
          numPassedTests: 0,
          numTodoTests: 1,
        },
        expected: "(todo)",
      },
      {
        status: "failed",
        counts: {
          numPassedTests: 0,
          numFailedTests: 1,
        },
        expected: "(failed)",
      },
    ] as const;

    for (const testCase of cases) {
      const report = validReport({
        ...testCase.counts,
        testResults: [
          {
            ...base,
            assertionResults: [
              {
                ...base.assertionResults[0],
                status: testCase.status,
              },
            ],
          },
        ],
      });
      expect(validate(report).join("\n")).toContain(testCase.expected);
    }

    expect(
      validate(
        validReport({
          testResults: [
            {
              ...base,
              status: "failed",
            },
          ],
        }),
      ).join("\n"),
    ).toContain("did not pass");
  });

  it("reports unreadable or malformed report files", () => {
    const directory = makeTempDirectory();
    const missing = path.join(directory, "missing.json");
    expect(
      validateIntegrationReportFile(missing, {
        cwd: process.cwd(),
        expectedFiles: [expectedFile],
      }).errors.join("\n"),
    ).toContain("Unable to read integration report");

    const malformed = path.join(directory, "malformed.json");
    writeFileSync(malformed, "{not-json", "utf8");
    expect(
      validateIntegrationReportFile(malformed, {
        cwd: process.cwd(),
        expectedFiles: [expectedFile],
      }).errors.join("\n"),
    ).toContain("is not valid JSON");
  });

  it("exits non-zero with an actionable error for malformed report files", () => {
    const directory = makeTempDirectory();
    const malformed = path.join(directory, "malformed.json");
    writeFileSync(malformed, "{not-json", "utf8");

    const result = spawnSync(
      process.execPath,
      [path.resolve("scripts", "assert-integration-results.mjs"), malformed],
      { cwd: process.cwd(), encoding: "utf8" },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("::error::");
    expect(result.stderr).toContain("is not valid JSON");
  });

  it("exits non-zero when no report path is provided", () => {
    const result = spawnSync(
      process.execPath,
      [path.resolve("scripts", "assert-integration-results.mjs")],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Usage:");
  });
});
