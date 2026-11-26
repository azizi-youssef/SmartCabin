import pg from 'pg';

/**
 * Direct access to the LOCAL development database, for set-up and clean-up only (the same
 * TEST_DATABASE_URL as `pnpm test:db` against the local stack). The application is never reached this way.
 */
const url = process.env['TEST_DATABASE_URL'] ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

export async function withDb<T>(fn: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

/**
 * Removes the authenticator factors of a SEED account, so that its enrollment can be played again
 * and the account is left as the seed made it. Refuses anything that is not a synthetic account.
 */
export async function removeMfaFactors(email: string): Promise<number> {
  if (!email.endsWith('@example.test')) throw new Error(`Refusing to touch a non-synthetic account: ${email}`);
  return withDb(async (db) => {
    const result = await db.query('delete from auth.mfa_factors where user_id = (select id from auth.users where email = $1)', [email]);
    return result.rowCount ?? 0;
  });
}

/**
 * Adds a confirmed appointment `daysAhead` days from today, for the doctor behind a SEED account (first patient and
 * first service of its clinic), so that a screen showing what comes next can be checked. Pair it with
 * `cancelAppointments`: appointment history is append-only, so the row stays, cancelled.
 */
export async function addFutureAppointment(doctorEmail: string, daysAhead: number, localTime: string): Promise<string> {
  if (!doctorEmail.endsWith('@example.test')) throw new Error(`Refusing to touch a non-synthetic account: ${doctorEmail}`);
  return withDb(async (db) => {
    const result = await db.query<{ id: string }>(
      `insert into public.appointments (clinic_id, patient_id, doctor_id, service_id, starts_at, ends_at, status, source, price_mad, confirmed_at)
       select d.clinic_id,
              (select p.id from public.patients p where p.clinic_id = d.clinic_id order by p.created_at limit 1),
              d.id,
              (select s.id from public.services s where s.clinic_id = d.clinic_id order by s.created_at limit 1),
              (current_date + $2::int + $3::time) at time zone 'Africa/Casablanca',
              (current_date + $2::int + $3::time + interval '20 minutes') at time zone 'Africa/Casablanca',
              'confirmed', 'staff', 200, now()
       from public.doctors d join auth.users u on u.id = d.user_id
       where u.email = $1
       returning id`,
      [doctorEmail, daysAhead, localTime],
    );
    const id = result.rows[0]?.id;
    if (!id) throw new Error(`No doctor record for ${doctorEmail}`);
    return id;
  });
}

/** Cancels appointments made by `addFutureAppointment` (they cannot be deleted: their history is append-only). */
export async function cancelAppointments(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await withDb((db) =>
    db.query(
      `update public.appointments
          set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'clinic_request', cancellation_actor = 'clinic'
        where id = any($1::uuid[]) and status = 'confirmed'`,
      [ids],
    ),
  );
}
