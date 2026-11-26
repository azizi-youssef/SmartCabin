import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asAnon, asPostgres, asUser, count, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * Subscription payments and refunds (migration 0041): recorded by platform admins with MFA,
 * append-only, audited without amounts, readable by the clinic's own subscription viewers only,
 * and summed into month and year comparisons.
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
const RECORD = 'select public.platform_record_subscription_payment($1, $2, $3, $4, $5, $6, $7)';
const REFUND = 'select public.platform_refund_subscription_payment($1, $2, $3)';

const today = async (db: Db, plusDays = 0): Promise<string> =>
  (await one<{ d: string }>(db, "select (((now() at time zone 'Africa/Casablanca')::date) + $1::int)::text as d", [plusDays])).d;

async function pay(db: Db, w: World, amount: number, opts: { clinic?: string; paidOn?: string; reference?: string | null; until?: string | null; method?: string } = {}): Promise<string> {
  await actAs(db, admin(w));
  return (await one<{ id: string }>(db, `${RECORD} as id`, [opts.clinic ?? w.clinicA, amount, opts.method ?? 'bank_transfer', opts.paidOn ?? (await today(db)), opts.reference ?? null, null, opts.until ?? null])).id;
}

describe('subscription payments (migration 0041)', () => {
  it('serves platform admins with MFA only', async () => {
    await scenario(async (db, w) => {
      const id = await pay(db, w, 100);
      for (const who of [asUser(w.users.platformAdmin, 'aal1'), asUser(w.users.ownerA), asUser(w.users.accountantA), asUser(w.users.outsider)]) {
        await actAs(db, who);
        for (const [sql, params] of [
          [RECORD, [w.clinicA, 100, 'cash', await today(db), null, null, null]],
          [REFUND, [id, 10, 'Erreur']],
          ['select * from public.platform_search_subscription_payments()', []],
          ['select * from public.platform_finance_summary()', []],
          ['select * from public.platform_revenue_by_month()', []],
        ] as Array<[string, unknown[]]>) {
          expect((await failure(db, sql, params)).message, sql).toBe('FORBIDDEN');
        }
      }
      await actAs(db, asAnon);
      expect((await failure(db, 'select * from public.platform_finance_summary()')).code).toBe('42501');
    });
  });

  it('records a payment on the clinic\'s subscription, audited without any amount', async () => {
    await scenario(async (db, w) => {
      const id = await pay(db, w, 400.5, { reference: 'VIR-2026-001', method: 'bank_transfer' });
      await actAs(db, asPostgres);
      const row = await one<Record<string, unknown>>(db, 'select kind, amount_mad::text, method, reference, clinic_id, recorded_by, refund_of from public.subscription_payments where id = $1', [id]);
      expect(row).toMatchObject({ kind: 'payment', amount_mad: '400.50', method: 'bank_transfer', reference: 'VIR-2026-001', clinic_id: w.clinicA, recorded_by: w.users.platformAdmin, refund_of: null });
      const sub = await one<{ id: string }>(db, 'select (private.current_subscription($1)).id as id', [w.clinicA]);
      expect((await one<{ subscription_id: string }>(db, 'select subscription_id from public.subscription_payments where id = $1', [id])).subscription_id).toBe(sub.id);

      const audit = await one<{ actor_type: string; changed_fields: string[]; metadata: unknown }>(db,
        "select actor_type::text, changed_fields, metadata from public.audit_logs where entity_type = 'subscription_payments' and entity_id = $1", [id]);
      expect(audit.actor_type).toBe('platform_admin');
      expect(JSON.stringify(audit)).not.toContain('400');
    });
  });

  it('extends the paid period in the same call and refuses a bad one without recording anything', async () => {
    await scenario(async (db, w) => {
      const until = await today(db, 60);
      await pay(db, w, 300, { until });
      await actAs(db, asPostgres);
      const sub = await one<{ status: string; ends: string }>(db,
        "select (s).status::text as status, (((s).current_period_end - interval '1 second') at time zone 'Africa/Casablanca')::date::text as ends from (select private.current_subscription($1) as s) x", [w.clinicA]);
      expect(sub).toEqual({ status: 'active', ends: until });

      // A paid-until date before the period start is refused and the payment is not recorded.
      await actAs(db, admin(w));
      const before = await count(db, 'select 1 from public.subscription_payments where clinic_id = $1', [w.clinicA]);
      expect((await failure(db, RECORD, [w.clinicA, 50, 'cash', await today(db), null, null, await today(db, -400)])).message).toBe('VALIDATION_FAILED');
      expect(await count(db, 'select 1 from public.subscription_payments where clinic_id = $1', [w.clinicA])).toBe(before);
    });
  });

  it('validates amount, method, date and the unique reference per clinic', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      const d = await today(db);
      for (const bad of [
        [w.clinicA, 0, 'cash', d, null, null, null],
        [w.clinicA, -5, 'cash', d, null, null, null],
        [w.clinicA, 1000000.01, 'cash', d, null, null, null],
        [w.clinicA, 10, 'bitcoin', d, null, null, null],
        [w.clinicA, 10, 'cash', await today(db, 1), null, null, null],
        [w.clinicA, 10, 'cash', await today(db, -731), null, null, null],
        [w.clinicA, 10, 'cash', d, 'x'.repeat(81), null, null],
        [w.clinicA, 10, 'cash', d, null, 'x'.repeat(301), null],
      ]) {
        expect((await failure(db, RECORD, bad)).message, JSON.stringify(bad)).toBe('VALIDATION_FAILED');
      }
      expect((await failure(db, RECORD, [randomUUID(), 10, 'cash', d, null, null, null])).message).toBe('NOT_FOUND');

      await db.query(RECORD, [w.clinicA, 10, 'cash', d, 'REF-1', null, null]);
      expect((await failure(db, RECORD, [w.clinicA, 10, 'cash', d, 'ref-1', null, null])).message).toBe('DUPLICATE');
      // The same reference is fine for another clinic.
      await db.query(RECORD, [w.clinicB, 10, 'cash', d, 'REF-1', null, null]);
    });
  });

  it('refunds a payment in parts, never beyond what was paid, and never a refund', async () => {
    await scenario(async (db, w) => {
      const id = await pay(db, w, 500);
      await actAs(db, admin(w));
      const r1 = (await one<{ id: string }>(db, `${REFUND} as id`, [id, 200, 'Remise accordée'])).id;
      expect((await failure(db, REFUND, [id, 300.01, 'Trop'])).message).toBe('REFUND_EXCEEDS_PAYMENT');
      await db.query(REFUND, [id, 300, 'Résiliation']);
      expect((await failure(db, REFUND, [id, 0.01, 'Encore'])).message).toBe('REFUND_EXCEEDS_PAYMENT');
      expect((await failure(db, REFUND, [r1, 10, 'Un remboursement'])).message).toBe('NOT_FOUND');
      for (const bad of [[id, 0, 'Motif'], [id, 10, ''], [id, 10, 'ab'], [id, 10, 'x'.repeat(301)]]) {
        expect((await failure(db, REFUND, bad)).message, JSON.stringify(bad)).toBe('VALIDATION_FAILED');
      }
      expect((await failure(db, REFUND, [randomUUID(), 10, 'Motif'])).message).toBe('NOT_FOUND');

      const listed = (await db.query<{ kind: string; amount_mad: string; refunded_mad: string | null; refund_of: string | null; note: string | null }>(
        'select kind, amount_mad::text, refunded_mad::text, refund_of, note from public.platform_search_subscription_payments(null, null, null, null, null, 50) order by kind desc, amount_mad')).rows;
      expect(listed.find((r) => r.kind === 'payment')).toMatchObject({ amount_mad: '500.00', refunded_mad: '500.00' });
      expect(listed.filter((r) => r.kind === 'refund').map((r) => r.amount_mad)).toEqual(['200.00', '300.00']);
      expect(listed.filter((r) => r.kind === 'refund').every((r) => r.refund_of === id)).toBe(true);
    });
  });

  it('is append-only for every role, the platform admin and the owner included', async () => {
    await scenario(async (db, w) => {
      const id = await pay(db, w, 100);
      for (const who of [admin(w), asUser(w.users.ownerA)]) {
        await actAs(db, who);
        expect((await failure(db, 'update public.subscription_payments set amount_mad = 1 where id = $1', [id])).code).toBe('42501');
        expect((await failure(db, 'delete from public.subscription_payments where id = $1', [id])).code).toBe('42501');
        expect((await failure(db, "insert into public.subscription_payments (clinic_id, subscription_id, amount_mad, method, paid_on) values ($1, $2, 1, 'cash', current_date)", [w.clinicA, randomUUID()])).code).toBe('42501');
      }
      await actAs(db, asPostgres);
      expect((await failure(db, 'update public.subscription_payments set amount_mad = 1 where id = $1', [id])).message).toBe('APPEND_ONLY');
      expect((await failure(db, 'delete from public.subscription_payments where id = $1', [id])).message).toBe('APPEND_ONLY');
    });
  });

  it('lets a clinic read its own payments only, through subscription.view', async () => {
    await scenario(async (db, w) => {
      await pay(db, w, 100, { clinic: w.clinicA });
      await pay(db, w, 250, { clinic: w.clinicB });
      const visible = async (who: string) => {
        await actAs(db, asUser(who));
        return (await db.query<{ clinic_id: string }>('select clinic_id from public.subscription_payments')).rows.map((r) => r.clinic_id);
      };
      expect(await visible(w.users.ownerA)).toEqual([w.clinicA]);
      expect(await visible(w.users.accountantA)).toEqual([w.clinicA]);
      expect(await visible(w.users.ownerB)).toEqual([w.clinicB]);
      // No subscription.view: the receptionist, the doctor, a suspended member, an outsider and the platform admin (no membership) see none.
      for (const who of [w.users.receptionA, w.users.doctorA, w.users.suspendedA, w.users.outsider, w.users.platformAdmin]) {
        expect(await visible(who), who).toEqual([]);
      }
    });
  });

  it('compares the month and the year, and counts what is outstanding', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      const base = await one<Record<string, string | number>>(db, 'select * from public.platform_finance_summary()');
      const monthStart = (await one<{ d: string }>(db, "select (date_trunc('month', now() at time zone 'Africa/Casablanca'))::date::text as d")).d;
      const prevMonthDay = (await one<{ d: string }>(db, "select ((date_trunc('month', now() at time zone 'Africa/Casablanca') - interval '10 days'))::date::text as d")).d;

      await pay(db, w, 1000, { paidOn: monthStart });
      const refunded = await pay(db, w, 400, { clinic: w.clinicB, paidOn: monthStart });
      await pay(db, w, 700, { paidOn: prevMonthDay });
      await actAs(db, admin(w));
      await db.query(REFUND, [refunded, 150, 'Geste commercial']);

      // One clinic past due, one active.
      await actAs(db, asPostgres);
      const plan = (await one<{ id: string }>(db, "insert into public.subscription_plans (code, name_fr, name_ar, monthly_price_mad) values ('fin_pro', 'Pro', 'برو', 250) returning id")).id;
      await db.query(
        `update public.subscriptions s set plan_id = $2, status = 'past_due', current_period_start = now() - interval '40 days',
           current_period_end = now() - interval '2 days' where s.id = (private.current_subscription($1)).id`, [w.clinicA, plan]);

      await actAs(db, admin(w));
      const after = await one<Record<string, string | number>>(db, 'select * from public.platform_finance_summary()');
      const diff = (k: string) => Number(after[k]) - Number(base[k]);
      expect(diff('net_this_month')).toBe(1000 + 400 - 150);
      expect(diff('refunds_this_month')).toBe(150);
      expect(diff('payments_count_this_month')).toBe(2);
      // The month before is only counted when this month's first day is not today's... it always is a previous date.
      expect(diff('net_prev_month')).toBe(700);
      expect(diff('net_ytd')).toBeGreaterThanOrEqual(1250);
      expect(diff('outstanding_clinics')).toBe(1);
      expect(diff('outstanding_mad')).toBe(250);

      const months = (await db.query<{ month: string; payments: string; refunds: string; net: string }>('select month::text, payments::text, refunds::text, net::text from public.platform_revenue_by_month(3)')).rows;
      expect(months).toHaveLength(3);
      expect(months[2]?.month).toBe(monthStart);
      expect(Number(months[2]?.net)).toBeGreaterThanOrEqual(1250);
      expect(Number(months[1]?.payments)).toBeGreaterThanOrEqual(700);
      for (const bad of ['select * from public.platform_revenue_by_month(0)', 'select * from public.platform_revenue_by_month(37)']) {
        expect((await failure(db, bad)).message, bad).toBe('VALIDATION_FAILED');
      }
    });
  });

  it('searches payments by clinic, kind, method and dates, in pages', async () => {
    await scenario(async (db, w) => {
      await pay(db, w, 100, { reference: 'AL-AMAL-1', method: 'cash' });
      await pay(db, w, 200, { clinic: w.clinicB, method: 'cheque', paidOn: await today(db, -3) });
      await actAs(db, admin(w));
      const search = async (sql: string, params: unknown[] = []) => (await db.query<{ clinic_id: string; amount_mad: string; total_count: number }>(sql, params)).rows;

      expect((await search("select * from public.platform_search_subscription_payments($1)", ['AL-amal-1'])).map((r) => r.clinic_id)).toEqual([w.clinicA]);
      expect((await search("select * from public.platform_search_subscription_payments(null, null, 'cheque')")).map((r) => r.clinic_id)).toEqual([w.clinicB]);
      expect((await search('select * from public.platform_search_subscription_payments(null, null, null, $1)', [await today(db, -1)])).map((r) => r.clinic_id)).toEqual([w.clinicA]);
      expect((await search("select * from public.platform_search_subscription_payments(null, 'refund')"))).toHaveLength(0);
      const page = await search('select * from public.platform_search_subscription_payments(null, null, null, null, null, 1, 0)');
      expect(page).toHaveLength(1);
      expect(page[0]?.total_count).toBe(2);

      for (const bad of ["select * from public.platform_search_subscription_payments(null, 'gift')", "select * from public.platform_search_subscription_payments(null, null, 'bitcoin')",
        'select * from public.platform_search_subscription_payments(null, null, null, null, null, 0)', 'select * from public.platform_search_subscription_payments(null, null, null, null, null, 501)',
        "select * from public.platform_search_subscription_payments(null, null, null, '2026-02-01', '2026-01-01')"]) {
        expect((await failure(db, bad)).message, bad).toBe('VALIDATION_FAILED');
      }
    });
  });

  it('shows the payment entries in the platform audit trail, without amounts', async () => {
    await scenario(async (db, w) => {
      await pay(db, w, 321);
      await actAs(db, admin(w));
      const rows = (await db.query<{ action: string; entity_type: string; changed_fields: string[] }>(
        "select action, entity_type, changed_fields from public.platform_audit_search(null, 'subscription_payments')")).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ action: 'subscription_payments.insert', entity_type: 'subscription_payments' });
      expect(JSON.stringify(rows)).not.toContain('321');
    });
  });
});
