import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildIsolatedTestEnvironment,
  buildSyntheticIntegrationEnvironment,
} from "./integration-environment";
import { assertSyntheticTestDatabaseUrl } from "./synthetic-test-database";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface CommandResult {
  status: number | null;
  error?: Error;
  signal?: NodeJS.Signals | null;
}

export type SpawnCommand = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    stdio: "inherit";
    env: Record<string, string | undefined>;
    shell?: boolean;
  },
) => CommandResult;

export interface LocalIntegrationRunnerOptions {
  env?: Record<string, string | undefined>;
  argv?: string[];
  cwd?: string;
  keepDatabase?: boolean;
  spawn?: SpawnCommand;
  log?: (message: string) => void;
  errorLog?: (message: string) => void;
  findPort?: () => Promise<number>;
  assertPortAvailable?: (port: number) => Promise<void>;
  createProjectName?: () => string;
}

export class CommandFailureError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode: number) {
    super(message);
    this.name = "CommandFailureError";
    this.exitCode = exitCode;
  }
}

const defaultSpawn: SpawnCommand = (command, args, options) => {
  const result = spawnSync(command, args, {
    ...options,
    env: options.env as NodeJS.ProcessEnv,
  });
  return {
    status: result.status,
    error: result.error,
    signal: result.signal,
  };
};

export function createComposeProjectName(
  pid = process.pid,
  now = Date.now(),
  random = randomBytes(4).toString("hex"),
): string {
  return `careerbridge-it-${pid}-${now.toString(36)}-${random}`.toLowerCase();
}

export function parseConfiguredPort(
  rawValue: string | undefined,
): number | undefined {
  const value = rawValue?.trim();
  if (!value) {
    return undefined;
  }
  if (!/^\d+$/.test(value)) {
    throw new Error(
      `CAREERBRIDGE_TEST_DB_PORT must be an integer between 1 and 65535, received "${rawValue}".`,
    );
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      `CAREERBRIDGE_TEST_DB_PORT must be an integer between 1 and 65535, received "${rawValue}".`,
    );
  }
  return port;
}

