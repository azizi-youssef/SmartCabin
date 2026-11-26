# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/). Nothing has been released yet.

## [Unreleased]

### Added — Prescriptions (2026-11-26)

Migration 0048 and [PRESCRIPTIONS.md](PRESCRIPTIONS.md). A doctor drafts, signs, cancels, corrects and prints prescriptions; SmartCabin proposes and checks nothing. Statuses draft, signed, cancelled, archived; a signed prescription is immutable even for the database owner, a correction is a new version that replaces the signed one when it is signed; gapless numbers `ORD-<year>-00001`; an integrity hash (not a legal signature, and the documents say so). Permissions `prescriptions.view` / `.write` held to MFA (owners and the doctor role; only an active doctor of the clinic prescribes, only the author changes a prescription); every sensitive action audited without content. A professional A4 PDF (`pdf-lib`, Latin text only) kept in a private table and served through a two-minute signed link that also needs the person's session; a browser print page in French and Arabic. A "Dossier / Ordonnances" tab bar on the patient file, the doctor's drafts on their page. `DOCUMENT_URL_SECRET` is a new server secret (see `.env.example`). The MFA-marked permissions are now 10. 14 database tests, 10 unit tests, an end-to-end spec. Not done: PDF with Arabic text, a qualified electronic signature, patient access.

### Added — E-mail to a person when the platform changes their access (2026-11-26)

Migrations 0046 (event values) and 0047: blocking or allowing sign-in, suspending, reactivating or removing a membership now sends one e-mail to the person concerned, through the existing pipeline and signed worker (fr/ar), also when they are no longer a member. At most one per event every 5 minutes, skipped as stale if the state changed meanwhile, never with the platform's written reason; a role change sends nothing. `jobs_claim_notifications` is replaced again (0044 body, two changes). 6 database tests. [SUPER_ADMIN_CONSOLE.md](SUPER_ADMIN_CONSOLE.md) §7.

### Added — User management by the platform (2026-11-26)

Migration 0045: one page per staff account (`/platform/users/<id>`) with its memberships and the history of what the platform did, and the actions: block or allow sign-in everywhere (open sessions end), suspend, reactivate or remove a membership, change a role. A reason is required and kept; the last owner of a clinic is protected; every action is audited (`user_accounts.*` plus the membership's own row). The directory shows and filters blocked accounts. 7 database tests and an end-to-end spec against the real auth service. [SUPER_ADMIN_CONSOLE.md](SUPER_ADMIN_CONSOLE.md) §7.

### Added — E-mail to the clinic when the team answers a support ticket (2026-11-26)

Migrations 0043 (event value) and 0044: a public answer plans one e-mail to the person who opened the ticket, through the existing pipeline and signed worker (fr/ar templates), at most one per ticket every 15 minutes, none for an internal note, skipped as stale if the person left or the clinic closed. The e-mail contains no text of the ticket. `jobs_claim_notifications` is replaced (0037 body, two changes). 7 database tests. [SUPER_ADMIN_CONSOLE.md](SUPER_ADMIN_CONSOLE.md) §6.

### Added — Support center (2026-11-26)

Migration 0042: `support_tickets`, `support_messages` and `support_ticket_events`, closed to every API role and reached only through functions. A clinic's owner or admin (with MFA, also when the clinic is suspended) opens tickets and answers at `/w/<clinic>/support`; platform admins with MFA handle them at `/platform/support`: priorities, assignment, status, internal notes the clinic never sees, and a history of every change. No patient data by rule (limited text, no attachment, a warning). 9 database tests, UI tests and a two-person end-to-end spec. No notification to the clinic yet: [SUPER_ADMIN_CONSOLE.md](SUPER_ADMIN_CONSOLE.md) §6.

### Added — Subscription payments and refunds (2026-11-26)

Migration 0041: `subscription_payments`, append-only, audited without amounts, readable by the clinic's own `subscription.view` roles; five platform functions (record, refund, search, month and year comparison, revenue by month) for platform admins with MFA; the audit view lists the new entity. New page `/platform/finance` (figures, 12-month bars, list with filters, record and refund dialogs) and `GET /api/platform/payments` (CSV, same filters). 10 database tests, UI tests and an end-to-end spec. PDF export, VAT and invoices to clinics are not done: [SUPER_ADMIN_CONSOLE.md](SUPER_ADMIN_CONSOLE.md) §5.

### Added — Super admin console: growth figures, staff accounts, audit trail, monitoring (2026-11-26)

Migration 0040, read-only, no new table, no RLS change: four `security definer` functions for platform admins with MFA (`platform_kpis`, `platform_search_users`, `platform_audit_search`, `platform_monitoring`), organization data and counts only. `/platform` gains ARR, active subscriptions, churn (30 d), trial conversion (90 d), new registrations and staff accounts (formulas in [SUPER_ADMIN_CONSOLE.md](SUPER_ADMIN_CONSOLE.md)); new pages `/platform/users`, `/platform/audit` and `/platform/monitoring`. 7 database tests, UI tests and an end-to-end spec. Not done, and why (payments and refunds, support tickets, platform-level suspension): see the document's section 4.

### Changed — Clinic dashboard, second pass: critique of the doctor's view and its fixes (2026-11-25)

A design critique of the page delivered just before (hierarchy, empty states, redundancy, one action meaning two things), then the fixes. No migration, no RLS or permission change; one new read (below).

- **Weight of nothing.** On a quiet day the strip was five giant zeros, the loudest thing on the page and the least informative. A zero now recedes (`Metric.quiet`: `ink-subtle`, weight 500; a toned figure is never muted). "À traiter" with nothing to do is one quiet line, not a green box. The first card no longer says "+ N annulé(s)" under its figure: "Annulés" is the card next to it (`dashboard.cancelledNote` removed, fr and ar).
- **One surface language.** The dense strip and the dashboard panels were 12 px with shadows, the rest of the design system 8 px with borders. They now match (`rounded-lg`, no shadow); the regular `MetricStrip` of the other pages is untouched, and so is the Statistiques page.
- **Phone and tablet.** Five cards no longer leave a cell next to an empty one: 2 + 2 + 1 (the last spans the row) on a phone, 3 + 2 on a tablet (`denseSpan`, shared with the loading placeholder, which has a `dense` variant).
- **"Prochains rendez-vous" says something on an empty day.** With nothing left today it shows the next five pending or confirmed appointments of the following days, each with its day, instead of "Plus aucun rendez-vous". New read `loadUpcomingAppointments` (`appointments/queries.ts`): the same table, the same columns and the same RLS as the day's list (a doctor gets their own), `status in (pending, confirmed)`, from the first instant of tomorrow in the clinic's time zone, soonest first, limit 5; checked by the schema contract test. The "Suivant" mark stays for today's next patient only, and a doctor no longer sees their own name in a "Médecin" column on every row.
- **"7 derniers jours" shows its week.** A bar per day (appointments, today in the accent colour, an empty day an empty slot) above the figures, from `kpi_operational` grouped by day (`weekBars`, `dashboard/week-chart.ts`; the bars add up to the total). The week's appointments and their change became the chart's header, so the first row is no longer repeated; the rows have label and change on one side and the figure on the other, all one height, instead of a reserved blank line that looked like missing data. Each day has a sentence for screen readers (`week.chartDay`, with the Arabic plural categories).
- **One action, one meaning.** "Ouvrir ma journée" in the header only led to the console, while "Ouvrir la journée de consultation" lower down actually opened the day. Now the header button of a doctor runs the console's command (`openDay`, or `resumeDay` when paused) and leads there (`DayActionButton`, `dayAction`); when the day is running or closed it is the link "Ma journée". The queue card of a doctor-role member no longer repeats the button or sends them to "l'accueil".
- **Measured** (Lighthouse 13.6.0, signed in as Dr Karim, production build, desktop): Accessibility **100** and Best practices **100** in French and in Arabic; Performance **70** (TBT 560 ms, LCP 1.1 s, CLS 0, root document 1.2 s on this machine with Docker running): not tuned, not caused by this change, and not the dashboard's alone. The first audit of this pass found 93: the new week rows nested `dt`/`dd` inside a `div` inside the `dl`; flattened.
- **Tests:** unit (`weekBars`: missing days, scale, total, empty window, rows out of the window; `dayAction`; `denseSpan`; `MetricStrip` quiet and frame; chart wording in both languages; `loadUpcomingAppointments` with a recorded query chain), 226 → 250 tests; end-to-end `dashboard.spec.ts` 19 → 25 (a zero recedes, one surface language, one quiet line, the chart, the day opened from one place, the days that follow, the last row of cards filling the strip at every size). The "days that follow" test creates two appointments for Dr Karim 40 days ahead through `tests/e2e/helpers/db.ts` and cancels them in `finally` (appointment history is append-only, so the rows stay, cancelled). The test for the empty-day column balance now allows about one panel (200 px): the demo day is empty, the shortest the start column gets.
- **Not changed, on purpose:** five cards (the brief); K1 on the Statistiques page, which still counts cancelled appointments while the day card does not (decided 2026-11-25: keep as is, so "7 derniers jours" and Statistiques agree with each other; the day card says what is still part of the day, and "Annulés" is its own card); the performance score.
- **Screenshots:** `docs/screenshots/dashboard-improved-*` (doctor and receptionist, 1920 and 1280 px) beside the earlier `dashboard-before-*` and `dashboard-after-*`.

### Changed — Clinic dashboard, doctor's view: consistent figures, role actions, one reading of each fact (2026-11-25)

From the review of the dashboard as a doctor. The Statistiques page is untouched; the dashboard keeps its definitions (K1…K8 from `kpi_operational`) and shares their code.

- **P1 — figures:**
  - "Rendez-vous du jour" counts what is still part of the day: everything not cancelled (`summarizeDay().active`), with "+ N annulé(s)" under it. K1 (and so "7 derniers jours") still counts every status, as the Statistiques page does: the two differ by design on days with cancellations.
  - **`formatDelta(current, previous)`** (`dashboard/trend.ts`, the only place that decides): previous under 10 gives the difference ("+1 par rapport aux 7 jours précédents", not "+100 %"), from 10 a percentage, equal values "inchangé (0)", no data for the previous period nothing (`describeDelta` words it, from the dictionaries). "Pas de période précédente comparable" is said once per panel, only when that period has no data. `countChange` is gone (replaced).
  - The "Taux d'absence" card left the day row (five cards); it stays in "7 derniers jours".
- **P2 — role actions:** for a doctor the primary action is "Ouvrir ma journée" (or "Reprendre ma journée", "Ma journée" once closed), a link to the console; "Prendre un rendez-vous" and "Dossiers patients" are secondary. Receptionists and owners are unchanged. The empty "Prochains rendez-vous" no longer repeats the booking button. The empty "Files d'attente" offers "Ouvrir la journée de consultation": the console's own `openDay` command for a practitioner, a link to reception for anyone else. The queue is now loaded once by the page (it also decides the doctor's button) and passed to the panel.
- **P3 — said once:** the date stays in the top bar (the page shows it only below `md`); the clinic badge under the title is gone; the "Vos rendez-vous uniquement" banner became a discreet "Périmètre : mes rendez-vous" beside the title, with a tooltip (new `Tooltip` component, Radix) and the sentence for screen readers.
- **P4 — layout:** `MetricStrip dense` (figure 28 px / 600 with the new `text-metric` token, label 13 px, one reserved line so all cards share a height, about 100 px instead of 120); "À traiter" moved to the top of the start column, so the two columns end within a few dozen pixels of each other at 1280, 1440 and 1920 px (a week panel only; without it the day takes the full width). 5 cards on a line from `xl`, 3 from `sm`, 2 below; one column below `xl`.
- **P5 — accessibility and finish:**
  - Secondary text uses `text-ink-muted` (6.6:1) instead of `text-ink-subtle` (4.3:1 on the page background).
  - Rail: the active item is `navy-700` (it was the same `navy-800` as hover), bolder, with a 4 px accent bar and `aria-current="page"`; hover is a light wash only.
  - User block: initials, name, role, e-mail truncated with an ellipsis, and room under it for the Next.js development indicator (development builds only).
  - Top bar: the account button shows the name and role from `md`; its accessible name is made of text ("Menu du compte" + name and role), and the language button likewise ("Langue" + the language shown).
  - The name comes from the caller's own `user_profiles` row, read with the workspace (RLS: own row only; no migration).
