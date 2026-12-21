# Phase 6 — Release readiness report

- Branch: `engineering/phase-5-portfolio` (continues from checkpoint `88c9582`).
- Scope: close the locally actionable Phase 5 gaps — server-side pagination, invitation email ownership, client-IP trust configuration, auth-state retention/maintenance, browser pagination/invitation coverage, automated accessibility, load testing, browser E2E in the CI workflow, rendered/validated diagrams, and refreshed reports/evidence.
- Nothing was pushed, merged, deployed, or changed on `main`. All verification ran locally against disposable synthetic databases; no production data or credentials were used.
- Earlier uncommitted work on the branch (approximately 81 files at takeover) was preserved and extended, not reset or discarded.

## 1. Summary

Phase 6 is **complete for local gates** and **not ready for public launch**. All local automated checks pass: 558 unit tests, 245 PostgreSQL integration tests, 45 browser E2E tests, an axe-core scan over 58 page/theme views with zero violations, and a 12-run autocannon load test with zero errors or timeouts. The browser suite now has an isolated `e2e` job in `.github/workflows/ci.yml`, and the Mermaid diagrams were validated and rendered locally.

The remaining blockers require remote CI or real production services: a green GitHub Actions run (including the new browser job), real email delivery, real object storage, production proxy/client-IP trust, a deployed-host CSP check, owner-approved Terms and Privacy pages, maintenance-cron scheduling, and manual accessibility/localization QA. A local Linux Docker attempt earlier in this workstream passed 39 of 45 browser tests before the container ran out of memory; it was not re-run locally, and GitHub Actions will be the authoritative Linux verification.

## 2. What changed since Phase 5

| Area                      | Change                                                                                                                                                                                                                                                                                | Key files / evidence                                                                                                                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pagination                | Hard caps replaced by server-side pagination: public job search 24/page, public company directory 24/page, recruiter jobs 25/page. Shared bounded page parsing (`1..1000`, clamps out-of-range requests to the last page, preserves filters) and Previous/Next links in four locales. | `src/lib/pagination.ts`, `src/components/shared/list-pagination.tsx`, page/data modules, `tests/lib/pagination.test.ts`, `tests/performance/pagination.integration.test.ts` (replaces staged deletion of `list-bounds.integration.test.ts`), `e2e/08b-pagination-invitations.spec.ts` |
| Invitation ownership      | Company invitations now require a verified email: an unverified account cannot see, accept or decline invitations, and an unverified target is treated like an unknown address (no existence leak). Invitations page shows a verify-first prompt.                                     | `src/features/company-team/server/{data,mutations,actions}.ts`, `src/app/[locale]/recruiter/invitations/page.tsx`, `tests/security/invitation-email-ownership.integration.test.ts`, `e2e/08b`                                                                                         |
| Client IP / rate limiting | Configurable client-IP headers and trusted proxy CIDRs with startup validation (rejects invalid names, malformed CIDRs and trust-everything ranges); forwarded headers passed through server actions so limits do not collapse into one bucket.                                       | `src/lib/env/server.ts`, `src/lib/auth-config.ts`, `src/features/auth/server/auth-request.ts`, `tests/auth/client-ip-config.test.ts`, `tests/auth/rate-limiter.integration.test.ts`                                                                                                   |
| Auth-state retention      | Protected `GET /api/internal/maintenance/cron` prunes rate-limit rows older than one hour and expired sessions/verifications; index on `rateLimit.lastRequest` keeps pruning cheap.                                                                                                   | `src/features/auth/server/maintenance.ts`, `src/app/api/internal/maintenance/cron/route.ts`, `prisma/migrations/20260721120000_rate_limit_retention_index/`, `tests/operations/maintenance-route.test.ts`, `tests/auth/rate-limiter.integration.test.ts`                              |
| Accessibility             | axe-core WCAG 2.0/2.1 A + AA scan across guest, candidate, recruiter and admin views in light and dark themes. Fixed admin `<dl>` markup and a redundant home accessible name; scan records 58 views, 0 violations.                                                                   | `e2e/08c-accessibility.spec.ts`, `docs/audits/data/phase-6-accessibility.json`, `src/app/[locale]/admin/page.tsx`, `src/app/[locale]/page.tsx`                                                                                                                                        |
| Load test                 | Isolated autocannon harness on the production build with disposable PostgreSQL and the 20,000-job synthetic dataset; 6 scenarios at 10 and 50 connections, 15 s each (12 runs), sampling server CPU/RSS and PostgreSQL connections.                                                   | `scripts/load-test.ts`, `scripts/support/*`, `scripts/run-e2e.ts --load`, `docs/audits/data/phase-6-load-local.json`                                                                                                                                                                  |
| CI                        | New `e2e` job: PostgreSQL 16 service container, synthetic-database guard before migrations, bundled Chromium with system libraries, production build behind loopback TLS proxy/fake S3/capture mail, temp screenshot root, artifact upload even on failure, no secrets.               | `.github/workflows/ci.yml`, `tests/operations/workflows.test.ts`, `e2e/support/browser.ts`, `scripts/run-e2e.ts`                                                                                                                                                                      |
| Diagrams                  | All five Mermaid sources validated and rendered locally with Mermaid 11.4.1 via a local tool outside the repo; SVG and PNG copies written next to sources. Embedded architecture block resynchronised.                                                                                | `scripts/validate-diagrams.mjs`, `docs/portfolio/diagrams/*.{mmd,svg,png}`, `docs/portfolio/diagrams.md`                                                                                                                                                                              |
| Legal status              | Documented what the software actually does, owner/counsel decisions, and follow-up engineering once approved texts exist. **No legal text was drafted.**                                                                                                                              | `docs/legal/terms-and-privacy-requirements.md`                                                                                                                                                                                                                                        |
| Screenshots / evidence    | Refreshed E2E and portfolio screenshots for the pagination/accessibility UI; updated README, deployment, local-development, progress log, Phase 5 report, portfolio README, evidence, feature inventory and case study with exact new totals.                                         | `docs/assets/e2e/*`, `docs/portfolio/*`, `docs/audits/*`                                                                                                                                                                                                                              |