export async function assertLoopbackPortAvailable(port: number): Promise<void> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid loopback port: ${port}.`);
  }
  await new Promise<void>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => {
      reject(
        new Error(
          `Port ${port} on 127.0.0.1 is already in use. Unset CAREERBRIDGE_TEST_DB_PORT to auto-select a free port, or choose another port. Other containers and databases were not modified.`,
        ),
      );
    });
    server.listen({ host: "127.0.0.1", port }, () => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  });
}

export async function findAvailableLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not determine an available loopback port."));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

export async function resolveLoopbackPort(
  configuredPort: string | undefined,
  dependencies: {
    findPort?: () => Promise<number>;
    assertPortAvailable?: (port: number) => Promise<void>;
  } = {},
): Promise<number> {
  const port = parseConfiguredPort(configuredPort);
  if (port !== undefined) {
    await (dependencies.assertPortAvailable ?? assertLoopbackPortAvailable)(
      port,
    );
    return port;
  }
  return (dependencies.findPort ?? findAvailableLoopbackPort)();
}

function runCommand(
  spawn: SpawnCommand,
  log: (message: string) => void,
  command: string,
  args: string[],
  options: {
    cwd: string;
    env: Record<string, string | undefined>;
    shell?: boolean;
  },
): void {
  log(`> ${command} ${args.join(" ")}`);
  const result = spawn(command, args, {
    cwd: options.cwd,
    stdio: "inherit",
    env: options.env,
    ...(options.shell === undefined ? {} : { shell: options.shell }),
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const exitCode = result.status ?? 1;
    throw new CommandFailureError(
      `Command failed with exit code ${exitCode}: ${command} ${args.join(" ")}`,
      exitCode,
    );
  }
}

function runNpmScript(
  spawn: SpawnCommand,
  log: (message: string) => void,
  cwd: string,
  env: Record<string, string | undefined>,
  script: string,
): void {
  const npmCli = env.npm_execpath;
  if (npmCli) {
    runCommand(spawn, log, process.execPath, [npmCli, "run", script], {
      cwd,
      env,
    });
    return;
  }
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  runCommand(spawn, log, npm, ["run", script], {
    cwd,
    env,
    shell: process.platform === "win32",
  });
}

export async function runLocalIntegrationTests(
  options: LocalIntegrationRunnerOptions = {},
): Promise<number> {
  const sourceEnv = options.env ?? process.env;
  const argv = options.argv ?? process.argv.slice(2);
  const keepDatabase = options.keepDatabase ?? argv.includes("--keep");
  const cwd = options.cwd ?? root;
  const spawn = options.spawn ?? defaultSpawn;
  const log = options.log ?? ((message: string) => console.log(message));
  const errorLog =
    options.errorLog ?? ((message: string) => console.error(message));
  const projectName = (options.createProjectName ?? createComposeProjectName)();
  const composePath = path.join(cwd, "compose.yaml");
  const emptyDotenvFixture = path.join(
    cwd,
    "tests",
    "support",
    "empty-dotenv.fixture",
  );
  const compose = [
    "compose",
    "--project-name",
    projectName,
    "--env-file",
    emptyDotenvFixture,
    "-f",
    composePath,
  ];
  const baseEnv = buildIsolatedTestEnvironment(sourceEnv);

  let port: number | undefined;
  let composeEnv: Record<string, string | undefined> = baseEnv;
  let reportDirectory: string | undefined;
  let composeTouched = false;
  let failure: unknown;
  let exitCode = 0;

  try {
    port = await resolveLoopbackPort(sourceEnv.CAREERBRIDGE_TEST_DB_PORT, {
      findPort: options.findPort,
      assertPortAvailable: options.assertPortAvailable,
    });
    const testDatabaseUrl = `postgresql://careerbridge_test:careerbridge_test@127.0.0.1:${port}/careerbridge_test?sslmode=disable`;
    assertSyntheticTestDatabaseUrl(testDatabaseUrl);

    composeEnv = {
      ...baseEnv,
      CAREERBRIDGE_TEST_DB_PORT: String(port),
    };

    log(
      `Starting disposable PostgreSQL test container on 127.0.0.1:${port} (compose project: ${projectName}; synthetic database: careerbridge_test).`,
    );
    // The project name is unique per run, so a failed or interrupted run can
    // only ever remove containers, networks, and volumes created by this run.
    composeTouched = true;
    runCommand(
      spawn,
      log,
      "docker",
      [...compose, "up", "--detach", "--wait", "postgres"],
      { cwd, env: composeEnv },
    );

    reportDirectory = mkdtempSync(
      path.join(os.tmpdir(), "careerbridge-integration-"),
    );
    const reportPath = path.join(reportDirectory, "results.json");

    const dotenvEnv: Record<string, string | undefined> = {
      ...baseEnv,
      NODE_ENV: "test",
      DOTENV_CONFIG_PATH: emptyDotenvFixture,
      DOTENV_CONFIG_QUIET: "true",
    };
    runNpmScript(spawn, log, cwd, dotenvEnv, "prisma:generate");
    runNpmScript(
      spawn,
      log,
      cwd,
      {
        ...dotenvEnv,
        DIRECT_URL: testDatabaseUrl,
      },
      "prisma:migrate:deploy",
    );

    // Run the integration project with a machine-readable report so skipped
    // suites can never be mistaken for a green local run. The child receives
    // only safe system variables plus synthetic test configuration.
    const testEnv = buildSyntheticIntegrationEnvironment(sourceEnv, {
      testDatabaseUrl,
      dotenvConfigPath: emptyDotenvFixture,
      localStorageRoot: path.join(reportDirectory, "storage"),
    });
    const vitestCli = path.join(cwd, "node_modules", "vitest", "vitest.mjs");
    runCommand(
      spawn,
      log,
      process.execPath,
      [
        vitestCli,
        "run",
        "--config",
        "vitest.integration.config.mts",
        "--reporter=verbose",
        "--reporter=json",
        `--outputFile=${reportPath}`,
        // Optional file filters (`npm run test:integration:local -- tests/x`)
        // for fast iteration; with none, every integration file runs.
        ...argv.filter((argument) => !argument.startsWith("--")),
      ],
      { cwd, env: testEnv },
    );
    if (argv.some((argument) => !argument.startsWith("--"))) {
      // A filtered run is for iteration only; the all-files/zero-skipped
      // assertion applies to full runs (and CI), which never pass filters.
      log("Filtered run: skipping the all-files assertion.");
    } else {
      runCommand(
        spawn,
        log,
        process.execPath,
        [
          path.join(cwd, "scripts", "assert-integration-results.mjs"),
          reportPath,
        ],
        { cwd, env: baseEnv },
      );
    }
  } catch (error) {
    failure = error;
    exitCode = error instanceof CommandFailureError ? error.exitCode : 1;
    errorLog(error instanceof Error ? error.message : String(error));
  } finally {
    if (reportDirectory) {
      try {
        rmSync(reportDirectory, { recursive: true, force: true });
      } catch (cleanupError) {
        errorLog(
          `Failed to remove integration report directory: ${
            cleanupError instanceof Error
              ? cleanupError.message
              : String(cleanupError)
          }`,
        );
        if (exitCode === 0) {
          exitCode = 1;
        }
      }
    }

    if (composeTouched) {
      const shouldKeep = keepDatabase && failure === undefined;
      if (shouldKeep) {
        log(
          `Keeping the disposable PostgreSQL container running on 127.0.0.1:${port}. Stop it with: docker compose -p ${projectName} -f ${composePath} down --volumes --remove-orphans`,
        );
      } else {
        if (keepDatabase && failure !== undefined) {
          log(
            "Integration run failed; removing the disposable PostgreSQL container despite --keep.",
          );
        }
        try {
          runCommand(
            spawn,
            log,
            "docker",
            [...compose, "down", "--volumes", "--remove-orphans"],
            { cwd, env: composeEnv },
          );
        } catch (cleanupError) {
          errorLog(
            `Failed to remove disposable Docker resources for project ${projectName}: ${
              cleanupError instanceof Error
                ? cleanupError.message
                : String(cleanupError)
            }`,
          );
          if (exitCode === 0) {
            exitCode = 1;
          }
        }
      }
    }
  }

  return exitCode;
}

const isCliEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  runLocalIntegrationTests()
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
