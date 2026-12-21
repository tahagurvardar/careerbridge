# Phase 3 — Functional verification and browser E2E report

- Branch: `engineering/phase-3-e2e` (from the Phase 2 checkpoint `8f02644`).
- Nothing was pushed, merged or deployed. All data is synthetic (`@e2e.example.test`).

## 1. How the suite runs

`npm run test:e2e` (`scripts/run-e2e.ts`) builds an isolated environment per run and tears it down afterwards:

| Piece           | What it is                                                                                                                                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database        | Disposable PostgreSQL container (unique compose project, synthetic credentials), all 16 migrations applied, removed with its volumes on exit.                                                                                       |
| Application     | The real **production build** served by `next start` (not the dev server), so the shipped CSP, headers and bundles are what the browser sees.                                                                                       |
| HTTPS           | Throwaway self-signed certificate behind a loopback TLS proxy (the production build requires an https origin).                                                                                                                      |
| Private storage | The app's real S3 driver (SigV4 client) against an in-process S3-compatible endpoint on loopback (`e2e/support/fake-s3.mjs`). It does not verify signatures.                                                                        |
| Email           | A loopback-only `capture` delivery driver writes messages to a temp directory. It refuses to start unless the origin is loopback, no `VERCEL_ENV` is set and a capture dir is configured (unit-tested). No real email is ever sent. |
| Browser         | `@playwright/test` (one new dev dependency) driving the installed Google Chrome. One worker, serial journey over shared synthetic state.                                                                                            |
| Client IP       | Each browser session pins its own `x-forwarded-for`, so the per-IP rate limiter behaves as in production without sessions draining each other.                                                                                      |

## 2. Result

`npm run test:e2e` → **exit 0, 31 passed, 0 failed, 0 skipped, 0 flaky** (about 100 s). Chrome console **errors and warnings** and CSP `securitypolicyviolation` events are asserted empty across the journeys.

## 3. Coverage (spec → behavior verified)

| Spec                        | Verified in the real browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `01-smoke`                  | Landing page served under the CSP header, hydrates, zero console output.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `02-candidate-auth`         | Registration via the UI, role stored as CANDIDATE; weak/mismatched/duplicate input refused without leaks; verification email link verifies, replay harmless; tampered link shows failure and the **resend** form issues a working link; sign-out revokes the session; wrong password and unknown user look identical; **rate limit engages** (10 sign-ins/min/IP); password recovery end to end: forgot form, identical message for unknown address (nothing mailed), reset link works once, other session revoked, old password dead, replay refused, malformed token never reaches the form. |
| `03-candidate-profile-cv`   | Profile, skills (case-insensitive duplicate refused), education, experience; hostile website URL refused; CV upload validation (fake PDF and wrong type refused), private storage, owner downloads exact bytes with `no-store`/`attachment` headers, guests and other candidates get the same 404, replace keeps one current CV and keeps the previous version.                                                                                                                                                                                                                                |
| `04-recruiter-company-jobs` | Recruiter registration and profile, company created private (404 to guests) then published, slug stable on edit; incomplete draft cannot be published; three jobs created with skills, published; published job cannot lose required content; closing removes it from discovery immediately; a second recruiter gets 404 on every company/job URL of the first and sees none of its data.                                                                                                                                                                                                      |
| `05-discovery-apply`        | Public search by keyword/skill, location, workplace and employment type with URL state, empty state, hostile query strings as plain text, closed jobs absent; guest sees sign-in-to-apply; save/unsave jobs; incomplete profile and recruiter cannot apply; apply with CV attached; **two simultaneous submissions create exactly one application**; re-apply blocked; withdraw is final.                                                                                                                                                                                                      |
| `06-pipeline-interviews`    | Recruiter reviews profile, cover letter, CV download (access logged); private notes add/edit/delete with retained history; only legal status transitions offered, history recorded; foreign recruiter 404 on application, notes history and CV; interview validation, schedule, candidate accept, reschedule resets to pending, decline, cancel is final, events recorded; offer → hired locks the application; candidate in-app notification; secret-protected cron dispatch (401 without/with wrong secret) then captured emails, none containing meeting URLs.                              |
| `07-admin-authorization`    | Guests redirected from every protected area; wrong roles bounced to their own dashboard; cross-origin callback target ignored; auth API refuses role/sign-up/admin routes over HTTP; admin dashboard, lists, analytics; suspend/restore user (sessions revoked, sign-in refused, then restored), hide/restore company and job with public effect, six immutable audit events; admins cannot apply or use recruiter areas and have no moderation control on admin accounts; another candidate gets 404 on applications and interviews.                                                          |
| `08-responsive-links-csp`   | 10 public pages: status 200, no CSP violations; every internal link found returns < 400; branded 404; four locales render distinct localized pages; neutral URLs redirect to a locale; 390 px viewport has no horizontal overflow on public and candidate pages, mobile menu works; every role's primary navigation loads with no console output.                                                                                                                                                                                                                                              |

