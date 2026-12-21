// Reproducible, isolated load test. Run with `npm run load:test -- <label>`
// (scripts/run-e2e.ts --load): it builds the production app against a
// disposable PostgreSQL with the shared 20,000-job synthetic dataset, signs in
// real Candidate and Recruiter sessions, then drives each scenario with
// autocannon at two concurrency levels while sampling the server process and
// the database. Results (latency percentiles, throughput, error rate and the
// resource conditions) go to docs/audits/data/phase-6-load-<label>.json.
//
// The load generator, the application and PostgreSQL share one machine, so the
// numbers describe this environment, not production capacity. The app is hit
// directly on its loopback HTTP port (the TLS proxy used for browsers would
// otherwise be the bottleneck being measured).
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { chromium } from "@playwright/test";
import autocannon, { type AutocannonResult } from "autocannon";

import { newSession, register } from "../e2e/support/app";
import { browserChannel } from "../e2e/support/browser";
import { requireEnv, sql } from "../e2e/support/env";
import { seedDataset } from "./support/perf-seed";

const label =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "run";
const DURATION = Number(process.env.LOAD_DURATION_SECONDS ?? 15);
const LEVELS = [10, 50];

type Sample = { at: number; cpuSeconds: number; rssBytes: number };

/** CPU seconds and resident memory of one process; null where unsupported. */
function sampleProcess(pid: number): Sample | null {
  try {
    if (process.platform === "linux") {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const ticks = Number(fields[11]) + Number(fields[12]); // utime + stime
      const status = readFileSync(`/proc/${pid}/status`, "utf8");
      const rssKb = Number(status.match(/VmRSS:\s+(\d+)/)?.[1] ?? 0);
      return {
        at: Date.now(),
        cpuSeconds: ticks / 100,
        rssBytes: rssKb * 1024,
      };
    }
    if (process.platform === "win32") {
      const result = spawnSync(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          `$p = Get-Process -Id ${pid}; "$($p.CPU) $($p.WorkingSet64)"`,
        ],
        { encoding: "utf8" },
      );
      const [cpu, rss] = result.stdout.trim().split(/\s+/).map(Number);
      return { at: Date.now(), cpuSeconds: cpu, rssBytes: rss };
    }
  } catch {
    // The process may have exited; resource data is best effort.
  }
  return null;
}

async function activeConnections() {
  const [row] = await sql<{ total: string; active: string }>(
    `select count(*) total, count(*) filter (where state = 'active') active
       from pg_stat_activity where datname = current_database()`,
  );
  return { total: Number(row.total), active: Number(row.active) };
}

async function runScenario(
  name: string,
  url: string,
  connections: number,
  headers: Record<string, string>,
  pid: number,
) {
  const samples: Sample[] = [];
  const dbSamples: { total: number; active: number }[] = [];
  const first = sampleProcess(pid);
  if (first) samples.push(first);
  const timer = setInterval(async () => {
    const sample = sampleProcess(pid);
    if (sample) samples.push(sample);
    dbSamples.push(
      await activeConnections().catch(() => ({ total: 0, active: 0 })),
    );
  }, 2000);

  const result: AutocannonResult = await autocannon({
    url,
    connections,
    duration: DURATION,
    pipelining: 1,
    timeout: 20,
    headers,
  });
  clearInterval(timer);
  const last = sampleProcess(pid);
  if (last) samples.push(last);

  const attempted = result.requests.total + result.errors + result.timeouts;
  const failed = result.non2xx + result.errors + result.timeouts;
  const firstSample = samples[0];
  const lastSample = samples[samples.length - 1];
  const cpuPercent =
    firstSample && lastSample && lastSample.at > firstSample.at
      ? ((lastSample.cpuSeconds - firstSample.cpuSeconds) /
          ((lastSample.at - firstSample.at) / 1000)) *
        100
      : null;
  return {
    scenario: name,
    connections,
    durationSeconds: DURATION,
    requests: result.requests.total,
    requestsPerSecond: Math.round(result.requests.average),
    latencyMs: {
      average: result.latency.average,
      p50: result.latency.p50,
      p90: result.latency.p90,
      p97_5: result.latency.p97_5,
      p99: result.latency.p99,
      max: result.latency.max,
    },
    throughputMBps:
      Math.round((result.throughput.average / 1024 / 1024) * 100) / 100,
    status: {
      "2xx": result["2xx"],
      "3xx": result["3xx"],
      "4xx": result["4xx"],
      "5xx": result["5xx"],
      errors: result.errors,
      timeouts: result.timeouts,
    },
    errorRatePercent:
      attempted === 0 ? 100 : Math.round((failed / attempted) * 10000) / 100,
    server: {
      cpuPercentOfOneCore: cpuPercent === null ? null : Math.round(cpuPercent),
      peakRssMB: samples.length
        ? Math.round(Math.max(...samples.map((s) => s.rssBytes)) / 1024 / 1024)
        : null,
    },
    database: {
      peakConnections: dbSamples.length
        ? Math.max(...dbSamples.map((s) => s.total))
        : null,
      peakActive: dbSamples.length
        ? Math.max(...dbSamples.map((s) => s.active))
        : null,
    },
  };
}