## 3. Final verification

Environment: Windows (win32 10.0.26300 x64), Node v24.22.3, npm 11.19.1, Docker 29.10.1 (Linux containers). Commands ran sequentially, one at a time, to avoid memory exhaustion.

| Command                            | Exit | Result                                                                  |
| ---------------------------------- | ---: | ----------------------------------------------------------------------- |
| `npm test`                         |    0 | 59 files, **558 passed**, 0 failed                                      |
| `npm run test:integration:local`   |    0 | 22 files, **245 passed**, 0 skipped, 17 migrations applied              |
| `npm run test:e2e -- --skip-build` |    0 | 11 specs, **45 passed**, 0 failed, 0 skipped, 0 flaky (2.7 min)         |
| axe scan inside E2E `08c`          |    0 | 58 page/theme views, 0 views with violations                            |
| `npm run load:test -- local`       |    0 | 12 runs, 12,251 requests, 0 errors/timeouts                             |
| `npm run lint`                     |    0 | 0 errors, 0 warnings                                                    |
| `npm run typecheck`                |    0 | passed                                                                  |
| `npm run format:check`             |    0 | all files formatted                                                     |
| `npm run build`                    |    0 | production build succeeded (Next.js 16.5.3, 153 static pages generated) |
| `npm audit`                        |    0 | 0 vulnerabilities                                                       |
| `npm audit --omit=dev`             |    0 | 0 vulnerabilities                                                       |
| `git diff --check`                 |    0 | no whitespace errors                                                    |

Totals: 558 + 245 + 45 = **848 automated tests**, all passing locally. E2E ran with `E2E_SCREENSHOT_ROOT` set to a temp directory; the generated accessibility JSON matched the checked-in evidence (58 views, 0 violations). No `careerbridge-it*` containers, networks or volumes remained after the runs.

Fixes made during this session: removed three unused imports surfaced by ESLint (`src/app/[locale]/companies/page.tsx`, `src/app/[locale]/page.tsx`), and made the load-test/accessibility JSON writers emit a trailing newline so Prettier passes reproducibly.

## 4. Load test results

File: `docs/audits/data/phase-6-load-local.json`.

