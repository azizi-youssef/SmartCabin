# SmartCabin

Multi-tenant clinic management SaaS for independent doctors and private clinics in Nador, Morocco (French and Arabic).
It is administrative software only: no diagnosis, triage or medical recommendations.

> **Status:** in development. Not deployed, and no real patient data anywhere.
> What is built, and when, is in [docs/CHANGELOG.md](docs/CHANGELOG.md). The phase plan is in [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md).

## Repository

| Path | Contents |
| --- | --- |
| `src/app/[locale]/` | Pages, under `/fr` or `/ar` (see [Routes](#routes)) |
| `src/app/api/` | Route handlers: waiting-room screen data, notification worker |
| `src/modules/` | Business modules: data access (RLS), Server Actions, module UI |
| `src/shared/ui/` | Design system components. See [docs/UI_UX_GUIDELINES.md](docs/UI_UX_GUIDELINES.md) |
| `src/styles/globals.css` | Design tokens (CSS variables → Tailwind theme) |
| `messages/` | French and Arabic dictionaries |
| `supabase/migrations/` | Version-controlled SQL migrations (forward-only, additive; see [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md)) |
| `supabase/seed.sql` | Synthetic local development data. Never real patient data |
| `tests/db/` | Database integration tests: RLS, tenant isolation, booking rules, concurrency |
| `tests/e2e/` | End-to-end tests (Playwright): a real browser on the production build and the local stack |
| `.github/workflows/ci.yml` | CI (see [Quality checks](#quality-checks)) |
| `docs/` | Requirements, architecture, domain model, security, design system. Start with [docs/README.md](docs/README.md) |

### Routes

Every page is under a locale prefix: `/fr/...` or `/ar/...`.

| Route | For | Purpose |
| --- | --- | --- |
| `/sign-in`, `/sign-up`, `/mfa`, `/forgot-password`, `/reset-password` | Staff | Email sign-in and TOTP |
| `/onboarding` | New owners | Create the clinic (pending platform approval) |
| `/invite` | Invited staff | Accept an invitation |
| `/w/[clinicSlug]` | Clinic staff | Clinic workspace |
| `/print/[clinicSlug]/invoices/[invoiceId]` | Clinic staff | Invoice print view |
| `/patient/sign-in` | Patients | Sign-in with an SMS code |
| `/me` | Patients | Patient portal: appointments, queue status |
| `/c/[slug]` | Public | Clinic booking page |
| `/medecins` | Public | Doctor directory |
| `/display` | Waiting-room screen | Queue display (screen token in the URL fragment) |
| `/platform` | Platform admins | Clinics, plans, subscriptions |
| `/design-system` | Developers | Component gallery (development only) |

## Prerequisites

- Node.js 22.23.3+ or 24.20+ (`engines` in `package.json`; older releases have outdated Moroccan time zone data), pnpm 12
- Docker Desktop (local Supabase)

## Getting started

```bash
pnpm install
cp .env.example .env.local   # app settings; the publishable key comes from `pnpm stack:status`
```

Before the first `pnpm stack:start`, create `supabase/.env.local` (git-ignored). The Supabase CLI reads it by itself.
It must hold `SUPABASE_AUTH_CAPTCHA_SECRET`, because `supabase/config.toml` requires it.
To sign in as a patient locally, also add the phone-login overrides. Both are documented in `.env.example`.

```bash
pnpm stack:start   # local Supabase (Postgres, Auth, API); needs Docker
pnpm db:reset      # migrations + development seed (local only)
pnpm stack:status  # copy the publishable key into .env.local
pnpm dev           # http://localhost:3000
```

- Without a configured backend, the app still runs and shows explicit "service unavailable" states (never sample data).
- The component gallery is at `/fr/design-system` (development only).
- Local accounts and their password are listed at the top of `supabase/seed.sql`. They are local-only values.
- Owners, admins and accountants must set up an authenticator app (TOTP) at first sign-in, before they reach the workspace.
- Patient sign-in works locally only with the test number of `[auth.sms.test_otp]` in `supabase/config.toml`. No SMS is sent.

### Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Development server on port 3000 |
| `pnpm build` / `pnpm start` | Production build / serve it on port 3000 |
| `pnpm stack:start` | Local Supabase, without the services the app does not use (Studio, Realtime, Storage and others) |
| `pnpm stack:status` | Local URLs and keys |
| `pnpm db:stop` | Stop the local stack (data is kept) |
| `pnpm db:reset` | Rebuild the local database: every migration, then the seed |
| `pnpm db:types` | Regenerate `src/shared/lib/supabase/database.types.ts` from the local database. Run it after a migration |
| `pnpm db:lint` | Lint the SQL of the local database |

## Quality checks

```bash
pnpm exec next typegen   # once after cloning: generates next-env.d.ts and .next/types (git-ignored)
pnpm typecheck
pnpm lint
pnpm test                # unit and component tests
pnpm test:db             # database integration tests
pnpm build
```

`pnpm test:db` starts its own throw-away embedded PostgreSQL 17 with a Supabase shim, so it needs no Docker.
To run it against the local stack instead, set `TEST_DATABASE_URL` in the shell (value in `.env.example`) after `pnpm db:reset`.

CI (GitHub Actions) runs the same steps, in this order, on pushes to `main` and on pull requests that target it. It does not run the end-to-end suite yet (see below).

### End-to-end tests

A real browser (Chromium) drives the **production build** against the **local Supabase stack** and its development seed. Nothing talks to a hosted project.

```bash
pnpm stack:start                      # local Supabase (Docker), migrations and seed applied
pnpm build                            # the build under test; the suite refuses a build older than the sources
pnpm exec playwright install chromium # once: about 330 MB in the user profile
pnpm test:e2e                         # starts `next start` on port 3101 unless one already answers
pnpm test:e2e:report                  # opens the HTML report of the last run
```

- **What it covers:** public pages (fr and ar, 375 px, 404, security headers, the HttpOnly session cookie), the receptionist's menu, the walk-in patient → queue → consultation → invoice → payment path across two sessions, and two-step verification (TOTP) for an owner and for a doctor opening the medical record. The suite computes the authenticator codes itself from the secret the enrollment form shows (`tests/e2e/helpers/totp.ts`, checked against the RFC 6238 vectors).
- **What it changes in the local database:** each run adds one patient named `Test E2E…` with its appointment, invoice and payment in the demo clinic Centre Médical Démo Riad. The two MFA specs enroll an authenticator on `owner.riad` and `dr.karim` and remove it afterwards (direct `delete` on `auth.mfa_factors`, restricted to `@example.test` accounts), so the seed accounts end as they began. The dashboard spec adds two appointments for `dr.karim` 40 days ahead and cancels them again (appointment history is append-only: the rows stay, cancelled, and each run leaves two more).
- **Browser:** the suite uses the Chromium that Playwright downloads for its own version. To use the Chrome or Edge already installed instead (nothing to download, browser version not pinned), set `E2E_BROWSER_CHANNEL` to `chrome` or `msedge`: in PowerShell, `$env:E2E_BROWSER_CHANNEL = 'chrome'`.
- **Opt-in tools** (skipped unless their variable is set, so the normal run writes nothing): `SHOT_LABEL=before|after` (and `SHOT_ACCOUNT`) with `tests/e2e/dashboard-shots.spec.ts` writes full-page screenshots of the dashboard to `docs/screenshots/`; `LH_COOKIE_FILE=<path>` with `tests/e2e/lighthouse-session.spec.ts` writes the session cookies of a seeded account as a headers file, for `pnpm dlx lighthouse@13.6.0 <url> --only-categories=accessibility --extra-headers=<path>` (an audit behind the sign-in; keep the file outside the repository and delete it afterwards).
- **Environment:** `E2E_PORT` (default 3101), `E2E_BROWSER_CHANNEL`, `E2E_BASE_URL` (an already running server; skips the checks of the global setup), `TEST_DATABASE_URL` (default `127.0.0.1:54322`), `E2E_SKIP_BUILD_CHECK=1`.
- **Memory:** one worker, Chromium only. Stop `pnpm dev` and other heavy programs first on a machine with little free RAM.

## Troubleshooting

- **`pnpm test:e2e` stops with "Chromium is not installed" (or "Executable doesn't exist … ms-playwright").** The browser is downloaded once per Playwright version into your user profile, not into the project: run `pnpm exec playwright install chromium` in your own terminal (about 330 MB), or use the browser you already have with `E2E_BROWSER_CHANNEL=chrome` (see above).
- **Live queue updates arrive late.** `pnpm stack:start` does not start Supabase Realtime, so the queue screens fall back to polling. That is expected locally.
- **Type errors about image imports or typed routes on a fresh clone.** Run `pnpm exec next typegen`.
- **Requests to Docker ports stall on Windows.** Use `127.0.0.1`, not `localhost`. IPv6 lookups stall on Docker ports.
- **"Permission denied" when binding a port on Windows.** Windows reserves port ranges for Hyper-V and WSL at boot. List them with `netsh int ipv4 show excludedportrange protocol=tcp`.
  - The database tests already pick a free port. Set `TEST_DB_PORT` to force one.
  - If a Supabase port is reserved, change it in `supabase/config.toml`.
- **The database tests fail with "could not stat file".** Windows long paths are off, and the embedded PostgreSQL goes over 260 characters. Keep the checkout at a short path, or enable long paths.
- **Out of memory.** The full stack, `pnpm dev` and the tests together need a lot of RAM. Vitest already limits its workers. Stop `pnpm dev` before `pnpm build` if memory is short.

## Security notes

- The web app never uses a service-role key; there is none in the codebase.
- Lint forbids privileged clients in UI code.
- Tenant isolation is enforced in PostgreSQL by RLS, composite foreign keys and guarded commands. Hiding things in the frontend is not a security control. See [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md).
- No real patient data in any environment before the CNDP (Law 09-08) clearance.
