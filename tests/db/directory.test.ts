import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asAnon, asPostgres, asUser, createPool, failure, one, rowCount, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * Public doctor directory (BR-P-04; migrations 0032 and 0033): a clinic appears only once its owner
 * or administrator agrees; only doctors open to online booking are listed. The next free online
 * slot is computed by a scheduled job (never on an anonymous request) and shown only while that
 * check is recent; search, filters, sorting and pagination run in the database. Nothing about patients.
 */
let pool: pg.Pool;
beforeAll(() => {
  pool = createPool(2);
});
afterAll(async () => {
  await pool.end();
});

interface Row {
  doctor_id: string;
  doctor_name: string;
  availability: 'available' | 'none' | 'unknown';
  /** Timestamps arrive as text (the test pool does not parse them). */
  next_slot_at: string | null;
  min_price_mad: string;
  total_count: number;
  [key: string]: unknown;
}

// The seed lists its demo clinics too: tests look only at their own world's doctors.
const mine = (w: World) => [w.doctorA1, w.doctorA2, w.doctorB1];

async function scenario(fn: (db: Db, w: World) => Promise<void>): Promise<void> {
  await withRollback(pool, async (db) => fn(db, await createWorld(db)));
}

/** Clinics A and B take online bookings; doctors A1 and B1 are bookable online; A1 is a cardiologist. */
async function openOnline(db: Db, w: World): Promise<void> {
  await actAs(db, asPostgres);
  await db.query('update public.doctors set online_bookable = true where id = any($1::uuid[])', [[w.doctorA1, w.doctorB1]]);
  await db.query("update public.doctors set specialty_id = (select id from public.specialties where code = 'cardiology') where id = $1", [w.doctorA1]);
  await db.query('update public.clinic_settings set online_booking_enabled = true where clinic_id = any($1::uuid[])', [[w.clinicA, w.clinicB]]);
}

async function setListed(db: Db, user: string, clinic: string, listed: boolean): Promise<number> {
  await actAs(db, asUser(user));
  return rowCount(db, 'update public.clinic_settings set listed_in_directory = $2 where clinic_id = $1', [clinic, listed]);
}

async function listBoth(db: Db, w: World): Promise<void> {
  await setListed(db, w.users.ownerA, w.clinicA, true);
  await setListed(db, w.users.ownerB, w.clinicB, true);
}

async function refresh(db: Db, max = 500): Promise<number> {
  await actAs(db, asPostgres);
  return (await one<{ n: number }>(db, 'select private.refresh_directory_availability($1) as n', [max])).n;
}

/** Anonymous search; `args` are named parameters of public_search_directory. Only this world's doctors. */
async function search(db: Db, w: World, args: Record<string, unknown> = {}): Promise<Row[]> {
  await actAs(db, asAnon);
  const names = Object.keys(args);
  const call = names.map((n, i) => `${n} => $${i + 2}`).join(', ');
  const sql = `select * from public.public_search_directory(${call || 'p_limit => 50'}) where doctor_id = any($1::uuid[])`;
  return (await db.query<Row>(sql, [mine(w), ...names.map((n) => args[n])])).rows;
}
const ids = (rows: Row[]) => rows.map((r) => r.doctor_id);

