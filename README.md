# CareerBridge

CareerBridge is a production-oriented hiring platform for Candidates,
Recruiters, and platform Admins. It combines job discovery, structured
applications, private Company workspaces, interviews, notifications, analytics,
moderation, and four-locale delivery in one server-first Next.js application.

- Production: <https://careerbridge-puce.vercel.app>
- Languages: English, Turkish, Azerbaijani, and Russian
- [Final release-readiness & portfolio audit](docs/final-release-readiness-audit.md)
- [Product specification](docs/product-spec.md)
- [Architecture](docs/architecture.md)
- [Portfolio pack: case study, diagrams, feature inventory, evidence](docs/portfolio/README.md)

> **Hardening status (Phases 2-6, local only):** account recovery, email verification, shared rate limiting, a CSP, concurrency fixes, server-side pagination, a 45-test browser suite (including an axe accessibility scan), a 558-test unit suite, a 245-test integration suite and an isolated load test were built and verified in isolated local environments. **None of it is deployed, and remote CI has not run it.** Real email delivery, real object storage, the production proxy's client-IP header and the CSP on a deployed host remain unverified launch gates, and Terms/Privacy pages are still absent.

> **Release status (production deployment, earlier audit):** The production deployment and public smoke suite are live.
> Candidate registration, login, dashboard access, and signed-out Candidate route
> protection have been manually verified. Recruiter Company/Job creation, the
> Application/Interview journey, Admin production flows, real-recipient email
> delivery, and recurring dispatcher ownership remain **UNVERIFIED**. Present
> CareerBridge as a substantial production-oriented portfolio project, not yet as
> a fully production-ready hiring service.

## Screenshots

Real pages from the production build running in an isolated local environment (disposable PostgreSQL, synthetic users, no real email). They show local rendering of synthetic journeys, not production usage. Captured by `e2e/09-portfolio-screenshots.spec.ts`; the full gallery with captions is in [docs/portfolio/screenshots](docs/portfolio/screenshots/README.md).

| Candidate dashboard                                                                      | Job search                                                           |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| ![Candidate dashboard](docs/portfolio/screenshots/10-candidate-dashboard.png)            | ![Job search](docs/portfolio/screenshots/02-job-search.png)          |
| **Recruiter application review**                                                         | **Admin moderation overview**                                        |
| ![Recruiter application review](docs/portfolio/screenshots/23-recruiter-application.png) | ![Admin overview](docs/portfolio/screenshots/30-admin-dashboard.png) |

## Highlights

- Candidate and Recruiter registration with a server-owned role allow-list
- Database-backed sessions and server authorization on every protected surface
- Candidate profiles, Saved Jobs, versioned CVs, Applications, Interviews,
  notifications, and private analytics
- Recruiter profiles, multi-Company membership, Jobs, applicant pipelines,
  private notes, Interviews, team invitations, and analytics
- Admin moderation with immutable audit history
- Email verification (opt-in enforcement), single-use password reset, and
  database-backed rate limiting
- A real-browser E2E suite over the production build with isolated, synthetic
  infrastructure
- Transactional email outbox with idempotent claiming, retries, and dead letters
- Four-locale routes, validation, metadata, and event-time delivery
- Controlled Vercel deployment, isolated PostgreSQL integration tests, production
  environment validation, health checks, and read-only smoke tooling

## Verification legend

- **Implemented** — source code and routes exist.
- **Automated-tested** — unit and/or isolated integration coverage exists.
- **Manually verified** — the named production behavior was directly exercised.
- **UNVERIFIED** — implemented or documented, but not exercised in the current
  production audit.

## Feature matrix

