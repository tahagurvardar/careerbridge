# Test and security evidence

Final numbers are recorded in `docs/audits/phase-5-portfolio-release-report.md` (exact commands, exit codes, totals) and per phase in the reports below. This page explains what each layer proves and where its limits are.

## Test layers

| Layer        | Command                                     | What it proves                                                                                                 | Totals at the Phase 5 checkpoint              |
| ------------ | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Unit         | `npm test`                                  | Pure rules, schemas, localized validation, headers, providers, tooling guards                                  | 508 tests, 55 files                           |
| Integration  | `npm run test:integration:local`            | Real PostgreSQL: migrations, ownership scoping, transactions, concurrency, token lifecycle, rate-limit storage | 226 tests, 20 files, 0 skipped, 16 migrations |
| Browser E2E  | `npm run test:e2e`                          | Real Chrome against the production build: every role's journey, CSP, responsive layout, links, console output  | 35 tests, 0 skipped                           |
| Performance  | `npm run perf:measure -- <label>`           | Statement counts and latency per page on a 20,000-job synthetic dataset                                        | `docs/audits/data/phase-4-perf-*.json`        |
| Static       | `npm run lint`, `typecheck`, `format:check` | Source quality                                                                                                 | exit 0                                        |
| Supply chain | `npm audit`, `npm audit --omit=dev`         | Known advisories                                                                                               | 0 vulnerabilities                             |

Isolation: integration and E2E runs create a uniquely named Docker Compose project with a synthetic database on a free loopback port, pass child processes only synthetic configuration, and remove their containers, networks and volumes afterwards (verified after each run).

## Security evidence

| Property                                                                 | Evidence                                                                                                                                                                        |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Roles cannot be chosen or changed by users                               | `tests/auth/role-security.integration.test.ts`, E2E `07` (auth API refuses role/sign-up/admin routes)                                                                           |
| Vertical and horizontal privilege escalation, IDOR, cross-company access | `tests/security/authorization-matrix.integration.test.ts` (every denial also asserts the data is unchanged); E2E `04`, `06`, `07`                                               |
| Concurrent state changes are safe                                        | `tests/security/job-lifecycle-concurrency.integration.test.ts`; duplicate and concurrent application tests; E2E two-tab submission                                              |
| Reset and verification tokens                                            | `tests/auth/account-recovery.integration.test.ts`: single use, expiry, replay, tamper, hashed at rest, sessions revoked, concurrent redemption, enumeration-identical responses |
| Rate limiting across instances                                           | Same file: a second auth instance sees the first one's counter; rows expire after the window                                                                                    |
| Origin/CSRF protection                                                   | Explicitly enabled (Better Auth disables it under `NODE_ENV=test`), tested with an untrusted origin and a foreign callback URL                                                  |
| Security headers and CSP                                                 | `tests/operations/security-headers.test.ts`; Chrome violation listener over every public and role page in E2E `08`                                                              |
| Private documents                                                        | E2E `03`/`06`: owner and owning recruiter only, uniform 404 otherwise, `no-store` and attachment headers                                                                        |
| No real email is ever sent                                               | Loopback-only capture driver, refused on public origins and any Vercel environment (`tests/email/capture-provider.test.ts`)                                                     |

## Honest limits

- Everything above ran locally. Remote CI, deployment and production behaviour were not exercised for Phases 2–5.
- Real email delivery, real S3 storage, the production proxy's client-IP header and the CSP on the deployed host are unverified.
- No penetration test, load test, automated accessibility audit or non-Chrome browser run.
- Audit-log immutability is enforced by application design only.

## Reports

- `docs/audits/phase-1-foundation-report.md`
- `docs/audits/phase-2-security-report.md`
- `docs/audits/phase-3-functional-e2e-report.md`
- `docs/audits/phase-4-architecture-performance-report.md`
- `docs/audits/phase-5-portfolio-release-report.md`
- `docs/audits/engineering-progress.md`
