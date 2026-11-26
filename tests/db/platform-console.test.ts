import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asPostgres, asUser, count, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createUser, createWorld, type World } from './helpers/fixtures';

/**
 * Platform console (migration 0038): clinic list filters and sort orders, editing a clinic's
 * organization details, a clinic's activity history without any patient-level entry, and plan
 * activation and usage. Platform admins with MFA only.
 */
let pool: pg.Pool;
beforeAll(() => {
  pool = createPool(2);
});
afterAll(async () => {
  await pool.end();
});

async function scenario(fn: (db: Db, w: World) => Promise<void>): Promise<void> {
  await withRollback(pool, async (db) => fn(db, await createWorld(db)));
}

const admin = (w: World) => asUser(w.users.platformAdmin, 'aal2');

/** An active clinic with one owner, created some time ago. */
async function clinic(db: Db, name: string, createdAgo = '0 minutes', email: string | null = null): Promise<string> {
  await actAs(db, asPostgres);
  const owner = await createUser(db);
  const id = randomUUID();
  await db.query(
    `insert into public.clinics (id, slug, display_name, city, email, status, approved_at, created_by, created_at)
     values ($1, $2, $3, 'Oujda', $4, 'active', now(), $5, now() - $6::interval)`,
    [id, `console-${id.slice(0, 8)}`, name, email, owner, createdAgo]);
  await db.query('insert into public.clinic_settings (clinic_id) values ($1)', [id]);
  await db.query("insert into public.clinic_members (clinic_id, user_id, role, status) values ($1, $2, 'clinic_owner', 'active')", [id, owner]);
  return id;
}

interface Found { clinic_id: string; clinic_email: string | null; owner_phone: string | null; subscription_status: string | null; appointments_30d: number; total_count: number }
async function search(db: Db, w: World, args: Record<string, unknown>): Promise<Found[]> {
  await actAs(db, admin(w));
  const names = Object.keys(args);
  const call = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
  return (await db.query<Found>(`select * from public.platform_search_clinics(${call})`, names.map((n) => args[n]))).rows;
}
const ids = (rows: Found[]) => rows.map((r) => r.clinic_id);

const UPDATE = 'select public.platform_update_clinic($1, $2, $3, $4, $5, $6, $7, $8)';