- **Found by the audit and fixed:** `tailwind-merge` did not know the new type sizes and dropped `text-metric`/`text-hero` before a text color (`cn.ts`, with a test); the linked cards were `<a>` inside a `<dl>`, invalid since before this work (stretched link in the term now); the language button had an `aria-label` unlike its visible text; the Arabic words "Traiter" and "Attente moyenne" were hard-coded in the panels (now in the dictionaries, with `week.minutes`).
- **Measured:** Lighthouse 13.6.0, Accessibility, signed in as Dr Karim on the production build: **93 before the last fixes, 100 after (desktop and mobile)**. Screenshots in `docs/screenshots/` (`dashboard-before-*`, `dashboard-after-*`, 1920 and 1280 px).
- **Tests:** unit (`formatDelta` including 0→0, 1→2, 10→15 and null→5, `describeDelta` with the real dictionaries in French and Arabic, `summarizeDay().active`, `cn`, `MetricStrip dense`, `PageHeader` badge); end-to-end `dashboard.spec.ts` (19: main action, said once, five cards at 28 px and one height, week panel wording, layouts from 1920 to 390 px, rail and top bar, icon names, keyboard focus on every control, receptionist unchanged) and two opt-in tools (`dashboard-shots`, `lighthouse-session`).
- **Messages:** new `dashboard.actions.openDay/resumeDay`, `scopeBadge`, `cancelledNote`, `queue.emptyAction`, `attention.handle`, `week.unchanged/wait/minutes`; `noBase` reworded; `noShowRate*` removed (fr and ar).

### Changed — Doctor directory redesign: width, hero, search panel, cards (2026-11-24)

UI/UX refactoring of `/fr/medecins` and `/ar/medecins`. No query, parameter, route, permission or rule changed.

