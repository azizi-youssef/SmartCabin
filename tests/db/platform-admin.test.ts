import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asPostgres, asUser, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createUser, createWorld, type World } from './helpers/fixtures';

/**
 * Platform administration P1 (migrations 0036–0037): headline figures and MRR, clinic search
 * with follow-up lists and pages, one clinic's page, reasons for rejecting or closing, and
 * e-mails to clinic owners (status changes, trial ending) through the notification worker.
 * Platform admins with MFA only; organization data and counts, never a patient row.
 */
const JOB_KEY = 'platform-job-key-'.padEnd(48, 'k');
let pool: pg.Pool;
beforeAll(() => {
  pool = createPool(2);
});
afterAll(async () => {
  await pool.end();
});

async function scenario(fn: (db: Db, w: World) => Promise<void>): Promise<void> {
  await withRollback(pool, async (db) => {
    const w = await createWorld(db);
    await actAs(db, asPostgres);
    await db.query("select private.set_job_key_hash(encode(extensions.digest($1, 'sha256'), 'hex'))", [JOB_KEY]);
    await fn(db, w);
  });
}

const admin = (w: World) => asUser(w.users.platformAdmin, 'aal2');

/** A clinic waiting for approval, with its owner (e-mail <owner id>@example.test). */
async function pendingClinic(db: Db, name: string, createdAgo = '0 minutes'): Promise<{ clinic: string; owner: string }> {
  await actAs(db, asPostgres);
  const owner = await createUser(db);
  const clinic = randomUUID();
  const slug = `attente-${clinic.slice(0, 8)}`;
  await db.query(
    `insert into public.clinics (id, slug, display_name, city, status, created_by, created_at)
     values ($1, $2, $3, 'Nador', 'pending_approval', $4, now() - $5::interval)`,
    [clinic, slug, name, owner, createdAgo]);
  await db.query('insert into public.clinic_settings (clinic_id) values ($1)', [clinic]);
  await db.query("insert into public.clinic_members (clinic_id, user_id, role, status) values ($1, $2, 'clinic_owner', 'active')", [clinic, owner]);
  return { clinic, owner };
}

interface Summary { clinics_total: number; pending: number; trials_ending: number; past_due: number; open_requests: number; paying: number; mrr_mad: string; past_due_mad: string }
async function summary(db: Db, w: World): Promise<Summary> {
  await actAs(db, admin(w));
  return one<Summary>(db, 'select * from public.platform_summary()');
}

interface Found { clinic_id: string; status: string; status_reason: string | null; owner_email: string | null; total_count: number; subscription_status: string | null }
async function search(db: Db, w: World, args: Record<string, unknown>): Promise<Found[]> {
  await actAs(db, admin(w));
  const names = Object.keys(args);
  const call = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
  return (await db.query<Found>(`select * from public.platform_search_clinics(${call})`, names.map((n) => args[n]))).rows;
}

async function setSubscription(db: Db, clinic: string, plan: string, status: string, extra = ''): Promise<void> {
  await actAs(db, asPostgres);
  await db.query(
    `update public.subscriptions s set plan_id = (select id from public.subscription_plans where code = $2), status = $3::public.subscription_status,
       current_period_start = now() - interval '20 days', current_period_end = now() + interval '10 days' ${extra}
     where s.id = (private.current_subscription($1)).id`, [clinic, plan, status]);
}

async function plan(db: Db): Promise<void> {
  await actAs(db, asPostgres);
  await db.query('select private.plan_notifications()');
}

interface Note { id: string; user_id: string | null; event_type: string; channel: string; locale: string; status: string; skip_reason: string | null; context_starts_at: string | null }
async function ownerNotes(db: Db, clinic: string): Promise<Note[]> {
  await actAs(db, asPostgres);
  return (await db.query<Note>(
    'select id, user_id, event_type::text, channel::text, locale, status::text, skip_reason, context_starts_at::text from public.notifications where clinic_id = $1 and user_id is not null order by event_type, created_at',
    [clinic])).rows;
}

interface Claimed { notification_id: string; channel: string; recipient: string; subject: string | null; body: string }
async function claim(db: Db): Promise<Claimed[]> {
  await actAs(db, asPostgres);
  return (await db.query<Claimed>('select * from public.jobs_claim_notifications($1, 200)', [JOB_KEY])).rows;
}

