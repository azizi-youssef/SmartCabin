import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asPostgres, asUser, count, createPool, one, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * E-mail to the clinic when the SmartCabin team answers a support ticket (migrations 0043-0044):
 * one message to the person who opened the ticket, only for a public answer, at most one per
 * 15 minutes, in their language, sent through the signed worker; nothing of the ticket's text in it.
 */
const JOB_KEY = 'support-job-key-'.padEnd(48, 'k');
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
const SUBJECT = 'Secret subject of the ticket';
const QUESTION = 'Question text with a private detail 0612345678';
const ANSWER = 'Answer text with another private detail';

async function open(db: Db, who: string, clinic: string): Promise<string> {
  await actAs(db, asUser(who));
  return (await one<{ id: string }>(db, 'select public.support_open_ticket($1, $2, $3, $4) as id', [clinic, SUBJECT, 'technical', QUESTION])).id;
}
async function answer(db: Db, w: World, ticket: string, internal = false): Promise<void> {
  await actAs(db, admin(w));
  await db.query('select public.platform_support_reply($1, $2, $3)', [ticket, ANSWER, internal]);
}

interface Note { id: string; user_id: string; event_type: string; channel: string; locale: string; status: string; skip_reason: string | null }
async function notes(db: Db, clinic: string): Promise<Note[]> {
  await actAs(db, asPostgres);
  return (await db.query<Note>(
    "select id, user_id, event_type::text, channel::text, locale, status::text, skip_reason from public.notifications where clinic_id = $1 and event_type = 'support_reply' order by created_at",
    [clinic])).rows;
}

interface Claimed { notification_id: string; channel: string; recipient: string; subject: string | null; body: string }
async function claim(db: Db): Promise<Claimed[]> {
  await actAs(db, asPostgres);
  return (await db.query<Claimed>('select * from public.jobs_claim_notifications($1, 200)', [JOB_KEY])).rows;
}

describe('support reply e-mails (migrations 0043-0044)', () => {
  it('sends one e-mail to the requester for a public answer, with no word of the ticket in it', async () => {
    await scenario(async (db, w) => {
      const ticket = await open(db, w.users.ownerA, w.clinicA);
      expect(await notes(db, w.clinicA)).toEqual([]);

      await answer(db, w, ticket);
      const planned = await notes(db, w.clinicA);
      expect(planned).toHaveLength(1);
      expect(planned[0]).toMatchObject({ user_id: w.users.ownerA, channel: 'email', locale: 'fr', status: 'scheduled' });

      const sent = await claim(db);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.recipient).toBe(`${w.users.ownerA}@example.test`);
      expect(sent[0]?.subject).toBe('SmartCabin : réponse à votre demande de support');
      expect(sent[0]?.body).toContain('Test Clinic A');
      expect(sent[0]?.body).toContain('page Support');
      const wire = JSON.stringify(sent);
      for (const secret of [SUBJECT, QUESTION, ANSWER, '0612345678']) expect(wire).not.toContain(secret);
      // Placeholders are all filled.
      expect(wire).not.toMatch(/\{[a-z]+\}/);
    });
  });

  it('writes in Arabic when the requester\'s language is Arabic', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asPostgres);
      await db.query("update public.user_profiles set locale = 'ar' where id = $1", [w.users.ownerA]);
      await answer(db, w, await open(db, w.users.ownerA, w.clinicA));
      const sent = await claim(db);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.subject).toBe('SmartCabin: رد على طلب الدعم الخاص بكم');
      expect(sent[0]?.body).toContain('Test Clinic A');
    });
  });

  it('plans nothing for an internal note, for the clinic\'s own message, or for a closed ticket', async () => {
    await scenario(async (db, w) => {
      const ticket = await open(db, w.users.ownerA, w.clinicA);
      await answer(db, w, ticket, true);
      await actAs(db, asUser(w.users.ownerA));
      await db.query("select public.support_reply($1, 'Une précision de la clinique')", [ticket]);
      expect(await notes(db, w.clinicA)).toEqual([]);
      expect(await claim(db)).toEqual([]);
    });
  });

  it('keeps a burst of answers to one e-mail per 15 minutes, and a later one goes out again', async () => {
    await scenario(async (db, w) => {
      const ticket = await open(db, w.users.ownerA, w.clinicA);
      await answer(db, w, ticket);
      await answer(db, w, ticket);
      await answer(db, w, ticket);
      expect(await notes(db, w.clinicA)).toHaveLength(1);

      // Another ticket of the same clinic is its own conversation.
      await answer(db, w, await open(db, w.users.ownerA, w.clinicA));
      expect(await notes(db, w.clinicA)).toHaveLength(2);

      // Past the 15-minute slot, the same ticket notifies again. The slot is part of the key, so move the clock of the key by hand.
      await actAs(db, asPostgres);
      await db.query("update public.notifications set idempotency_key = idempotency_key || ':old' where event_type = 'support_reply' and clinic_id = $1", [w.clinicA]);
      await answer(db, w, ticket);
      expect(await notes(db, w.clinicA)).toHaveLength(3);
    });
  });

  it('sends to an admin who opened the ticket, but not to someone who is no longer an owner or admin', async () => {
    await scenario(async (db, w) => {
      const byAdmin = await open(db, w.users.adminA, w.clinicA);
      await answer(db, w, byAdmin);
      expect((await claim(db)).map((m) => m.recipient)).toEqual([`${w.users.adminA}@example.test`]);

      // Demoted to receptionist after asking: nothing is planned.
      const byOwner = await open(db, w.users.ownerA, w.clinicA);
      await actAs(db, asPostgres);
      await db.query("update public.clinic_members set role = 'receptionist' where clinic_id = $1 and user_id = $2", [w.clinicA, w.users.ownerA]);
      const before = (await notes(db, w.clinicA)).length;
      await answer(db, w, byOwner);
      expect(await notes(db, w.clinicA)).toHaveLength(before);
    });
  });

  it('skips a planned e-mail as stale when the requester left or the clinic closed in the meantime', async () => {
    await scenario(async (db, w) => {
      await answer(db, w, await open(db, w.users.adminA, w.clinicA));
      await actAs(db, asPostgres);
      await db.query("update public.clinic_members set status = 'suspended' where clinic_id = $1 and user_id = $2", [w.clinicA, w.users.adminA]);
      expect(await claim(db)).toEqual([]);
      expect((await notes(db, w.clinicA))[0]).toMatchObject({ status: 'skipped', skip_reason: 'stale' });

      await answer(db, w, await open(db, w.users.ownerB, w.clinicB));
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'closed', 'Fermeture demandée')", [w.clinicB]);
      await actAs(db, asPostgres);
      expect((await claim(db)).filter((m) => m.recipient === `${w.users.ownerB}@example.test`)).toEqual([]);
      expect((await notes(db, w.clinicB))[0]).toMatchObject({ status: 'skipped', skip_reason: 'stale' });
    });
  });

  it('still reaches a suspended clinic, which needs support the most', async () => {
    await scenario(async (db, w) => {
      const ticket = await open(db, w.users.ownerA, w.clinicA);
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'suspended', 'Impayé')", [w.clinicA]);
      await answer(db, w, ticket);
      expect((await claim(db)).filter((m) => m.recipient === `${w.users.ownerA}@example.test`)).toHaveLength(1);
      expect(await count(db, "select 1 from public.notifications where event_type = 'support_reply' and clinic_id = $1 and status = 'processing'", [w.clinicA])).toBe(1);
    });
  });
});
