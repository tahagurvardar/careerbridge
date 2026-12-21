// Measures page cost against a realistically sized synthetic dataset:
// wall time, response size, and the exact number and database time of SQL
// statements per request (pg_stat_statements). Run through
// `npm run perf:measure -- <label>` (see scripts/run-e2e.ts --perf); results go
// to docs/audits/data/phase-4-perf-<label>.json. All data is synthetic and
// lives only in the disposable database.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import {
  chromium,
  type APIRequestContext,
  type Browser,
} from "@playwright/test";

import { newSession, register } from "../e2e/support/app";
import { browserChannel } from "../e2e/support/browser";
import { sql } from "../e2e/support/env";
import { seedDataset } from "./support/perf-seed";

const label =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "run";
const RUNS = 7;

async function statementTotals() {
  const [row] = await sql<{ n: string; t: string }>(
    `select coalesce(sum(calls),0)::text n, coalesce(sum(total_exec_time),0)::text t
       from pg_stat_statements
      where query not ilike '%pg_stat_statements%'`,
  );
  return { statements: Number(row.n), dbMs: Number(row.t) };
}

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const assetSizes = new Map<string, { raw: number; gzip: number }>();

/** First-load JS/CSS for a page: every script and stylesheet its HTML references. */
async function assetWeight(request: APIRequestContext, html: string) {
  const refs = new Set<string>();
  for (const match of html.matchAll(
    /(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css))[^"]*"/g,
  )) {
    refs.add(match[1]);
  }
  let jsRaw = 0;
  let jsGzip = 0;
  let cssRaw = 0;
  for (const ref of refs) {
    if (!assetSizes.has(ref)) {
      const body = await (await request.get(ref)).body();
      assetSizes.set(ref, { raw: body.length, gzip: gzipSync(body).length });
    }
    const size = assetSizes.get(ref)!;
    if (ref.endsWith(".css")) cssRaw += size.raw;
    else {
      jsRaw += size.raw;
      jsGzip += size.gzip;
    }
  }
  const kb = (n: number) => Math.round(n / 102.4) / 10;
  return {
    jsKB: kb(jsRaw),
    jsGzipKB: kb(jsGzip),
    cssKB: kb(cssRaw),
    assets: refs.size,
  };
}

async function measure(request: APIRequestContext, url: string) {
  const samples: {
    ms: number;
    statements: number;
    dbMs: number;
    bytes: number;
    status: number;
  }[] = [];
  for (let run = 0; run < RUNS + 1; run += 1) {
    await sql(`select pg_stat_statements_reset()`);
    const started = performance.now();
    const response = await request.get(url);
    const body = await response.body();
    const ms = performance.now() - started;
    const totals = await statementTotals();
    // Run 0 is a warm-up and is discarded.
    if (run > 0) {
      samples.push({
        ms,
        ...totals,
        bytes: body.length,
        status: response.status(),
      });
    }
  }
  const html = await (await request.get(url)).text();
  const weight =
    samples[0].status === 200 ? await assetWeight(request, html) : {};
  return {
    url,
    status: samples[0].status,
    medianMs: Math.round(median(samples.map((s) => s.ms))),
    statements: median(samples.map((s) => s.statements)),
    dbMs: Math.round(median(samples.map((s) => s.dbMs)) * 10) / 10,
    kb: Math.round(samples[0].bytes / 102.4) / 10,
    ...weight,
  };
}

async function main() {
  const browser = await chromium.launch({
    channel: browserChannel(),
    headless: true,
  });
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
}