- **Cause of the narrow page:** `max-w-5xl` (1024 px) was written by hand on the header, the hero, the content and the placeholder. Nothing above them constrained the width (root layouts, providers and the global stylesheet have no limit). Measured at 1440 and 1280 px: 1024 px for every part (416 px unused at 1440).
- **One container:** `PublicContainer` (`_components/public-container.tsx`, `max-w-7xl` = 1280 px; gutter 16, 24 and 32 px) shared by the header, the hero, the content, the placeholder, and the doctor profile page, which uses the same header, so their edges line up. At 1440 px: 1280 px wide, cards 389 px instead of 320 px.
- **Header:** the patient's way in as a text link ("Espace patient" to a visitor, "Mes rendez-vous" once signed in with a phone), 56 px high, 64 px from `lg`.
- **Hero:** eyebrow, title (`text-display`, new `text-hero` token from `lg`), one sentence, and a figure block (listed doctors, clinics, cities, from the facets). A light gradient of design tokens.
- **Search panel:** one bordered surface with a 44 px search field and button, then the five filters in one row from `lg`. Below `md` the filters are behind a "Filtres" button (`aria-expanded`, number of filters set).
- **Active filters as tags** (`activeFilterTags`, domain.ts): each is a link that removes only that filter, with "Effacer la recherche et les filtres". Visible when the panel is folded.
- **Cards:** 8 px radius and a border at rest (no shadow, no pills: the guideline), a light shadow on hover, name and specialty, availability, clinic and place, lowest price, two 40 px actions. No rating or review (the data holds none).
- **Grid:** 1, 2 then 3 columns. With the default sort the doctors are grouped by specialty, so a specialty with one doctor shows one card; sort by name for one grid.
- **States:** the page placeholder follows the new geometry (`ResultsSkeleton` shared); while a search runs, only the results area shows a placeholder (`Suspense` keyed by the search: the old guidelines said so, but the old page kept the previous results on screen); the error state has a retry link.
- **Fixed on the way:** two `<h1>` on the page (one hidden duplicate); specialty links were pills; the scrollable specialty row widened the page by 42 px on a phone (found while testing; `grid-cols-1`).
- **Messages:** `directory.filtersToggle`, `activeFilters`, `removeFilter`, `tag`, `hero.*`, `filters.query`, `filters.specialty` (fr and ar, Arabic plurals complete).
- **Docs:** UI_UX_GUIDELINES §2.3 (`text-hero`), §3 (public pages), §5.7.
- **Tests:** unit (filter tags); end-to-end `tests/e2e/directory.spec.ts` (5 sizes × French and Arabic: container width, columns, no horizontal scroll; panel toggle by keyboard; tags; search with no match; cards and links; profile aligned with the header) and `directory-loading.spec.ts` (the page placeholder has the real page's width, columns and layout).
- **Known limits:** below `md` the "Filtres" button needs JavaScript (the text search and the specialty links work without it). The hero title is 32 px, one step above the scale of the workspace, for the public pages only.

### Fixed — Sign-in fields had no accessible name (2026-11-24)

- **Found by the end-to-end suite:** on the sign-in page, `Field` put the `id`, `aria-describedby`, `aria-invalid` and `aria-required` on its direct child, which was the `<div>` holding the icon, not the `<input>`. The label ("Adresse e-mail", "Mot de passe") and the error pointed at a div, so a screen reader announced two unnamed edit fields (WCAG 1.3.1, 4.1.2).
- **Fix:** a local `IconInput` (`src/modules/identity/ui/auth-forms.tsx`) is the direct child of `Field` and forwards everything to the input; the look is unchanged.
- **Rule (UI_UX_GUIDELINES §4, `Field`):** the child of `Field` must be the control itself, or a component that forwards its props to it. `public.spec.ts` now finds both fields by their labels.

### Added — End-to-end tests with Playwright (2026-11-24)

First browser suite (`tests/e2e/`, `pnpm test:e2e`), the Phase 4 item that was never built and the first answer to SC-AUD-10 for the flows that run on the local stack.

- **Setup:** `@playwright/test` 1.65.1 (exact), Chromium only; `playwright.config.ts` (one worker, production build served by `next start` on port 3101, French locale and `Africa/Casablanca`, trace and screenshot kept on failure). A global setup stops with the command to run when the local database is behind the code (migration 0039), the seed is missing, or the production build is older than the sources.
- **Authenticator in the suite:** `helpers/totp.ts` computes RFC 6238 codes from the secret that the enrollment form shows, so the TOTP flow runs without a phone. Checked against the RFC test vectors (`totp.spec.ts`).
- **Specs:**
  - `public.spec.ts`: the directory in French and Arabic (`dir="rtl"`), the booking page without horizontal scroll at 375 px, the localized 404, the workspace guard, the security headers and request id (SC-AUD-04, -05), a wrong password (one generic answer), the HttpOnly session cookie (SC-AUD-06);
  - `workspace.spec.ts`: every page of the receptionist menu answers in under 6 s with no script error and no placeholder left, and the pages of other roles are not in the menu;
  - `staff-flow.spec.ts`: a patient file, a walk-in arrival with its ticket, the doctor opening the day, starting and ending the consultation, then reception issuing the invoice and taking the payment, across two browser sessions;
  - `mfa.spec.ts`: an owner is stopped at the MFA page, enrolls, then reaches the clinic and its doctors page; a doctor sees the medical record offer MFA (migration 0039), enrolls, and the record opens.
- **Local data:** each run adds one `Test E2E…` patient with its appointment, invoice and payment in the demo clinic Riad. The two MFA specs remove the authenticator they enrolled (`delete` on `auth.mfa_factors`, `@example.test` accounts only), so the seed accounts end as they began.
- **Installed browser instead of a download:** `E2E_BROWSER_CHANNEL=chrome` (or `msedge`) runs the suite in the Chrome or Edge already on the machine; checked on 16 of the 17 tests (everything but the billing path), with the downloaded Chromium hidden.
- **Browser check:** the global setup also stops, with `pnpm exec playwright install chromium`, when Chromium is not installed for this Playwright version, instead of failing every test with the same launch error.
- **Not covered yet:** patient sign-in by SMS and online booking, notifications end to end (needs pg_cron and pg_net), Realtime, other roles' flows (admin, accountant), and a run in CI (it needs a Supabase stack in the runner).

### Security — MFA required for the medical record, whatever the role (2026-11-24)

- **Problem:** the doctor role works without MFA (`aal1`), yet it read and wrote its own patients' medical records: diagnoses, prescriptions (migration 0035). Owners, admins and accountants were the only members held to MFA, so the 🔐 marks of the RBAC matrix were met only because no other role held those permissions.
- **Migration 0039 (`20261124003900_medical_records_mfa.sql`):**
  - `permissions.requires_mfa` is set for the eight 🔐 permissions: `clinic.close`, `ownership.transfer`, `legal.accept_clinic_dpa`, `patients.export`, `medical_records.view`, `medical_records.write`, `invoices.void`, `payments.reverse`;
  - `private.clinics_with_permission()` (every RLS policy and command) requires `aal2` for them, whatever the role;
  - `private.require_permission()` answers `MFA_REQUIRED` when only the session strength is missing;
  - `get_my_clinic_access()` also returns `mfa_locked_permissions`.
- **Effect:**
  - only doctor-role members see a change. Without MFA, their patient files show "Dossier médical" with an invitation to set up two-step verification instead of the record; their agenda, queue and patients are unchanged;
  - the seed's Dr Karim (no TOTP) no longer sees medical records until he enrolls.
- **App:** `Workspace.mfaLocked` and `needsMfa()`; fr/ar messages; the section title now comes from the dictionaries (it was hard-coded).
- **Rules and docs:** BR-T-06, BR-D-01, RBAC §2, §3 (DOC 🔹🔐) and §5, DATABASE_SCHEMA (39 migrations).
- **Tests:**
  - `tests/db/medical-records.test.ts`: a doctor without MFA gets no row and `MFA_REQUIRED`, and keeps own patients and appointments; `get_my_clinic_access` lists the locked permissions; the same doctor with MFA reads the record;
  - `tests/db/rbac.test.ts`: the 🔐 marks of RBAC_PERMISSION_MATRIX.md must equal `permissions.requires_mfa` (the document's "a test fails if they differ" now holds for MFA).

### Changed — Smoother navigation in the clinic workspace (2026-11-24)

- **Problem:** none of the 17 workspace pages had a `loading.tsx`. A click left the previous page on screen, with no sign of activity, until the next one had been fully rendered on the server. Measured on the development server as the demo receptionist: 0.7–2 s per navigation once compiled, and up to 4.3 s on a first visit.
- **Page placeholders:** each workspace page has a `loading.tsx` with its own geometry (header, figures, sections, tables, detail and form panels), built from the new `src/shared/ui/page-skeleton.tsx`. `TableSkeleton` takes optional toolbar widths, and its label is optional inside a page placeholder (one status region per page).
- **Route groups (URLs unchanged):** the dashboard moved to `w/[clinicSlug]/(tableau-de-bord)/`; the patient, invoice and schedule lists moved to `(liste)/`. A detail page therefore never shows its list's placeholder, and the dashboard placeholder never shows for other pages.
- **Rail links:** a spinner appears on the clicked link while its page is on the way (`useLinkStatus`, after 150 ms).
- **Dashboard figures:** `MetricStrip` links now use the locale-aware `Link`. Before, they pointed to `/w/…` without the locale, so each click went through a redirect.
- **Docs:** UI_UX_GUIDELINES §5.4.
- **Tests:** 3 unit tests (one status region per placeholder, a labelled table skeleton keeps its own, metric links). Typecheck, lint, 209 unit tests and the production build pass.
- **Measured (demo receptionist, production build on port 3101):**
  - the placeholder shows 26–85 ms after a click on the rail (Next.js prefetches it), and the page about 0.33 s after the click;
  - opening a patient file from the list shows only the file's placeholder;
  - in Arabic, the placeholder is mirrored and causes no horizontal scroll;
  - the header never moves when the content replaces the placeholder. Measured on the development server, the patients and invoices tables also keep their exact position. On other pages, the first block can still move by up to 20 px when a description wraps differently.
  - On the development server, the clicked link reacts within 30 ms and the placeholder shows after 0.5–0.7 s (no prefetching in development).

### Changed — Platform console redesign: clinics and plans (2026-11-22)

- **Clinics (`/platform`):** six independent key-figure cards (registered clinics, waiting for approval, trials ending within 7 days, unpaid subscriptions with the amount to collect, MRR, plan requests), each opening its list; one filter panel (follow-up chips, text search on name, slug, clinic e-mail, city or owner, account status, subscription status, plan, creation dates, sort order, "Tout effacer"), all kept in the address bar; sortable headers (name, appointments over 30 days, creation date) with `aria-sort`; owner name, e-mail and phone, team and appointments as separate columns; one `⋯` menu per clinic (view, edit details, manage subscription, activity history, status changes, each confirmed, destructive ones with a reason); cards instead of the table below `md` (no horizontal scroll); "1–25 sur N" and pages.
- **Clinic page:** "Modifier" for the organization details (same rules as the clinic's settings; never the slug, time zone or status; not once closed; audited as the platform), and an activity history (organization changes only, field names, actor).
- **Plans (`/platform/plans`):** three cards (active plans, subscribed clinics with the paying count, MRR); commercial and internal plans as two separate lists; limits, grace period, subscribed clinics (link to the filtered clinics list) and status per plan; one `⋯` menu (edit, view subscriptions, view usage by subscription status with MRR and clinics at a limit, retire or reactivate with a confirmation). A plan is never deleted; the trial plan of new clinics cannot be retired from the menu.
- **Loading:** skeletons with the pages' geometry for the clinics list, a clinic page and the plans.
- **Database (migration 0038):** `platform_search_clinics()` replaced (subscription status, creation dates, clinic e-mail, sort orders), `platform_update_clinic()`, `platform_clinic_history()`, `platform_set_plan_active()`, `platform_plan_usage()`; platform admins with MFA only, no patient-level data.
- **Shared UI:** `StatCard`/`StatGrid` (documented exception to "no grid of KPI cards", UI_UX_GUIDELINES §5.6b and §8), `ConfirmDialog` can be opened from a menu (`open` without a trigger), `DataTable` columns take `sort` and `hideBelow: 'xl'`.
- **Rules and docs:** BR-P-07, `platform.clinics.update` (RBAC §4), DATABASE_SCHEMA (38 migrations).
- **Tests:** `tests/db/platform-console.test.ts` (5: access, filters and sort orders, editing and its audit, history without patient entries, plan retirement, usage and no deletion); unit tests for the filters, sort cycle, pages, status changes and clinic details (`platform.test.ts`), and for the menus and confirmations (`ui/platform-ui.test.tsx`).

### Fixed — MFA and password reset tests (2026-11-22)

- `src/modules/identity/mfa.test.tsx` loaded the real, server-only actions module (`vi.importActual`), so the file failed before any test ran; `password-reset.test.tsx` was an empty placeholder (no test), although `ForgotPasswordForm` and `NewPasswordForm` exist. Both now replace the actions module as a whole (`vi.hoisted` + `vi.mock`), render with the French dictionary and without CAPTCHA.
- **MFA (3 tests):** enrollment shows the QR code and the secret, the code keeps digits only and enables "Vérifier" at 6 digits, an enrolled factor is verified without enrolling again, wrong code and failed enrollment are reported.
- **Password reset (6 tests):** invalid e-mail refused locally, the same confirmation whatever the account, rate limit reported; new password rules and confirmation checked before the server, a valid password saved, a weak one reported.
- Unit suite: 31 files, 196 tests, all green.

### Fixed — Medical records migration (0035) rewritten to the real schema (2026-11-22)

- **Problem:** `20261118003500_patient_medical_records.sql` (added outside the documented work) never applied: it inserted into `permissions(id, module, access_level)` and `role_permissions(permission_id)` with roles `owner`/`doctor`, which do not exist, so `pnpm test:db`, CI and `supabase db reset` failed at it.
- **Rewritten in place** (it had never been recorded by any database): same tables, columns and `get_patient_medical_file()` for the application; permissions `medical_records.view`/`.write` for owners (MFA) and the doctor role; the doctor role limited to their own patients and to signing as their own doctor (same rule as `patients.view`); composite tenant keys; immutable clinic and patient; sizes checked; append-only notes; audit triggers (field names only) and `patient.medical_file_viewed` on every reading; a note linked to an appointment must be that patient's.
- **BR-D-01** updated: clinical data is now recorded, for owners and treating doctors only. Real patient data still waits for the CNDP clearance (BR-D-05).
- **Tests:** `tests/db/medical-records.test.ts` (4: owner record and audited reading, no access for other roles, owners without MFA, other clinics or the platform; doctor limited to own patients and own signature; append-only notes, clinic boundary, appointment check, sizes).

### Added — Platform administration P1 (2026-11-22)

From the analysis of the platform administration (2026-11-22).

- **Approval queue:** "À valider" at the top of `/platform`, oldest first, with the owner's name and e-mail; rejecting or closing a clinic now needs a reason (BR-P-05), kept in `clinics.closure_reason` and shown on the clinic page.
- **Owners are told by e-mail** (BR-P-06) when the platform approves, rejects, suspends, reactivates or closes their clinic, and 7 days before the trial ends: migrations 0036 (message types) and 0037 (fr/ar templates, planning from clinic events and a trial check, the worker sends account messages to staff and skips stale ones). Nothing leaves while no provider is configured (`NOTIFICATIONS_PROVIDER`).
- **Search, filters, follow-ups and pages:** `platform_search_clinics()` (name, slug, city, owner name or e-mail; status; plan; to approve, trials ending, unpaid, expired, plan requests) and `platform_summary()` (counts, MRR = paid subscriptions of active clinics, amount past due).
- **MRR:** labels in the dictionaries (they were hard-coded), computed in the database, with the number of paying subscriptions; unpaid ones are shown apart.
- **Clinic page:** one call (`platform_get_clinic()`) instead of loading every clinic and every count; contacts and owners, usage against plan limits, the last 12 subscriptions, the plan request's note; the period start of the subscription form now defaults to the current period's first day.
- **Tests:** `tests/db/platform-admin.test.ts` (8: access, summary and MRR, search and follow-ups with pages, clinic page, reasons, owner e-mails once and stale ones skipped, trial warning in the owner's language, changed trial skipped); 4 unit tests (`src/modules/platform/platform.test.ts`).

### Changed — Logo on the navy navigation rail (2026-11-22)

- The workspace and platform rails show the logo directly on the navy background instead of on a white box: `public/Logo_SmartCabin_inverse.png` is the official logo with the navy "Smart" letters turned white (mark and teal "Cabin" unchanged; contrast 15:1 and 6.6:1 on the rail). `Brand` uses it when `inverse` is set.
- Verified on the production build: the dashboard rail loads the dark-background file and nothing light sits behind it; typecheck, lint and build pass.

### Added — Doctor profile and availability calendar (2026-11-17)

Phase 4 of the patient portal plan.

- **Migration 0034 (`20261117003400_doctor_profile.sql`):** `public_get_doctor_profile()` (anon) for a doctor the directory may list right now; otherwise `NOT_FOUND`. Public data only: names, specialty, clinic (name, address, city, phone), online services with duration and price, weekly hours of the schedule that applies today (override first). Never the INPE, the doctor's phone or account.
- **Page `/medecins/<id>`:** profile block with the next free slot read live, "Prendre rendez-vous"; "Disponibilités en ligne": service choice, the 14 days with their slot counts, the chosen day's slots (from `public_get_available_slots()`, computed live); "Tarifs en ligne"; "Horaires de consultation". Works without JavaScript. Not found for unlisted doctors.
- **Directory cards:** "Voir le profil" next to the booking action; both public pages share one header.
- **Booking page:** `?service=` and `?creneau=` (with `?medecin=`) preselect the service and the slot; the slot is selected only if the server still offers it, otherwise a warning asks for another one.
- **Tests:** `tests/db/doctor-profile.test.ts` (5: public fields only, online services only, override hours, NOT_FOUND cases, access), `security-meta` public reads; 5 unit tests for the calendar, day choice, weekly hours, address bar and links.

### Changed — Clinic dashboard design (2026-11-13)

- **Day progress:** "Rendez-vous du jour" shows a thin meter and "x terminés sur y attendus" (cancellations excluded), from the same day records (`src/modules/dashboard/ui/day-progress.tsx`). `MetricStrip` metrics accept an `extra` figure.
- **Figures:** the no-show hint is one short line instead of the formula (the formula stays on the analytics page); "Terminés" is green only when above 0.
- **Next appointments:** the next expected patient is marked "Suivant" (accent badge and row); a "Voir toute la journée" link (reception, or the doctor's console for a practitioner-only member); "N autres rendez-vous plus tard aujourd'hui" when more than 8 remain; the empty state offers "Prendre un rendez-vous" to roles that may book.
- **Layout:** "À traiter" first on small screens; on wide screens the day on the start side, "À traiter" and the week stacked on the end side. Panel notes (empty, unavailable) share one look with an icon.
- **Verified:** typecheck, lint, 178 unit tests (3 new for the meter), production build; in the browser as the demo receptionist: French at 404 and 1,366 px, Arabic at 375 px (RTL, no overflow). Owner, accountant and doctor views were checked in the code only (their accounts need TOTP or another session).

### Changed — Doctor directory: search, filters, pages, availability computed in the background (2026-11-13)

Phase 3 of the patient portal plan; fixes analysis findings N1 and N2 (2026-11-13).

- **Migration 0033 (`20261113003300_directory_search.sql`):**
  - the next free online slot of each listed doctor is computed by a job every 2 minutes into `private.directory_availability`, never on an anonymous request. Before, `public_list_directory_doctors()` computed 14 days of slots for every listed doctor on each call (N1);
  - `public_search_directory()` replaces it: text search without case or accents (Arabic diacritics and hamza forms folded too), specialty, city, clinic, price ceiling, "free within N days", sort by specialty, name or soonest slot, pages with a total. `public_directory_facets()` gives the filter values and counts;
  - availability is `available`, `none` (checked, nothing in 14 days) or `unknown` (not checked recently): an active account never counts as available;
  - listing rules (clinic consent, online booking open, bookable doctor and service) are still read live, so a doctor leaves the directory at once;
  - `private.ensure_job_schedules()` creates or updates all eight scheduled jobs, idempotently, and reports what it could not schedule (N2). The migration runs it, and fills the availability cache once.
- **Page `/medecins`:** search form and filters (GET, works without JavaScript), specialty links with counts, result count and time of the last check, sections per specialty or one list, pagination, loading skeleton, distinct empty states (nobody listed, no match, page out of range) and an error state. Cards show initials, specialty and the three availability wordings. The "view profile" action arrives with the doctor profile (phase 4).
- **Seed:** refreshes the demo doctors' availability.
- **Tests:** `tests/db/directory.test.ts` rewritten (13 tests: consent, public fields only, honest availability, live delisting, access, search, filters, sorting, pagination, parameter limits, facets, job batch order, text folding, job scheduling with and without pg_cron); `security-meta` public reads list updated; `src/modules/directory/directory.test.ts` (9 tests: address bar, links, sections, specialty order, initials).

### Fixed — SC-AUD-24: clinic times one hour late on the server (2026-11-13)

- **Cause:** Morocco has been on UTC+0 for good since 20 September 2026 (IANA tzdata 2026c). Node.js 22.15 (tzdata 2025a) still applied UTC+1, so every time the server formatted was one hour late, and staff-entered time off was stored one hour early. PostgreSQL and browsers were already right.
- **Runtime:** Node.js 22.23.5 (LTS, tzdata 2026e) installed on the development machine from nodejs.org (SHA-256 checked). `engines.node` now requires a release carrying tzdata 2026c or later (`^22.23.3 || ^24.20.0 || >=26.6.0`).
- **Guards:** `src/shared/lib/tzdata.ts` with its test (fails on stale data: Morocco offset, 15:00 shown and stored as 15:00, summer 2026 still UTC+1), and `src/instrumentation.ts`, which logs `SC-AUD-24` at server start on a stale runtime.
- **Tests rewritten for the new rule:** the unit offset test now checks both 2026 offsets; the slot grouping test crosses midnight in summer 2026; the database time-change property test runs on Europe/Madrid (Morocco no longer changes time). The embedded test database still has the old Moroccan rules (its latest package predates tzdata 2026c); its tests stay self-consistent.
- **Docs:** BR-TZ-02 and BR-TZ-03, the hosted checklist (runtime and database time zone checks, SECURITY_MODEL §7), audit §3 and §8.
- **Verified:**
  - 170 unit tests, 204 database tests, typecheck, lint and production build pass on Node 22.23.5;
  - the guard test failed on Node 22.15 with the expected message;
  - on the production build, the 15:00 test booking shows 15:00–15:30 in the staff appointment record (16:00–16:30 before);
  - the directory's next slot matches the booking page;
  - no `SC-AUD-24` line at server start.

### Changed — Local stack: patient sign-in with a test SMS code (2026-11-12)

- **`supabase/config.toml`:** one test number with a fixed code (`[auth.sms.test_otp]`), so online booking and "Mes rendez-vous" can be tried locally without an SMS provider. `auth-config.test.ts` refuses any other test number; the hosted checklist (SECURITY_MODEL §7) requires none.
- **Local environment (git-ignored, documented in `.env.example`):** `supabase/.env.local` holds the Turnstile test secret and the overrides that switch phone login on with placeholder provider values; `.env.local` holds the Turnstile test site key. Committed configuration keeps every SMS provider off.
- **Local stack restarted** (data kept, dump taken first): CAPTCHA, the before-user-created hook and phone login are now active on it.
- **Verified live on the production build:**
  - booking from the directory with the test number (CAPTCHA, SMS code, new person, "Demande envoyée");
  - "Mes rendez-vous" with the tracker on "Demandé";
  - receptionist sign-in with CAPTCHA, the request listed under "À traiter", confirmation from the appointment record;
  - directly on Supabase Auth: no CAPTCHA → 400 `captcha_failed`; a French number → 403 from the hook, no account created.
- **Tests:** 4 unit tests for the tracker (`src/modules/portal/progress.test.ts`).
- **Found — SC-AUD-24 (HIGH, open):** Morocco has been on UTC+0 since 20 September 2026 (tzdata 2026c). The Node.js runtime on this machine (22.15, tzdata 2025a) still applies UTC+1, so every time rendered by the server is one hour late (the 15:00 booking shows 16:00), and doctor time off entered by staff is stored one hour early. PostgreSQL and the browser are correct; SMS texts are formatted by PostgreSQL. See QUALITY_SECURITY_AUDIT §4.

### Added — Public doctor directory and appointment progress (2026-11-12)

- **"Trouver un médecin" (`/medecins`, public):**
  - the doctors of every SmartCabin clinic that agreed to be listed, grouped by specialty, with filters by specialty;
  - each doctor shows the clinic and its address, the next free online slot in the next 14 days, the lowest online price and "Prendre rendez-vous";
  - the button opens the clinic's booking page with that doctor already chosen (`/c/<clinic>?medecin=<id>`); changing the service there keeps the doctor when they offer it.
- **Clinic consent (BR-P-04):** a new setting "Apparaître dans l'annuaire des médecins SmartCabin" (Paramètres → booking policy), off by default, for owners and administrators only (`clinic.settings.update`). Only doctors open to online booking appear, and only while online booking is open.
- **"Mes rendez-vous":**
  - each upcoming appointment shows its progress: Demandé → Confirmé → À l'accueil → En consultation → Terminé, with one sentence on what happens next;
  - an appointment under way stays under "À venir" until the consultation ends;
  - the page refreshes itself every minute while an appointment is within 12 hours or under way;
  - a "Trouver un médecin" button.
- **Database:** migration 0032 (`clinic_settings.listed_in_directory`, `public_list_directory_doctors()`). The next slot uses the booking page's own slot rules (lead time, horizon, time off, closures, existing bookings).
- **Load:** the directory is read once a minute for all visitors (server cache with a session-less anonymous client), so anonymous traffic cannot multiply slot computations. The booking page still reads live slots.
- **Seed:** both active demo clinics are listed.
- **Tests:**
  - database: 4 tests (consent and who may give it, data returned and nothing else, next slot equal to the booking page's first slot, removal when online booking stops, access with and without an account);
  - the security metadata test adds the function to the closed list of functions `anon` may execute, and checks it touches no patient-level table;
  - unit: grouping and ordering, specialty filter, today and tomorrow.
- **Verified:**
  - typecheck and lint clean;
  - 163 unit and component tests;
  - database 204 passed, no expected failure;
  - production build passes;
  - checked in the browser on the production build against the local Supabase stack (migration 0032 applied there with the user's go-ahead, the two active demo clinics listed): `/medecins` in French at desktop width and in Arabic (RTL) at 375 px with no horizontal scroll and no console error; the specialty filter (an unknown value falls back to all); "Prendre rendez-vous" opens the clinic page with that doctor and one of their services already chosen. Not checked in the browser: the settings box (owners and administrators need TOTP sign-in) and the progress tracker (patients sign in by SMS).

### Changed — Clinic dashboard by role (UX and service, 2026-11-12)

- **Header actions** by role: "Prendre un rendez-vous" (main action, hidden in a read-only clinic), "Dossiers patients", "Facturation".
- **Today:**
  - the existing strip, plus "Encaissé aujourd'hui" (net, with the day's invoiced amount) for roles that see revenue;
  - each appointment time now opens the appointment record.
  - The no-show hint now states the K4 definition used since module 11.
- **"À traiter"**, most urgent first, each item a link:
  - expired or past-due subscription, trial ending within 7 days;
  - data-processing agreement to accept;
  - online requests to confirm (the next 3 shown, with patient and doctor);
  - appointments past their check-in grace and never checked in;
  - invoices to collect, with the total due;
  - invoice drafts;
  - online booking switched off.
  - Each fact is loaded only for roles allowed to see it. "Rien à traiter" when all is in order.
- **"Files d'attente":** each doctor's day: status, waiting, in consultation, announced delay.
- **"7 derniers jours":** appointments, completed consultations, no-show rate and occupancy, each against the 7 days before, with direction and good or bad news shown by icon, text and color together. "Pas de période précédente comparable" instead of an invented 0 %.
- **Accountants** now get a finance view (collected today, net since the 1st of the month, invoices to collect, drafts) instead of a message saying billing was not available yet.
- **Loading:** the page shows at once; each panel streams in behind a placeholder of the same shape.
- **New code:** `src/modules/dashboard/` (`attention.ts` and `trend.ts`, which are pure and tested; `queries.ts`; `ui/panels.tsx`). The dashboard rules are added to UI_UX_GUIDELINES §5.6.
- **Tests:** 7 unit tests (order and visibility of the items, trial countdown, count and rate changes, good or bad news). The contract test covers the new queries.
- **Verified:**
  - typecheck and lint clean;
  - 159 unit and component tests;
  - database 200 passed, no expected failure;
  - production build passes;
  - checked in the browser on the production build as the seeded receptionist, in French and Arabic (RTL), at desktop width and at 375 px: header actions, today's strip, "À traiter" and the queues render; no console error; no horizontal scroll. The owner, admin and accountant views need TOTP sign-in and were not checked in the browser.

### Verified — first run on the local Supabase stack (2026-11-12)

- **Migrations:** 0026 to 0031 were applied to the local stack (`supabase migration up --local`, after a `pg_dump` backup). The 31 migrations now run on the real Supabase PostgreSQL, not only on the test shim.
  - Every existing clinic received its Pilote trial subscription.
  - The account-creation hook is executable by Supabase Auth only.
  - The stack has no pg_cron, so the scheduled jobs (message planning, expiry of pending bookings, subscription states) are skipped there, as designed.
- **Through the real API (PostgREST):**
  - `public_get_clinic_profile` answers the anonymous key with the clinic and its online offer;
  - a direct anonymous read of `patients` is refused (`42501`).
- **In the browser, on the development server:** the public booking page of "Cabinet Démo Al Amal" shows real free slots from the database, with no console error. The slots respect the 60-minute lead time, the closed Sunday, the lunch break and Saturday mornings.
- **Not run yet:**
  - signed-in screens (staff sign-in, session cookies, the search URL);
  - the SMS and TOTP flows;
  - anything needing CAPTCHA or the account hook, which take effect only after the stack restarts with `SUPABASE_AUTH_CAPTCHA_SECRET` set.

### Security — MEDIUM audit findings SC-AUD-04, -05, -06, -07 and -09 fixed (2026-11-12)

- **Errors are traced (SC-AUD-04):**
  - every unexpected error ("INTERNAL", "UNAVAILABLE") writes one JSON line on the server, with the request id, the context and the error's code, and never personal data;
  - every page request gets an id, shown on error screens as "Référence de l'incident" so support can find the log line;
  - the job and display APIs report their failures too.
- **Content-Security-Policy with a nonce, and HSTS (SC-AUD-05):**
  - only scripts carrying the response's nonce (and what they load, such as the CAPTCHA) can run;
  - no framing, no plugins, connections limited to the app, Supabase and Turnstile;
  - HTTPS enforced for a year in production.
  - **Every page now renders per request** (no prerendered HTML), since a nonce cannot be baked in at build time.
- **Session cookies are HttpOnly (SC-AUD-06):** `SameSite=Lax`, and `Secure` in production; no page script can read them.
- **Search terms stay out of URLs (SC-AUD-07):** patient and invoice searches are posted and kept in a 15-minute HttpOnly cookie per screen and clinic, with a "clear search" button.
- **The development seed refuses real databases (SC-AUD-09):** `seed.sql` stops if it finds a non-test account or any existing clinic. Never run `supabase db reset --linked`.
- **Tests:**
  - 11 unit tests: the policy, nonces, request ids, cookie options, the log line and its masking, the reporter, the search cookies, and the proxy with next-intl and Supabase mocked;
  - 2 database tests: the seed guard.
- **Verified:**
  - typecheck and lint clean;
  - 152 unit and component tests;
  - database 200 passed, no expected failure;
  - production build passes;
  - **on a production server (`next start`) in the browser:** CSP, HSTS and request-id headers present; pages hydrate in French and Arabic; no CSP violation; no inline script without a nonce; an incident reference shown on the page matched its server log line.
- **Not verified:**
  - the `Set-Cookie` attributes of a real sign-in;
  - a search with live data;
  - the CAPTCHA widget under the CSP (no site key in `.env.local`).
- **Still open:** SC-AUD-10, the end-to-end run on a live backend. Docker and a local Supabase stack are now running on this machine, but its database stops at migration 0025.

### Security — SC-AUD-03 fixed: suspensions can no longer be lifted by invitation (2026-11-12)

- An admin could invite the e-mail of an admin suspended by the owner, with another role, and the acceptance reactivated the membership. Now:
  - inviting a suspended member is refused with the new code `MEMBER_SUSPENDED` (fr/ar message: reactivate from the team page, if your role allows it);
  - accepting an invitation reactivates only a removed membership, never a suspended one, including a suspension decided after the invitation was sent.
- **Migration 0031** replaces `invite_member` and `accept_invitation` forward-only (bodies of migration 0011, changed only at these two points; signatures and grants kept).
- **Tests:** the audit's expected-failure test now passes without its marker; a new test covers a suspension decided after the invitation and a removed member coming back.
- **Verified:**
  - typecheck and lint clean;
  - 141 unit and component tests;
  - **database 198 passed, no expected failure**;
  - production build passes.

### Added — Slice S7: Patient portal, online booking (2026-11-12)

- **Public booking page `/c/<clinic>`**, reached through the clinic's link, with no account needed to look:
  - the clinic's details and its online offer (online-bookable doctors and services, durations, prices);
  - free slots week by week, computed by the server with the online rules: lead time, horizon (BR-B-07), online flags (BR-B-02/03), time off, closures, other appointments.
  - **Booking:**
    1. choose a slot;
    2. phone number and SMS code, behind CAPTCHA (the account is created if needed);
    3. choose who it is for (a person already linked, or a new person with the data-processing consent and an optional SMS-reminder consent);
    4. confirm.
  - The booking is **pending until the clinic confirms** it, or confirmed at once if the clinic auto-confirms (A1/A2). A slot taken in the meantime sends the patient back to the slots.
  - Only clinic profile data and slot times are public. Nothing about patients.
- **Patient portal (`/me`):**
  - cancellation online until the clinic's cutoff (A6); after it, "call the clinic";
  - a "Prendre un rendez-vous" link per clinic.
- **Settings:** the clinic's booking link, with copy and open buttons. A QR code can be made from it; the app does not draw one yet.
- **Unconfirmed bookings** whose start has passed are cancelled by the system (A7, `not_confirmed_in_time`), every 10 minutes where pg_cron exists. This is the "pending expiry" part of SC-AUD-08.
- **Accounts (your choice: open booking):**
  - phone sign-ups are enabled again in Supabase Auth, **only through the new before-user-created hook** (`public.before_user_created`), which accepts Moroccan mobile numbers only;
  - with CAPTCHA and the SMS limits (one per number per minute, 30 per hour), abuse is capped and never reaches premium or foreign ranges;
  - the portal's own sign-in still never creates an account.
- **Migration 0030:**
  - `public.before_user_created` (executable by `supabase_auth_admin` only);
  - `public_get_clinic_profile`, `public_get_available_slots` (callable without an account);
  - `portal_list_my_people`, `portal_book_appointment`, `portal_cancel_appointment`; `portal_list_my_appointments` recreated with the clinic's slug and the cancellation deadline;
  - `private.expire_pending_appointments`.
  - **Online bookings follow BR-D-02:** a new person is a new record linked to the account, never matched by phone; reception merges duplicates.
- **New error code:** `BOOKING_RULE_VIOLATED` (already in the API specification).
- **Tests:**
  - **6 database tests** (`portal.test.ts`):
    - the hook (Moroccan mobiles in, foreign, landline, premium and synthetic numbers out; only Supabase Auth may call it);
    - the public page: the offer, 23 free slots computed by hand, the horizon, booking off, a suspended clinic, no patient field;
    - booking: a new person with record, link, consents, event and patient actor; idempotency; auto-confirm; the one "self" per account; a child added;
    - the online rules: slot taken, lead time, horizon, active booking limit, linked people only, staff and anonymous callers refused, booking off;
    - cancellation: own booking, other accounts, cutoff;
    - expiry.
  - **Security metadata tests:**
    - the two public reads are the only new functions anonymous callers may execute;
    - their source must not touch any patient-level or financial table;
    - the configuration test now requires the hook whenever phone sign-ups are on.
  - **3 unit tests:** the booking choices, slots grouped by local day across midnight UTC, the new-person checks.
- **Verified:**
  - typecheck and lint clean;
  - 141 unit and component tests;
  - database 196 passed + 1 expected failure (SC-AUD-03, still open);
  - production build passes.
- **Not verified:**
  - the booking page and the portal with live data;
  - Supabase Auth calling the hook (no Docker here; the hosted project needs it set: SECURITY_MODEL §7).
- **Not built yet in S7:**
  - patient rescheduling (A5 for patients: cancel and book again meanwhile);
  - adding a person outside a booking;
  - a drawn QR code;
  - the "booking received" message.

### Security — SC-AUD-01 fixed: SMS sign-up abuse (2026-11-12)

- **Patient SMS sign-in:**
  - it no longer creates an account (`shouldCreateUser: false`), so an unknown number receives no SMS;
  - the answer is the same for known and unknown numbers ("if this number is registered with a clinic, a code was sent");
  - only Moroccan mobile numbers (06, 07) are accepted; synthetic `+999` test numbers are accepted outside production only.
- **CAPTCHA (Cloudflare Turnstile)** on staff sign-in, sign-up, forgot password and the patient SMS form, shown when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set. The token goes to Supabase Auth, which verifies it; the server refuses a missing token early.
- **Supabase Auth settings (`config.toml`):**
  - CAPTCHA enabled, secret from `SUPABASE_AUTH_CAPTCHA_SECRET`;
  - phone sign-ups stay disabled;
  - one SMS per number per minute (was 5 s), 30 per hour kept.
  - The hosted project must mirror these: see the checklist in SECURITY_MODEL §7.
- **`.env.example`:** Cloudflare's documented Turnstile test keys (always pass), for development only.
- **New error codes:** `CAPTCHA_REQUIRED`, `PHONE_NOT_ALLOWED`.
- **Tests:** 11 unit tests (the number rule and the actions with a mocked Supabase client, the configuration guard, the widget).
- **Verified:** typecheck and lint clean; 138 unit and component tests; database 190 passed + 1 expected failure (SC-AUD-03, still open); production build passes.
- **Not verified:** Supabase Auth's own behaviour on a live stack, and the hosted dashboard settings.

### Added — Module 12: SaaS administration (2026-11-12)

- **Plans and limits** (BR-T-08):
  - `max_doctors`, `max_staff` and `monthly_sms_quota`; an empty limit means unlimited;
  - **"Formules" page** (platform): create, edit and retire plans with their price, limits, grace days and visibility to clinics;
  - one neutral **"Pilote" plan** is seeded (0 MAD, internal, no limit). **Real plans and prices are a commercial decision**, made in this page.
- **Subscriptions** (BUSINESS_RULES §7):
  - every clinic starts on a trial of the Pilote plan; **existing clinics get one by the migration**;
  - the platform assigns plan, status and period, and records payments ("active until …"), on a new **platform clinic page** with activity counts;
  - a daily job (`private.refresh_subscription_states()`, pg_cron where available): trial ended → expired; period ended → past due; past due beyond the plan's grace days → expired; cancelled at period end → expired.
- **Read-only clinics** (BR-P-01): with an expired subscription, the central permission helper (`private.clinics_with_permission`) keeps read permissions and drops write ones, so every RLS policy and command agrees. Data stays readable and exportable; **the owner can still ask for a plan**. The workspace shows a banner and hides write actions: it now loads its **effective permissions** from `get_my_clinic_access()`, which reflects MFA, clinic status and subscription.
- **Limits enforced in the database**, for every role and `postgres` too:
  - a doctor added or reactivated beyond `max_doctors`;
  - a member joining or reactivated, or an invitation sent, beyond `max_staff` (open invitations reserve a seat);
  - each check holds a per-clinic lock, so two concurrent additions cannot both take the last seat;
  - **SMS beyond `monthly_sms_quota`** are not sent and are recorded as `quota_exceeded`. The dispatcher function is replaced forward-only, with its body unchanged except this check. The e-mail fallback of BR-N-08 is not built yet.
- **Clinic "Abonnement" page** (owner, admin, accountant): plan, status, period or trial end, each limit with its current use, and for the owner a **plan change request** (one open request; the platform's decision answers it).
- **Platform clinic list:** plan and subscription status, open requests, appointments over 30 days. **Platform functions return clinic metadata and counts only** (`platform_kpi_overview`), never patient-level rows (RBAC §4). The platform pages share a new layout.
- **Migration 0029:**
  - `subscription_plans`, `subscription_features`, `subscriptions`, `subscription_change_requests`;
  - `get_my_subscription`, `list_available_plans`, `request_plan_change`, `get_my_clinic_access`;
  - `platform_list_plans`, `platform_save_plan`, `platform_set_subscription`, `platform_mark_subscription_paid`, `platform_kpi_overview`;
  - limit triggers, the lifecycle job, and the quota check in `jobs_claim_notifications`.
- **New error codes:** `PLAN_LIMIT_REACHED` (already in the API specification) and `SUBSCRIPTION_INVALID_TRANSITION`.
- **Tests:**
  - **7 database tests** (`subscriptions.test.ts`):
    - the trial at creation, visible to owner, admin and accountant only;
    - the lifecycle with grace days, invalid transitions, payments;
    - **read-only on expiry**: reads still work, booking and adding a doctor are refused, the request still works, writes come back once reactivated;
    - limits on doctors (including reactivation), invitations and members, for `postgres` too;
    - **two concurrent additions for the last seat: exactly one succeeds**;
    - an SMS over quota skipped as `quota_exceeded`;
    - **every platform function refused to owners, outsiders and platform admins without MFA; the overview has exactly the expected count columns; the platform admin reads no patient, appointment, invoice, notification or subscription row**; plan validation.
  - The isolation tests cover the subscription tables (the fixture adds a request in clinic A); the security metadata tests list the four new tables as command tables.
  - **4 unit tests:** the transitions offered mirror the database, periods, limits and usage.
- **Verified:**
  - typecheck and lint clean;
  - 127 unit and component tests;
  - database 190 passed + 1 expected failure (SC-AUD-03, still open);
  - production build passes.
- **Not verified:**
  - the platform and subscription screens with live data (no backend on this machine);
  - the pg_cron schedule on a real project.

### Added — Module 11: Analytics (2026-11-12)

- **"Statistiques" page** (`analytics.operational`: owner, admin, and a doctor for their own agendas):
  - periods: today, 7 days, 30 days, this month, last month; a doctor filter;
  - one metrics strip: appointments (K1, with online and walk-in counts), completed consultations (K2), cancellations by actor with "left before consultation" apart (K3), no-show rate (K4), mean and median wait (K5), utilization, booked and actual (K6);
  - tables per doctor, per service with each service's share of completed consultations (K8), and per day for periods up to a month;
  - for owners and admins, the period's revenue (K7, billing's definition) with a link to Recettes.
  - A ratio whose denominator is zero shows "—", never 0 %. The definitions are printed under the tables.
- **Migration 0028:** `kpi_operational(clinic, from, to, group, doctor?)` with `group` = total, day, doctor or service.
  - **SECURITY INVOKER** (API specification BC10): it reads under the caller's RLS, so a practitioner-only doctor gets their own agendas only, and asking for another doctor answers `NOT_FOUND`.
  - Local days in the clinic's time zone. Available minutes come from the schedule that applies on each date (an override beats the regular one), minus time off (as ranges) and clinic closures.
  - At most 366 days per call.
- **Dashboard:** today's no-show rate now counts patients who left before consultation in its denominator, as K4 defines it.
- **Tests:**
  - **4 database tests** (`analytics.test.ts`):
    - every KPI against a day computed by hand: statuses, sources, cancellation actors, the K4 denominator, waits (an early arrival, a late arrival, a walk-in, a start on time), booked, actual and available minutes;
    - grouping by doctor, by service and by local day, including an appointment at 00:00 local filed on its local date and a closed Saturday without availability;
    - scope: a doctor sees their own agenda; receptionists and accountants are refused; MFA is required; other clinics, outsiders, suspended members and patients get `NOT_FOUND`; invalid periods are rejected;
    - an empty period answers zeros and no rate.
  - **5 unit tests:** period ranges across months and years, day counts, ratios that are null on a zero denominator, the dashboard's K4.
- **Verified:**
  - typecheck and lint clean;
  - 123 unit and component tests;
  - database 183 passed + 1 expected failure (SC-AUD-03, still open);
  - production build passes.
- **Not verified:** the page with live data (no backend on this machine); speed on a year of real data (MODELING_REVIEW M-09 keeps a daily snapshot table for when measurements require it).

### Added — Module 10: Billing (2026-11-12)

- **Invoices:**
  - **"Facturer"** on the appointment file opens a draft at the appointment's booked price (BR-B-11), or links to its open invoice: one open invoice per appointment. **"Nouvelle facture"** on the patient file opens an empty draft.
  - **Draft editor:** lines from the clinic's services or free lines, quantity, unit price, discount and a note. The preview is computed in cents with the database's rounding (half-up per line); the database recomputes and stores every total.
  - **Issue:** a gapless number per clinic and year (`2026-000001`, from `clinic_counters`, BR-F-01), with snapshots of the patient's name and of the clinic's identity (legal name, ICE, address). From then on, the invoice is **immutable** (BR-F-02).
  - **Void** (owner, admin, accountant, MFA): only without payments, with a reason; the number is kept (BR-F-06). A draft is discarded instead, and never had a number.
- **Payments and receipts:**
  - **"Encaisser":** cash, card, transfer, cheque or other, with a reference. At most the balance (BR-F-04); each payment gets a gapless receipt number (`R2026-000001`, BR-F-07); a double click or retry records it once (idempotency key).
  - The invoice status follows its payments: issued, partially paid, paid (BR-F-03).
  - **Reversal** (owner, admin, accountant, MFA), with a reason: the payment stays in the history, marked reversed, and the balance is recomputed (BR-F-05).
- **Facturation page:** invoices by status (drafts, to collect, paid, void), search by number or patient name.
- **Recettes page** (`billing.reports`: owner, admin, accountant), per month and local day (K7): invoiced, voided, collected, reversed and net, by payment method. A correction counts on the day it is made, so past days never change.
- **Print views** of the invoice and of each receipt (`/print/<clinic>/invoices/<id>`), outside the workspace shell. They replace the stored PDFs planned in the API specification for now.
- **Accountants** read invoices without `patients.view`: the invoice carries the billed name.
- **Migration 0027:**
  - `invoices`, `invoice_items`, `payments`: command tier, RLS on `invoices.view`, composite tenant keys, audit triggers;
  - guards for everyone, `postgres` included: an issued invoice changes only through payments or voiding; lines exist only in draft; payments are never deleted, and only go from recorded to reversed; checks keep the paid amount between 0 and the total and coherent with the status;
  - `create_invoice_draft`, `update_invoice_draft`, `discard_invoice_draft`, `issue_invoice`, `void_invoice`, `record_payment`, `reverse_payment`, `revenue_summary`;
  - lock order: idempotency key, invoice row, payments, counters.
- **New error codes:** `INVOICE_IMMUTABLE`, `INVOICE_INVALID_TRANSITION`, `PAYMENT_EXCEEDS_BALANCE`.
- **Tests:**
  - **10 database tests** (`billing.test.ts`):
    - drafts at the booked price, idempotency, one open invoice per appointment, cancelled appointments not billable;
    - line totals rounded half-up, every invalid input rejected, the total capped at 10,000,000 MAD;
    - numbering, snapshots, immutability enforced on `postgres` too;
    - **five desks issuing at once, one of them rolling back: numbers 1 to 5, no gap**;
    - partial and full payment, overpayment refused, gapless receipts, idempotent retries;
    - reversals and status recomputation, payments neither deletable nor editable;
    - **three desks collecting the same balance at once: exactly one payment**;
    - voiding rules;
    - permissions: the front desk bills and collects; void and reversal only for owner, admin and accountant with MFA; doctors and other clinics see nothing and get `FORBIDDEN` or `NOT_FOUND`;
    - the revenue summary per local day.
  - The isolation tests cover the three new tables (the fixture adds an invoice, a line and a payment). The security metadata tests list them as command tables.
  - **6 unit tests:** money in cents (parsing with a dot or comma, half-up rounding, formatting) and the actions offered per status.
- **Verified:**
  - typecheck and lint clean;
  - 118 unit and component tests;
  - database 179 passed + 1 expected failure (SC-AUD-03, still open);
  - production build passes.
- **Not verified:**
  - the screens with live data (no backend on this machine);
  - printing on paper.
- **Pending decisions (BR-F-09):** VAT, the legal mentions required on invoices (ICE, IF, RC…), credit notes and fiscal-year rules need an accountant before commercial use. Invoices in the patient portal are P1.

### Added — Module 9: Notifications (2026-11-11)

- **What gets planned**, from the domain-event outbox, by the database (`private.plan_notifications()`, every minute):
  - a **confirmation** and the clinic's **reminders** (its offsets, e.g. 24 h and 2 h) when an appointment is confirmed;
  - on a **reschedule**, the scheduled messages are cancelled, then a "moved" message and new reminders are planned;
  - on a **cancellation**, the scheduled messages are cancelled and a cancellation message is planned, except when the patient left the waiting room, for a duplicate, or once the start has passed;
  - a **delay** reported by the doctor reaches the patients waiting and those confirmed within the next 3 hours;
  - **"your turn is near"** goes once per ticket, at the clinic's configured position.
  - **Quiet hours (21:00–08:00, clinic time):** a reminder moves to 08:00, or is recorded as not sent when that would be after the start.
  - **One message per patient and event**, on the patient's preferred channel; a patient with no preferred channel gets none. A unique idempotency key makes re-planning a no-op.
- **Before each send, the database re-checks** that the appointment or ticket still matches (otherwise "stale"), that the patient's latest consent for the channel is a yes, and that an address exists. Messages that fail a check are recorded as not sent, with the reason.
- **Templates:** French and Arabic platform defaults for SMS, WhatsApp and e-mail; a clinic may add its own versions (one active per event, channel and language). Only `{clinic}`, `{date}`, `{time}`, `{ticket}` and `{delay}` are allowed, so **no service, reason or other clinical detail can appear in a message**; SMS and WhatsApp bodies are limited to 320 characters. The content of a sent message is not stored, and the recipient is stored masked.
- **Sending:**
  - **worker endpoint `POST /api/internal/jobs/dispatch`**, called every minute by pg_cron + pg_net: an HMAC-SHA256 signature of `<timestamp>.<body>` and a timestamp less than 5 minutes old; the answer is counts only, `no-store`;
  - **no service-role key:** the worker calls three database functions as `anon`, each guarded by a job key whose SHA-256 is stored in `private.job_credentials` (the same secret signs the calls);
  - leases of 120 s with `skip locked` (two workers never send the same message), retries after 1, 5, 15 and 60 minutes, at most 5 attempts, permanent errors failing at once, an append-only attempt log, late provider answers ignored;
  - **providers:** an adapter interface with a `disabled` mode (default: messages stay planned, nothing is sent) and a `simulator` for development and staging. **No real SMS, WhatsApp or e-mail provider is connected yet** (a commercial choice still to make).
- **Appointment file:** a "Messages au patient" section (owner, admin, receptionist, via `notifications.view_log`) shows each message's event, channel, masked recipient, status, time, attempts and why it was not sent.
- **Migration 0026:** `notification_templates`, `notifications`, `notification_attempts` (append-only), the planner, `jobs_plan_notifications()`, `jobs_claim_notifications()`, `jobs_record_attempt()`, `private.call_dispatch()` and guarded pg_cron schedules. The domain-event outbox is now consumed (`processed_at`, up to 5 attempts per event).
- **Configuration:** `JOBS_SECRET` and `NOTIFICATIONS_PROVIDER` in `.env.example` (server only, never `NEXT_PUBLIC_`).
- **Tests:**
  - **13 database tests** (`notifications.test.ts`):
    - confirmation and reminders planned once, quiet hours, re-planning after a reschedule or a cancellation, no cancellation message after "left";
    - turn-approaching and delay messages;
    - never a reminder after a cancellation; consent, address and locale; no clinical detail; the masked recipient;
    - templates with any other placeholder rejected;
    - backoff, the fifth attempt failing, permanent errors, late answers ignored, lease timeouts;
    - the job key required, and signed-in users refused;
    - two concurrent workers claiming disjoint messages;
    - the message log visible to the front desk of the clinic only, templates to nobody;
    - the SQL signature matching the endpoint's verification.
  - **Security metadata tests:** the three job functions are the only new functions `anon` may execute, and each must call `private.require_job_key(p_job_key)`. The isolation tests cover both new tenant tables; the contract test checks the worker's calls against `anon`'s grants.
  - **15 unit tests:**
    - signature: reference vector, tampering, wrong secret, ±5 minutes, malformed headers, short secret;
    - providers: disabled by default, simulator, timeout and exception handling;
    - worker run: counts only, disabled mode claims nothing, stops on errors;
    - the route: `401` for unsigned, wrongly signed or stale calls and without `JOBS_SECRET` (the database is never called), `413` for a large body, counts only on success, `503` with no detail on a database refusal.
- **Verified:**
  - typecheck and lint clean;
  - 112 unit and component tests;
  - database 169 passed + 1 expected failure (SC-AUD-03, still open);
  - production build passes.
- **Not verified:**
  - pg_net calling the endpoint and pg_cron scheduling, on a real Supabase project (see the deployment notes in DATABASE_SCHEMA.md);
  - any real provider (none chosen); delivery receipts (`/api/webhooks/*`) are not built;
  - the Messages section with live data.

### Added — Module 8b: SmartFlow live (2026-11-11)

- **Live queue screens:**
  - reception and the doctor console subscribe to private Supabase Realtime topics and refresh when a hint arrives, with 60-second polling kept as a fallback;
  - the browser receives only the user's own short-lived access token, from a server action. The refresh token stays in the server cookie.
- **Waiting-room screens:**
  - **Settings → "Écrans de salle d'attente"** (owner and admin): create a screen for all doctors or a selection, copy its link (shown once), see when it was last online, revoke it;
  - **the public page `/display`** (French and Arabic, `noindex`) shows, for each doctor:
    - the ticket in consultation, the called tickets (announced to screen readers) and the next five;
    - how many patients are waiting, a clock, and a warning when the connection drops;
    - **never a patient name, file number, phone or service.**
  - **`GET /api/display`**: the token is sent as `Authorization: Bearer`, so it is never in a URL or an access log (the API specification is updated). The response is `no-store`.
- **Patient portal:** "Votre passage aujourd'hui" shows the linked patient's ticket and how many patients are ahead, "c'est votre tour" when called, and an estimate range. It refreshes every 30 seconds.
- **Estimate ranges:** the upper bound widens to max(20 %, p80 − median) wherever 20 or more consultations were measured.
- **Migration 0025:**
  - **realtime hints at commit**, on `clinic:<id>:board:<date>` and `clinic:<id>:doctor:<doctor>:<date>`. Payloads hold ids and the queue version only.
  - **topic authorization**: a policy on `realtime.messages` calls `private.can_receive_queue_topic()`. The board topic needs `queue.view`; a doctor topic also needs, for a practitioner-only member, that doctor's own agenda.
  - **display screens**: `queue_display_screens` with `create_display_screen()` (256-bit token returned once, SHA-256 stored, the hash never readable), `revoke_display_screen()` and `display_snapshot()`, the only function `anon` may execute.
  - **portal**: `portal_get_my_queue_status()`, with each clinic's own time zone.
  - **end of day**: `private.close_stale_sessions()`.
  - **pg_cron schedules** for statistics (nightly), overdue estimates (every minute) and stale sessions, created where pg_cron exists.
- **Test harness:** the Supabase shim gains a minimal Realtime interface (`realtime.messages`, `realtime.topic()`, `realtime.send()`), following Supabase's documented interface.
- **Tests:**
  - **6 database tests** (`smartflow-live.test.ts`):
    - hints on both topics, with exactly three id/version fields, sent at commit only;
    - topic access for reception, a doctor's own and another doctor's agenda, another clinic, an accountant, a patient, an outsider, and malformed topics;
    - screens: owner/admin only, token once and stored hashed, anonymous snapshot holding no patient data, doctor filter, wrong or revoked token answering `NOT_FOUND`, `last_seen_at` tracked;
    - the portal showing only one's own ticket and position;
    - the end-of-day job closing past days only.
  - **Security metadata tests stay strict:**
    - `display_snapshot` is the only anonymous function, and must look tokens up by digest;
    - the new topic helper is the only new private function callable by `authenticated`.
    - The isolation tests cover the screens table.
  - **4 unit and component tests:**
    - the widened range;
    - the display board: bearer header and never the URL, numbers only, revoked and missing-link states.
- **Verified:**
  - typecheck and lint clean;
  - 97 unit and component tests;
  - database 156 passed + 1 expected failure (SC-AUD-03, still open);
  - production build passes;
  - in the browser, the display page in French (missing link) and Arabic, RTL (retry state, since this machine has no backend): 0 axe violations, `no-store` and `noindex` confirmed, `404` without a token.
- **Not verified:**
  - delivery of realtime messages to browsers, which needs a Supabase project with Realtime Authorization enabled;
  - the screens and the portal with live data;
  - the pg_cron scheduling.
  - See the deployment notes in DATABASE_SCHEMA.md.

### Added — Module 8a: SmartFlow core (2026-11-11)

- **Doctor console** ("Ma journée", today), for each of the doctor's own agendas:
  - the day's state (not started, open, paused, closed) and any announced delay;
  - start, pause, resume, report a delay, close the day;
  - the current consultation, with "Terminer";
  - "Appeler le patient suivant";
  - called patients ("Commencer", or "Absent, remettre en attente");
  - the waiting list in queue order, with priority badges and an estimated start range.
- **Reception waiting room:**
  - estimated ranges and "Appelé" / "Prioritaire" badges;
  - set or remove priority, with a reason chosen from a list;
  - "Faire passer avant" (move up), with a reason;
  - corrections "Arrivé en retard" (after a no-show) and "Annuler le démarrage".
- **Both screens refresh every 20 seconds** while visible, standing in for realtime updates until 8b.
- **Migration 0024:**
  - **Calling and consultations:**
    - `call_next` (priority, then order key, then ticket);
    - `recall_entry`, which keeps the patient's place;
    - `start_consultation`: one patient at a time per doctor, and the day opens on first use;
    - `complete_consultation`.
  - **Priority and reordering, by a person with a reason only:** `set_queue_priority` and `move_queue_entry_before`.
  - **Corrections** (`correct_appointment_status`), owner and admin only, with a reason:
    - A13: undo a consultation start within 15 minutes;
    - A14: a no-show who arrives late the same day gets a new ticket, queued by arrival.
  - **The doctor's day:** `open_doctor_day`, `pause/resume/close_doctor_session`, `report_doctor_delay`. Closing is refused during a consultation and returns the number of patients still waiting.
  - **Estimates v1:**
    - recomputed at commit whenever the queue changes;
    - based on the doctor's availability (in consultation, idle, not started with first window plus delay, paused);
    - durations are observed medians once 20 or more consultations are measured, otherwise the booked duration.
    - `consultation_duration_stats` with its rebuild function, to schedule nightly at deployment.
  - **Locking:** `mark_left` was replaced so that every queue command follows one global lock order (appointment → doctor bookings → session → entries). No two queue commands can deadlock each other.
  - **New error codes:** `SESSION_PAUSED`, `SESSION_INVALID_TRANSITION`, `DOCTOR_BUSY`, `CORRECTION_WINDOW_PASSED`.
- **Tests:**
  - **9 database tests** (`smartflow.test.ts`):
    - call/start/complete in order, with the busy and scope refusals;
    - recall keeping the place, and priority set by staff with a reason;
    - reorder within a level;
    - A13 inside and outside the 15-minute window, and A14 with a new ticket queued by arrival;
    - the full day lifecycle with its guards;
    - estimates in every doctor state, with and without statistics;
    - the statistics rebuild (median 20, p80 26) and its visibility.
  - **The isolation tests now cover the statistics table**, and the security metadata test recognises the new authorization helpers.
  - **2 unit tests** for the estimate range.
- **Verified:**
  - typecheck and lint clean;
  - 93 unit tests;
  - database 150 passed + 1 expected failure (SC-AUD-03, still open), including the contract test for the 12 new calls;
  - production build passes.
- **Not verified:** the console and the waiting room with live data. They need a running Supabase backend, which is unavailable on this machine.
- **Module 8b (next):**
  - Realtime broadcast hints;
  - public display screens (ticket numbers only);
  - patient queue status in the portal;
  - scheduling of the statistics and overdue-estimate jobs;
  - the p80 widening of the range.
  - "Turn approaching" and delay messages come with module 9 (notifications).

### Added — Module 7: reception (2026-11-11)

- **Arrivals (A8):** "Arrivé" on today's confirmed appointments.
  - The database assigns a **gapless ticket per doctor per day** and the queue position (BR-Q-04): on time (within the check-in grace period) means queued at the appointment time; late means queued at arrival time.
  - Refused on another day (`CHECK_IN_NOT_TODAY`), on a closed day (`SESSION_CLOSED`), and on any status other than confirmed.
- **Walk-in patients (A3, MD-10):** "Patient sans rendez-vous" creates the appointment directly checked in, then its ticket. It is queued at arrival time and is idempotent per dialog.
  - Walk-ins **no longer count in the agenda overlap constraint nor in free slots**: a walk-in can always be registered, and booked times stay bookable.
- **Left before the consultation (A11):** "Parti" closes the queue entry and cancels the appointment with the reason "left before consultation", plus an optional note.
- **Waiting room:** for today, per doctor, the patients still waiting, in queue order, with their ticket and how long they have waited.
- **End-of-day list (MD-09):** confirmed appointments whose time and grace period have passed without check-in. Staff mark them absent or cancel them; nothing is automatic.
- **Migration 0023:**
  - the queue foundation of SmartFlow: `doctor_sessions`, created at the first arrival of the day; `queue_entries`; `queue_events`, append-only;
  - RLS on `queue.view`, where a doctor sees their own queue only;
  - composite keys tying entry, session and appointment to the same clinic and doctor;
  - a deferred trigger that rejects any queue state not matching the appointment status;
  - the commands `check_in_appointment`, `register_walk_in` and `mark_left`.
- **Tests:**
  - **9 database tests** (`reception.test.ts`):
    - check-in effects (ticket, entry, history, queue version);
    - late arrivals queued at arrival time;
    - refusals (other day, other status, closed day, permissions, other clinic);
    - walk-ins alongside a booked appointment, idempotent, priced, on the 5-minute grid;
    - 8 simultaneous arrivals receiving tickets 1–8 with no gap;
    - "left" effects;
    - the queue/status mismatch rejected, immutable ticket, append-only trail;
    - queue visibility.
  - **The isolation tests now cover the 3 new tables.**
  - **3 unit tests** for queue order, waiting time and the end-of-day list.
- **Verified:**
  - typecheck and lint clean;
  - 91 unit tests;
  - database 141 passed + 1 expected failure (SC-AUD-03, still open), including every existing booking, concurrency and slot test under the changed overlap rule;
  - production build passes.
- **Not verified:** the reception screen with live data. It needs a running Supabase backend, which is unavailable on this machine.
- **Out of scope** (module 8, SmartFlow):
  - calling patients, starting and finishing the consultation;
  - priorities and reordering;
  - corrections (A13, A14);
  - wait-time estimates;
  - realtime updates, display screens, the doctor console;
  - delays, and opening and closing the day.

### Added — Module 6: staff appointments (2026-11-11)

- **Appointment file** (`/w/[slug]/appointments/[id]`), reached from reception, the doctor's day and the patient file:
  - patient, doctor, service, local date and time, origin, price snapshot;
  - who booked it, overbooking reason, cancellation (reason and by whom);
  - the actions still possible for its status;
  - the **history timeline** (created, status changes, moves with old and new times, reason, and the name of the staff member).
- **Visit reason:** an optional short field when booking. It is shown only to roles with `appointments.view_reason`, and that permission is now **enforced by the database**:
  - the `patient_reason` column is no longer readable from the table;
  - `get_appointment` returns it only with the permission.
  - The hint asks for no medical detail.
- **Book from the patient file:** the "Nouveau rendez-vous" button opens the booking dialog with the patient already selected.
- **Migration 0022:**
  - `get_appointment()` and `list_appointment_history()`, both scoped like the agenda (other clinics and other doctors' appointments answer `NOT_FOUND`);
  - `private.member_display_name()`;
  - the `patient_reason` column grant.
- **Audit fixes:**
  - **SC-AUD-18:** commands now check access before locking the appointment, so a user of another clinic can no longer wait on, or hold, that lock;
  - **SC-AUD-16:** the slot picker follows the WAI-ARIA radio-group pattern (one Tab stop, arrow keys, Home/End, mirrored in Arabic).
- **Translations:** French and Arabic labels for the two system-only cancellation reasons.
- **Tests:**
  - **7 database tests** (`appointments.test.ts`):
    - the full transition matrix: confirm, cancel, reschedule and no-show from each of the 7 statuses. Each succeeds exactly where the transition table allows, and every refusal leaves the appointment unchanged;
    - the visit reason withheld without the permission and unreadable from the table;
    - the appointment scope;
    - a check that every role able to write appointments may also see the reason (command results include the full row);
    - the history order, times and staff names;
    - the lock race. Before the fix it hit `lock timeout`; after, it gets an immediate `NOT_FOUND`.
  - **3 component tests** for the slot picker keyboard, including RTL.
- **Verified:**
  - typecheck and lint clean;
  - 88 unit and component tests;
  - database 132 passed + 1 expected failure (SC-AUD-03, still open), including the application ↔ database contract test for the new calls;
  - production build passes.
- **Not verified:** the appointment file and the patient-file booking with live data. They need a running Supabase backend, which is unavailable on this machine.
- **Out of scope** (later modules):
  - check-in, walk-ins, queue and status corrections (modules 7–8);
  - the end-of-day list (module 7);
  - expiry of pending requests and online booking (S7);
  - notifications (module 9).

### Added — Module 5: services and availability (2026-11-11)

- **Services page** (`/w/[slug]/services`, `services.manage`):
  - bilingual name, default duration (5-minute steps) and price in MAD, online-booking flag;
  - create, edit, archive and restore. Services are never deleted, because appointments reference them;
  - shows how many doctors offer each service.
- **Schedules** (`/w/[slug]/schedules`, `schedules.view`), then one page per doctor:
  - **regular weekly hours:** several ranges per day, "copy Monday to Tuesday–Saturday", hours per week;
  - **dated overrides** (Ramadan, summer…), which replace the regular hours during their dates;
  - **time off** in the clinic's local time (leave, training, sick, personal, other);
  - doctors without broader rights see and edit only their own schedule; receptionists may manage time off.
- **Conflicts, never silent changes (BR-B-12):** after any change, the page lists future appointments that now fall outside the hours, in time off or on a closure, with a link to that day's agenda. Nothing is moved or cancelled.
- **Migration 0021:**
  - `save_doctor_schedule()` saves a schedule and its ranges in one transaction. Overrides must be dated, and overlapping schedules are refused (`SCHEDULE_OVERLAP`, a new error code);
  - `list_doctor_booking_conflicts()` uses the booking rules themselves and returns no patient data.
- **Fixed in `get_available_slots`:**
  - **audit SC-AUD-02:** the overlap search is now bounded by time, so a week of slots with a year of history fits the 1 s budget, against 2–5 s before;
  - **a latent time-change defect (BR-TZ-03), found by the new property tests:** on 2027-02-07 (Ramadan switch), a 20-minute slot in the repeated hour lasted 80 minutes. Slots now end at start + duration, and local times skipped by a switch are no longer offered.
- **Navigation:** "Prestations" and "Horaires" in the Clinique group, by permission.
- **Development gallery:** a demo of the weekly hours editor.
- **Tests:**
  - **7 database tests** (`availability.test.ts`):
    - an atomic save with full rollback on any invalid range;
    - overrides (dated, non-overlapping, kind immutable);
    - permissions and doctor scope;
    - cross-clinic foreign keys;
    - conflicts for reduced hours, time off and closures, with appointments unchanged, no patient data, and scoped access;
    - **property tests around every time change in the next two years:** every slot is exact, distinct, on its grid and inside its window, and every slot offered on the switch day can be booked.
    All 7 failed before the migration.
  - **9 unit tests:** range validation (overlap, order, grid, format), schedule and time-off schemas, editing helpers, current-version choice, time-range parsing.
- **Verified:**
  - typecheck and lint clean;
  - 85 unit tests;
  - database 125 passed + 1 expected failure (SC-AUD-03, still open), including the application ↔ database contract test for the new calls;
  - production build passes;
  - axe found 0 violations on the hours editor in French and Arabic, and the RTL layout was checked at 429 px and 768 px.
- **Not verified:** the three new screens with live data. They need a running Supabase backend, which is unavailable on this machine (Docker).

### Changed — product renamed to SmartCabin (2026-11-11)

- **SmartClinic is now SmartCabin** everywhere, 97 occurrences in 48 files:
  - interface brand and page titles;
  - French and Arabic messages;
  - the authenticator (TOTP) label;
  - documentation and code comments;
  - package name, Supabase `project_id`, dev-server names, test database name.
- **Database settings renamed** from `smartclinic.*` to `smartcabin.*` (`change_reason`, `actor_type`), inside the existing migrations. No database outside throwaway test instances had applied them; future renames go through new migrations.
- **Unchanged:** the project folder name, "SmartFlow" (queue module) and the `SC_LOCALE` cookie.

### Fixed — deadlocks between simultaneous overlapping bookings (2026-11-11, audit SC-AUD-23)

- **The problem:** two bookings or reschedules for the same doctor, sent at the same moment with overlapping times, could deadlock on the overlap constraint (`40P01`). Reception then saw "unexpected error" instead of "slot taken", and `concurrency.test.ts` failed intermittently. No double booking was ever committed.
- **Migration 0020:**
  - `private.lock_doctor_bookings()`, a transaction-scoped advisory lock per doctor, taken just before writing by `book_appointment` and `reschedule_appointment`;
  - lock order is acyclic (key → doctor, row → doctor);
  - nothing else in those functions changed.
- **Error mapping:** `40P01` and `40001` now map to the retry message (`UNAVAILABLE`) instead of "unexpected error".
- **Tests:**
  - 24 rounds of 6 simultaneous overlapping bookings and 9 rounds of 6 overlapping reschedules. Every failure must be `SLOT_UNAVAILABLE` and no overlap may be committed. Both tests failed before the migration (22 deadlocks) and pass after it;
  - 1 unit test for the mapping.
- **Verified before the rename:**
  - full database suite green 3 times in a row (117 passed + 2 expected failures);
  - concurrency file green 5 times alone;
  - typecheck, lint, 76 unit tests and the production build pass.

### Audit — engineering quality and security (2026-11-11)

- **Report:** [QUALITY_SECURITY_AUDIT.md](QUALITY_SECURITY_AUDIT.md).
  - No CRITICAL finding; 3 HIGH, 8 MEDIUM, 12 LOW.
  - One HIGH, SC-AUD-23, concerns deadlocks between simultaneous overlapping bookings. Fixed the same day by migration 0020 (see above).
  - No application code changed.
  - Production readiness not claimed.
- **New database tests:**
  - adversarial checks: invitation revocation, concurrent reschedule into one slot, confirm racing cancel, stale-version edits, UI/database transition parity;
  - a query-plan probe on synthetic volume;
  - an application-to-database contract test: every RPC call, column and grant used by `src/`.
- **Two open findings are recorded as expected-failure tests,** which will turn red when corrected:
  - SC-AUD-02, slow free-slot lookup;
  - SC-AUD-03, suspension lifted through an invitation.

### Verified — database foundation (2026-11-10)

- **Database tests now run without Docker.** They use an embedded PostgreSQL 17 (`embedded-postgres`) with a minimal Supabase shim (`tests/db/harness/`): roles, `auth.users`, `auth.uid()`/`auth.jwt()`, default privileges. Setting `TEST_DATABASE_URL` runs them against the local Supabase stack instead.
- **Migrations 0001–0013 and the seed apply cleanly.**
- **Fixed:**
  - concurrent retries with one idempotency key returned `SLOT_UNAVAILABLE` instead of the original appointment (migration 0014);
  - the suspended-member isolation test was too strict (a user may see their own membership row).

### Added — Module 1: authentication and clinic onboarding

- **Sign-up** for clinic owners: email confirmation, with no account enumeration.
- **Password reset:** request, then a new password; other sessions are signed out.
- **Email-link callback** `/[locale]/auth/callback`: PKCE `code` and `token_hash`, same-site redirect only.
- **Onboarding page** `/onboarding`:
  - clinic name, a booking-address slug with a live availability check, city, phone, language;
  - acceptance of the current terms and privacy policy;
  - next step: MFA.
- **Migration 0015:**
  - `create_clinic` now refuses to run until the caller has accepted the current terms of service and privacy policy (`LEGAL_ACCEPTANCE_REQUIRED`);
  - new `is_slug_available()`.
- **Routing:** a staff account without a clinic lands on onboarding; phone accounts land on the portal.
- **Tests:** 6 database tests (legal acceptance, DPA restricted to MFA owners, append-only acceptances, slug check) and 16 unit tests (password policy, slug rules, open-redirect protection, routing).
- **Not verifiable without Supabase Auth (Docker):** the actual email, OTP and TOTP exchanges with GoTrue.

### Added — Module 2: clinic and membership management

- **Team** (`/w/[slug]/team`):
  - members with name, email, role, status and practitioner badge;
  - role change, suspend, reactivate and remove, all with confirmations;
  - open invitations with revoke;
  - invitation dialog returning a one-time acceptance link (token in the URL fragment, only its hash stored). Email delivery comes with Notifications.
- **Invitation acceptance** (`/invite#token`): the signed-in account's confirmed email must match.
- **Settings** (`/w/[slug]/settings`):
  - clinic data processing agreement, accepted by an MFA-verified owner;
  - clinic profile (column grants keep status, slug and time zone out of reach);
  - booking policy;
  - clinic closures.
- **Migration 0016:** `list_clinic_members()` (members.view) and `get_clinic_dpa_status()`.
- **Navigation:** a "Clinique" group (Équipe, Paramètres), shown by permission.
- **Tests:**
  - 6 database tests: member listing scope, NOT_FOUND across clinics, closures by role, booking-policy RLS, BR-T-07 online-booking guard, DPA status;
  - 6 unit tests: role management rules, settings schemas, date-range parsing.

### Added — Module 3: doctor management

- **Doctors page** (`/w/[slug]/doctors`), for `doctors.manage`:
  - create and edit a practitioner (name in French and Arabic, specialty, professional phone, INPE);
  - optional link to a member account of the same clinic (database composite FK);
  - online-bookable flag;
  - deactivate and reactivate. Deactivation shows how many future appointments remain booked, and does not cancel them.
- **Offered services**: one dialog per doctor, with optional duration and price overrides. It is saved by the new atomic command `set_doctor_services` (migration 0017). Unselected services are deactivated, never deleted, because past appointments still reference them.
- **Migration 0017:** `set_doctor_services()` and `count_future_appointments()`.
- **Catalog actions:** also prepared for services (create, edit, archive), used by Module 5.
- **Tests:**
  - 6 database tests: account link limited to the same clinic, role refusals, atomic replace, full rollback on an invalid item, cross-clinic and permission refusals, future-appointment count;
  - 7 unit tests: doctor and service schemas, 5-minute steps, decimal comma.

### Fixed — concurrent booking retries (2026-11-11)

- **Deadlock under concurrent retries.** Retries of one booking with the same idempotency key could deadlock (`40P01`) through the unique key index and the exclusion constraint. The concurrency suite caught it intermittently. Migration 0019 serializes same-key requests with a transaction-scoped advisory lock. The full database suite then passed three times in a row.

### Added — Module 4: patient management

- **Atomic registration:** `register_patient` creates the record and its consents in one transaction (migration 0018). This closes the two-write gap noted in Phase 4.
- **Patient file** (`/w/[slug]/patients/[id]`):
  - identity and contact;
  - consents, current decision plus history;
  - appointments;
  - possible duplicates.
  - Opening it writes `patient.viewed` to the audit log (BR-D-03, through `get_patient`). Practitioner-only doctors get NOT_FOUND for patients who are not theirs.
- **Edit, archive and restore:** archiving uses a command, because `status` is not a grantable column.
- **Consents:** grant or withdraw a decision (append-only history).
- **Duplicate merge:**
  - the merged record becomes history (`merged_into_id`), and its appointments stay attached to it, since patient ids are immutable on appointments;
  - portal links move to the surviving record;
  - the surviving file shows both histories.
- **Tests:**
  - 8 database tests: atomic rollback, origin and role refusals, audit of views, doctor scope, archive permissions, duplicate detection, merge rules;
  - 2 unit tests: update schema, column mapping.

### Added — Phase 4: design system and workspaces (2026-11-10)

- **Next.js 16 application** (App Router, TypeScript strict, Tailwind CSS 4), with French and Arabic routing (`/fr`, `/ar`) and a proxy for session refresh.
- **Design tokens and typography:**
  - semantic colors (navy structure, muted teal accent, status tones);
  - IBM Plex Sans + Plex Sans Arabic;
  - 6-step type scale.
  - See [UI_UX_GUIDELINES.md](UI_UX_GUIDELINES.md).
- **Components** (`src/shared/ui`): button, form controls, field, badge, data table + skeleton, dialog, confirm dialog, dropdown menu, toasts, empty/error/unavailable states, page header, section, metric strip, application shell (rail + drawer, RTL-aware).
- **Workspaces, backed by the database through RLS:**
  - clinic dashboard (today's figures computed from records);
  - reception (day agenda; book, confirm, move, cancel, mark absent);
  - doctor's day;
  - patients (search, registration with consents);
  - patient portal (linked appointments);
  - platform administration (clinic lifecycle).
- **Sign-in screens:** staff email/password, TOTP MFA enrollment and verification, patient phone OTP.
- **Migration 0013** (read-only): `platform_list_clinics()`, `portal_list_my_appointments()`, `private.require_authenticated()`.
- **Development-only gallery:** `/[locale]/design-system` and `/[locale]/design-system/shell`.
- **Tests:** 43 unit and component tests (formatting, time zones, phone numbers, error mapping, status rules, KPI computation, schema validation, dictionary parity, Field, DataTable, MetricStrip, ConfirmDialog).

### Added — Phase 3: database foundation (2026-11-10)

- Migrations 0001–0012: identity, tenancy, catalog, scheduling, patients, appointments, compliance, RBAC, RLS, audit, commands. See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
- Synthetic development seed and database integration tests (`tests/db/`).

### Not yet verified

- ~~Database migrations and database tests have not run yet.~~ Superseded on 2026-11-10: they run on an embedded PostgreSQL (see "Verified — database foundation").
- The Supabase Auth flows (email links, SMS OTP, TOTP) have not run end to end: the local Supabase stack needs Docker, which is unavailable on the development machine.
- The workspaces were checked visually with no backend ("service unavailable" states, the gallery, RTL), not yet with live data.