describe('public doctor directory: listing (BR-P-04)', () => {
  it('lists no clinic until its owner or administrator agrees; other roles cannot list it', async () => {
    await scenario(async (db, w) => {
      await openOnline(db, w);
      expect(ids(await search(db, w))).toEqual([]);

      expect(await setListed(db, w.users.receptionA, w.clinicA, true)).toBe(0); // RLS: no clinic.settings.update
      expect(await setListed(db, w.users.accountantA, w.clinicA, true)).toBe(0);
      expect(await setListed(db, w.users.ownerB, w.clinicA, true)).toBe(0); // another clinic's owner
      expect(ids(await search(db, w))).toEqual([]);

      expect(await setListed(db, w.users.adminA, w.clinicA, true)).toBe(1);
      expect(ids(await search(db, w))).toEqual([w.doctorA1]); // A2 is not bookable online; B has not agreed
      expect(await setListed(db, w.users.ownerA, w.clinicA, false)).toBe(1);
      expect(ids(await search(db, w))).toEqual([]);
    });
  });

  it('shows public profile data only, and a next slot only once the job has computed it', async () => {
    await scenario(async (db, w) => {
      await openOnline(db, w);
      await listBoth(db, w);
      const before = await search(db, w);
      expect(ids(before)).toEqual([w.doctorA1, w.doctorB1]); // Cardiologie first, no specialty last
      expect(Object.keys(before[0]!).sort()).toEqual([
        'availability', 'checked_at', 'clinic_address', 'clinic_city', 'clinic_name', 'clinic_slug', 'clinic_timezone',
        'doctor_id', 'doctor_name', 'doctor_name_ar', 'min_price_mad', 'next_slot_at', 'specialty_code', 'specialty_name_ar',
        'specialty_name_fr', 'total_count',
      ]);
      // Not computed yet: no claim either way (an active account is not availability).
      expect(before.map((r) => [r.availability, r.next_slot_at])).toEqual([['unknown', null], ['unknown', null]]);
      expect(before[0]).toMatchObject({ doctor_name: 'Doctor A1 (owner)', specialty_code: 'cardiology', specialty_name_fr: 'Cardiologie', clinic_name: 'Test Clinic A' });
      expect(Number(before[0]!.min_price_mad)).toBe(200);

      expect(await refresh(db)).toBeGreaterThanOrEqual(2);
      const after = await search(db, w);
      expect(after.map((r) => r.availability)).toEqual(['available', 'available']);

      // The next slot is the first slot the booking page offers over the same 14 days.
      await actAs(db, asPostgres);
      const clinic = await one<{ slug: string; today: string }>(db,
        `select slug::text, to_char((now() at time zone timezone)::date, 'YYYY-MM-DD') as today from public.clinics where id = $1`, [w.clinicA]);
      await actAs(db, asAnon);
      const first = await one<{ s: string | null }>(db,
        'select min(slot_starts_at) as s from public.public_get_available_slots($1, $2, $3, $4::date, $4::date + 13)',
        [clinic.slug, w.doctorA1, w.serviceA, clinic.today]);
      expect(first.s).not.toBeNull();
      expect(new Date(String(after[0]!.next_slot_at)).toISOString()).toBe(new Date(String(first.s)).toISOString());
      expect(new Date(String(after[0]!.next_slot_at)).getTime()).toBeGreaterThan(Date.now());
    });
  });

  it('never claims availability it has not checked recently: none, stale, already past', async () => {
    await scenario(async (db, w) => {
      await openOnline(db, w);
      await listBoth(db, w);
      await actAs(db, asPostgres);
      await db.query(
        `insert into public.doctor_time_off (clinic_id, doctor_id, period, reason_category)
         values ($1, $2, tstzrange(now() - interval '1 day', now() + interval '20 days'), 'leave')`,
        [w.clinicB, w.doctorB1]);
      await refresh(db);
      const rows = await search(db, w);
      expect(rows.map((r) => [r.doctor_id, r.availability])).toEqual([[w.doctorA1, 'available'], [w.doctorB1, 'none']]);
      expect(rows[1]!.next_slot_at).toBeNull();

      await actAs(db, asPostgres);
      await db.query("update private.directory_availability set checked_at = now() - interval '31 minutes' where doctor_id = $1", [w.doctorA1]);
      expect((await search(db, w))[0]).toMatchObject({ availability: 'unknown', next_slot_at: null });

      await actAs(db, asPostgres);
      await db.query("update private.directory_availability set checked_at = now(), next_slot_at = now() - interval '1 minute' where doctor_id = $1", [w.doctorA1]);
      expect((await search(db, w))[0]).toMatchObject({ availability: 'unknown', next_slot_at: null });
    });
  });

  it('drops a doctor or clinic as soon as online booking stops, even with a cached slot', async () => {
    await scenario(async (db, w) => {
      await openOnline(db, w);
      await listBoth(db, w);
      await refresh(db);
      expect(await search(db, w)).toHaveLength(2);

      await actAs(db, asPostgres);
      await db.query('update public.clinic_settings set online_booking_enabled = false where clinic_id = $1', [w.clinicB]);
      expect(ids(await search(db, w))).toEqual([w.doctorA1]);

      await actAs(db, asPostgres);
      await db.query('update public.doctor_services set online_bookable = false where doctor_id = $1', [w.doctorA1]);
      expect(ids(await search(db, w))).toEqual([]); // no service left to book online

      await actAs(db, asPostgres);
      await db.query('update public.doctor_services set online_bookable = true where doctor_id = $1', [w.doctorA1]);
      await db.query("update public.clinics set status = 'suspended', suspended_reason = 'test' where id = $1", [w.clinicA]);
      expect(ids(await search(db, w))).toEqual([]);

      // The job forgets doctors that are no longer listed.
      await refresh(db);
      const cached = await one<{ n: number }>(db,
        'select count(*)::int as n from private.directory_availability where doctor_id = any($1::uuid[])', [mine(w)]);
      expect(cached.n).toBe(0);
    });
  });

  it('is readable without an account and by signed-in users alike; the job is not', async () => {
    await scenario(async (db, w) => {
      await openOnline(db, w);
      await setListed(db, w.users.ownerA, w.clinicA, true);
      for (const user of [w.users.outsider, w.users.patientAccount]) {
        await actAs(db, asUser(user));
        expect((await db.query('select * from public.public_search_directory() where doctor_id = $1', [w.doctorA1])).rowCount).toBe(1);
        expect((await failure(db, 'select private.refresh_directory_availability()')).code).toBe('42501');
      }
      await actAs(db, asAnon);
      expect((await failure(db, 'select private.refresh_directory_availability()')).code).toBe('42501');
      expect((await failure(db, 'select * from private.directory_availability')).code).toBe('42501');
    });
  });
});