async function run(browser: Browser) {
  const stamp = Date.now().toString(36);
  const sessions = {
    candidate: await newSession(browser),
    recruiter: await newSession(browser),
    admin: await newSession(browser),
    guest: await newSession(browser),
  };
  const emails = {
    candidate: `perf-candidate-${stamp}@e2e.example.test`,
    recruiter: `perf-recruiter-${stamp}@e2e.example.test`,
    admin: `perf-admin-${stamp}@e2e.example.test`,
  };
  await register(sessions.candidate.page, {
    role: "CANDIDATE",
    name: "Perf Candidate",
    email: emails.candidate,
  });
  await register(sessions.recruiter.page, {
    role: "RECRUITER",
    name: "Perf Recruiter",
    email: emails.recruiter,
  });
  await register(sessions.admin.page, {
    role: "CANDIDATE",
    name: "Perf Admin",
    email: emails.admin,
  });
  await sql(`update "user" set role = 'ADMIN' where email = $1`, [
    emails.admin,
  ]);
  // Already signed in from registration; the role is read from the database
  // on every request, so navigating is enough after the promotion.
  await sessions.admin.page.goto("/en/admin");
  await sessions.admin.page.waitForURL(/\/en\/admin/);

  const [candidate] = await sql<{ id: string }>(
    `select id from "user" where email = $1`,
    [emails.candidate],
  );
  const [recruiter] = await sql<{ id: string }>(
    `select id from "user" where email = $1`,
    [emails.recruiter],
  );
  console.log("Seeding synthetic dataset...");
  const seedStarted = performance.now();
  await seedDataset({ recruiterId: recruiter.id, candidateId: candidate.id });
  console.log(`Seeded in ${Math.round(performance.now() - seedStarted)} ms`);
  const [dataset] = await sql(
    `select (select count(*) from job) jobs, (select count(*) from company) companies,
            (select count(*) from job_application) applications, (select count(*) from "user") users,
            (select count(*) from notification) notifications`,
  );

  const scenarios: [keyof typeof sessions, string][] = [
    ["guest", "/en/jobs"],
    ["guest", "/en/jobs?q=engineer"],
    ["guest", "/en/jobs?q=React"],
    ["guest", "/en/jobs?location=Baku"],
    ["guest", "/en/jobs?q=zzzz-no-match"],
    ["guest", "/en/companies"],
    ["guest", "/en/jobs/seed-job-2"],
    ["candidate", "/en/candidate/dashboard"],
    ["candidate", "/en/candidate/applications"],
    ["candidate", "/en/notifications"],
    ["candidate", "/en/candidate/analytics"],
    ["recruiter", "/en/recruiter/dashboard"],
    ["recruiter", "/en/recruiter/jobs"],
    ["recruiter", "/en/recruiter/applications"],
    ["recruiter", "/en/recruiter/analytics"],
    ["recruiter", "/en/recruiter/companies"],
    ["admin", "/en/admin"],
    ["admin", "/en/admin/users"],
    ["admin", "/en/admin/jobs"],
    ["admin", "/en/admin/companies"],
    ["admin", "/en/admin/analytics"],
  ];
  const results = [];
  for (const [who, url] of scenarios) {
    const result = {
      as: who,
      ...(await measure(sessions[who].context.request, url)),
    };
    results.push(result);
    console.log(
      `${who.padEnd(9)} ${url.padEnd(34)} ${result.status} ${String(result.medianMs).padStart(5)} ms  ${String(result.statements).padStart(3)} stmts  db ${result.dbMs} ms  ${result.kb} KB  js ${(result as { jsGzipKB?: number }).jsGzipKB ?? "-"} KB gz`,
    );
  }

  // The pagination control must render on the three paginated lists.
  const paged: [keyof typeof sessions, string, string][] = [
    ["recruiter", "/en/recruiter/jobs", "Page 1 of"],
    ["guest", "/en/companies", "Page 1 of"],
    ["guest", "/en/jobs", "Page 1 of"],
  ];
  for (const [who, url, text] of paged) {
    const html = await (await sessions[who].context.request.get(url)).text();
    console.log(
      `pagination ${url}: ${html.includes(text) ? "present" : "MISSING"}`,
    );
  }

  // Slowest statements over a mixed workload, for index analysis.
  await sql(`select pg_stat_statements_reset()`);
  for (const [who, url] of scenarios)
    await sessions[who].context.request.get(url);
  const topStatements = await sql(
    `select calls, round(mean_exec_time::numeric,2) mean_ms, round(total_exec_time::numeric,1) total_ms, rows,
            left(regexp_replace(query,'\\s+',' ','g'),240) query
       from pg_stat_statements
      where query not ilike '%pg_stat_statements%'
      order by total_exec_time desc limit 8`,
  );

  const file = path.join(
    process.cwd(),
    "docs",
    "audits",
    "data",
    `phase-4-perf-${label}.json`,
  );
  writeFileSync(
    file,
    JSON.stringify(
      { label, runs: RUNS, dataset, results, topStatements },
      null,
      2,
    ),
  );
  console.log(`Wrote ${file}`);
}

void main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
