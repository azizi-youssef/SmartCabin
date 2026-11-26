# SmartCabin — Super admin console

Status: 2026-11-26. Covers the platform administration (`/platform`): what exists, what was added in
migration 0040, what is still missing and why. Rules: no duplicated structure, no bypass of RLS, no
patient data (MD-18, RBAC §4).

## 1. Architecture audit

Authorization is enforced three times: the layout (`/platform` requires a platform admin with an `aal2`
session, otherwise redirect to `/mfa` or a forbidden state), the Server Actions, and every database
function (`private.require_platform_admin()`: a row in `platform_admins` not revoked **and** an MFA
session). `SUPER_ADMIN` is deliberately not a clinic role: a platform admin has no membership, so RLS
gives no row of any patient table. Platform functions are `security definer`, return organization data
and counts, and are not executable by `anon`.

| Requirement | State | Where |
| --- | --- | --- |
| Clinics, active, pending, suspended | Done | `platform_summary`, `/platform` |
| MRR | Done | `platform_summary`, `platform_kpis` |
| ARR, churn, trial conversion, new registrations, users, active subscriptions | **Added (0040)** | `platform_kpis`, `src/modules/platform/kpis.ts` |
| Clinic directory, search, filters, pagination, sort | Done | `platform_search_clinics` (0038) |
| Approval, rejection, suspension (with reason), reactivation, controlled closure | Done | `platform_set_clinic_status` (0037) |
| Edit a clinic, clinic activity history | Done | `platform_update_clinic`, `platform_clinic_history` (0038) |
| Plans, prices, limits, trial and grace periods, upgrade requests, expiry | Done | `subscription_*` (0029), `platform_save_plan`, `platform_plan_usage` |
| Platform user directory | **Added (0040), actions (0045)** | `platform_search_users`, `/platform/users` ("Gestion des utilisateurs") |
| Audit trail view | **Added (0040)** | `platform_audit_search`, `/platform/audit` |
| Monitoring (database, notification worker, sign-ins) | **Added (0040)**, counts only | `platform_monitoring`, `/platform/monitoring` |
| Immutable audit | Done (0007): append-only trigger, no `update`/`delete` grant, field names only | `audit_logs` |
| Payment history, refunds, outstanding payments, month and year comparisons, CSV export | **Added (0041)** | `subscription_payments`, `platform_*_subscription_payment`, `platform_finance_summary`, `/platform/finance`, `/api/platform/payments` |
| PDF export | **Not done** | the finance page prints from the browser; a generated PDF needs a layout and the accountant's legal mentions |
| Support tickets, priorities, assignment, status, internal notes, resolution history | **Added (0042)** | `support_*`, `platform_*_support_*`, `/platform/support`, clinic page `/w/<clinic>/support` |
| Role management, account suspension, sign-in block | **Added (0045)** | `platform_set_member_role/status`, `platform_set_user_blocked`, `/platform/users/<id>` (see §7) |
| Invitations from the platform | **Not done** | still the clinic owner's (see §7) |
| API error and latency monitoring, security alerts | **Not in the database** | host log drain (see §3) |