| Area                                             | Implementation | Automated evidence                                              | Production evidence                                                       |
| ------------------------------------------------ | -------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Public localized pages                           | Implemented    | Locale, routing, metadata, header, and smoke tests              | Public smoke **PASS**                                                     |
| Candidate registration/login/dashboard           | Implemented    | Auth schema, role, logging, and integration tests               | Manual **PASS**                                                           |
| Signed-out Candidate route denial                | Implemented    | Central session/role guards                                     | Manual **PASS**                                                           |
| Candidate profile/Saved Jobs/documents/analytics | Implemented    | Unit and integration tests                                      | **UNVERIFIED** beyond dashboard                                           |
| Recruiter profile/Company/team                   | Implemented    | Unit and integration tests                                      | **UNVERIFIED**                                                            |
| Job publish/close/archive lifecycle              | Implemented    | Unit and integration tests                                      | **UNVERIFIED**; reopening is absent                                       |
| Candidate Application/Recruiter pipeline         | Implemented    | Unit and integration tests                                      | **UNVERIFIED**                                                            |
| Interview scheduling/responses                   | Implemented    | Unit and integration tests                                      | **UNVERIFIED**                                                            |
| Notifications/preferences                        | Implemented    | Unit and integration tests                                      | **UNVERIFIED**                                                            |
| Email outbox/dispatcher                          | Implemented    | Provider, dispatcher, and integration tests                     | Recipient delivery and recurring Cron **UNVERIFIED**                      |
| Admin moderation/audit/analytics                 | Implemented    | Unit and integration tests                                      | **UNVERIFIED**                                                            |
| Four-locale product surface                      | Implemented    | Dictionary, validation, routing, formatting, and delivery tests | Locale roots smoke **PASS**; full browser/editorial matrix **UNVERIFIED** |

Synthetic production data used during prior verification has been cleaned up. The
current audit does not create replacement data.

## Architecture

CareerBridge is a single Next.js 16 App Router application. Server Components own
reads and page authorization; Server Actions own validated mutations; small Client
Components are limited to interactive forms and controls. Prisma and providers are
initialized lazily so builds do not require live infrastructure.

```mermaid
flowchart LR
  Browser[Localized browser UI]
  App[Next.js App Router]
  Server[Server Components and Actions]
  Auth[Better Auth]
  Domains[Domain services]
  DB[(PostgreSQL via Prisma)]
  Storage[Private object storage]
  Outbox[Email outbox and dispatcher]

  Browser --> App
  App --> Server
  Server --> Auth
  Server --> Domains
  Auth --> DB
  Domains --> DB
  Domains --> Storage
  Domains --> Outbox
```

Key trust boundaries:

- Navigation is presentation only; protected pages and mutations revalidate the
  session and exact role on the server.
- Domain reads and writes are Candidate-, ownership-, membership-, or Admin-scoped.
- Public Job/Company queries share publication and moderation predicates.
- History, notifications, and email intent commit atomically where required.
- CV objects stay private and download only through a re-authorizing route.
- Production diagnostics avoid secret and private-payload output.

See [docs/architecture.md](docs/architecture.md) for the domain model and access
matrices.

## Repository structure

```text
careerbridge/
├── src/
│   ├── app/          # Routes, Route Handlers, metadata, and styles
│   ├── components/   # Shared layout and UI primitives
│   ├── features/     # Domain UI, rules, reads, and mutations
│   ├── generated/    # Generated Prisma client; do not edit
│   ├── i18n/         # Routing, dictionaries, formatting, and SEO
│   └── lib/          # Auth, Prisma, storage, environment, infrastructure
├── prisma/           # Schema and source-controlled migrations
├── tests/            # Unit and isolated integration suites
├── scripts/          # Validation, operational, and smoke commands
├── docs/             # Product, architecture, deployment, operations, roadmap
└── .github/workflows # CI and controlled production deployment
```

## Technology

- Next.js 16, React 19, and TypeScript
- Tailwind CSS 4, shadcn/ui, and Radix UI
- PostgreSQL, Prisma 7, and Better Auth
- Zod and React Hook Form
- Vitest unit and isolated PostgreSQL integration tests
- Vercel, Neon-oriented PostgreSQL, private S3-compatible storage, and Resend

## Local setup

### Prerequisites

- Node.js 20.19+, 22.12+, or 24+ (Prisma 7.10 compatibility range); Node 22.23.1 is pinned in `.nvmrc`
- npm
- A dedicated development PostgreSQL database, isolated from production and tests

### Install

```bash
npm ci
```

Create an untracked local environment file:

```powershell
Copy-Item .env.example .env
```

Configure values without committing or printing them. The template contains names
only.