describe('public doctor directory: search, filters, sorting, pagination', () => {
  /** A2 bookable online too, B moved to Zaïo, A1 with an Arabic name; availability computed. */
  async function richWorld(db: Db, w: World): Promise<void> {
    await openOnline(db, w);
    await actAs(db, asPostgres);
    await db.query('update public.doctors set online_bookable = true where id = $1', [w.doctorA2]);
    await db.query("update public.doctors set full_name_ar = 'أحمد الإدريسي' where id = $1", [w.doctorA1]);
    await db.query("update public.clinics set city = 'Zaïo' where id = $1", [w.clinicB]);
    await listBoth(db, w);
    await refresh(db);
  }

  it('finds doctors by name, Arabic name, specialty or clinic, without case or accents', async () => {
    await scenario(async (db, w) => {
      await richWorld(db, w);
      expect(ids(await search(db, w, { p_query: 'DOCTOR a1' }))).toEqual([w.doctorA1]);
      expect(ids(await search(db, w, { p_query: 'احمد' }))).toEqual([w.doctorA1]); // hamza folded
      expect(ids(await search(db, w, { p_query: 'cardiologie' }))).toEqual([w.doctorA1]);
      expect(ids(await search(db, w, { p_query: 'test clinic b' }))).toEqual([w.doctorB1]);
      expect(ids(await search(db, w, { p_query: 'zaio' }))).toEqual([w.doctorB1]);
      expect(ids(await search(db, w, { p_query: 'nobody' }))).toEqual([]);
    });
  });

  it('filters by specialty, city, clinic, price and availability', async () => {
    await scenario(async (db, w) => {
      await richWorld(db, w);
      const slugB = (await one<{ s: string }>(db, 'select slug::text as s from public.clinics where id = $1', [w.clinicB])).s;
      expect(ids(await search(db, w, { p_specialty: 'cardiology' }))).toEqual([w.doctorA1]);
      expect(ids(await search(db, w, { p_specialty: 'autres' })).sort()).toEqual([w.doctorA2, w.doctorB1].sort());
      expect(ids(await search(db, w, { p_specialty: 'radiology' }))).toEqual([]);
      expect(ids(await search(db, w, { p_city: 'ZAIO' }))).toEqual([w.doctorB1]);
      expect(ids(await search(db, w, { p_city: 'Nador' })).sort()).toEqual([w.doctorA1, w.doctorA2].sort());
      expect(ids(await search(db, w, { p_clinic: slugB.toUpperCase() }))).toEqual([w.doctorB1]);
      expect(ids(await search(db, w, { p_max_price: 220 })).sort()).toEqual([w.doctorA1, w.doctorA2].sort()); // B1 costs 250
      expect((await search(db, w, { p_within_days: 14 })).length).toBe(3);

      await actAs(db, asPostgres);
      await db.query("update private.directory_availability set next_slot_at = now() + interval '10 days' where doctor_id = $1", [w.doctorB1]);
      expect(ids(await search(db, w, { p_within_days: 7 })).sort()).toEqual([w.doctorA1, w.doctorA2].sort());
      await actAs(db, asPostgres);
      await db.query('update private.directory_availability set next_slot_at = null where doctor_id = $1', [w.doctorA2]);
      expect(ids(await search(db, w, { p_within_days: 14 })).sort()).toEqual([w.doctorA1, w.doctorB1].sort());
    });
  });

  it('sorts by specialty, name or soonest slot, and pages with a total count', async () => {
    await scenario(async (db, w) => {
      await richWorld(db, w);
      await actAs(db, asPostgres);
      const at = (minutes: number) => `now() + interval '${minutes} minutes'`;
      await db.query(`update private.directory_availability set next_slot_at = case doctor_id
                        when $1 then ${at(300)} when $2 then ${at(200)} when $3 then ${at(100)} end
                      where doctor_id = any(array[$1, $2, $3]::uuid[])`, [w.doctorA1, w.doctorA2, w.doctorB1]);

      // "doctor" matches this world's doctors only, so total_count is about them.
      const q = { p_query: 'doctor' };
      expect(ids(await search(db, w, { ...q, p_sort: 'specialty' }))).toEqual([w.doctorA1, w.doctorB1, w.doctorA2]);
      expect(ids(await search(db, w, { ...q, p_sort: 'name' }))).toEqual([w.doctorA1, w.doctorA2, w.doctorB1]);
      expect(ids(await search(db, w, { ...q, p_sort: 'next_slot' }))).toEqual([w.doctorB1, w.doctorA2, w.doctorA1]);

      const page1 = await search(db, w, { ...q, p_sort: 'name', p_limit: 2, p_offset: 0 });
      const page2 = await search(db, w, { ...q, p_sort: 'name', p_limit: 2, p_offset: 2 });
      expect(ids(page1)).toEqual([w.doctorA1, w.doctorA2]);
      expect(ids(page2)).toEqual([w.doctorB1]);
      expect([...page1, ...page2].map((r) => r.total_count)).toEqual([3, 3, 3]);
      expect(await search(db, w, { ...q, p_limit: 2, p_offset: 4 })).toEqual([]);
    });
  });

  it('refuses out-of-range parameters', async () => {
    await scenario(async (db) => {
      await actAs(db, asAnon);
      for (const call of [
        'p_limit => 51', 'p_limit => 0', 'p_offset => -1', "p_sort => 'price'", "p_locale => 'en'", 'p_within_days => 0',
        'p_within_days => 15', 'p_max_price => -1', `p_query => '${'x'.repeat(81)}'`,
      ]) {
        const error = await failure(db, `select * from public.public_search_directory(${call})`);
        expect(error.message, call).toBe('VALIDATION_FAILED');
      }
    });
  });

  it('counts doctors per specialty, city and clinic for the filters', async () => {
    await scenario(async (db, w) => {
      await richWorld(db, w);
      const slugs = (await db.query<{ slug: string }>('select slug::text from public.clinics where id = any($1::uuid[]) order by display_name', [[w.clinicA, w.clinicB]])).rows;
      await actAs(db, asAnon);
      const facets = (await db.query<{ kind: string; code: string; label_fr: string | null; detail: string | null; doctors: number }>(
        'select * from public.public_directory_facets()')).rows;
      const clinics = facets.filter((f) => f.kind === 'clinic' && slugs.some((s) => s.slug === f.code));
      expect(clinics.map((f) => [f.label_fr, f.detail, f.doctors]).sort()).toEqual([['Test Clinic A', 'Nador', 2], ['Test Clinic B', 'Zaïo', 1]]);
      expect(facets.find((f) => f.kind === 'city' && f.code === 'Zaïo')?.doctors).toBe(1);
      expect(facets.find((f) => f.kind === 'specialty' && f.code === 'cardiology')?.label_fr).toBe('Cardiologie');
      expect(facets.some((f) => f.kind === 'specialty' && f.code === 'autres' && f.label_fr === null)).toBe(true);
    });
  });
});