Observed gaps, none introduced by this work: refused attempts are not in `audit_logs` (only committed
changes are), the subscription "payments" are manual and untracked (there is no payment table, the
`payments` table is the clinics' patient payments), and the user directory has no platform-level
suspension (suspension is a clinic-membership state managed by the clinic's owner).

## 2. Formulas (`platform_kpis`, 0040)

The database returns raw counts; ratios are computed once in `src/modules/platform/kpis.ts` (tested in
`kpis.test.ts` and `tests/db/platform-overview.test.ts`). A ratio without a base is "—", never 0 %.

| Figure | Formula |
| --- | --- |
| MRR | sum of `monthly_price_mad` of the `active` subscriptions of `active` clinics |
| ARR | 12 × MRR |
| Active subscriptions | `active` subscriptions of `active` clinics |
| Churn (30 days) | paying subscriptions ended or cancelled in the last 30 days ÷ paying subscriptions live at the start of the window. Paying = priced plan and a billing period (a trial never has one) |
| Trial conversion (90 days) | clinics whose trial ended in the last 90 days and that then had a paid period ÷ clinics whose trial ended in the last 90 days |
| New registrations | clinics created in the last 30 days, against the 30 days before |
| Platform users | distinct active clinic members plus non-revoked platform admins; patient portal accounts excluded |

## 3. Security decisions

- **No new table in 0040.** Four read-only `security definer` functions over existing tables.
- **Audit view.** Restricted to organization entities (the list of `platform_clinic_history`): `clinics`,
  `clinic_settings`, `clinic_members`, `clinic_invitations`, `clinic_closures`, `doctors`, `services`,
  `doctor_services`, `doctor_schedules`, `doctor_time_off`, `subscriptions`. Patients, appointments,
  billing and medical records are never returned; `metadata` is never returned; only field names.
  The filter values are validated in the database (entity whitelist, action pattern `[a-z_.]*`).
- **Users.** Names, e-mails, roles, status, last sign-in. Roles and suspension stay with each clinic's
  owner: the platform does not edit a tenant's team (tenant boundary, least privilege). A platform-level
  suspension would be a new, audited command and a product decision.
- **Monitoring.** Counts and ages: database size, connections, notifications sent, failed, late
  (scheduled more than 15 minutes ago) and retrying, sign-ins over 24 hours. No recipient, no message
  body, no log line. API errors, latency and security alerts belong to the host's log drain and an
  alerting tool (structured lines with a request id, `reportError`), not to a table duplicated here.
- **Tests.** `tests/db/platform-overview.test.ts` (7): admin with MFA only (aal1, owner, receptionist,
  outsider refused, `anon` cannot execute), KPI counts and formulas, staff directory without patient
  portal accounts, audit without patient-level entities, append-only for every role, monitoring shape.
  `tests/e2e/platform-overview.spec.ts`: MFA gate, pages, search, owner refused.

## 4. Implementation plan for what is missing

Each item needs a product or legal decision first.

1. ~~Subscription payments and refunds~~ — done in 0041, see §5.
2. ~~Support center~~ — done in 0042, see §6.
3. ~~Platform-level account suspension~~ — done in 0045, see §7. Invitations stay with the clinic.
4. **Persistent failure log for refused administrative attempts.** Today a refused call is only in the
   server logs. A `platform_admin_attempts` append-only table would complete "operation outcome".
5. **Visual identity.** The requested palette (navy `#102B3D`, background `#F4F7FA`, accent `#16B8A6`)
   is a design-token change in `src/styles/globals.css`, to be done for the whole app, not only here.

## 5. Subscription payments and refunds (migration 0041)

One table, `subscription_payments` (not the clinics' patient `payments`): clinic, subscription, `kind`
(`payment` | `refund`), amount, method (`bank_transfer`, `cash`, `cheque`, `card`, `other`), a free
`reference`, `paid_on`, `refund_of`, a note and who recorded it. No card or account number is stored.

- **Append-only for every role.** A trigger refuses `update` and `delete` (also for the database
  owner); `authenticated` has `select` only. A mistake is corrected by a refund and a new payment,
  like the clinics' invoices. Rows are in the audit trail (`subscription_payments.insert`, field names,
  never amounts).
- **Record.** `platform_record_subscription_payment`: amount 0.01 to 1,000,000, a date not in the
  future and at most two years old, a reference unique per clinic (case-insensitive, `DUPLICATE`).
  With `p_paid_until` the paid period is extended in the same transaction through the existing
  `platform_mark_subscription_paid`, so the record and the access it buys cannot drift apart.
- **Refund.** `platform_refund_subscription_payment`: whole or partial, with a 3 to 300 character reason,
  never more than what is left (`REFUND_EXCEEDS_PAYMENT`), never a refund of a refund. The payment row
  is locked, so two concurrent refunds cannot exceed it.
- **Reads.** The clinic's owner, admin and accountant (`subscription.view`) read their own clinic's
  payments (RLS); the platform reads through `platform_search_subscription_payments`.
- **Comparisons** (`platform_finance_summary`, `platform_revenue_by_month`): net = payments - refunds by
  `paid_on` (Africa/Casablanca). This month against last month; year to date against the same calendar
  span last year (1 January to today's date). "Outstanding" = clinics not closed with a `past_due`
  subscription, and the monthly price they owe (same measure as `platform_summary`).
- **CSV** (`GET /api/platform/payments`, same filters as the page, up to 10,000 rows, UTF-8 with BOM):
  no authorization of its own, every row comes through the platform functions, so an anonymous call or
  a clinic owner gets 403. Cells starting with `=`, `+`, `-` or `@` are neutralized (formula injection).
- **Tests.** `tests/db/subscription-payments.test.ts` (10), `finance-filters.test.ts`,
  `tests/e2e/platform-finance.spec.ts` (record, duplicate reference, partial refund, refusal of an
  over-refund, CSV, 403).
- **Known limits.** The "record a payment" form lists up to 100 clinics (active or suspended) by name;
  a larger fleet needs a search field. Amounts are in MAD only. VAT, invoices to clinics and PDF
  receipts are not generated: they need an accountant's decision (BR-F-09) before commercial use.

## 6. Support center (migration 0042)

Three tables, closed to every API role (RLS on, no policy, no grant): `support_tickets` (subject,
category, priority, status, requester, assignee, version), `support_messages` (append-only; a platform
message may be an internal note) and `support_ticket_events` (append-only: creation, status, priority and
assignee changes, who and when: the resolution history). All access is by function.

- **Clinic side.** Owner and admin of the clinic only, with MFA, **also when the clinic is suspended or its
  subscription expired** (that is when it most needs to write); a closed clinic has no access. Functions:
  `support_open_ticket`, `support_reply`, `support_list_tickets`, `support_get_thread`. The clinic never
  receives the priority, the assignee, an internal note or the name of the platform person who answered
  ("Équipe SmartCabin"). A ticket someone else owns and a ticket that does not exist both answer
  `NOT_FOUND`. 10 tickets per clinic per hour (`RATE_LIMITED`).
- **Platform side.** Platform admin with MFA: search (active first, urgent first, oldest first), one ticket
  with its thread and history, summary figures (active, unassigned, urgent, mine, waiting for the clinic,
  resolved in 30 days, average resolution time), update and reply.
- **Life cycle.** `open`, `in_progress`, `waiting_clinic`, `resolved`, `closed`. A public platform answer
  on an open or in-progress ticket sets `waiting_clinic`; a clinic reply on a waiting or resolved ticket
  reopens it (and clears the resolution date); resolved can only be reopened or closed; closed is final
  for both sides (`TICKET_CLOSED`). Assignment accepts an active platform admin only. A change carries
  the ticket's `version`: a stale page is refused (`STALE_STATE`), nothing is overwritten.
- **No patient data.** Free text of at most 2,000 characters, no attachment, a warning in the form. The
  platform admin has no membership, so RLS gives no patient row; the tests check it.
- **Tests.** `tests/db/support.test.ts` (9), `src/modules/support/support.test.ts`,
  `tests/e2e/support.spec.ts` (two people at once: open, take, answer, internal note, clinic never sees
  it, reopen on reply, resolve, close).
- **Notification of answers (0043-0044).** A public answer from the team plans one e-mail to the person who
  opened the ticket, through the existing notification pipeline (event `support_reply`, fr/ar templates, the
  signed worker, retries, attempt log). Only while that person is still an active owner or admin of a clinic
  that is not closed (the worker checks again right before sending: otherwise `skipped`/`stale`), also for a
  suspended clinic. At most one e-mail per ticket and recipient every 15 minutes. An internal note and the
  clinic's own messages send nothing. **The e-mail carries neither the subject nor any text of the ticket or
  of the answer**: it says an answer is waiting and to read it on the Support page after signing in (MFA).
  Nothing about a ticket leaves the application by e-mail. Tests: `tests/db/support-notifications.test.ts` (7).
- **Not done.** A notification to the platform when a clinic writes (the queue and its figures are the signal
  for now); attachments (they would need a storage policy and a scan, and invite patient data); statistics
  per category.

## 7. User management by the platform (migration 0045)

The directory (`/platform/users`, "Gestion des utilisateurs") links each staff account to its page
(`/platform/users/<id>`): account, memberships (clinic, role, status) and the history of what the platform
did, with the reasons. A platform admin with MFA can:

- **Block or allow sign-in everywhere** (`platform_set_user_blocked`): `auth.users.banned_until` is set
  (100 years) or cleared, and the account's open sessions are deleted. A token already issued lives until
  it expires (at most an hour). Not for platform admins, not for oneself. The directory shows "Bloqué" and
  filters on it. The end-to-end test signs in as the blocked person against the real auth service: refused.
- **Suspend, reactivate or remove one membership** (`platform_set_member_status`): the same
  `clinic_members.status` the clinic's owner manages, for one clinic. A removed member returns only through
  a new invitation (`MEMBER_REMOVED`).
- **Change one membership's role** (`platform_set_member_role`), for an active member.

Rules that hold whoever acts: a reason of 3 to 300 characters is required and kept; the last active owner of
a clinic cannot be demoted, suspended or removed (`LAST_OWNER`, checked before anything is written and again
by the deferred trigger at commit); nothing in a closed clinic (`CLINIC_NOT_ACTIVE`); a platform admin cannot
change their own membership; an unchanged value writes nothing. Each action is two audit rows: the
membership's own (field names, actor `platform_admin`) and a `user_accounts.*` row with the reason, listed in
the account's history and in the audit view (new entity `user_accounts`). Staff accounts only: a patient
portal account or a stranger answers `NOT_FOUND`.

- **Tests.** `tests/db/platform-user-management.test.ts` (7), `tests/e2e/user-management.spec.ts`
  (block with a refused sign-in, unblock, role, suspend, reactivate, history with reasons, audit trail,
  platform admin not manageable). The test harness gained a minimal `auth.sessions` table.
- **E-mail to the person (0046-0047).** Blocked, allowed again, membership suspended, reactivated or
  removed: one e-mail to the person concerned, through the existing pipeline (fr/ar templates, signed worker,
  retries), in their language, to their address as it is when the worker runs. It reaches someone who is no
  longer a member (the removal itself). At most one per event, person and clinic every 5 minutes; skipped as
  stale if the state changed again before sending (blocked then allowed...). **The reason the platform wrote
  is never in the e-mail**: it says what happened and whom to ask (the clinic's owner or SmartCabin support).
  A role change sends nothing. A block, which concerns no one clinic, is carried by the person's oldest active
  membership. Tests: `tests/db/user-notices.test.ts` (6).
- **Not done.** Inviting or re-inviting from the platform; blocking a platform admin (revoking one is a
  database operation by design); a bulk action over several accounts; an e-mail for a role change.
