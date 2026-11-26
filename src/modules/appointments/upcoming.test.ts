import { beforeEach, describe, expect, it, vi } from 'vitest';

import { localDayRange } from '@/shared/lib/time';

/*
 * "Prochains rendez-vous" when nothing is left today: `loadUpcomingAppointments` reads the next appointments
 * after a clinic-local day. The Supabase client is replaced by a recorder of the query chain; what the
 * database returns under RLS is covered by the schema contract test (tests/db/app-contract.test.ts), which
 * checks every table, column and grant of this query.
 */
vi.mock('server-only', () => ({}));

type Call = [method: string, args: unknown[]];
let calls: Call[] = [];
let outcome: { data: unknown; error: unknown } = { data: [], error: null };
let available = true;

vi.mock('@/shared/lib/supabase/server', () => {
  // Every method of the query chain records its call and returns the chain; awaiting it gives the outcome.
  const chain: unknown = new Proxy(
    {},
    {
      get: (_target, method) =>
        method === 'then'
          ? (resolve: (value: unknown) => void) => resolve(outcome)
          : (...args: unknown[]) => {
              calls.push([String(method), args]);
              return chain;
            },
    },
  );
  return { getSupabase: async () => (available ? { from: (table: string) => { calls.push(['from', [table]]); return chain; } } : null) };
});

const TZ = 'Africa/Casablanca';
const CLINIC = 'aaaaaaaa-0000-4000-8000-000000000001';
const row = {
  id: 'b55a587c-7da7-4bb4-b3c6-a5fe303d29fd',
  starts_at: '2026-11-26T10:00:00+00:00',
  ends_at: '2026-11-26T10:20:00+00:00',
  status: 'confirmed',
  source: 'staff',
  is_overbooked: false,
  version: 1,
  doctor_id: 'aaaaaaaa-d000-4000-8000-000000000002',
  service_id: 'aaaaaaaa-5e00-4000-8000-000000000001',
  price_mad: '200.00',
  cancellation_reason: null,
  patient: { id: 'aaaaaaaa-9a00-4000-8000-000000000001', first_name: 'Amina', last_name: 'Haddou', file_number: 'P-0001', phone_e164: null },
};

const called = (method: string) => calls.filter(([m]) => m === method).map(([, args]) => args);

describe('loadUpcomingAppointments', () => {
  beforeEach(() => {
    calls = [];
    outcome = { data: [row], error: null };
    available = true;
  });

  it('asks for pending and confirmed appointments of the clinic, from the end of the given day, soonest first, a few at a time', async () => {
    const { loadUpcomingAppointments } = await import('./queries');
    await loadUpcomingAppointments({ clinicId: CLINIC, afterDay: '2026-11-25', timeZone: TZ });

    expect(called('from')).toEqual([['appointments']]);
    expect(called('eq')).toEqual([['clinic_id', CLINIC]]);
    expect(called('in')).toEqual([['status', ['pending', 'confirmed']]]);
    // "After today" means from the first instant of tomorrow in the clinic's time zone, not 24 hours from now.
    expect(called('gte')).toEqual([['starts_at', localDayRange('2026-11-26', TZ).start.toISOString()]]);
    expect(called('order')).toEqual([['starts_at']]);
    expect(called('limit')).toEqual([[5]]);
  });

  it('takes the limit it is given', async () => {
    const { loadUpcomingAppointments } = await import('./queries');
    await loadUpcomingAppointments({ clinicId: CLINIC, afterDay: '2026-11-25', timeZone: TZ, limit: 3 });
    expect(called('limit')).toEqual([[3]]);
  });

  it('returns the rows in the shape of the day list, patient included', async () => {
    const { loadUpcomingAppointments } = await import('./queries');
    const result = await loadUpcomingAppointments({ clinicId: CLINIC, afterDay: '2026-11-25', timeZone: TZ });
    expect(result).toEqual({
      status: 'ok',
      data: [
        {
          id: row.id,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          status: 'confirmed',
          source: 'staff',
          isOverbooked: false,
          version: 1,
          doctorId: row.doctor_id,
          serviceId: row.service_id,
          priceMad: '200.00',
          cancellationReason: null,
          patient: { id: row.patient.id, firstName: 'Amina', lastName: 'Haddou', fileNumber: 'P-0001', phone: null },
        },
      ],
    });
  });

  it('is an empty list, not an error, when nothing is ahead', async () => {
    outcome = { data: [], error: null };
    const { loadUpcomingAppointments } = await import('./queries');
    expect(await loadUpcomingAppointments({ clinicId: CLINIC, afterDay: '2026-11-25', timeZone: TZ })).toEqual({ status: 'ok', data: [] });
  });

  it('says so when the backend is not configured, and when a row is not what the schema promises', async () => {
    const { loadUpcomingAppointments } = await import('./queries');
    available = false;
    expect(await loadUpcomingAppointments({ clinicId: CLINIC, afterDay: '2026-11-25', timeZone: TZ })).toEqual({ status: 'unavailable' });
    available = true;
    outcome = { data: [{ ...row, status: 'archived' }], error: null };
    expect(await loadUpcomingAppointments({ clinicId: CLINIC, afterDay: '2026-11-25', timeZone: TZ })).toEqual({ status: 'error', code: 'INTERNAL' });
  });
});