| Group          | Variables                                                | Development policy                        |
| -------------- | -------------------------------------------------------- | ----------------------------------------- |
| Application    | `APP_BASE_URL`                                           | Local application origin                  |
| Database       | `DATABASE_URL`, `DIRECT_URL`                             | Development database only                 |
| Authentication | `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`                  | Local origin and dedicated local secret   |
| Documents      | `DOCUMENT_STORAGE_DRIVER`, `DOCUMENT_STORAGE_LOCAL_ROOT` | Local driver is development/test only     |
| Email          | `EMAIL_DELIVERY_DRIVER` and related `EMAIL_*` names      | Prefer the non-network development driver |
| Integration    | `RUN_DATABASE_INTEGRATION_TESTS`, `TEST_DATABASE_URL`    | Dedicated test database only              |

Generate Prisma code, apply development migrations, and start the app:

```bash
npm run prisma:generate
npm run prisma:migrate:dev
npm run dev
```

Open <http://localhost:3000>. Never run development migration, seed, bootstrap, or
cleanup commands against production.

### Development Admin

Admin is not a public registration role. The guarded bootstrap requires documented
`ADMIN_BOOTSTRAP_*` values, a dedicated database, and
`ADMIN_BOOTSTRAP_ENABLED=true`:

```bash
npm run admin:bootstrap
```

It is development-only and refuses known production environments.

## Testing

| Command                                      | Purpose                                        | Production data                   |
| -------------------------------------------- | ---------------------------------------------- | --------------------------------- |
| `npm test`                                   | Database-free unit tests                       | Never                             |
| `npm run test:integration:local`             | Disposable Docker PostgreSQL integration suite | Never                             |
| `npm run test:integration`                   | Explicit isolated PostgreSQL integration tests | Never                             |
| `npm run test:e2e`                           | Chrome E2E over the production build, isolated | Never                             |
| `npm run perf:measure -- <label>`            | Seeded per-page statement and latency report   | Never                             |
| `npm run load:test -- <label>`               | Isolated autocannon load test (latency, rps)   | Never                             |
| `npm run lint`                               | ESLint                                         | Never                             |
| `npm run typecheck`                          | Next.js type generation and TypeScript         | Never                             |
| `npm run format:check`                       | Prettier check                                 | Never                             |
| `npm run build`                              | Production build                               | Build-safe through lazy providers |
| `npm run smoke:production -- <https-origin>` | Read-only public checks                        | Read-only                         |

`npm run test:integration:local` starts the loopback-only PostgreSQL service from
`compose.yaml` on a temporary filesystem, applies migrations to the synthetic
`careerbridge_test` database, runs every integration file, verifies that none were
skipped, and removes the container. Each run uses a unique Compose project name,
auto-selects a free loopback port unless `CAREERBRIDGE_TEST_DB_PORT` is set, and
passes only synthetic test configuration to child processes instead of inheriting
application, auth, email, storage, or deployment variables. Failed runs still remove
only their own container, volume, and network. `npm run test:integration` is the lower-level
command: it requires `RUN_DATABASE_INTEGRATION_TESTS=true` and a loopback
`TEST_DATABASE_URL` whose database name ends in `_test`, and it fails loudly
instead of silently skipping when either is absent. Migration helpers refuse any
non-loopback host or non-`_test` database name.

CI runs Prisma generation/validation, unit tests, dependency audit, lint, typecheck,
formatting, and build. Its integration job provisions a temporary PostgreSQL service
container with a health check, verifies the migration target is synthetic before
applying migrations, runs the integration suite, and asserts that all integration
files executed with zero skipped tests. An `e2e` job was added to the workflow for the
authenticated browser suite (45 tests across 11 specs, bundled Chromium, disposable
PostgreSQL service container, temp screenshot directory, no secrets); it has not yet
run on GitHub because the branch is unpushed. There is no coverage threshold.
Latest local totals: 558 unit, 245 integration, 45 browser tests, all passing; see
[test and security evidence](docs/portfolio/evidence.md) and the
[Phase 6 release-readiness report](docs/audits/phase-6-release-readiness-report.md).

## Production deployment

Canonical production: <https://careerbridge-puce.vercel.app>