describe('platform console (migration 0038)', () => {
  it('serves platform admins with MFA only', async () => {
    await scenario(async (db, w) => {
      const plan = (await one<{ id: string }>(db, "select id from public.subscription_plans where code = 'pilot'")).id;
      for (const who of [asUser(w.users.platformAdmin, 'aal1'), asUser(w.users.ownerA), asUser(w.users.outsider)]) {
        await actAs(db, who);
        for (const sql of [
          `select public.platform_update_clinic('${w.clinicA}', 'Nom', null, null, 'Nador', null, null, null)`,
          `select * from public.platform_clinic_history('${w.clinicA}')`,
          `select public.platform_set_plan_active('${plan}', false)`,
          'select * from public.platform_plan_usage()',
        ]) {
          expect((await failure(db, sql)).message, sql).toBe('FORBIDDEN');
        }
      }
    });
  });

  it('filters clinics by subscription status, creation dates and clinic e-mail, and sorts them', async () => {
    await scenario(async (db, w) => {
      const alpha = await clinic(db, 'Console Alpha', '40 days', 'contact@alpha.example.test');
      const ete = await clinic(db, 'Console Été', '10 days');
      const bravo = await clinic(db, 'Console Bravo', '1 hour');
      await db.query("update public.subscriptions set status = 'expired', ended_at = now() where id = (private.current_subscription($1)).id", [ete]);

      // Clinic e-mail in the text search, and in the rows.
      expect((await search(db, w, { p_query: 'alpha.example' })).map((r) => [r.clinic_id, r.clinic_email])).toEqual([[alpha, 'contact@alpha.example.test']]);
      // Subscription status.
      expect(ids(await search(db, w, { p_query: 'console', p_subscription: 'expired' }))).toEqual([ete]);
      // Creation dates (local dates, both ends included).
      const day = async (ago: string) => (await one<{ d: string }>(db,
        "select to_char(((now() - $1::interval) at time zone 'Africa/Casablanca')::date, 'YYYY-MM-DD') as d", [ago])).d;
      const from = await day('20 days');
      const to = await day('10 days');
      expect(ids(await search(db, w, { p_query: 'console', p_created_from: from, p_created_to: to }))).toEqual([ete]);
      expect(ids(await search(db, w, { p_query: 'console', p_created_to: await day('30 days') }))).toEqual([alpha]);

      // Sort orders: newest (default for active clinics), oldest, name without accents.
      expect(ids(await search(db, w, { p_query: 'console' }))).toEqual([bravo, ete, alpha]);
      expect(ids(await search(db, w, { p_query: 'console', p_sort: 'oldest' }))).toEqual([alpha, ete, bravo]);
      expect(ids(await search(db, w, { p_query: 'console', p_sort: 'name' }))).toEqual([alpha, bravo, ete]);
      // Pages keep the sort order and the total.
      const page2 = await search(db, w, { p_query: 'console', p_sort: 'name', p_limit: 1, p_offset: 1 });
      expect(page2.map((r) => [r.clinic_id, r.total_count])).toEqual([[bravo, 3]]);

      // Activity: appointments over the last 30 days, most first.
      await actAs(db, asPostgres);
      await db.query('set local session_replication_role = replica'); // move a fixture appointment to the past
      await db.query("update public.appointments set starts_at = date_trunc('hour', now()) - interval '2 days', ends_at = date_trunc('hour', now()) - interval '2 days' + interval '20 minutes' where id = $1", [w.apptB1]);
      await db.query('set local session_replication_role = origin');
      // Other suites commit their own "Test Clinic" worlds: check this world's clinics and the whole order.
      const busy = await search(db, w, { p_query: 'test clinic', p_sort: 'activity', p_limit: 100 });
      const counts = busy.map((r) => r.appointments_30d);
      expect(counts).toEqual([...counts].sort((x, y) => y - x));
      expect(busy.filter((r) => [w.clinicA, w.clinicB].includes(r.clinic_id)).map((r) => [r.clinic_id, r.appointments_30d]))
        .toEqual([[w.clinicB, 1], [w.clinicA, 0]]);

      await actAs(db, admin(w));
      for (const call of ["p_sort => 'random'", `p_created_from => '${to}', p_created_to => '${from}'`]) {
        expect((await failure(db, `select * from public.platform_search_clinics(${call})`)).message, call).toBe('VALIDATION_FAILED');
      }
    });
  });

  it("edits a clinic's organization details, audited as the platform, never its slug, and not once closed", async () => {
    await scenario(async (db, w) => {
      const slug = (await one<{ slug: string }>(db, 'select slug::text from public.clinics where id = $1', [w.clinicA])).slug;
      await actAs(db, admin(w));
      await db.query(UPDATE, [w.clinicA, '  Cabinet Al Amal  ', 'Al Amal SARL', '001234567000089', 'Nador', '12 bd Mohammed V', '+212536000000', 'contact@amal.example.test']);
      await actAs(db, asPostgres);
      const c = await one<Record<string, string | null>>(db,
        'select slug::text, display_name, legal_name, ice, city, address_line, phone_e164, email::text from public.clinics where id = $1', [w.clinicA]);
      expect(c).toEqual({ slug, display_name: 'Cabinet Al Amal', legal_name: 'Al Amal SARL', ice: '001234567000089', city: 'Nador',
        address_line: '12 bd Mohammed V', phone_e164: '+212536000000', email: 'contact@amal.example.test' });
      const audit = await one<{ actor_type: string; changed_fields: string[] }>(db,
        "select actor_type::text, changed_fields from public.audit_logs where entity_type = 'clinics' and entity_id = $1 and action = 'clinics.update' order by id desc limit 1", [w.clinicA]);
      expect(audit.actor_type).toBe('platform_admin');
      expect(audit.changed_fields).toEqual(expect.arrayContaining(['display_name', 'email', 'ice', 'legal_name', 'phone_e164']));

      // Empty optional values clear the field.
      await actAs(db, admin(w));
      await db.query(UPDATE, [w.clinicA, 'Cabinet Al Amal', '', '', 'Nador', ' ', '', '']);
      await actAs(db, asPostgres);
      expect(await one(db, 'select legal_name, ice, address_line, phone_e164, email from public.clinics where id = $1', [w.clinicA]))
        .toEqual({ legal_name: null, ice: null, address_line: null, phone_e164: null, email: null });

      // Formats and sizes are checked; unknown and closed clinics are refused.
      await actAs(db, admin(w));
      for (const bad of [
        [w.clinicA, 'X', null, null, 'Nador', null, null, null],
        [w.clinicA, 'Cabinet', null, '123', 'Nador', null, null, null],
        [w.clinicA, 'Cabinet', null, null, 'Nador', null, '0536000000', null],
        [w.clinicA, 'Cabinet', null, null, 'Nador', null, null, 'pas-une-adresse'],
        [w.clinicA, 'Cabinet', null, null, null, null, null, null],
      ]) {
        expect((await failure(db, UPDATE, bad)).message, JSON.stringify(bad)).toBe('VALIDATION_FAILED');
      }
      expect((await failure(db, UPDATE, [randomUUID(), 'Cabinet', null, null, 'Nador', null, null, null])).message).toBe('NOT_FOUND');
      await db.query("select public.platform_set_clinic_status($1, 'closed', 'Fermeture demandée')", [w.clinicB]);
      expect((await failure(db, UPDATE, [w.clinicB, 'Cabinet', null, null, 'Nador', null, null, null])).message).toBe('CLINIC_NOT_ACTIVE');
    });
  });

  it("lists a clinic's activity history without any patient, appointment or billing entry", async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      await db.query(UPDATE, [w.clinicA, 'Cabinet renommé', null, null, 'Nador', null, null, null]);
      const history = (await db.query<{ actor_type: string; actor_name: string | null; action: string; entity_type: string; changed_fields: string[] }>(
        'select * from public.platform_clinic_history($1)', [w.clinicA])).rows;
      expect(history[0]).toMatchObject({ actor_type: 'platform_admin', action: 'clinics.update', entity_type: 'clinics' });
      expect(history[0]?.changed_fields).toContain('display_name');
      expect(history[0]?.actor_name).toBe(`${w.users.platformAdmin}@example.test`);
      expect(history.some((h) => h.entity_type === 'clinic_members')).toBe(true);

      // The clinic's audit trail holds patient and appointment rows: none is listed.
      await actAs(db, asPostgres);
      expect(await count(db, "select 1 from public.audit_logs where clinic_id = $1 and entity_type in ('patients', 'appointments')", [w.clinicA])).toBeGreaterThan(0);
      expect(history.every((h) => !['patients', 'patient_accounts', 'appointments', 'invoices', 'payments',
        'patient_medical_history', 'patient_consultation_notes'].includes(h.entity_type))).toBe(true);

      await actAs(db, admin(w));
      expect((await db.query('select * from public.platform_clinic_history($1, 2)', [w.clinicA])).rows).toHaveLength(2);
      expect((await failure(db, 'select * from public.platform_clinic_history($1, 0)', [w.clinicA])).message).toBe('VALIDATION_FAILED');
      expect((await failure(db, 'select * from public.platform_clinic_history($1)', [randomUUID()])).message).toBe('NOT_FOUND');
    });
  });

  it('retires and reactivates a plan, counts its clinics and limits, and never deletes a plan in use', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asPostgres);
      const pro = (await one<{ id: string }>(db,
        "insert into public.subscription_plans (code, name_fr, name_ar, monthly_price_mad) values ('pro', 'Pro', 'برو', 400) returning id")).id;
      await db.query("insert into public.subscription_features (plan_id, feature_key, limit_value) values ($1, 'max_doctors', 2), ($1, 'max_staff', 10)", [pro]);
      await db.query(
        `update public.subscriptions s set plan_id = $2, status = 'active', current_period_start = now() - interval '5 days',
           current_period_end = now() + interval '25 days' where s.id = (private.current_subscription($1)).id`, [w.clinicA, pro]);
      await db.query(
        `update public.subscriptions s set plan_id = $2, status = 'past_due', current_period_start = now() - interval '40 days',
           current_period_end = now() - interval '1 day' where s.id = (private.current_subscription($1)).id`, [w.clinicB, pro]);

      await actAs(db, admin(w));
      const usage = await one<Record<string, unknown>>(db, 'select * from public.platform_plan_usage() where plan_id = $1', [pro]);
      // Clinic A has 2 active doctors (limit 2) and 5 active members (limit 10); B has 1 doctor.
      expect(usage).toMatchObject({ clinics: 2, trialing: 0, active: 1, past_due: 1, cancelled: 0, expired: 0, paying: 1,
        at_doctor_limit: 1, at_staff_limit: 0, at_sms_quota: 0 });
      expect(Number(usage['mrr_mad'])).toBe(400);
      const summary = await one<{ mrr_mad: string }>(db, 'select mrr_mad from public.platform_summary()');
      const total = await one<{ s: string }>(db, 'select sum(mrr_mad) as s from public.platform_plan_usage()');
      expect(Number(total.s)).toBe(Number(summary.mrr_mad));

      // Retire, then reactivate: only the flag changes.
      await db.query('select public.platform_set_plan_active($1, false)', [pro]);
      const retired = await one<{ is_active: boolean; live_subscriptions: number; monthly_price_mad: string }>(db,
        'select is_active, live_subscriptions, monthly_price_mad from public.platform_list_plans() where plan_id = $1', [pro]);
      expect(retired).toMatchObject({ is_active: false, live_subscriptions: 2 });
      expect(Number(retired.monthly_price_mad)).toBe(400);
      await db.query('select public.platform_set_plan_active($1, true)', [pro]);
      expect((await one<{ is_active: boolean }>(db, 'select is_active from public.platform_list_plans() where plan_id = $1', [pro])).is_active).toBe(true);
      expect((await failure(db, 'select public.platform_set_plan_active($1, true)', [randomUUID()])).message).toBe('NOT_FOUND');
      expect((await failure(db, 'select public.platform_set_plan_active($1, null)', [pro])).message).toBe('VALIDATION_FAILED');

      // No delete path for the application, and the database refuses deleting a plan in use.
      expect((await failure(db, 'delete from public.subscription_plans where id = $1', [pro])).code).toBe('42501');
      await actAs(db, asPostgres);
      expect((await failure(db, 'delete from public.subscription_plans where id = $1', [pro])).code).toBe('23503');
    });
  });
});