Screenshots (real pages, 1280×800 unless named mobile) are in `docs/assets/e2e/` (28 files), for example `landing-desktop.png`, `job-search-all.png`, `candidate-dashboard-profile.png`, `recruiter-application-review.png`, `interview-schedule-form.png`, `admin-dashboard.png`, `admin-audit-log.png`, `jobs-mobile.png`, `mobile-navigation.png`.

## 4. Defects found and fixed

| #   | Finding (reproduced in Chrome)                                                                                                                                                                                                                                                                                                             | Fix                                                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **CSP violation on every page with a validated form** (`/login`, `/register`, ...): zod 4 probes `new Function("")`; blocked by our own CSP (no `unsafe-eval`) and reported as `securitypolicyviolation` even though the throw is caught. Harmless functionally but would flood any CSP reporting endpoint. Found by the E2E CSP listener. | `src/instrumentation-client.ts` sets `z.config({ jitless: true })` before hydration (zod's documented strict-CSP setting). Re-run shows zero violations on every page. |
| 2   | Chrome warning on every page: `Unrecognized feature: 'browsing-topics'` from the Permissions-Policy header.                                                                                                                                                                                                                                | Removed the retired feature; unit test added so it cannot return.                                                                                                      |
| 3   | E2E tooling only: the runner's TLS proxy ran in the same process as `spawnSync` and stalled; fixed by async spawn. A teardown race (error after headers sent) made the runner exit 1 despite green tests; fixed.                                                                                                                           | `scripts/run-e2e.ts`                                                                                                                                                   |

Checked and found **not** to be defects (no change): rejected job edits and form errors use `aria-live` status text rather than `role="alert"`; the Suspend/Hide buttons are intentionally disabled until a reason is chosen; the CV form blocks non-PDF files client-side and re-validates server-side.

## 5. Other changes

- `@playwright/test` (devDependency), `playwright.config.ts`, `e2e/**`, `scripts/run-e2e.ts`, `package.json` script `test:e2e`, `.gitignore` entries for Playwright output.
- `createCaptureEmailProvider` in `src/features/email/server/provider.ts` (+ `tests/email/capture-provider.test.ts`, 7 tests). The production environment validator still requires the Resend driver, so the capture driver cannot be configured for a real deployment.

## 6. Verification (checkpoint)

| Command                                                 | Exit          | Result                                  |
| ------------------------------------------------------- | ------------- | --------------------------------------- |
| `npm test`                                              | 0             | 55 files, 508 passed                    |
| `npm run test:integration:local`                        | 0             | 19 files, 223 passed, 0 skipped         |
| `npm run test:e2e`                                      | 0             | 31 passed, 0 failed, 0 skipped, 0 flaky |
| `npm run lint` / `typecheck` / `format:check` / `build` | 0 / 0 / 0 / 0 |                                         |
| `npm audit` / `npm audit --omit=dev`                    | 0 / 0         | 0 vulnerabilities                       |
| `git diff --check`                                      | 0             |                                         |

No `careerbridge-it*` containers, networks or volumes remained.

## 7. Limits (not verified)

- Chrome only; no Firefox/WebKit run, no automated accessibility (axe) audit, no visual-regression baselines.
- The E2E mail driver, fake S3 and loopback TLS proxy replace real services: **real email delivery, real S3 storage and production proxy/IP trust remain unverified launch gates.**
- The admin fixture is registered through the UI and promoted by SQL in the disposable database; the `admin:bootstrap` script itself is not exercised.
- `admin_audit_event` is immutable by application design only; there is no database trigger preventing a privileged `UPDATE`.
- Remote CI has not run any of this; no workflow runs the browser suite yet.