The controlled workflow checks out an exact commit, installs the lockfile, validates
the pulled Production environment, runs quality gates, builds a prebuilt artifact,
applies source-controlled migrations only after build success, deploys that artifact,
and runs the read-only smoke suite.

```bash
npm run smoke:production -- https://careerbridge-puce.vercel.app
```

Smoke covers the locale redirect, four locale roots, robots, sitemap, readiness, and
security headers. It does not prove authenticated roles, provider delivery, private
document authorization, or browser accessibility.

Read [deployment](docs/deployment.md) and the
[operations runbook](docs/operations-runbook.md) before production work.

## Accessibility, localization, SEO, and security

Implemented foundations include landmarks, a skip link, focus styles, labeled
controls, keyboard-aware role selection, mobile-menu focus restoration, responsive
layouts, light/dark themes, localized document language, canonical alternates,
robots/sitemap generation, server authorization, secure production cookies,
conservative headers, rate limits, redacted logs, and private document delivery.

Implemented since: a Content Security Policy (no violations observed in Chrome across
every public and role page), authenticated browser E2E for all three roles, an
automated axe-core accessibility scan (58 page/theme views, 0 violations, recorded in
`docs/audits/data/phase-6-accessibility.json`), server-side pagination on job search,
the company directory and recruiter jobs, and an isolated autocannon load test.
Still required: manual keyboard/screen-reader/four-locale QA, Core Web Vitals
baselines, a CSP check on the deployed host, and production verification of the
multi-role flows.

## Limitations and roadmap

- Email verification and password reset exist and are tested locally, but real
  delivery is **UNVERIFIED**, and verification is not enforced by default.
- Recruiter Company/Job and Application/Interview journeys are verified in a local
  browser suite only; the production journeys are **UNVERIFIED**.
- Admin, private CV, Notification, Analytics, and full localization production QA
  remain **UNVERIFIED**.
- Arbitrary-recipient email delivery and recurring Cron ownership are **UNVERIFIED**.
- There is no EmailOutbox operational UI, Job reopen, or password/email change for
  signed-in users. Job search, the company directory and recruiter job lists are
  server-paginated; other lists retain bounded caps or existing pagination.
- Registration requires accepting Terms and Privacy, but public `/terms` and
  `/privacy` routes and policy documents are not yet published.
- Alert ownership and restore/rotation drills remain; performance was measured on one
  machine with a 20,000-job synthetic dataset, and the load test ran on the same
  machine as app and database (numbers describe that environment, not production
  capacity).
- Job recommendations and AI assistance are deferred; AI makes no hiring decisions.

See the [final release-readiness & portfolio audit](docs/final-release-readiness-audit.md)
and the [roadmap](docs/roadmap.md).

## Portfolio use

CareerBridge is suitable for job applications as evidence of full-stack architecture,
authorization, relational modeling, testing, localization, delivery workflows, and
production-operations thinking. Describe it as a **production-oriented portfolio
application with a live verified Candidate path**. Do not call skipped Recruiter,
Application, Interview, Admin, email, or Cron workflows production-verified.

## Documentation

- [Portfolio pack](docs/portfolio/README.md): case study, diagrams, feature inventory, evidence
- [Local installation and review guide](docs/local-development.md)
- [Deployment, release notes and rollback](docs/deployment.md)
- [Engineering progress and phase reports](docs/audits/engineering-progress.md)
- [Final release-readiness & portfolio audit](docs/final-release-readiness-audit.md) (earlier audit)
- [Product specification](docs/product-spec.md)
- [Architecture](docs/architecture.md)

## License and copyright

Copyright © 2026 Taha Gürvardar. All rights reserved.

This repository is **source-available for portfolio review, employment
evaluation, and educational inspection — it is not open source**. No
permission is granted to copy, modify, distribute, sublicense, sell, deploy,
host, commercially exploit, or create derivative works from the original
source code, documentation, designs, branding, or other original materials
without prior written permission from the copyright holder. See the
[LICENSE](LICENSE) file for the full terms.

No registered trademark claim is made over the "CareerBridge" name or any
related branding. Third-party libraries, frameworks, assets, and dependencies
remain subject to their own respective licenses.