| Scenario                        | Connections | req/s | p50 / p99 (ms) | Error rate | Server CPU (% of one core) | Peak RSS (MB) | DB conns peak total / active |
| ------------------------------- | ----------: | ----: | -------------- | ---------: | -------------------------: | ------------: | ---------------------------: |
| guest: job search (no filter)   |          10 |    55 | 165 / 460      |         0% |                       101% |           638 |                       11 / 4 |
| guest: job search (no filter)   |          50 |    56 | 897 / 1,237    |         0% |                       113% |           772 |                       11 / 1 |
| guest: job search (text filter) |          10 |    55 | 164 / 444      |         0% |                       100% |           769 |                       11 / 1 |
| guest: job search (text filter) |          50 |    53 | 939 / 1,301    |         0% |                       110% |           775 |                       11 / 1 |
| guest: job detail               |          10 |   110 | 81 / 351       |         0% |                        97% |           785 |                       11 / 1 |
| guest: job detail               |          50 |   119 | 406 / 715      |         0% |                       108% |           782 |                       11 / 1 |
| guest: company directory        |          10 |    81 | 110 / 384      |         0% |                       102% |           769 |                       11 / 1 |
| guest: company directory        |          50 |    83 | 596 / 897      |         0% |                       114% |           770 |                       11 / 1 |
| candidate: dashboard            |          10 |    70 | 131 / 411      |         0% |                        99% |           786 |                       11 / 1 |
| candidate: dashboard            |          50 |    72 | 665 / 1,120    |         0% |                       101% |           784 |                       11 / 1 |
| recruiter: job list (paginated) |          10 |    32 | 235 / 1,275    |         0% |                        66% |           783 |                       11 / 1 |
| recruiter: job list (paginated) |          50 |    31 | 1,549 / 2,336  |         0% |                        74% |           799 |                       11 / 8 |

All 12,251 requests returned 2xx; 0 errors, 0 timeouts, 0 5xx. Peak application RSS was 799 MB; PostgreSQL peaked at 11 connections (8 active), within the configured `max_connections=100` and the pg default pool of 10 plus the harness's sampling connection.

Caveats: generator, Next.js server and PostgreSQL share one Ryzen 5 3500X / 16 GB machine; the app is hit directly over loopback HTTP, not through the TLS proxy; each scenario runs 15 seconds with no sustained soak. Numbers describe this environment only and are **not** production capacity guarantees. The recruiter job list is the slowest scenario (pagination count + page queries on 400 companies / 20,000 jobs), and 50 connections raises p50 to ~1.5 s on that route.

## 5. Accessibility evidence

File: `docs/audits/data/phase-6-accessibility.json`.

