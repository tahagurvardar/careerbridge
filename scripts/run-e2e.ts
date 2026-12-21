// Runs the Playwright browser suite against the real production build in a
// completely isolated local environment: a disposable PostgreSQL container
// (unique compose project, removed afterwards), an in-process fake S3 endpoint
// for private CV storage, a loopback-only mail-capture directory, and a
// self-signed HTTPS proxy (the production build requires an https origin).
// Nothing here reads application secrets or contacts a real service.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildIsolatedTestEnvironment } from "./integration-environment";
import {
  createComposeProjectName,
  findAvailableLoopbackPort,
} from "./run-local-integration-tests";
import { assertSyntheticTestDatabaseUrl } from "./synthetic-test-database";
import { startFakeS3 } from "../e2e/support/fake-s3.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const skipBuild = argv.includes("--skip-build");
const perf = argv.includes("--perf");
const load = argv.includes("--load");
const playwrightArgs = argv.filter(
  (argument) =>
    ![
      "--skip-build",
      "--hold",
      "--keep-artifacts",
      "--perf",
      "--load",
    ].includes(argument),
);

const BUCKET = "careerbridge-e2e-private";

function run(
  command: string,
  args: string[],
  env: Record<string, string | undefined>,
  options: { shell?: boolean } = {},
) {
  console.log(`> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    cwd: root,
    env: env as NodeJS.ProcessEnv,
    stdio: "inherit",
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw Object.assign(new Error(`Command failed: ${command}`), {
      exitCode: result.status ?? 1,
    });
  }
}

function findOpenssl(): string {
  const candidates = [
    "openssl",
    "C:\\Program Files\\Git\\usr\\bin\\openssl.exe",
    "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe",
  ];
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ["version"], { stdio: "ignore" });
    if (probe.status === 0) return candidate;
  }
  throw new Error(
    "openssl is required to create the throwaway TLS certificate.",
  );
}

async function waitForHealth(url: string, server: ChildProcess) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Application exited early.");
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Application did not become healthy.");
}

async function main(): Promise<number> {
  const baseEnv = buildIsolatedTestEnvironment(process.env);
  const projectName = createComposeProjectName();
  const emptyDotenv = path.join(
    root,
    "tests",
    "support",
    "empty-dotenv.fixture",
  );
  const compose = [
    "compose",
    "--project-name",
    projectName,
    "--env-file",
    emptyDotenv,
    "-f",
    path.join(root, "compose.yaml"),
    ...(perf || load ? ["-f", path.join(root, "compose.perf.yaml")] : []),
  ];
  const workDir = mkdtempSync(path.join(os.tmpdir(), "careerbridge-e2e-"));
  const mailDir = path.join(workDir, "mail");
  let composeTouched = false;
  let server: ChildProcess | undefined;
  let proxy: https.Server | undefined;
  let s3: { close: () => Promise<void> } | undefined;
  let exitCode = 0;

  try {
    // CI provides a disposable PostgreSQL service container instead of Docker
    // Compose. It must still be a synthetic, loopback, *_test database.
    const externalDatabaseUrl = process.env.E2E_EXTERNAL_DATABASE_URL?.trim();
    const dbPort = externalDatabaseUrl ? 0 : await findAvailableLoopbackPort();
    const databaseUrl =
      externalDatabaseUrl ??
      `postgresql://careerbridge_test:careerbridge_test@127.0.0.1:${dbPort}/careerbridge_test?sslmode=disable`;
    assertSyntheticTestDatabaseUrl(databaseUrl);

    if (externalDatabaseUrl) {
      console.log("Using the externally provisioned synthetic PostgreSQL.");
    } else {
      console.log(
        `Starting disposable PostgreSQL (${projectName}) on ${dbPort}.`,
      );
      composeTouched = true;
      run("docker", [...compose, "up", "--detach", "--wait", "postgres"], {
        ...baseEnv,
        CAREERBRIDGE_TEST_DB_PORT: String(dbPort),
      });
    }

    const toolEnv = {
      ...baseEnv,
      NODE_ENV: "test",
      DOTENV_CONFIG_PATH: emptyDotenv,
      DOTENV_CONFIG_QUIET: "true",
    };
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    run(npm, ["run", "prisma:generate"], toolEnv, { shell: true });
    run(
      npm,
      ["run", "prisma:migrate:deploy"],
      { ...toolEnv, DIRECT_URL: databaseUrl },
      {
        shell: true,
      },
    );
    if (!skipBuild) {
      run(
        npm,
        ["run", "build"],
        { ...baseEnv, DOTENV_CONFIG_PATH: emptyDotenv },
        {
          shell: true,
        },
      );
    }

    const certDir = path.join(workDir, "tls");
    spawnSync("node", [
      "-e",
      `require("fs").mkdirSync(${JSON.stringify(certDir)},{recursive:true})`,
    ]);
    run(
      findOpenssl(),
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1,DNS:localhost",
        "-keyout",
        path.join(certDir, "key.pem"),
        "-out",
        path.join(certDir, "cert.pem"),
      ],
      baseEnv,
    );

    const appPort = await findAvailableLoopbackPort();
    const proxyPort = await findAvailableLoopbackPort();
    const s3Port = await findAvailableLoopbackPort();
    const origin = `https://127.0.0.1:${proxyPort}`;
    s3 = await startFakeS3({ port: s3Port, bucket: BUCKET });

    const cronSecret = randomBytes(24).toString("hex");
    const appEnv: Record<string, string | undefined> = {
      ...baseEnv,
      DOTENV_CONFIG_PATH: emptyDotenv,
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
      APP_BASE_URL: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      EMAIL_DELIVERY_DRIVER: "capture",
      EMAIL_CAPTURE_DIR: mailDir,
      EMAIL_APP_BASE_URL: origin,
      EMAIL_FROM_ADDRESS: "no-reply@e2e.example.test",
      CRON_SECRET: cronSecret,
      EMAIL_DISPATCH_SECRET: cronSecret,
      DOCUMENT_STORAGE_DRIVER: "s3",
      DOCUMENT_STORAGE_S3_ENDPOINT: `http://127.0.0.1:${s3Port}`,
      DOCUMENT_STORAGE_S3_REGION: "us-east-1",
      DOCUMENT_STORAGE_S3_BUCKET: BUCKET,
      DOCUMENT_STORAGE_S3_ACCESS_KEY_ID: "e2e-access-key",
      DOCUMENT_STORAGE_S3_SECRET_ACCESS_KEY: randomBytes(16).toString("hex"),
      DOCUMENT_STORAGE_S3_FORCE_PATH_STYLE: "true",
    };

    server = spawn(
      process.execPath,
      [
        path.join(root, "node_modules", "next", "dist", "bin", "next"),
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(appPort),
      ],
      {
        cwd: root,
        env: appEnv as NodeJS.ProcessEnv,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    server.stdout?.resume();
    server.stderr?.on("data", (data) => process.stderr.write(data));

    proxy = https.createServer(
      {
        key: readFileSync(path.join(certDir, "key.pem")),
        cert: readFileSync(path.join(certDir, "cert.pem")),
      },
      (incoming, outgoing) => {
        const upstream = http.request(
          {
            hostname: "127.0.0.1",
            port: appPort,
            method: incoming.method,
            path: incoming.url,
            headers: {
              ...incoming.headers,
              // Tests pin a per-context client IP header; fall back to the
              // socket address so unpinned requests still have one.
              "x-forwarded-for":
                incoming.headers["x-forwarded-for"] ??
                incoming.socket.remoteAddress ??
                "127.0.0.1",
              "x-forwarded-proto": "https",
            },
          },
          (response) => {
            outgoing.writeHead(response.statusCode ?? 502, response.headers);
            response.pipe(outgoing);
          },
        );
        upstream.on("error", () => {
          if (outgoing.headersSent) {
            outgoing.destroy();
            return;
          }
          outgoing.writeHead(502);
          outgoing.end();
        });
        incoming.pipe(upstream);
      },
    );
    await new Promise<void>((resolve, reject) => {
      proxy!.once("error", reject);
      proxy!.listen(proxyPort, "127.0.0.1", resolve);
    });
    await waitForHealth(`http://127.0.0.1:${appPort}/api/health`, server);

    if (argv.includes("--hold")) {
      console.log(
        `HOLD ${JSON.stringify({ E2E_BASE_URL: origin, E2E_DATABASE_URL: databaseUrl, E2E_MAIL_DIR: mailDir, E2E_CRON_SECRET: cronSecret, E2E_WORK_DIR: workDir })}`,
      );
      // Held for manual review until Ctrl+C or one hour; then the finally
      // block below removes every container, network and temp file. No tests run.
      await new Promise<void>((resolve) => {
        const timer = setTimeout(
          resolve,
          Number(process.env.E2E_HOLD_SECONDS ?? 3600) * 1000,
        );
        for (const signal of ["SIGINT", "SIGTERM"] as const) {
          process.once(signal, () => {
            clearTimeout(timer);
            resolve();
          });
        }
      });
      return 0;
    }
    const playwrightCli = path.join(
      root,
      "node_modules",
      "@playwright",
      "test",
      "cli.js",
    );
    // Async spawn: the in-process TLS proxy and fake S3 must keep serving
    // while the browser suite runs (spawnSync would block the event loop).
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        perf || load
          ? [
              "--import",
              "tsx",
              path.join(
                root,
                "scripts",
                load ? "load-test.ts" : "perf-measure.ts",
              ),
              ...playwrightArgs,
            ]
          : [playwrightCli, "test", ...playwrightArgs],
        {
          cwd: root,
          stdio: "inherit",
          env: {
            ...baseEnv,
            E2E_BASE_URL: origin,
            E2E_DATABASE_URL: databaseUrl,
            E2E_MAIL_DIR: mailDir,
            E2E_CRON_SECRET: cronSecret,
            E2E_WORK_DIR: workDir,
            // The load test bypasses the browser TLS proxy and samples the
            // server process.
            E2E_APP_DIRECT_URL: `http://127.0.0.1:${appPort}`,
            E2E_APP_PID: String(server?.pid ?? ""),
            // baseEnv deliberately drops unknown variables, so the harmless
            // test-driver settings are forwarded explicitly (CI selects the
            // bundled Chromium and a scratch screenshot directory this way).
            ...(process.env.PLAYWRIGHT_BROWSERS_PATH
              ? {
                  PLAYWRIGHT_BROWSERS_PATH:
                    process.env.PLAYWRIGHT_BROWSERS_PATH,
                }
              : {}),
            ...(process.env.E2E_BROWSER_CHANNEL
              ? { E2E_BROWSER_CHANNEL: process.env.E2E_BROWSER_CHANNEL }
              : {}),
            ...(process.env.E2E_SCREENSHOT_ROOT
              ? { E2E_SCREENSHOT_ROOT: process.env.E2E_SCREENSHOT_ROOT }
              : {}),
          } as unknown as NodeJS.ProcessEnv,
        },
      );
      child.once("error", reject);
      child.once("exit", (status) => resolve(status ?? 1));
    });
    if (code !== 0) {
      throw Object.assign(new Error("Playwright run failed."), {
        exitCode: code,
      });
    }
  } catch (error) {
    exitCode = (error as { exitCode?: number }).exitCode ?? 1;
    console.error(error instanceof Error ? error.message : String(error));
  } finally {
    server?.kill();
    proxy?.close();
    await s3?.close();
    if (composeTouched) {
      spawnSync(
        "docker",
        [...compose, "down", "--volumes", "--remove-orphans"],
        { cwd: root, env: baseEnv as NodeJS.ProcessEnv, stdio: "inherit" },
      );
    }
    if (!argv.includes("--keep-artifacts")) {
      rmSync(workDir, { recursive: true, force: true });
    }
  }
  return exitCode;
}

void main().then((code) => {
  process.exitCode = code;
});
