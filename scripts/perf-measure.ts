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
import { sql } from "../e2e/support/env";

const label =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "run";
const RUNS = 7;

const SKILL_NAMES =
  "array['React','TypeScript','PostgreSQL','Node.js','Python','Figma','Kubernetes','Go','Java','Docker','GraphQL','Rust']";

const SEED_SQL: string[] = [
  `create extension if not exists pg_stat_statements`,
  `insert into "user"(id,name,email,"emailVerified",role,"accountStatus","moderationVersion","preferredLocale","createdAt","updatedAt")
   select 'seed-r-'||g,'Seed Recruiter '||g,'seed-r-'||g||'@perf.example.test',true,'RECRUITER'::"Role",'ACTIVE'::"UserAccountStatus",1,'EN'::"AppLocale",now(),now()
   from generate_series(1,40) g`,
  `insert into "user"(id,name,email,"emailVerified",role,"accountStatus","moderationVersion","preferredLocale","createdAt","updatedAt")
   select 'seed-u-'||g,'Seed Candidate '||g,'seed-u-'||g||'@perf.example.test',true,'CANDIDATE'::"Role",'ACTIVE'::"UserAccountStatus",1,'EN'::"AppLocale",now() - (g||' minutes')::interval,now()
   from generate_series(1,5000) g`,
  `insert into skill(id,name,"normalizedName","createdAt")
   select 'seed-s-'||g,
          case when g<=12 then (${SKILL_NAMES})[g] else 'Skill '||g end,
          lower(case when g<=12 then (${SKILL_NAMES})[g] else 'Skill '||g end), now()
   from generate_series(1,300) g`,
  `insert into company(id,name,slug,tagline,description,industry,headquarters,"websiteUrl","companySize","foundedYear","isPublished","moderationStatus","moderationVersion","createdAt","updatedAt")
   select 'seed-c-'||g,'Seed Company '||g,'seed-company-'||g,'Tagline '||g,'Synthetic company '||g||' used for measurement only.','Software','Baku','https://c'||g||'.example.test','ELEVEN_TO_FIFTY'::"CompanySize",2015+(g%8),true,'VISIBLE'::"ContentModerationStatus",1,now(),now()
   from generate_series(1,400) g`,
  `insert into job(id,"companyId",title,slug,summary,description,responsibilities,requirements,location,"employmentType","workplaceType","experienceLevel",status,"moderationStatus","moderationVersion","publishedAt","createdAt","updatedAt")
   select 'seed-j-'||g,'seed-c-'||((g%400)+1),
          (array['Frontend Engineer','Backend Engineer','Data Analyst','Product Designer','DevOps Engineer','QA Engineer','Engineering Manager','Support Specialist'])[(g%8)+1]||' '||g,
          'seed-job-'||g,'Summary for role '||g,repeat('Description text for role '||g||'. ',12),repeat('Responsibility. ',6),repeat('Requirement. ',6),
          (array['Baku','Istanbul','Remote','Ankara','Tbilisi','Berlin'])[(g%6)+1],
          (array['FULL_TIME','PART_TIME','CONTRACT','INTERNSHIP'])[(g%4)+1]::"EmploymentType",
          (array['ONSITE','HYBRID','REMOTE'])[(g%3)+1]::"WorkplaceType",
          (array['ENTRY','JUNIOR','MID','SENIOR','LEAD'])[(g%5)+1]::"ExperienceLevel",
          (case when g%10=0 then 'DRAFT' when g%10=1 then 'CLOSED' else 'PUBLISHED' end)::"JobStatus",'VISIBLE'::"ContentModerationStatus",1,
          now() - ((g%180)||' days')::interval - ((g%1440)||' minutes')::interval, now() - ((g%200)||' days')::interval, now()
   from generate_series(1,20000) g`,
  `insert into job_skill("jobId","skillId","createdAt")
   select 'seed-j-'||g,'seed-s-'||(((g*k)%300)+1),now() from generate_series(1,20000) g, generate_series(1,3) k on conflict do nothing`,
  `insert into candidate_profile(id,"userId",headline,location,"createdAt","updatedAt")
   select 'seed-p-'||g,'seed-u-'||g,'Headline '||g,'Baku',now(),now() from generate_series(1,5000) g`,
  `insert into candidate_skill("candidateProfileId","skillId","createdAt")
   select 'seed-p-'||g,'seed-s-'||(((g*k)%300)+1),now() from generate_series(1,5000) g, generate_series(1,3) k on conflict do nothing`,
  `insert into job_application(id,"jobId","candidateId",status,"submittedAt","createdAt","updatedAt")
   select 'seed-a-'||g,'seed-j-'||((g%20000)+1),'seed-u-'||(((g*13+g/20000)%5000)+1),
          (array['SUBMITTED','UNDER_REVIEW','INTERVIEW','OFFER','HIRED','REJECTED','WITHDRAWN'])[(g%7)+1]::"ApplicationStatus",
          now() - ((g%90)||' days')::interval, now() - ((g%90)||' days')::interval, now()
   from generate_series(1,40000) g on conflict do nothing`,
];

async function seed(ids: { recruiterId: string; candidateId: string }) {
  for (const statement of SEED_SQL) await sql(statement);
  // The measured recruiter owns the first 30 seeded companies (about 1,500 jobs).
  await sql(
    `insert into company_membership(id,"userId","companyId",role,"createdAt","updatedAt")
     select 'seed-m-'||g,$1,'seed-c-'||g,'OWNER'::"CompanyMembershipRole",now(),now() from generate_series(1,30) g`,
    [ids.recruiterId],
  );
  await sql(
    `insert into company_membership(id,"userId","companyId",role,"createdAt","updatedAt")
     select 'seed-mo-'||g,'seed-r-'||((g%40)+1),'seed-c-'||g,'OWNER'::"CompanyMembershipRole",now(),now() from generate_series(31,400) g`,
  );
  for (const [recipient, prefix] of [
    [ids.candidateId, "c"],
    [ids.recruiterId, "r"],
  ]) {
    await sql(
      `insert into notification(id,"recipientUserId",type,title,message,href,"dedupeKey","createdAt")
       select 'seed-n-'||$2||g,$1,'APPLICATION_STATUS_CHANGED'::"NotificationType",'Update '||g,'Synthetic notification '||g,'/candidate/applications','seed-n-'||$2||g,now() - (g||' minutes')::interval
       from generate_series(1,3000) g`,
      [recipient, prefix],
    );
  }
  // The measured candidate has real applications on seeded jobs.
  await sql(
    `insert into job_application(id,"jobId","candidateId",status,"submittedAt","createdAt","updatedAt")
     select 'seed-pa-'||g,'seed-j-'||(g*3+2),$1,'SUBMITTED'::"ApplicationStatus",now(),now(),now() from generate_series(1,60) g on conflict do nothing`,
    [ids.candidateId],
  );
  await sql(`analyze`);
}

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
  const browser = await chromium.launch({ channel: "chrome", headless: true });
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
  await seed({ recruiterId: recruiter.id, candidateId: candidate.id });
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

  // The truncation notes must actually render on the two capped lists.
  const notes: [keyof typeof sessions, string, string][] = [
    ["recruiter", "/en/recruiter/jobs", "Showing the newest 100 jobs"],
    ["guest", "/en/companies", "Showing the first 60 companies"],
  ];
  for (const [who, url, text] of notes) {
    const html = await (await sessions[who].context.request.get(url)).text();
    console.log(`note ${url}: ${html.includes(text) ? "present" : "MISSING"}`);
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