describe('directory availability job and scheduled jobs (N2)', () => {
  it('checks the least recently checked doctors first, within its batch size', async () => {
    await scenario(async (db, w) => {
      await openOnline(db, w);
      await listBoth(db, w);
      await refresh(db);
      await actAs(db, asPostgres);
      await db.query("update private.directory_availability set checked_at = now() - interval '1 hour' where doctor_id = $1", [w.doctorB1]);
      const before = await one<{ a1: string }>(db, 'select checked_at as a1 from private.directory_availability where doctor_id = $1', [w.doctorA1]);
      expect(await refresh(db, 1)).toBe(1);
      const after = await one<{ a1: string; b1_recent: boolean }>(db,
        `select (select checked_at from private.directory_availability where doctor_id = $1) as a1,
                (select checked_at > now() - interval '1 minute' from private.directory_availability where doctor_id = $2) as b1_recent`,
        [w.doctorA1, w.doctorB1]);
      expect(after.a1).toBe(before.a1); // not re-checked
      expect(after.b1_recent).toBe(true);
    });
  });

  it('folds text for search without depending on the collation', async () => {
    await withRollback(pool, async (db) => {
      const r = await one<{ a: string; b: string; c: string }>(db,
        `select private.search_fold('  Dr  Éric  BÉNALI ') as a, private.search_fold('أحمد الإدريسي') as b, private.search_fold('مَدْرَسَة') as c`);
      expect(r).toEqual({ a: 'dr eric benali', b: 'احمد الادريسي', c: 'مدرسه' });
    });
  });

  it('reports every job as missing without pg_cron, and schedules them all once it exists', async () => {
    await withRollback(pool, async (db) => {
      await actAs(db, asPostgres);
      const missing = (await db.query<{ job_name: string; state: string }>('select * from private.ensure_job_schedules()')).rows;
      expect(missing).toHaveLength(8);
      expect(new Set(missing.map((j) => j.state))).toEqual(new Set(['pg_cron_missing']));
      expect(missing.map((j) => j.job_name)).toContain('smartcabin-directory-availability');

      // A stand-in for pg_cron's API (same signature), inside this rolled-back transaction.
      await db.query(`create schema cron;
        create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true);
        create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
          insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
          on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;`);
      for (let run = 0; run < 2; run += 1) {
        const states = (await db.query<{ job_name: string; state: string }>('select * from private.ensure_job_schedules()')).rows;
        expect(states.filter((j) => j.state === 'scheduled')).toHaveLength(7);
        expect(states.find((j) => j.job_name === 'smartcabin-dispatch-notifications')?.state).toBe('pg_net_or_vault_missing');
      }
      expect((await one<{ n: number }>(db, 'select count(*)::int as n from cron.job')).n).toBe(7); // idempotent
      const status = (await db.query<{ job_name: string; scheduled: boolean }>('select * from private.job_schedule_status()')).rows;
      expect(status.filter((s) => !s.scheduled).map((s) => s.job_name)).toEqual(['smartcabin-dispatch-notifications']);
    });
  });
});
