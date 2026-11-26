import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asPostgres, asUser, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createUser, createWorld, type World } from './helpers/fixtures';

/**
 * Super admin overview (migration 0040): headline figures, the staff-account directory, the audit
 * trail and the monitoring counts. Platform admins with MFA only; organization data and counts,
 * never a patient-level row.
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

interface Kpis {
  clinics_total: number; clinics_active: number; clinics_pending: number; clinics_suspended: number; users_total: number;
  active_subscriptions: number; mrr_mad: string; churn_base: number; churned_30d: number;
  trial_cohort: number; trial_converted: number; new_clinics_30d: number; new_clinics_prev_30d: number;
}
const kpis = async (db: Db, w: World): Promise<Kpis> => {
  await actAs(db, admin(w));
  return one<Kpis>(db, 'select * from public.platform_kpis()');
};

describe('super admin overview (migration 0040)', () => {
  it('serves platform admins with MFA only', async () => {
    await scenario(async (db, w) => {
      for (const who of [asUser(w.users.platformAdmin, 'aal1'), asUser(w.users.ownerA), asUser(w.users.receptionA), asUser(w.users.outsider)]) {
        await actAs(db, who);
        for (const sql of [
          'select * from public.platform_kpis()',
          'select * from public.platform_search_users()',
          'select * from public.platform_audit_search()',
          'select * from public.platform_monitoring()',
        ]) {
          expect((await failure(db, sql)).message, sql).toBe('FORBIDDEN');
        }
      }
      // Anonymous callers cannot even execute them.
      await actAs(db, { kind: 'anon' });
      expect((await failure(db, 'select * from public.platform_kpis()')).code).toBe('42501');
    });
  });

  it('counts clinics, users, subscriptions, MRR and new registrations', async () => {
    await scenario(async (db, w) => {
      const before = await kpis(db, w);
      expect(before.clinics_total).toBeGreaterThanOrEqual(2);
      expect(before.clinics_active).toBeGreaterThanOrEqual(2);
      // Owners, admins, reception, accountant, doctors of A and B, plus the platform admin; not the suspended member.
      expect(before.users_total).toBeGreaterThanOrEqual(10);

      await actAs(db, asPostgres);
      const pro = (await one<{ id: string }>(db,
        "insert into public.subscription_plans (code, name_fr, name_ar, monthly_price_mad) values ('kpi_pro', 'Pro', 'برو', 400) returning id")).id;
      await db.query(
        `update public.subscriptions s set plan_id = $2, status = 'active', current_period_start = now() - interval '5 days',
           current_period_end = now() + interval '25 days' where s.id = (private.current_subscription($1)).id`, [w.clinicA, pro]);
      // A clinic created now, still waiting for approval.
      const owner = await createUser(db);
      await db.query("insert into public.clinics (id, slug, display_name, city, status, created_by) values ($1, $2, 'Nouvelle', 'Nador', 'pending_approval', $3)",
        [randomUUID(), `kpi-${randomUUID().slice(0, 8)}`, owner]);

      const after = await kpis(db, w);
      expect(after.clinics_total).toBe(before.clinics_total + 1);
      expect(after.clinics_pending).toBe(before.clinics_pending + 1);
      expect(after.new_clinics_30d).toBe(before.new_clinics_30d + 1);
      expect(after.active_subscriptions).toBe(before.active_subscriptions + 1);
      expect(Number(after.mrr_mad) - Number(before.mrr_mad)).toBe(400);
    });
  });

  it('measures churn and trial conversion from the subscription history', async () => {
    await scenario(async (db, w) => {
      const before = await kpis(db, w);
      await actAs(db, asPostgres);
      const pro = (await one<{ id: string }>(db,
        "insert into public.subscription_plans (code, name_fr, name_ar, monthly_price_mad) values ('kpi_churn', 'Pro', 'برو', 300) returning id")).id;
      // A: paying since 100 days, still active. B: paying since 100 days, cancelled 10 days ago.
      await db.query(
        `update public.subscriptions s set plan_id = $2, status = 'active', started_at = now() - interval '100 days',
           trial_ends_at = now() - interval '70 days', current_period_start = now() - interval '5 days',
           current_period_end = now() + interval '25 days' where s.id = (private.current_subscription($1)).id`, [w.clinicA, pro]);
      await db.query(
        `update public.subscriptions s set plan_id = $2, status = 'cancelled', started_at = now() - interval '100 days',
           trial_ends_at = now() - interval '80 days', current_period_start = now() - interval '20 days',
           current_period_end = now() + interval '10 days', cancelled_at = now() - interval '10 days'
         where s.id = (private.current_subscription($1)).id`, [w.clinicB, pro]);

      const after = await kpis(db, w);
      expect(after.churn_base - before.churn_base).toBe(2);
      expect(after.churned_30d - before.churned_30d).toBe(1);
      // Both trials ended in the last 90 days and both clinics then paid.
      expect(after.trial_cohort - before.trial_cohort).toBe(2);
      expect(after.trial_converted - before.trial_converted).toBe(2);
    });
  });

  it('lists staff accounts and never a patient portal account', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      const all = (await db.query<{ user_id: string; account_status: string; roles: string[]; is_platform_admin: boolean; total_count: number }>(
        'select * from public.platform_search_users(null, null, null, 100)')).rows;
      const byId = new Map(all.map((r) => [r.user_id, r]));
      expect(byId.get(w.users.ownerA)).toMatchObject({ account_status: 'active', roles: ['clinic_owner'] });
      expect(byId.get(w.users.suspendedA)).toMatchObject({ account_status: 'suspended', roles: [] });
      expect(byId.get(w.users.platformAdmin)).toMatchObject({ account_status: 'active', is_platform_admin: true });
      // No membership: an outsider and a portal account are not staff.
      expect(byId.has(w.users.outsider)).toBe(false);
      expect(byId.has(w.users.patientAccount)).toBe(false);

      const owners = (await db.query<{ user_id: string }>("select user_id from public.platform_search_users(null, 'clinic_owner', 'active', 100)")).rows;
      expect(owners.map((r) => r.user_id)).toEqual(expect.arrayContaining([w.users.ownerA, w.users.ownerB]));
      expect(owners.map((r) => r.user_id)).not.toContain(w.users.receptionA);
      const admins = (await db.query<{ user_id: string }>("select user_id from public.platform_search_users(null, 'platform_admin')")).rows;
      expect(admins.map((r) => r.user_id)).toContain(w.users.platformAdmin);

      // Search by e-mail, without case; pages are counted.
      const found = (await db.query<{ user_id: string; total_count: number }>('select * from public.platform_search_users($1)', [w.users.ownerA.toUpperCase()])).rows;
      expect(found.map((r) => r.user_id)).toEqual([w.users.ownerA]);
      expect(found[0]?.total_count).toBe(1);
      const page = (await db.query('select * from public.platform_search_users(null, null, null, 2, 0)')).rows;
      expect(page).toHaveLength(2);

      for (const bad of ["select * from public.platform_search_users(null, 'patient')", "select * from public.platform_search_users(null, null, 'banned')",
        'select * from public.platform_search_users(null, null, null, 0)', 'select * from public.platform_search_users(null, null, null, 10, -1)']) {
        expect((await failure(db, bad)).message, bad).toBe('VALIDATION_FAILED');
      }
    });
  });

  it('serves the audit trail without any patient-level entry, with the administrator identity', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'suspended', 'Impayé répété')", [w.clinicA]);
      const trail = (await db.query<{ actor_type: string; actor_name: string | null; clinic_name: string | null; action: string; entity_type: string; changed_fields: string[]; total_count: number }>(
        "select * from public.platform_audit_search('platform_admin', 'clinics', 'clinics.', $1)", [w.clinicA])).rows;
      expect(trail.length).toBeGreaterThan(0);
      expect(trail[0]).toMatchObject({ actor_type: 'platform_admin', actor_name: `${w.users.platformAdmin}@example.test`, clinic_name: 'Test Clinic A', entity_type: 'clinics' });
      expect(trail[0]?.changed_fields).toContain('status');

      // The audit table holds patient and appointment rows: none is listed, whatever the filters.
      await actAs(db, asPostgres);
      expect(Number((await one<{ n: string }>(db, "select count(*) as n from public.audit_logs where entity_type in ('patients', 'appointments')")).n)).toBeGreaterThan(0);
      await actAs(db, admin(w));
      const everything = (await db.query<{ entity_type: string }>('select * from public.platform_audit_search(null, null, null, null, null, null, 100)')).rows;
      expect(everything.length).toBeGreaterThan(0);
      expect(everything.every((r) => !['patients', 'patient_accounts', 'appointments', 'invoices', 'payments',
        'patient_medical_history', 'patient_consultation_notes', 'audit_logs'].includes(r.entity_type))).toBe(true);

      for (const bad of ["select * from public.platform_audit_search(null, 'patients')", "select * from public.platform_audit_search('patient')",
        "select * from public.platform_audit_search(null, null, 'a; drop table x')", "select * from public.platform_audit_search(null, null, null, null, '2026-02-01', '2026-01-01')",
        'select * from public.platform_audit_search(null, null, null, null, null, null, 101)']) {
        expect((await failure(db, bad)).message, bad).toBe('VALIDATION_FAILED');
      }
    });
  });

  it('keeps the audit trail append-only for every role, the platform admin included', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      expect((await failure(db, 'update public.audit_logs set action = $1', ['x.y'])).code).toBe('42501');
      expect((await failure(db, 'delete from public.audit_logs')).code).toBe('42501');
      await actAs(db, asPostgres);
      expect((await failure(db, "update public.audit_logs set action = 'x.y'")).message).toMatch(/append|immutable|forbid/i);
    });
  });

  it('reports the notification worker health with counts and ages only', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      const base = await one<Record<string, unknown>>(db, 'select * from public.platform_monitoring()');
      expect(Object.keys(base).sort()).toEqual(['checked_at', 'db_connections', 'db_size_bytes', 'last_notification_sent_at', 'notif_failed_24h',
        'notif_late', 'notif_oldest_late_minutes', 'notif_retrying', 'notif_sent_24h', 'signins_24h']);
      expect(Number(base['db_size_bytes'])).toBeGreaterThan(0);
      expect(Number(base['db_connections'])).toBeGreaterThanOrEqual(1);
    });
  });
});
