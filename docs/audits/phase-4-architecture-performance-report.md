# Phase 4 — Architecture and performance report

- Branch: `engineering/phase-4-performance` (from the Phase 3 checkpoint `cfd105f`). Nothing was pushed, merged or deployed.
- Method: measure first, change only what the evidence supports, re-measure with the same harness. Changes that did not help were reverted.
- All data is synthetic and lives only in disposable PostgreSQL containers.

## 1. Measurement harness

`npm run perf:measure -- <label>` (`scripts/perf-measure.ts`, run through `scripts/run-e2e.ts --perf`) uses the same isolated environment as the E2E suite (production build, loopback TLS proxy, disposable PostgreSQL), with `pg_stat_statements` enabled through `compose.perf.yaml`. It seeds:

| Entity                                                              | Rows   |
| ------------------------------------------------------------------- | ------ |
| Jobs (about 18,000 published)                                       | 20,000 |
| Companies                                                           | 400    |
| Job applications                                                    | 40,060 |
| Users (5,000 candidates, 40 seeded recruiters, 3 measured accounts) | 5,043  |
| Notifications                                                       | 6,000  |

For each of 21 pages (as guest, candidate, recruiter and admin, signed in through the real UI) it does one warm-up request and 7 measured requests, and reports the median wall time, response size, the **exact number of SQL statements** and database execution time of that request (`pg_stat_statements` reset before each request), plus first-load JS (gzip) of every script the page references. Raw results: `docs/audits/data/phase-4-perf-baseline.json` and `phase-4-perf-after.json`. Single local machine, so differences of a few ms are noise (for example recruiter analytics 48 → 61 ms is run-to-run variation on an untouched page).

## 2. Findings from the baseline

| #   | Finding                                                                                                                                                                                          | Evidence                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 1   | **Recruiter job list is unbounded.** `getRecruiterJobs` has no `take`; a recruiter owning ~1,500 jobs renders them all.                                                                          | 720 ms, **17.8 MB** HTML (about 12 KB per row of markup plus its RSC copy). |
| 2   | **Public company directory is unbounded** and reachable by anyone, so cost grows linearly with the number of companies.                                                                          | 142 ms, **3.1 MB** HTML for 400 companies.                                  |
| 3   | No N+1 pattern found. Statement counts do not grow with row counts: 8 statements render 1,500 recruiter jobs, 4 render 60 public jobs. Dashboards use 21 statements, all independent aggregates. | `pg_stat_statements` per page.                                              |
| 4   | Public job search with a term that matches little is the slowest public query: about 52 ms of database time at 20,000 jobs (full scan plus a separate `COUNT`).                                  | `q=React`, `q=zzzz-no-match`. Acceptable at this size.                      |
| 5   | Admin analytics is the heaviest page: 29 statements, about 105 ms database time. Admin-only, so left as is.                                                                                      | `/admin/analytics`.                                                         |
| 6   | Every page ships about **246 KB gzip** of first-load JavaScript, including pages with no form.                                                                                                   | Per-page asset weight.                                                      |
| 7   | Other bounded lists already existed (applications 100, saved jobs 100, public jobs 60, admin lists paginated). The public job search returns the newest 60 matches without page navigation.      | Code audit.                                                                 |

## 3. Changes and measured effect

| Change                                                                                                                 | Files                                                                                        | Result                                                         |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Cap `getRecruiterJobs` at 100 rows (newest first) with a visible "Showing the newest 100 jobs" note in four languages. | `src/features/jobs/server/data.ts`, `src/app/[locale]/recruiter/jobs/page.tsx`, i18n         | **720 → 92 ms, 17.8 MB → 1.25 MB** (≈ 8× faster, 14× smaller). |
| Cap the public company directory at 60 (alphabetical) with a note.                                                     | `src/features/recruiter-company/server/data.ts`, `src/app/[locale]/companies/page.tsx`, i18n | **142 → 29 ms, 3.1 MB → 0.5 MB**; database time 1 → 0.2 ms.    |
| Regression test for both bounds (75 companies / 225 jobs).                                                             | `tests/performance/list-bounds.integration.test.ts`                                          | 3 integration tests.                                           |
| Measurement harness and `compose.perf.yaml`.                                                                           | `scripts/perf-measure.ts`, `scripts/run-e2e.ts`                                              | Repeatable evidence.                                           |