describe('platform administration reads (RBAC §4)', () => {
  it('serves platform admins with MFA only', async () => {
    await scenario(async (db, w) => {
      for (const who of [asUser(w.users.platformAdmin, 'aal1'), asUser(w.users.ownerA), asUser(w.users.outsider)]) {
        await actAs(db, who);
        for (const sql of ['select * from public.platform_summary()', 'select * from public.platform_search_clinics()',
          `select * from public.platform_get_clinic('${w.clinicA}')`]) {
          expect((await failure(db, sql)).message, sql).toBe('FORBIDDEN');
        }
      }
    });
  });

  it('counts clinics, follow-ups and MRR from paid subscriptions only', async () => {
    await scenario(async (db, w) => {
      const before = await summary(db, w);
      await actAs(db, asPostgres);
      await db.query("insert into public.subscription_plans (code, name_fr, name_ar, monthly_price_mad) values ('pro', 'Pro', 'برو', 400)");
      await setSubscription(db, w.clinicA, 'pro', 'active');
      await setSubscription(db, w.clinicB, 'pro', 'past_due');
      await pendingClinic(db, 'Cabinet en attente');
      await db.query("insert into public.subscription_change_requests (clinic_id, plan_id, requested_by) select $1, id, $2 from public.subscription_plans where code = 'pro'", [w.clinicB, w.users.ownerB]);
      const after = await summary(db, w);
      expect(after.clinics_total - before.clinics_total).toBe(1);
      expect(after.pending - before.pending).toBe(1);
      expect(after.paying - before.paying).toBe(1);
      expect(Number(after.mrr_mad) - Number(before.mrr_mad)).toBe(400);
      expect(after.past_due - before.past_due).toBe(1);
      expect(Number(after.past_due_mad) - Number(before.past_due_mad)).toBe(400);
      expect(after.open_requests - before.open_requests).toBe(1);
    });
  });

  it('searches clinics and lists the follow-ups, waiting clinics first and oldest first, with pages', async () => {
    await scenario(async (db, w) => {
      const old = await pendingClinic(db, 'Cabinet Zaïo ancien', '3 days');
      const recent = await pendingClinic(db, 'Cabinet Zaïo récent', '1 hour');
      // Text: name without accents, owner e-mail.
      expect((await search(db, w, { p_query: 'ZAIO' })).map((r) => r.clinic_id)).toEqual([old.clinic, recent.clinic]);
      const byEmail = await search(db, w, { p_query: `${old.owner}@example.test` });
      expect(byEmail.map((r) => [r.clinic_id, r.owner_email])).toEqual([[old.clinic, `${old.owner}@example.test`]]);
      // Waiting for approval: oldest first, ahead of everything else.
      const pending = await search(db, w, { p_attention: 'pending' });
      expect(pending.slice(0, 2).map((r) => r.clinic_id)).toEqual([old.clinic, recent.clinic]);
      expect(pending.every((r) => r.status === 'pending_approval')).toBe(true);

      // Trials ending within 7 days, unpaid, open requests.
      await actAs(db, asPostgres);
      await db.query("update public.subscriptions set trial_ends_at = now() + interval '3 days' where id = (private.current_subscription($1)).id", [w.clinicA]);
      await db.query("insert into public.subscription_plans (code, name_fr, name_ar, monthly_price_mad) values ('pro', 'Pro', 'برو', 400)");
      await setSubscription(db, w.clinicB, 'pro', 'past_due');
      expect((await search(db, w, { p_attention: 'trial_ending' })).map((r) => r.clinic_id)).toContain(w.clinicA);
      const unpaid = await search(db, w, { p_attention: 'past_due' });
      expect(unpaid.map((r) => [r.clinic_id, r.subscription_status])).toEqual([[w.clinicB, 'past_due']]);
      expect((await search(db, w, { p_plan: 'pro' })).map((r) => r.clinic_id)).toEqual([w.clinicB]);

      // Pages with a total.
      const first = await search(db, w, { p_query: 'zaio', p_limit: 1 });
      const second = await search(db, w, { p_query: 'zaio', p_limit: 1, p_offset: 1 });
      expect([first[0]?.clinic_id, second[0]?.clinic_id]).toEqual([old.clinic, recent.clinic]);
      expect([first[0]?.total_count, second[0]?.total_count]).toEqual([2, 2]);

      await actAs(db, admin(w));
      for (const call of ['p_limit => 0', 'p_limit => 101', "p_attention => 'everything'", `p_query => '${'x'.repeat(81)}'`]) {
        expect((await failure(db, `select * from public.platform_search_clinics(${call})`)).message, call).toBe('VALIDATION_FAILED');
      }
    });
  });

  it("shows one clinic: contacts, owners, subscription, limits and usage, history, counts, and no patient row", async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      const c = await one<Record<string, unknown>>(db, 'select * from public.platform_get_clinic($1)', [w.clinicA]);
      expect(Object.keys(c).sort()).toEqual([
        'activity', 'address_line', 'approved_at', 'city', 'clinic_id', 'closed_at', 'closure_reason', 'created_at', 'display_name',
        'email', 'history', 'ice', 'legal_name', 'limits', 'open_request', 'owners', 'phone_e164', 'slug', 'status', 'subscription',
        'suspended_reason', 'timezone', 'usage',
      ]);
      expect(c['owners']).toEqual([expect.objectContaining({ email: `${w.users.ownerA}@example.test` })]);
      expect(c['subscription']).toMatchObject({ plan_code: 'pilot', status: 'trialing' });
      expect(c['limits']).toEqual({ max_doctors: null, max_staff: null, monthly_sms_quota: null }); // pilot: no limit
      expect(c['usage']).toMatchObject({ doctors: 2, sms_this_month: 0 });
      expect((c['history'] as unknown[]).length).toBeGreaterThanOrEqual(1);
      expect(c['activity']).toMatchObject({ patients_total: 2 });
      expect((await failure(db, 'select * from public.platform_get_clinic($1)', [randomUUID()])).message).toBe('NOT_FOUND');

      // The open plan request, as stored (the test world may already hold one), or none.
      await actAs(db, asPostgres);
      const open = await db.query<{ code: string; note: string | null }>(
        `select p.code, r.note from public.subscription_change_requests r join public.subscription_plans p on p.id = r.plan_id
         where r.clinic_id = $1 and r.status = 'open'`, [w.clinicA]);
      if (open.rows[0]) expect(c['open_request']).toMatchObject({ plan_code: open.rows[0].code, note: open.rows[0].note });
      else expect(c['open_request']).toBeNull();
      await db.query("update public.subscription_change_requests set status = 'withdrawn', handled_at = now() where clinic_id = $1 and status = 'open'", [w.clinicA]);
      await actAs(db, admin(w));
      expect((await one<{ open_request: unknown }>(db, 'select open_request from public.platform_get_clinic($1)', [w.clinicA])).open_request).toBeNull();
    });
  });
});

