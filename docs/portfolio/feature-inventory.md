# Verified feature inventory

Every row names the automated evidence that exercises the feature. **Browser E2E** means a Playwright spec in `e2e/` ran it in real Chrome against the production build with a disposable database. **Integration** means a test in `tests/**/*.integration.test.ts` ran against real PostgreSQL. **Unit** means database-free Vitest.

"Verified" here means _verified locally in an isolated environment_. Nothing in this inventory is verified against production, a real email provider, or real cloud storage (see [launch gates](#launch-gates)).

| Area      | Feature                                                                | Browser E2E          | Integration                                     | Unit                                 | Notes                                                                               |
| --------- | ---------------------------------------------------------------------- | -------------------- | ----------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| Auth      | Candidate and Recruiter registration, role allow-list                  | `02`, `04`           | `auth/role-security`                            | `auth/roles`, `auth/schemas`         | Admin cannot be self-registered; role cannot be updated through auth APIs           |
| Auth      | Sign-in, sign-out, session revocation                                  | `02`                 | `auth/role-security`                            | `auth/logging`                       | Database-backed sessions                                                            |
| Auth      | Rate limiting (sign-in 10/min, reset 5/15 min, resend 5/15 min per IP) | `02`                 | `auth/account-recovery`                         | —                                    | Stored in PostgreSQL, shared across instances; relies on a trusted client-IP header |
| Auth      | Email verification, replay, tamper and expiry handling                 | `02`                 | `auth/account-recovery`                         | `auth/account-recovery`              | Real delivery unverified                                                            |
| Auth      | Resend verification link                                               | `02`                 | `auth/account-recovery`                         | —                                    | Identical answer for known/unknown addresses                                        |
| Auth      | Password reset (single use, 30 min, hashed at rest, sessions revoked)  | `02`                 | `auth/account-recovery`                         | `auth/account-recovery`              | Real delivery unverified                                                            |
| Auth      | Opt-in verification enforcement with deployment guard                  | —                    | `auth/account-recovery`                         | `auth/verification-enforcement`      | Off by default                                                                      |
| Candidate | Profile: headline, location, bio, links, skills, education, experience | `03`                 | `candidate-profile`                             | `candidate-profile/*`                |                                                                                     |
| Candidate | CV upload, validation, private download, replace, previous versions    | `03`, `06`           | `candidate-documents`                           | `candidate-documents/*`, `storage/*` | E2E uses the real S3 driver against a local S3-compatible stand-in                  |
| Candidate | Job search and filters                                                 | `05`                 | `jobs`                                          | `jobs/*`, `applications/search`      | Newest 60 matches, no paging                                                        |
| Candidate | Saved jobs                                                             | `05`                 | `saved-jobs`                                    | `saved-jobs/*`                       |                                                                                     |
| Candidate | Apply, duplicate and concurrent-duplicate prevention, withdraw         | `05`                 | `applications`                                  | `applications/*`                     | Two simultaneous submissions create one application                                 |
| Candidate | Interview list, accept, decline                                        | `06`                 | `interviews`                                    | `interviews/*`                       |                                                                                     |
| Candidate | Notifications and email preferences                                    | `06` (notifications) | `notifications`, `email`                        | `notifications/*`, `email/*`         | Preference UI itself not browser-tested                                             |
| Recruiter | Profile, company create/edit/publish, stable slug                      | `04`                 | `recruiter-company`                             | `recruiter-company/*`                |                                                                                     |
| Recruiter | Company team: invitations, promote, demote, transfer, last-owner rule  | —                    | `company-team`, `security/authorization-matrix` | `company-team/*`                     | **No browser E2E**                                                                  |
| Recruiter | Job create, edit, publish, close, archive, required-skill rules        | `04`                 | `jobs`, `security/job-lifecycle-concurrency`    | `jobs/*`                             | No reopen transition exists                                                         |
| Recruiter | Public company page lists its open jobs                                | `04`                 | —                                               | —                                    | Added in Phase 5 (previously a placeholder)                                         |
| Recruiter | Applicant pipeline, legal transitions, status history                  | `06`                 | `applications`                                  | `applications/lifecycle`             |                                                                                     |
| Recruiter | Private notes with immutable revision history                          | `06`                 | `application-notes`                             | `application-notes/*`                |                                                                                     |
| Recruiter | Interviews: schedule, conflicts, reschedule, cancel, complete          | `06`                 | `interviews`                                    | `interviews/*`                       |                                                                                     |
| Recruiter | CV download for own applicants only, access logged                     | `06`                 | `candidate-documents`                           | —                                    |                                                                                     |
| Admin     | Overview, users/companies/jobs lists                                   | `07`, `08`           | `admin`                                         | `admin/*`                            |                                                                                     |
| Admin     | Suspend/restore users, hide/restore companies and jobs, audit log      | `07`                 | `admin`                                         | `admin/moderation`                   | Audit immutability is by application design, not a database trigger                 |
| Platform  | Role and cross-company isolation (IDOR)                                | `04`, `06`, `07`     | `security/authorization-matrix`                 | —                                    |                                                                                     |
| Platform  | Email outbox, retries, dead letters, cron dispatch                     | `06`                 | `email`                                         | `email/*`, `operations/cron`         | Capture driver locally; Resend in production (unverified)                           |
| Platform  | Analytics (candidate, recruiter, admin)                                | pages load (`08`)    | `analytics`                                     | `analytics/*`                        | Figures not asserted in a browser                                                   |
| Platform  | Four locales (en, tr, az, ru), routing, validation                     | `08`                 | —                                               | `i18n/*`                             | Full editorial review unverified                                                    |
| Platform  | Security headers and CSP                                               | `01`, `08`           | —                                               | `operations/security-headers`        | No violations observed in Chrome                                                    |
| Platform  | Responsive layout (390 px) and mobile navigation                       | `08`                 | —                                               | —                                    | Chrome only                                                                         |
| Platform  | Bounded list queries                                                   | pages load           | `performance/list-bounds`                       | —                                    |                                                                                     |

## Not implemented

- Job reopening after close.
- EmailOutbox operator UI.
- Public Terms and Privacy pages (registration requires accepting them).
- Password change and email change for signed-in users.
- Job recommendations and any AI features (explicitly out of scope).

## Launch gates

1. Real email delivery (Resend sender, key, domain) verified end to end, then optionally enable verification enforcement.
2. Trusted client-IP header on the production host (rate limiting keys on it).
3. Browser check of the CSP on the deployed host.
4. Real S3-compatible private storage verified.
5. Legal pages published.
6. Remote CI run of the full suite including the browser suite (not yet in the workflow).
