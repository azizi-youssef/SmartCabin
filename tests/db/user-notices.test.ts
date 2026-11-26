import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asPostgres, asUser, createPool, one, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * E-mail to a person when the platform changes their access (migrations 0046-0047): sign-in blocked or
 * allowed, a membership suspended, reactivated or removed. One message to the person concerned, in their
 * language, even when they are no longer a member; skipped as stale when the state changed again; the
 * platform's written reason is never in it; a role change sends nothing.
 */
const JOB_KEY = 'notice-job-key-'.padEnd(48, 'k');
const REASON = 'Motif confidentiel écrit par la plateforme';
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

async function memberOf(db: Db, clinic: string, user: string): Promise<string> {
  await actAs(db, asPostgres);
  return (await one<{ id: string }>(db, 'select id from public.clinic_members where clinic_id = $1 and user_id = $2', [clinic, user])).id;
}

interface Note { user_id: string; clinic_id: string; event_type: string; locale: string; status: string; skip_reason: string | null }
async function notes(db: Db, user: string): Promise<Note[]> {
  await actAs(db, asPostgres);
  return (await db.query<Note>(
    "select user_id, clinic_id, event_type::text, locale, status::text, skip_reason from public.notifications where user_id = $1 and event_type::text similar to '(account|membership)_%' order by event_type", [user])).rows;
}
interface Claimed { recipient: string; subject: string | null; body: string }
async function claim(db: Db): Promise<Claimed[]> {
  await actAs(db, asPostgres);
  return (await db.query<Claimed>('select * from public.jobs_claim_notifications($1, 200)', [JOB_KEY])).rows;
}

describe('access change e-mails (migrations 0046-0047)', () => {
  it('tells a person their sign-in was blocked, then allowed again, without the platform\'s reason', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      await db.query('select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, REASON]);
      const planned = await notes(db, w.users.receptionA);
      expect(planned).toHaveLength(1);
      expect(planned[0]).toMatchObject({ event_type: 'account_blocked', clinic_id: w.clinicA, locale: 'fr', status: 'scheduled' });

      const sent = await claim(db);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.recipient).toBe(`${w.users.receptionA}@example.test`);
      expect(sent[0]?.subject).toBe('SmartCabin : votre accès est bloqué');
      expect(JSON.stringify(sent)).not.toContain('confidentiel');
      expect(JSON.stringify(sent)).not.toMatch(/\{[a-z]+\}/);

      // Unblocked: a second message of its own (another event), sent to the address as it is now.
      await actAs(db, admin(w));
      await db.query('select public.platform_set_user_blocked($1, false, $2)', [w.users.receptionA, REASON]);
      const second = await claim(db);
      expect(second.map((m) => m.subject)).toEqual(['SmartCabin : votre accès est rétabli']);
    });
  });

  it('writes in the person\'s language and names the clinic for a membership change', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asPostgres);
      await db.query("update public.user_profiles set locale = 'ar' where id = $1", [w.users.receptionA]);
      const member = await memberOf(db, w.clinicA, w.users.receptionA);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_status($1, $2, $3)', [member, 'suspended', REASON]);
      const sent = await claim(db);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.subject).toBe('SmartCabin: تم تعليق وصولكم إلى Test Clinic A');
      expect(sent[0]?.body).toContain('Test Clinic A');
      expect(JSON.stringify(sent)).not.toContain('confidentiel');
    });
  });

  it('reaches a person who is no longer a member, for the removal itself', async () => {
    await scenario(async (db, w) => {
      const member = await memberOf(db, w.clinicA, w.users.receptionA);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_status($1, $2, $3)', [member, 'removed', REASON]);
      const sent = await claim(db);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.recipient).toBe(`${w.users.receptionA}@example.test`);
      expect(sent[0]?.subject).toBe('SmartCabin : vous ne faites plus partie de Test Clinic A');
      expect((await notes(db, w.users.receptionA))[0]).toMatchObject({ event_type: 'membership_removed', status: 'processing' });
    });
  });

  it('sends nothing for a role change, for an unchanged state, or to someone else', async () => {
    await scenario(async (db, w) => {
      const member = await memberOf(db, w.clinicA, w.users.receptionA);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_role($1, $2, $3)', [member, 'accountant', REASON]);
      await db.query('select public.platform_set_member_status($1, $2, $3)', [member, 'active', REASON]);
      await db.query('select public.platform_set_user_blocked($1, false, $2)', [w.users.receptionA, REASON]);
      expect(await notes(db, w.users.receptionA)).toEqual([]);
      expect(await claim(db)).toEqual([]);
    });
  });

  it('sends one message for a repeated action within five minutes', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      await db.query('select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, REASON]);
      await db.query('select public.platform_set_user_blocked($1, false, $2)', [w.users.receptionA, REASON]);
      await db.query('select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, REASON]);
      // blocked, unblocked, blocked again: the third has the first's key, so two rows; and at send time the
      // first is current (still blocked), the second is stale (blocked again).
      const all = await notes(db, w.users.receptionA);
      expect(all.map((n) => n.event_type)).toEqual(['account_blocked', 'account_unblocked']);
      const sent = await claim(db);
      expect(sent.map((m) => m.subject)).toEqual(['SmartCabin : votre accès est bloqué']);
      expect((await notes(db, w.users.receptionA)).map((n) => [n.event_type, n.status, n.skip_reason])).toEqual([
        ['account_blocked', 'processing', null], ['account_unblocked', 'skipped', 'stale']]);
    });
  });

  it('skips a message that is out of date when the worker runs', async () => {
    await scenario(async (db, w) => {
      const member = await memberOf(db, w.clinicA, w.users.receptionA);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_status($1, $2, $3)', [member, 'suspended', REASON]);
      // Reactivated by the clinic's own owner before the worker ran.
      await actAs(db, asPostgres);
      await db.query("update public.clinic_members set status = 'active' where id = $1", [member]);
      expect(await claim(db)).toEqual([]);
      expect((await notes(db, w.users.receptionA))[0]).toMatchObject({ status: 'skipped', skip_reason: 'stale' });
    });
  });
});