describe('platform status changes and owner e-mails', () => {
  it('needs a reason to reject or close a clinic, and keeps it', async () => {
    await scenario(async (db, w) => {
      const p = await pendingClinic(db, 'Cabinet refusé');
      await actAs(db, admin(w));
      expect((await failure(db, "select public.platform_set_clinic_status($1, 'closed')", [p.clinic])).message).toBe('VALIDATION_FAILED');
      expect((await failure(db, "select public.platform_set_clinic_status($1, 'closed', 'ok')", [p.clinic])).message).toBe('VALIDATION_FAILED');
      await db.query("select public.platform_set_clinic_status($1, 'closed', 'Dossier incomplet')", [p.clinic]);
      const found = await search(db, w, { p_query: 'refuse' });
      expect(found.map((r) => [r.status, r.status_reason])).toEqual([['closed', 'Dossier incomplet']]);
    });
  });

  it('e-mails each active owner once per status change, and skips a message whose status changed before sending', async () => {
    await scenario(async (db, w) => {
      const p = await pendingClinic(db, 'Cabinet approuvé');
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'active')", [p.clinic]);
      await plan(db);
      await plan(db); // idempotent
      const notes = await ownerNotes(db, p.clinic);
      expect(notes.map((n) => [n.user_id, n.event_type, n.channel, n.status])).toEqual([[p.owner, 'clinic_approved', 'email', 'scheduled']]);

      // Suspended then reactivated before the worker runs: only the current status is announced.
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'suspended', 'Impayé')", [w.clinicA]);
      await plan(db);
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'active')", [w.clinicA]);
      await plan(db);

      const claimed = await claim(db);
      const approved = claimed.find((c) => c.notification_id === notes[0]!.id);
      expect(approved).toMatchObject({ channel: 'email', recipient: `${p.owner}@example.test` });
      expect(approved?.subject).toContain('Cabinet approuvé');
      const a = await ownerNotes(db, w.clinicA);
      expect(a.map((n) => [n.event_type, n.status, n.skip_reason])).toEqual([
        ['clinic_reactivated', 'processing', null],
        ['clinic_suspended', 'skipped', 'stale'],
      ]);
    });
  });

  it('warns owners 7 days before the end of the trial, once, in their language, with the last day', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asPostgres);
      await db.query("update public.user_profiles set locale = 'ar' where id = $1", [w.users.ownerA]);
      const ends = await one<{ last_day: string }>(db,
        `update public.subscriptions set trial_ends_at = date_trunc('day', now()) + interval '4 days'
         where id = (private.current_subscription($1)).id
         returning to_char((trial_ends_at - interval '1 second') at time zone 'Africa/Casablanca', 'DD/MM/YYYY') as last_day`, [w.clinicA]);
      await plan(db);
      await plan(db);
      const notes = (await ownerNotes(db, w.clinicA)).filter((n) => n.event_type === 'trial_ending');
      expect(notes.map((n) => [n.user_id, n.locale, n.status])).toEqual([[w.users.ownerA, 'ar', 'scheduled']]);

      const claimed = (await claim(db)).find((c) => c.notification_id === notes[0]!.id);
      expect(claimed?.body).toContain(ends.last_day);
      expect(claimed?.recipient).toBe(`${w.users.ownerA}@example.test`);
    });
  });

  it('skips a trial warning when the trial changed before sending', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asPostgres);
      await db.query("update public.subscriptions set trial_ends_at = now() + interval '2 days' where id = (private.current_subscription($1)).id", [w.clinicA]);
      await plan(db);
      await actAs(db, asPostgres);
      await db.query("update public.subscriptions set trial_ends_at = now() + interval '30 days' where id = (private.current_subscription($1)).id", [w.clinicA]);
      await claim(db);
      const notes = (await ownerNotes(db, w.clinicA)).filter((n) => n.event_type === 'trial_ending');
      expect(notes.map((n) => [n.status, n.skip_reason])).toEqual([['skipped', 'stale']]);
    });
  });
});
