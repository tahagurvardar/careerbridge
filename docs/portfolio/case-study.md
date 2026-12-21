# CareerBridge — technical case study

CareerBridge is a three-role hiring platform (Candidate, Recruiter, Admin) built as a single server-first Next.js 16 application on PostgreSQL. This document explains what was built, the engineering decisions behind it, and, as importantly, what was found wrong and what is still unproven. Nothing here claims production traffic, customers or revenue: the project has none.

## 1. Problem and scope

Hiring tools are mostly forms over relational data with sharp authorization rules: a candidate's CV must reach only the company they applied to, a recruiter must never see another company's pipeline, and two people clicking at the same time must not corrupt state. The goal was to build that surface end to end and to prove the rules hold, not just to render screens.

Scope: registration and account recovery; candidate profile, CV and applications; companies, jobs, team membership, application pipeline, private notes and interviews for recruiters; moderation with an audit trail for admins; notifications and transactional email; four languages.

## 2. Architecture

See [diagrams](diagrams.md) for the system architecture, database relationships and the three role workflows.

- **One deployable.** Server Components read data and authorize every request; Server Actions perform validated mutations; client components are limited to interactive forms. There is no separate API service, which keeps authorization in one place.
- **Feature modules** (`src/features/*`) own their schemas, pure rules, scoped reads and mutations. Mutation and data functions receive the Prisma client as an argument, so the same code runs in the app and in integration tests against a real database.
- **Authorization is data-scoped.** Queries include the actor in the `where` clause (`candidateId`, company OWNER membership, admin role) instead of fetching a record and checking afterwards, so a record outside your scope is indistinguishable from a missing one (404).
- **Better Auth** provides database sessions and password hashing. The HTTP surface is allow-listed to three paths; credential flows go through server actions that call Better Auth's handler so its origin and rate-limit middleware stays active.
- **Transactional email outbox**: email intent is written in the same transaction as the business change, dispatched later with idempotent claiming, retries and dead letters. Account emails (verification and reset links) are the exception: they carry a secret, so they go straight to the provider and are never stored.
- **Private CV storage** behind a provider-agnostic interface (local for development, S3-compatible with a hand-written SigV4 client for production); downloads go through a route that re-authorizes each request.

## 3. Decisions worth explaining

| Decision                                                                                                   | Why                                                                             | Trade-off                                                                                   |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Scope queries by actor instead of check-after-fetch                                                        | Removes a whole class of IDOR mistakes; denial is uniform                       | Slightly more verbose queries                                                               |
| Compare-and-set on state changes (`updateMany ... where status = X`) plus unique constraints               | Correct under concurrency without table locks                                   | Callers must handle a `CONFLICT` result                                                     |
| Serializable transactions with bounded retry only where invariants span rows (last owner, slug allocation) | Prevents write skew                                                             | Retries on contention                                                                       |
| Verification email sent but **not enforced** by default                                                    | Production email delivery was never verified; enforcing would lock accounts out | Unowned addresses can register until the flag is enabled                                    |
| Rate limiter state in PostgreSQL                                                                           | The in-memory store is per serverless instance, so limits multiply with scale   | One extra query per auth request; keyed on client IP, so a trusted proxy header is required |
| Opt-in enforcement refuses to start without real email config                                              | A misconfigured flag cannot lock everyone out                                   | One more guard to maintain                                                                  |

## 4. What testing found

The test pyramid is 558 unit tests, 245 integration tests against real PostgreSQL and 45 browser tests in real Chrome against the production build (11 specs, including an axe-core accessibility scan over 58 page/theme views with zero violations), plus a reproducible autocannon load test and a seeded per-page performance harness. The interesting part is what they caught:

