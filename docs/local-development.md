# Local installation and review guide

Two ways to run CareerBridge locally. Both use only free, local tooling and synthetic data. Never point either at a production database.

## Prerequisites

- Node.js 20.19+, 22.12+ or 24+ (`.nvmrc` pins 22.23.1) and npm
- Docker (for the disposable PostgreSQL)
- Google Chrome (the browser suite drives the installed Chrome; no browser download)
- `openssl` on the PATH (Git for Windows provides one) — used by the E2E runner for a throwaway self-signed certificate

```bash
git clone https://github.com/tahagurvardar/careerbridge.git
cd careerbridge
npm ci
```

## A. Review the real app in an isolated environment (recommended)

This is the path verified in Phases 3–5. It builds the production bundle, starts a disposable PostgreSQL container, a loopback HTTPS proxy and local stand-ins for object storage and email, then holds the environment open for you to browse.

```bash
npm run test:e2e -- --hold
```

When it prints `HOLD {...}`, open the `E2E_BASE_URL` it shows (`https://127.0.0.1:<port>`; accept the self-signed certificate warning). The environment lasts one hour or until you stop the process, then removes its containers, networks and volumes.

- Register Candidate and Recruiter accounts through the UI. Admin is not a public role: promote an account in the throwaway database, e.g. `update "user" set role = 'ADMIN' where email = '...'` using the `E2E_DATABASE_URL` from the `HOLD` line.
- "Emails" are written as JSON files in `E2E_MAIL_DIR`; open the verification or reset link from there. Nothing is sent.
- CV uploads go through the real S3 driver to a local stand-in endpoint.

Run the whole browser suite instead: `npm run test:e2e` (about 4 minutes including the build; `--skip-build` reuses an existing build).

## B. Conventional development server

1. Create a development database that is not production and not the test database. A quick local one: `docker compose up -d postgres` starts PostgreSQL on `127.0.0.1:55432` (`careerbridge_test`, in-memory storage, data is lost when the container stops).
2. Copy `.env.example` to `.env` and fill in (names only are in the template):

   | Variable                          | Local value                            |
   | --------------------------------- | -------------------------------------- |
   | `APP_BASE_URL`, `BETTER_AUTH_URL` | `http://localhost:3000`                |
   | `DATABASE_URL`, `DIRECT_URL`      | your local PostgreSQL URL              |
   | `BETTER_AUTH_SECRET`              | a long random value generated locally  |
   | `DOCUMENT_STORAGE_DRIVER`         | `local` (development only)             |
   | `EMAIL_DELIVERY_DRIVER`           | `log` (prints a notice, sends nothing) |

3. Apply migrations and start:

   ```bash
   npm run prisma:generate
   npm run prisma:migrate:dev
   npm run dev
   ```

   Open <http://localhost:3000>. With the `log` email driver the verification and reset links are not shown anywhere; use path A when you need to follow them.

Path B (the dev server) was not re-run in Phase 5; it is documented from the existing setup.

## Verification commands

| Command                                                                      | Purpose                                                     |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `npm test`                                                                   | Unit tests                                                  |
| `npm run test:integration:local`                                             | Integration tests on a disposable PostgreSQL                |
| `npm run test:e2e`                                                           | Browser suite against the production build                  |
| `npm run perf:measure -- <label>`                                            | Seeded performance measurement (writes `docs/audits/data/`) |
| `npm run load:test -- <label>`                                               | Isolated load test (writes `docs/audits/data/`)             |
| `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build` | Static checks and build                                     |
| `npm audit`, `npm audit --omit=dev`                                          | Dependency advisories                                       |

## Cleanup

The runners remove their own Docker resources, even on failure. If a run is killed abruptly, list leftovers with `docker ps -a --filter name=careerbridge-it` and remove only those.