- Tool: axe-core via `@axe-core/playwright`, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`.
- Coverage: 58 page/theme views — guest public/auth/error/localized pages (including dark theme), candidate pages, recruiter pages, admin pages.
- Result: 0 pages with any violation (serious or critical); E2E fails on any serious/critical violation.
- Limits: automated rules catch only a subset of accessibility issues. Manual keyboard navigation, screen-reader and four-locale editorial QA remain pending; Chrome is the only browser exercised.

## 6. CI and Linux status

- `.github/workflows/ci.yml` now contains an `e2e` job alongside quality and integration jobs. Contract tests assert the job uses a disposable PostgreSQL service container, runs the synthetic-database guard before migrating, installs bundled Chromium, writes artifacts to `runner.temp`, uploads reports even on failure, and contains no repository secrets or production endpoints.
- Remote GitHub Actions has **not run** because the branch is unpushed.
- Earlier local Linux Docker attempt in this workstream: **39 of 45 E2E tests passed** before the container ran out of memory. It was not repeated locally; a full green Linux run remains to be obtained on GitHub Actions. Windows E2E (45/45) passed in this verification session.

## 7. Uncommitted-file audit and checkpoint scope

- `.serena/` is local agent-tooling state (config/cache) and is intentionally **not** committed; it remains untracked and is already listed in `.prettierignore`.
- Secret-pattern scan across all modified/untracked text files found no live credentials, private keys or real connection strings — only synthetic local test fixtures (`careerbridge_test`, synthetic passphrase, `ci.example.test`).
- `package.json`/`package-lock.json` changes are limited to dev dependencies `@axe-core/playwright` and `autocannon` and the `load:test` script; `npm audit` reports 0 vulnerabilities.
- `tests/performance/list-bounds.integration.test.ts` was already staged as deleted; its replacement `tests/performance/pagination.integration.test.ts` is stronger (walks every page, checks filters and cross-actor isolation) and is included in the checkpoint.
- Rendered diagrams (`*.svg`, `*.png`) are included as static documentation artifacts; no scripts or external references were found in the SVGs.
- Refreshed screenshots under `docs/assets/e2e/` and `docs/portfolio/screenshots/` contain synthetic test data only.
- `docs/legal/terms-and-privacy-requirements.md` contains no legal text and records the unresolved launch gate.
- Checkpoint commit is local only on `engineering/phase-5-portfolio`; no push, merge, deploy or `main` change.

## 8. Remaining blockers and launch gates

1. **Remote CI unverified:** push the branch and obtain a green GitHub Actions run, including the new `e2e` job (45 tests, 11 specs). Local Linux Docker attempt was incomplete (39/45, memory exhaustion).
2. **Legal pages absent:** Terms of Service and Privacy Policy are not published, while registration requires accepting them; owner/counsel decisions and implementation steps are recorded in `docs/legal/terms-and-privacy-requirements.md`. Acceptance is not persisted.
3. **Production email unverified:** Resend delivery, sender/domain configuration and the optional `AUTH_REQUIRE_EMAIL_VERIFICATION` rollout have not been tested against a real provider.
4. **Production storage unverified:** real S3-compatible private storage has not been exercised (local E2E uses the real S3 driver against a fake loopback endpoint).
5. **Production client-IP trust unverified:** configurable headers/trusted proxies exist and are tested locally, but the real host/proxy header must be configured and verified; otherwise rate limiting can be bypassed or collapse into one bucket.
6. **Deployed-host CSP check:** CSP is implemented and tested locally with zero violations in Chrome, but not checked on the deployed origin; it still permits `'unsafe-inline'` for scripts/styles.
7. **Maintenance cron not scheduled:** `/api/internal/maintenance/cron` exists and is protected, but production scheduling/authenticated invocation is unverified.
8. **Manual accessibility/localization/browser QA:** automated axe scan passed; manual keyboard/screen-reader/four-locale review and non-Chrome browsers remain undone.
9. **Load evidence is single-machine only:** no production capacity or soak test exists.
10. **Other product gaps:** no job reopen, no signed-in password/email change, no account deletion/export, some secondary lists remain capped, shared JS (~246 KB gzip) unanalyzed, audit immutability is application-level only, no penetration test or coverage threshold. Mermaid rendering on GitHub itself has not been visually checked.

## 9. Engineering score (strict rubric)

| Category                      |     Max |  Score | Basis                                                                                                                                                                                                                                                                                              |
| ----------------------------- | ------: | -----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture and code quality |      25 |     22 | Cohesive feature modules, actor-scoped queries, typed validation, real-DB testable data layer, shared pagination, bounded auth-state retention, validated client-IP config. Deductions: type-level cycles, no boundary enforcement, thin observability.                                            |
| Functional correctness        |      20 |     18 | All roles and team invitations exercised in Chrome; lifecycle race, placeholder, pagination and invitation-ownership gaps fixed. Deductions: no job reopen, absent legal pages, no signed-in password/email change, some capped lists, Chrome only.                                                |
| Tests and CI                  |      20 |     18 | 848 local automated tests, axe scan, load test, browser job added to CI. Deductions: remote CI unrun, local Linux attempt incomplete (39/45), no coverage threshold.                                                                                                                               |
| Security                      |      15 |     13 | RBAC matrix, token lifecycle, shared rate limiting, client-IP/proxy validation, invitation ownership, CSP, CSRF evidence locally. Deductions: production proxy/email/CSP unverified, registration enumeration while enforcement off, `'unsafe-inline'`, app-level audit immutability, no pen test. |
| Performance                   |      10 |      8 | Measured per-page improvements and 12-run load evidence with zero errors and bounded resources. Deductions: single-machine load, unanalyzed 246 KB shared JS, heavy admin analytics, no production capacity data.                                                                                  |
| Documentation                 |      10 |      9 | Complete reports, evidence, inventory, case study, legal requirements note, rendered/validated diagrams. Deductions: GitHub rendering/dev-server path unverified, manual accessibility QA pending.                                                                                                 |
| **Total**                     | **100** | **88** | Target 90 not reached; gap is primarily remote/production verification and legal/product decisions.                                                                                                                                                                                                |

**Verdict:** release-ready for a remote verification pass and portfolio review; **not** ready for a public production launch until the launch gates in section 8 are closed.
