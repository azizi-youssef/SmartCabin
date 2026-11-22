import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asAnon, asPostgres, asUser, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * Public doctor profile (migration 0034): only for a doctor the directory may list right now,
 * with public data only (identity, clinic, online services and prices, weekly hours of the
 * schedule that applies today). Never the INPE, the doctor's phone, the linked account or
 * anything about patients.
 */
let pool: pg.Pool;
beforeAll(() => {
  pool = createPool(2);
});
afterAll(async () => {
  await pool.end();
});

interface Profile {
  doctor_id: string;
  doctor_name: string;
  specialty_code: string | null;
  clinic_name: string;
  clinic_phone: string | null;
  services: Array<{ service_id: string; name_fr: string; duration_minutes: number; price_mad: number }>;
  weekly_hours: Array<{ weekday: number; start: string; end: string }>;
  [key: string]: unknown;
}

async function scenario(fn: (db: Db, w: World) => Promise<void>): Promise<void> {
  await withRollback(pool, async (db) => fn(db, await createWorld(db)));
}

/** Clinic A takes online bookings and is listed; doctors A1 and A2 are bookable online. */
async function listA(db: Db, w: World): Promise<void> {
  await actAs(db, asPostgres);
  await db.query('update public.doctors set online_bookable = true where id = any($1::uuid[])', [[w.doctorA1, w.doctorA2]]);
  await db.query("update public.doctors set specialty_id = (select id from public.specialties where code = 'cardiology'), inpe = 'INPE12345', phone_e164 = '+212612345678' where id = $1", [w.doctorA1]);
  await db.query("update public.clinics set phone_e164 = '+212536000000', address_line = '1 rue Test' where id = $1", [w.clinicA]);
  await db.query('update public.clinic_settings set online_booking_enabled = true, listed_in_directory = true where clinic_id = $1', [w.clinicA]);
}

async function profile(db: Db, doctorId: string): Promise<Profile> {
  await actAs(db, asAnon);
  return one<Profile>(db, 'select * from public.public_get_doctor_profile($1)', [doctorId]);
}

async function notFound(db: Db, doctorId: string | null): Promise<string | undefined> {
  await actAs(db, asAnon);
  return (await failure(db, 'select * from public.public_get_doctor_profile($1)', [doctorId])).message;
}

describe('public doctor profile (migration 0034)', () => {
  it('shows identity, clinic, online services and weekly hours, and nothing private', async () => {
    await scenario(async (db, w) => {
      await listA(db, w);
      const p = await profile(db, w.doctorA1);
      expect(Object.keys(p).sort()).toEqual([
        'clinic_address', 'clinic_city', 'clinic_name', 'clinic_phone', 'clinic_slug', 'clinic_timezone', 'doctor_id', 'doctor_name',
        'doctor_name_ar', 'services', 'specialty_code', 'specialty_name_ar', 'specialty_name_fr', 'weekly_hours',
      ]);
      expect(p).toMatchObject({ doctor_name: 'Doctor A1 (owner)', specialty_code: 'cardiology', clinic_name: 'Test Clinic A', clinic_phone: '+212536000000' });
      expect(p.services).toEqual([{ service_id: w.serviceA, name_fr: 'Consultation', name_ar: null, duration_minutes: 20, price_mad: 200 }]);
      // Fixture schedule: Monday–Saturday 08:00–18:00.
      expect(p.weekly_hours).toEqual([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '08:00', end: '18:00' })));
      const text = JSON.stringify(p);
      for (const secret of ['INPE12345', '+212612345678', w.users.ownerA]) expect(text).not.toContain(secret);
    });
  });

  it('lists only the services open to online booking', async () => {
    await scenario(async (db, w) => {
      await listA(db, w);
      // A2 offers the online consultation and the ECG, which is not bookable online.
      expect((await profile(db, w.doctorA2)).services.map((s) => s.service_id)).toEqual([w.serviceA]);
      await actAs(db, asPostgres);
      await db.query('update public.services set online_bookable = true where id = $1', [w.serviceA2]);
      await db.query('update public.doctor_services set online_bookable = true where doctor_id = $1', [w.doctorA2]);
      const services = (await profile(db, w.doctorA2)).services;
      expect(services.map((s) => [s.name_fr, s.price_mad])).toEqual([['Consultation', 200], ['ECG', 300]]); // cheapest first
    });
  });

  it('shows the hours of the schedule that applies today: an override beats the regular week', async () => {
    await scenario(async (db, w) => {
      await listA(db, w);
      await actAs(db, asPostgres);
      await db.query(
        `with s as (
           insert into public.doctor_schedules (clinic_id, doctor_id, name, kind, valid_from, valid_until)
           values ($1, $2, 'Ramadan', 'override', current_date - 1, current_date + 20) returning id)
         insert into public.doctor_availability (clinic_id, schedule_id, doctor_id, weekday, start_time, end_time)
         select $1, s.id, $2, w, time '10:00', time '15:00' from s cross join generate_series(1, 5) as w`,
        [w.clinicA, w.doctorA1]);
      expect((await profile(db, w.doctorA1)).weekly_hours).toEqual(
        [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: '10:00', end: '15:00' })));
    });
  });

  it('answers NOT_FOUND for any doctor the directory may not list', async () => {
    await scenario(async (db, w) => {
      expect(await notFound(db, w.doctorA1)).toBe('NOT_FOUND'); // clinic not listed yet
      await listA(db, w);
      expect(await notFound(db, w.doctorB1)).toBe('NOT_FOUND'); // another clinic, not listed
      expect(await notFound(db, '00000000-0000-4000-8000-00000000dead')).toBe('NOT_FOUND');
      expect(await notFound(db, null)).toBe('NOT_FOUND');

      await actAs(db, asPostgres);
      await db.query('update public.doctors set online_bookable = false where id = $1', [w.doctorA2]);
      expect(await notFound(db, w.doctorA2)).toBe('NOT_FOUND');

      await actAs(db, asPostgres);
      await db.query('update public.clinic_settings set online_booking_enabled = false where clinic_id = $1', [w.clinicA]);
      expect(await notFound(db, w.doctorA1)).toBe('NOT_FOUND');

      await actAs(db, asPostgres);
      await db.query('update public.clinic_settings set online_booking_enabled = true where clinic_id = $1', [w.clinicA]);
      await db.query("update public.clinics set status = 'suspended', suspended_reason = 'test' where id = $1", [w.clinicA]);
      expect(await notFound(db, w.doctorA1)).toBe('NOT_FOUND');
    });
  });

  it('is readable without an account and by signed-in users alike', async () => {
    await scenario(async (db, w) => {
      await listA(db, w);
      for (const user of [w.users.outsider, w.users.patientAccount, w.users.receptionB]) {
        await actAs(db, asUser(user));
        expect((await one<{ doctor_id: string }>(db, 'select doctor_id from public.public_get_doctor_profile($1)', [w.doctorA1])).doctor_id).toBe(w.doctorA1);
      }
    });
  });
});