Tested and **rejected** (reverted, not shipped):

- **pg_trgm GIN indexes** on job title/location, company name and skill name (migration written and applied in the measurement run): `q=React` 52.5 → 52.1 ms and no-match 53.2 → 51.1 ms of database time. No benefit at 20,000 jobs, so no extra extension requirement or schema drift risk was taken on.
- **Importing zod from `zod/v4/core` in `instrumentation-client`** to shrink the shared bundle: first-load JS did not fall (246 → 246 KB gzip). Reverted to the verified Phase 3 form.

## 4. Architecture review (evidence from code)

| Area                         | Assessment                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Module boundaries            | Feature folders (`src/features/*`) each own schemas, server data/mutations/actions, components. Cross-feature imports are mostly shared auth, notifications and email. There are type-level cycles between `email`, `applications` and `interviews` (types only, erased at build). `lib/` imports only `auth` and `email` from features. No feature imports from `app/`. Kept. |
| Data access                  | Server data and mutation functions take `PrismaClient` as a parameter, so they are testable against a real database; pages call `getPrismaClient()` and compose them. No client component imports server modules. Kept.                                                                                                                                                        |
| Transactions and concurrency | Mutations re-check ownership inside the transaction and use compare-and-set or unique constraints; Serializable with bounded retry for owner-count and slug allocation. One gap (job lifecycle) was fixed in Phase 2.                                                                                                                                                          |
| Connection management        | One lazy Prisma singleton per instance using `@prisma/adapter-pg` with the `pg` default pool (10 connections). With serverless, total connections = instances × 10, so production must use a pooled `DATABASE_URL` (already how `docs/deployment.md` describes it). Not changed; not load tested.                                                                              |
| Indexes                      | 77 indexes/uniques; every measured list and filter query used them (database time ≤ 3 ms except search and analytics above).                                                                                                                                                                                                                                                   |
| Caching                      | Every page is dynamic (it reads the session for the header). Public pages could be cached only by moving session-dependent UI to client islands; not attempted, and no measurement shows it is needed at this scale.                                                                                                                                                           |
| Client JavaScript            | 44 `"use client"` files, all forms, controls and navigation. Shared first-load JS is about 246 KB gzip (React/Next runtime, Radix, react-hook-form and zod). The one experiment to reduce it did not help; a real bundle analysis (`next experimental-analyze`) was not run.                                                                                                   |
| Validation and errors        | Zod validation at every action boundary, generic user-facing errors, structured server logs (`src/lib/server-logging.ts`). Kept.                                                                                                                                                                                                                                               |
| Observability                | Health endpoint and structured logs exist. There are no request IDs, metrics or tracing. Reported, not added.                                                                                                                                                                                                                                                                  |
| Dependencies                 | Every runtime dependency is imported somewhere (`shadcn` supplies a CSS import, `@prisma/client` is used through the generated client). `npm audit`: 0 vulnerabilities.                                                                                                                                                                                                        |
| Infrastructure needs         | None. No Redis, queue or additional service is needed at the measured scale.                                                                                                                                                                                                                                                                                                   |

## 5. Remaining performance risks (reported, not fixed)

- The public job search has no page navigation beyond the newest 60 matches.
- Substring search costs about 50 ms at 20,000 jobs and will grow roughly linearly; revisit with a full-text or trigram strategy if the catalogue grows by an order of magnitude (the trigram experiment above shows it needs a query rewrite, not just an index).
- Admin analytics (about 105 ms, 29 statements) and the 246 KB shared bundle were measured but not improved.
- No load or concurrency test was run; numbers are single-user latencies on one machine.

## 6. Verification (checkpoint)

