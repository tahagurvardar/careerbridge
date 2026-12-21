# Test and security evidence

Final numbers are recorded in `docs/audits/phase-6-release-readiness-report.md` (exact commands, exit codes, totals) and per phase in the reports below. This page explains what each layer proves and where its limits are.

## Test layers

| Layer         | Command                                     | What it proves                                                                                                                                                 | Verified totals (Phase 6 checkpoint)                         |
| ------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Unit          | `npm test`                                  | Pure rules, schemas, localized validation, headers, providers, tooling guards                                                                                  | 558 tests, 59 files                                          |
| Integration   | `npm run test:integration:local`            | Real PostgreSQL: migrations, ownership scoping, transactions, concurrency, token lifecycle, rate-limit storage, pagination, invitation email ownership         | 245 tests, 22 files, 0 skipped, 17 migrations                |
| Browser E2E   | `npm run test:e2e`                          | Real Chrome against the production build: every role's journey, CSP, responsive layout, links, console output, pagination, invitations, axe accessibility scan | 45 tests, 11 specs, 0 skipped, 0 flaky                       |
| Accessibility | axe-core in E2E `08c`                       | WCAG 2.0/2.1 A + AA automated rules across 58 page/theme views                                                                                                 | 0 violations (`docs/audits/data/phase-6-accessibility.json`) |
| Performance   | `npm run perf:measure -- <label>`           | Statement counts and latency per page on a 20,000-job synthetic dataset                                                                                        | `docs/audits/data/phase-4-perf-*.json`                       |
| Load          | `npm run load:test -- <label>`              | autocannon against the production build on a disposable database: latency percentiles, req/s, error rate, CPU/RSS/DB connections                               | `docs/audits/data/phase-6-load-local.json`                   |
| Static        | `npm run lint`, `typecheck`, `format:check` | Source quality                                                                                                                                                 | exit 0, 0 errors (3 warnings fixed)                          |
| Supply chain  | `npm audit`, `npm audit --omit=dev`         | Known advisories                                                                                                                                               | 0 vulnerabilities                                            |

Isolation: integration and E2E runs create a uniquely named Docker Compose project with a synthetic database on a free loopback port, pass child processes only synthetic configuration, and remove their containers, networks and volumes afterwards (verified after each run).

## Security evidence

| Property                                                                 | Evidence                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Roles cannot be chosen or changed by users                               | `tests/auth/role-security.integration.test.ts`, E2E `07` (auth API refuses role/sign-up/admin routes)                                                                                                                                      |
| Vertical and horizontal privilege escalation, IDOR, cross-company access | `tests/security/authorization-matrix.integration.test.ts` (every denial also asserts the data is unchanged); E2E `04`, `06`, `07`                                                                                                          |
| Concurrent state changes are safe                                        | `tests/security/job-lifecycle-concurrency.integration.test.ts`; duplicate and concurrent application tests; E2E two-tab submission                                                                                                         |
| Password-reset tokens (single use)                                       | `tests/auth/account-recovery.integration.test.ts`: consumed on first use, replay refused, expiry, hashed at rest, sessions revoked, other outstanding links deleted, concurrent redemption has one winner, enumeration-identical responses |
| Email-verification tokens (stateless, **not** single use)                | Same file: signed token valid until it expires; reuse is an idempotent no-op; tampered, foreign-signed and expired tokens refused; foreign callback URL refused                                                                            |
| Rate limiting across instances                                           | Same file: a second auth instance sees the first one's counter; rows expire after the window                                                                                                                                               |
| Origin/CSRF protection                                                   | Explicitly enabled (Better Auth disables it under `NODE_ENV=test`), tested with an untrusted origin and a foreign callback URL                                                                                                             |
| Security headers and CSP                                                 | `tests/operations/security-headers.test.ts`; Chrome violation listener over every public and role page in E2E `08`                                                                                                                         |
| Private documents                                                        | E2E `03`/`06`: owner and owning recruiter only, uniform 404 otherwise, `no-store` and attachment headers                                                                                                                                   |
| No real email is ever sent                                               | Loopback-only capture driver, refused on public origins and any Vercel environment (`tests/email/capture-provider.test.ts`)                                                                                                                |
| Invitations require a verified email address                             | `tests/security/invitation-email-ownership.integration.test.ts`; E2E `08b`: unverified accounts cannot see, accept or decline invitations, and an unverified invitee is indistinguishable from an unknown address                          |
| Client IP configuration fails closed on bad input                        | `tests/auth/client-ip-config.test.ts` (invalid header names, malformed or trust-everything CIDRs rejected); `tests/auth/rate-limiter.integration.test.ts` (forged chains, trusted proxies, platform header)                                |
| Short-lived auth state is bounded                                        | `tests/operations/maintenance-route.test.ts` (401 before DB without the cron secret); `tests/auth/rate-limiter.integration.test.ts` (prune deletes only expired state; uses the `lastRequest` index)                                       |

## Honest limits

- Everything above ran locally. Remote CI, deployment and production behaviour were not exercised for Phases 2–6.
- Real email delivery, real S3 storage, the production proxy's client-IP header and the CSP on the deployed host are unverified.
- The accessibility evidence is an automated axe-core scan only (58 page/theme views, WCAG 2.0/2.1 A and AA rules); it is not a manual keyboard or screen-reader audit, and no non-Chrome browser was run.
- The load test ran locally with the generator, application and PostgreSQL on one machine for 15 seconds per scenario at 10 and 50 connections; its numbers do not establish production capacity.
- No penetration test, visual-regression baseline, coverage threshold or job reopen transition exists.
- Audit-log immutability is enforced by application design only.
- Terms of Service and Privacy Policy pages are still absent; `docs/legal/terms-and-privacy-requirements.md` records the gap and owner decisions.

## Reports

- `docs/audits/phase-1-foundation-report.md`
- `docs/audits/phase-2-security-report.md`
- `docs/audits/phase-3-functional-e2e-report.md`
- `docs/audits/phase-4-architecture-performance-report.md`
- `docs/audits/phase-5-portfolio-release-report.md`
- `docs/audits/phase-6-release-readiness-report.md`
- `docs/audits/engineering-progress.md`