async function main() {
  const direct = requireEnv("E2E_APP_DIRECT_URL");
  const pid = Number(requireEnv("E2E_APP_PID"));
  const browser = await chromium.launch({
    channel: browserChannel(),
    headless: true,
  });
  const stamp = Date.now().toString(36);
  const candidate = await newSession(browser);
  const recruiter = await newSession(browser);
  const candidateEmail = `load-candidate-${stamp}@e2e.example.test`;
  const recruiterEmail = `load-recruiter-${stamp}@e2e.example.test`;
  await register(candidate.page, {
    role: "CANDIDATE",
    name: "Load Candidate",
    email: candidateEmail,
  });
  await register(recruiter.page, {
    role: "RECRUITER",
    name: "Load Recruiter",
    email: recruiterEmail,
  });
  const cookieHeader = async (session: typeof candidate) =>
    (await session.context.cookies())
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");
  const candidateCookie = await cookieHeader(candidate);
  const recruiterCookie = await cookieHeader(recruiter);
  const [candidateRow] = await sql<{ id: string }>(
    `select id from "user" where email = $1`,
    [candidateEmail],
  );
  const [recruiterRow] = await sql<{ id: string }>(
    `select id from "user" where email = $1`,
    [recruiterEmail],
  );
  await browser.close();

  console.log("Seeding the synthetic dataset...");
  await seedDataset({
    recruiterId: recruiterRow.id,
    candidateId: candidateRow.id,
  });
  await sql(`analyze`);

  const scenarios: [string, string, Record<string, string>][] = [
    ["guest: job search (no filter)", "/en/jobs", {}],
    ["guest: job search (text filter)", "/en/jobs?q=engineer&page=3", {}],
    ["guest: job detail", "/en/jobs/seed-job-2", {}],
    ["guest: company directory", "/en/companies?page=5", {}],
    [
      "candidate: dashboard",
      "/en/candidate/dashboard",
      { cookie: candidateCookie },
    ],
    [
      "recruiter: job list (paginated)",
      "/en/recruiter/jobs?page=2",
      { cookie: recruiterCookie },
    ],
  ];

  // Warm up the server and the connection pool before measuring.
  for (const [, url, headers] of scenarios) {
    await autocannon({
      url: `${direct}${url}`,
      connections: 2,
      duration: 2,
      headers,
    });
  }

  const results = [];
  for (const [name, url, headers] of scenarios) {
    for (const connections of LEVELS) {
      const result = await runScenario(
        name,
        `${direct}${url}`,
        connections,
        headers,
        pid,
      );
      results.push(result);
      console.log(
        `${name.padEnd(36)} c=${String(connections).padStart(2)}  ${String(result.requestsPerSecond).padStart(5)} req/s  p50 ${result.latencyMs.p50} ms  p99 ${result.latencyMs.p99} ms  errors ${result.errorRatePercent}%  cpu ${result.server.cpuPercentOfOneCore ?? "-"}%  rss ${result.server.peakRssMB ?? "-"} MB  db conns ${result.database.peakConnections ?? "-"}`,
      );
    }
  }

  const [maxConnections] = await sql<{ max_connections: string }>(
    `show max_connections`,
  );
  const cpuModel = os.cpus()[0]?.model.trim() ?? "unknown";
  const output = {
    label,
    environment: {
      note: "Load generator, Next.js server and PostgreSQL share this machine; numbers describe this environment, not production capacity.",
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpu: `${cpuModel} x${os.cpus().length}`,
      memoryGB: Math.round(os.totalmem() / 1024 ** 3),
      node: process.version,
      app: "next start (single Node process), production build",
      database: `PostgreSQL (disposable container), max_connections=${maxConnections.max_connections}, application pool = pg default (10)`,
      dataset:
        "20,000 jobs, 400 companies, 40,000 applications, 5,000 candidates",
      tool: "autocannon (HTTP/1.1, pipelining 1, keep-alive)",
      durationSecondsPerRun: DURATION,
    },
    results,
  };
  const file = path.join(
    process.cwd(),
    "docs",
    "audits",
    "data",
    `phase-6-load-${label}.json`,
  );
  writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`Wrote ${file}`);

  const failing = results.filter((entry) => entry.errorRatePercent > 0);
  if (failing.length > 0) {
    console.error(`Error rate above 0% in ${failing.length} run(s).`);
    process.exitCode = 1;
  }
}

void main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