| Command                                                 | Exit          | Result                                                          |
| ------------------------------------------------------- | ------------- | --------------------------------------------------------------- |
| `npm test`                                              | 0             | 55 files, 508 passed                                            |
| `npm run test:integration:local`                        | 0             | 20 files, 226 passed, 0 skipped                                 |
| `npm run test:e2e`                                      | 0             | 31 passed, 0 failed, 0 skipped (run twice in a row, both green) |
| `npm run lint` / `typecheck` / `format:check` / `build` | 0 / 0 / 0 / 0 |                                                                 |
| `npm audit` / `npm audit --omit=dev`                    | 0 / 0         | 0 vulnerabilities                                               |
| `git diff --check`                                      | 0             |                                                                 |

Two test-infrastructure defects were found and fixed along the way: a Phase 3 E2E assertion depended on which of two simultaneous submissions won (flaky, now accepts either), and ESLint scanned Playwright's generated HTML report after a failing run (generated output is now ignored; source files are still linted).

## 7. Before / after (all 21 measured pages)

| Role      | Page                      | Before ms | After ms | Stmts | DB ms before → after | HTML KB before → after |
| --------- | ------------------------- | --------: | -------: | ----: | -------------------- | ---------------------- |
| guest     | `/jobs`                   |        58 |       55 |     4 | 1 → 0.9              | 944 → 944              |
| guest     | `/jobs?q=engineer`        |        56 |       54 |     4 | 1.9 → 1.8            | 947.1 → 947.1          |
| guest     | `/jobs?q=React`           |        69 |       68 |     4 | 52.5 → 51.9          | 67.5 → 67.5            |
| guest     | `/jobs?location=Baku`     |        53 |       52 |     4 | 1.5 → 1.3            | 946.2 → 946.2          |
| guest     | `/jobs?q=zzzz-no-match`   |        71 |       68 |     4 | 53.2 → 51.5          | 67.5 → 67.5            |
| guest     | `/companies`              |       142 |       29 |     1 | 1 → 0.2              | 3,117 → 516            |
| guest     | `/jobs/seed-job-2`        |        15 |       16 |     8 | 0.4 → 0.4            | 76 → 76                |
| candidate | `/candidate/dashboard`    |        31 |       27 |    21 | 1.9 → 1.8            | 142.5 → 142.5          |
| candidate | `/candidate/applications` |        33 |       33 |     8 | 2.2 → 1.8            | 385.5 → 385.5          |
| candidate | `/notifications`          |        24 |       25 |     7 | 2.6 → 2.7            | 229.2 → 229.2          |
| candidate | `/candidate/analytics`    |        36 |       34 |    13 | 1.8 → 1.9            | 184.6 → 184.6          |
| recruiter | `/recruiter/dashboard`    |        33 |       34 |    21 | 19.2 → 17.3          | 151.3 → 151.3          |
| recruiter | `/recruiter/jobs`         |       720 |       92 |     8 | 34 → 28.7            | 17,810.9 → 1,254       |
| recruiter | `/recruiter/applications` |        60 |       63 |    11 | 13.8 → 14.3          | 795.1 → 795.1          |
| recruiter | `/recruiter/analytics`    |        48 |       61 |    15 | 4.8 → 8.2            | 325.6 → 325.6          |
| recruiter | `/recruiter/companies`    |        26 |       25 |     6 | 1.4 → 1.5            | 321.1 → 321.1          |
| admin     | `/admin`                  |        31 |       32 |    17 | 15.1 → 15.4          | 96.2 → 96.2            |
| admin     | `/admin/users`            |        19 |       20 |     5 | 0.5 → 0.5            | 206.2 → 206.2          |
| admin     | `/admin/jobs`             |        20 |       20 |     6 | 1.8 → 1.8            | 206.1 → 206.1          |
| admin     | `/admin/companies`        |        19 |       19 |     5 | 0.7 → 0.7            | 204.2 → 204.2          |
| admin     | `/admin/analytics`        |        86 |       80 |    29 | 106.8 → 115.2        | 441.5 → 441.5          |