1. **A real race in job lifecycle** (Phase 2). `publish` and `archive` could run concurrently, both pass their own transition check and the later write could resurrect an archived job as published. Reproduced with a failing test first (three failures), fixed with compare-and-set, regression test kept.
2. **No account recovery and no email verification.** Implemented with hashed single-use reset tokens, signed expiring (stateless, reusable until expiry) verification links, session revocation, identical responses for known and unknown addresses, and rate limits; replay, expiry, tampering, concurrency and enumeration are all tested.
3. **Rate limiting that did not scale out.** Replaced with a shared database store; a test proves a second server instance sees the first one's counter.
4. **A CSP violation on every form page, found only in a real browser** (Phase 3). Zod's runtime `new Function` probe is blocked by a strict CSP. Unit tests cannot see this; the browser suite's violation listener did.
5. **A retired Permissions-Policy feature** logged a Chrome warning on every page.
6. **Unbounded lists** (Phase 4). Measured on a 20,000-job dataset: a recruiter's job list took 720 ms and 17.8 MB, the public company directory 142 ms and 3.1 MB. Bounded and re-measured: 92 ms / 1.25 MB and 29 ms / 0.5 MB.
7. **A placeholder** ("Job listings coming next") on the public company page, shown even for companies with open jobs. Replaced with the real listing.
8. **Lists that still had no paging, and hard caps that hid data** (Phase 6). The Phase 4 caps on recruiter jobs, job search and the company directory became server-side pagination (25 / 24 / 24 per page) with count queries, clamped page numbers and preserved filters; integration tests walk every page and prove nothing is lost, duplicated or leaked across actors, and browser tests exercise the controls and hostile `?page=` values.
9. **An invitation-ownership gap under optional verification.** Because email verification is not enforced at sign-in by default, an unverified account registered with someone else's address could see and accept that address's company invitation. Invitations now require a verified email on create, list, accept and decline; an unverified target is indistinguishable from an unknown address. The browser and integration suites cover the behaviour, and the UI offers a resend-verification prompt.
10. **Accessibility defects found by the automated scan.** The admin overview wrapped `<dt>/<dd>` pairs in cards without a valid `<dl>` structure, and a decorative home link exposed a redundant accessible name. Fixed, then re-scanned across all roles and themes: 58 views, 0 violations. Automated checks do not replace manual keyboard and screen-reader review.
11. **Operational hardening:** client-IP header/trusted-proxy configuration validated at startup, a `rateLimit.lastRequest` index, and a protected maintenance cron route that prunes expired rate-limit rows, sessions and verification records.
12. Two experiments that **did not** help and were reverted: trigram indexes for search and a lighter zod import. Recording negative results is part of the evidence.

The load test drives 6 scenarios at 10 and 50 connections for 15 seconds each (12 runs) against the production build on a disposable, 20,000-job dataset: 12,251 requests, 0 errors/timeouts, 31–119 req/s, p50 81–1,549 ms and p99 351–2,336 ms; the single Node process peaked at 114% of one core, 799 MB RSS and 11 PostgreSQL connections (8 active). Generator, app and database shared one machine, so these describe that environment, not production capacity.

## 5. Engineering practices

- Every claim in the docs maps to a named test or measurement; unverified items are labelled **UNVERIFIED** rather than omitted.
- The isolated test environments strip all application secrets from child processes and refuse non-loopback or non-synthetic databases.
- The browser suite uses a loopback mail-capture driver that cannot be enabled on a public origin or any Vercel environment, so no real email is ever sent.
- Commits are small, phased and independently verified (`docs/audits/engineering-progress.md`).

## 6. Limitations (honest)

- Phases 2–6 were developed and verified locally only: nothing from them has been deployed, and there is no remote CI result for this work. The browser CI job was added but has not run on GitHub; a local Linux Docker attempt passed 39 of 45 tests before the container ran out of memory.
- Real email delivery, real cloud storage and the production proxy/IP behaviour are unverified. Client-IP header and trusted-proxy configuration is implemented and unit/integration tested, but not confirmed on the deployed host.
- Chrome only; the automated axe scan is not a manual keyboard/screen-reader audit. The load test is single-machine; per-page latencies are single-user on one machine.
- No job reopening, no legal pages (Terms and Privacy are not published although registration requires accepting them), no signed-in password/email change, and no account deletion/export. Search and main lists are paginated, while some other lists remain capped rather than paged.
- Shared first-load JavaScript is about 246 KB gzip on every page; an attempt to reduce it did not work and a proper bundle analysis was not done.
- The Mermaid diagrams were validated and rendered locally with a local Mermaid build (SVG/PNG checked in), but rendering on GitHub has not been visually confirmed.

## 7. What I would do next

Run the browser suite and load test in CI and obtain a green remote run, publish owner-approved legal pages, verify email delivery and enable verification enforcement, verify the production client-IP/proxy configuration and CSP, add a bundle analysis, and complete manual accessibility/localization QA. Keyset pagination is a reasonable next step if tables grow well beyond the synthetic 20,000-job dataset.
