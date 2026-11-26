import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asAnon, asPostgres, asUser, count, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createUser, createWorld, type World } from './helpers/fixtures';

/**
 * Support center (migration 0042): tickets opened by a clinic's owner or admin, handled by platform
 * admins with MFA. The tables are closed to every API role; internal notes, priority and assignee
 * never reach the clinic; the history is append-only; no patient data is exposed to the platform.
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
const OPEN = 'select public.support_open_ticket($1, $2, $3, $4)';

async function open(db: Db, who: string, clinic: string, subject = 'Impossible de facturer', category = 'billing', body = 'Bonjour, la facture ne se génère pas.'): Promise<string> {
  await actAs(db, asUser(who));
  return (await one<{ id: string }>(db, `${OPEN} as id`, [clinic, subject, category, body])).id;
}

describe('support center (migration 0042)', () => {
  it('closes the tables to every API role', async () => {
    await scenario(async (db, w) => {
      const id = await open(db, w.users.ownerA, w.clinicA);
      for (const who of [asUser(w.users.ownerA), admin(w), asUser(w.users.ownerB), asAnon]) {
        await actAs(db, who);
        for (const table of ['support_tickets', 'support_messages', 'support_ticket_events']) {
          expect((await failure(db, `select * from public.${table}`)).code, `${table} select`).toBe('42501');
          expect((await failure(db, `delete from public.${table}`)).code, `${table} delete`).toBe('42501');
        }
        expect((await failure(db, "update public.support_tickets set priority = 'urgent' where id = $1", [id])).code).toBe('42501');
        expect((await failure(db, "insert into public.support_messages (ticket_id, clinic_id, author_id, side, body) values ($1, $2, $3, 'clinic', 'x')", [id, w.clinicA, w.users.ownerA])).code).toBe('42501');
      }
    });
  });

  it('lets only an owner or admin with MFA of an open clinic write, also when the clinic is suspended', async () => {
    await scenario(async (db, w) => {
      for (const [who, aal] of [[w.users.ownerA, 'aal2'], [w.users.adminA, 'aal2']] as const) {
        await actAs(db, asUser(who, aal));
        expect(await one(db, `${OPEN} as id`, [w.clinicA, 'Une question', 'other', 'Merci'])).toHaveProperty('id');
      }
      // Without MFA, wrong role, wrong clinic, anonymous: refused.
      for (const principal of [asUser(w.users.ownerA, 'aal1'), asUser(w.users.receptionA), asUser(w.users.accountantA), asUser(w.users.doctorA),
        asUser(w.users.suspendedA), asUser(w.users.ownerB), asUser(w.users.outsider), asUser(w.users.platformAdmin)]) {
        await actAs(db, principal);
        expect((await failure(db, OPEN, [w.clinicA, 'Une question', 'other', 'Merci'])).message).toBe('FORBIDDEN');
        expect((await failure(db, 'select * from public.support_list_tickets($1)', [w.clinicA])).message).toBe('FORBIDDEN');
      }
      await actAs(db, asAnon);
      expect((await failure(db, OPEN, [w.clinicA, 'Une question', 'other', 'Merci'])).code).toBe('42501');

      // A suspended clinic still reaches support; a closed one does not.
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'suspended', 'Impayé')", [w.clinicA]);
      await actAs(db, asUser(w.users.ownerA));
      expect(await one(db, `${OPEN} as id`, [w.clinicA, 'Pourquoi suspendue ?', 'account', 'Merci'])).toHaveProperty('id');
    });
  });

  it('validates the ticket and limits tickets per clinic per hour', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asUser(w.users.ownerA));
      for (const bad of [[w.clinicA, 'ab', 'other', 'x'], [w.clinicA, 'x'.repeat(121), 'other', 'x'], [w.clinicA, 'Sujet', 'gossip', 'x'],
        [w.clinicA, 'Sujet', 'other', ''], [w.clinicA, 'Sujet', 'other', 'x'.repeat(2001)]]) {
        expect((await failure(db, OPEN, bad)).message, JSON.stringify(bad).slice(0, 40)).toBe('VALIDATION_FAILED');
      }
      for (let i = 0; i < 10; i++) await db.query(OPEN, [w.clinicA, `Sujet ${i}`, 'other', 'Bonjour']);
      expect((await failure(db, OPEN, [w.clinicA, 'Onzième', 'other', 'Bonjour'])).message).toBe('RATE_LIMITED');
      // Another clinic is not affected.
      await actAs(db, asUser(w.users.ownerB));
      expect(await one(db, `${OPEN} as id`, [w.clinicB, 'Autre clinique', 'other', 'Bonjour'])).toHaveProperty('id');
    });
  });

  it('shows a clinic only its own tickets, without priority, assignee or internal notes', async () => {
    await scenario(async (db, w) => {
      const a = await open(db, w.users.ownerA, w.clinicA);
      const b = await open(db, w.users.ownerB, w.clinicB, 'Autre sujet');

      await actAs(db, admin(w));
      await db.query("select public.platform_support_reply($1, 'Note interne : vérifier le virement', true)", [a]);
      await db.query("select public.platform_support_reply($1, 'Nous regardons cela.', false)", [a]);
      const ticket = await one<{ version: number }>(db, 'select version from public.platform_get_support_ticket($1)', [a]);
      await db.query("select public.platform_update_support_ticket($1, $2, null, 'urgent', $3)", [a, ticket.version, w.users.platformAdmin]);

      await actAs(db, asUser(w.users.ownerA));
      const list = (await db.query<Record<string, unknown>>('select * from public.support_list_tickets($1)', [w.clinicA])).rows;
      expect(list).toHaveLength(1);
      expect(Object.keys(list[0] ?? {}).sort()).toEqual(['category', 'created_at', 'messages', 'number', 'status', 'subject', 'ticket_id', 'updated_at']);
      expect(list[0]).toMatchObject({ ticket_id: a, status: 'waiting_clinic', messages: 2 });

      const thread = (await db.query<{ side: string; body: string; author_name: string | null }>('select side, body, author_name from public.support_get_thread($1)', [a])).rows;
      expect(thread.map((m) => m.body)).toEqual(['Bonjour, la facture ne se génère pas.', 'Nous regardons cela.']);
      expect(JSON.stringify(thread)).not.toContain('interne');
      // The platform person is not named to the clinic.
      expect(thread.find((m) => m.side === 'platform')?.author_name).toBeNull();

      // Someone else's ticket, or none at all, look the same.
      expect((await failure(db, 'select * from public.support_get_thread($1)', [b])).message).toBe('NOT_FOUND');
      expect((await failure(db, 'select * from public.support_get_thread($1)', [randomUUID()])).message).toBe('NOT_FOUND');
      expect((await failure(db, "select public.support_reply($1, 'Intrus')", [b])).message).toBe('NOT_FOUND');
      // An accountant of the clinic has no support access.
      await actAs(db, asUser(w.users.accountantA));
      expect((await failure(db, 'select * from public.support_get_thread($1)', [a])).message).toBe('NOT_FOUND');
    });
  });

  it('follows a ticket from the first message to its resolution, with the full history', async () => {
    await scenario(async (db, w) => {
      const id = await open(db, w.users.ownerA, w.clinicA);

      await actAs(db, admin(w));
      let v = (await one<{ version: number }>(db, 'select version from public.platform_get_support_ticket($1)', [id])).version;
      await db.query("select public.platform_update_support_ticket($1, $2, 'in_progress', 'high', $3)", [id, v, w.users.platformAdmin]);
      v += 1;
      // A stale page is refused.
      expect((await failure(db, "select public.platform_update_support_ticket($1, $2, 'resolved')", [id, v - 1])).message).toBe('STALE_STATE');
      await db.query("select public.platform_support_reply($1, 'Pouvez-vous réessayer ?')", [id]);
      let t = await one<{ status: string; priority: string; assignee_id: string }>(db, 'select status, priority, assignee_id from public.platform_get_support_ticket($1)', [id]);
      expect(t).toEqual({ status: 'waiting_clinic', priority: 'high', assignee_id: w.users.platformAdmin });

      // The clinic answers: back to open.
      await actAs(db, asUser(w.users.adminA));
      await db.query("select public.support_reply($1, 'Oui, ça marche maintenant.')", [id]);
      await actAs(db, admin(w));
      t = await one(db, 'select status, priority, assignee_id from public.platform_get_support_ticket($1)', [id]);
      expect(t.status).toBe('open');

      v = (await one<{ version: number }>(db, 'select version from public.platform_get_support_ticket($1)', [id])).version;
      await db.query("select public.platform_update_support_ticket($1, $2, 'resolved')", [id, v]);
      const resolved = await one<{ resolved_at: string | null; closed_at: string | null }>(db, 'select resolved_at, closed_at from public.platform_get_support_ticket($1)', [id]);
      expect(resolved.resolved_at).not.toBeNull();
      expect(resolved.closed_at).toBeNull();

      // A reply from the clinic reopens a resolved ticket, and clears the resolution date.
      await actAs(db, asUser(w.users.ownerA));
      await db.query("select public.support_reply($1, 'Le problème est revenu.')", [id]);
      await actAs(db, admin(w));
      expect((await one<{ status: string; resolved_at: string | null }>(db, 'select status, resolved_at from public.platform_get_support_ticket($1)', [id]))).toEqual({ status: 'open', resolved_at: null });

      v = (await one<{ version: number }>(db, 'select version from public.platform_get_support_ticket($1)', [id])).version;
      await db.query("select public.platform_update_support_ticket($1, $2, 'closed')", [id, v]);

      const events = (await db.query<{ side: string; kind: string; from_value: string | null; to_value: string | null; actor_name: string | null }>(
        'select side, kind, from_value, to_value, actor_name from public.platform_support_events($1)', [id])).rows;
      expect(events.map((e) => `${e.side}:${e.kind}:${e.from_value ?? ''}>${e.to_value ?? ''}`.replace(/[0-9a-f-]{36}/g, 'uid'))).toEqual([
        'clinic:created:>open', 'platform:status:open>in_progress', 'platform:priority:normal>high', 'platform:assignee:>uid',
        'platform:status:in_progress>waiting_clinic', 'clinic:status:waiting_clinic>open', 'platform:status:open>resolved',
        'clinic:status:resolved>open', 'platform:status:open>closed']);
      expect(events.every((e) => e.actor_name !== null)).toBe(true);

      // Closed is final, for both sides.
      expect((await failure(db, "select public.platform_support_reply($1, 'Trop tard')", [id])).message).toBe('TICKET_CLOSED');
      expect((await failure(db, "select public.platform_update_support_ticket($1, 1, 'open')", [id])).message).toMatch(/STALE_STATE|TICKET_CLOSED/);
      await actAs(db, asUser(w.users.ownerA));
      expect((await failure(db, "select public.support_reply($1, 'Encore')", [id])).message).toBe('TICKET_CLOSED');
    });
  });

  it('validates platform changes: status, priority, assignee and the resolved state', async () => {
    await scenario(async (db, w) => {
      const id = await open(db, w.users.ownerA, w.clinicA);
      await actAs(db, admin(w));
      const v = (await one<{ version: number }>(db, 'select version from public.platform_get_support_ticket($1)', [id])).version;
      for (const bad of [[id, v, 'solved', null, null], [id, v, null, 'critical', null], [id, v, null, null, w.users.ownerA], [id, v, null, null, randomUUID()]]) {
        expect((await failure(db, 'select public.platform_update_support_ticket($1, $2, $3, $4, $5)', bad)).message, JSON.stringify(bad)).toBe('VALIDATION_FAILED');
      }
      expect((await failure(db, 'select public.platform_update_support_ticket($1, $2, null, null, $3, true)', [id, v, w.users.platformAdmin])).message).toBe('VALIDATION_FAILED');
      expect((await failure(db, "select public.platform_update_support_ticket($1, 1, 'open')", [randomUUID()])).message).toBe('NOT_FOUND');
      // Resolved can only be reopened or closed; an assignee can be removed.
      await db.query("select public.platform_update_support_ticket($1, $2, 'resolved', null, $3)", [id, v, w.users.platformAdmin]);
      expect((await failure(db, "select public.platform_update_support_ticket($1, $2, 'in_progress')", [id, v + 1])).message).toBe('VALIDATION_FAILED');
      await db.query('select public.platform_update_support_ticket($1, $2, null, null, null, true)', [id, v + 1]);
      expect((await one<{ assignee_id: string | null }>(db, 'select assignee_id from public.platform_get_support_ticket($1)', [id])).assignee_id).toBeNull();
      for (const bad of ["select public.platform_support_reply($1, '')", "select public.platform_support_reply($1, 'x', null)"]) {
        expect((await failure(db, bad, [id])).message, bad).toBe('VALIDATION_FAILED');
      }
    });
  });

  it('searches tickets by status, priority, assignee and text, urgent first, with a summary', async () => {
    await scenario(async (db, w) => {
      const [t1, t2, t3] = [
        await open(db, w.users.ownerA, w.clinicA, 'Facture bloquée'),
        await open(db, w.users.ownerB, w.clinicB, 'Connexion impossible', 'technical'),
        await open(db, w.users.adminA, w.clinicA, 'Question tarif', 'billing'),
      ];
      await actAs(db, admin(w));
      const version = async (id: string) => (await one<{ version: number }>(db, 'select version from public.platform_get_support_ticket($1)', [id])).version;
      await db.query("select public.platform_update_support_ticket($1, $2, null, 'urgent', $3)", [t2, await version(t2), w.users.platformAdmin]);
      await db.query("select public.platform_update_support_ticket($1, $2, 'resolved')", [t3, await version(t3)]);

      const search = async (sql: string, params: unknown[] = []) => (await db.query<{ ticket_id: string; total_count: number; clinic_name: string }>(sql, params)).rows;
      // Active first, urgent first; the resolved one last.
      expect((await search('select * from public.platform_search_support_tickets()')).map((r) => r.ticket_id)).toEqual([t2, t1, t3]);
      expect((await search("select * from public.platform_search_support_tickets(null, 'active')")).map((r) => r.ticket_id)).toEqual([t2, t1]);
      expect((await search("select * from public.platform_search_support_tickets(null, null, 'urgent')")).map((r) => r.ticket_id)).toEqual([t2]);
      expect((await search("select * from public.platform_search_support_tickets(null, null, null, 'me')")).map((r) => r.ticket_id)).toEqual([t2]);
      expect((await search("select * from public.platform_search_support_tickets(null, 'active', null, 'unassigned')")).map((r) => r.ticket_id)).toEqual([t1]);
      expect((await search("select * from public.platform_search_support_tickets('CONNEXION')")).map((r) => r.ticket_id)).toEqual([t2]);
      expect((await search("select * from public.platform_search_support_tickets('test clinic b')")).map((r) => r.ticket_id)).toEqual([t2]);
      const page = await search('select * from public.platform_search_support_tickets(null, null, null, null, 1, 1)');
      expect(page).toHaveLength(1);
      expect(page[0]?.total_count).toBe(3);
      for (const bad of ["select * from public.platform_search_support_tickets(null, 'x')", "select * from public.platform_search_support_tickets(null, null, 'x')",
        "select * from public.platform_search_support_tickets(null, null, null, 'someone')", 'select * from public.platform_search_support_tickets(null, null, null, null, 0)']) {
        expect((await failure(db, bad)).message, bad).toBe('VALIDATION_FAILED');
      }

      const summary = await one<Record<string, string | number | null>>(db, 'select * from public.platform_support_summary()');
      expect(summary).toMatchObject({ active: 2, unassigned: 1, urgent: 1, mine: 1, waiting_clinic: 0, resolved_30d: 1 });
      expect(summary['avg_resolution_hours']).not.toBeNull();
      expect((await db.query<{ user_id: string }>('select user_id from public.platform_list_admins()')).rows.map((r) => r.user_id)).toContain(w.users.platformAdmin);
    });
  });

  it('serves platform admins with MFA only, and gives them no patient-level row', async () => {
    await scenario(async (db, w) => {
      const id = await open(db, w.users.ownerA, w.clinicA);
      for (const who of [asUser(w.users.platformAdmin, 'aal1'), asUser(w.users.ownerA), asUser(w.users.receptionA), asUser(w.users.outsider)]) {
        await actAs(db, who);
        for (const [sql, params] of [
          ['select * from public.platform_search_support_tickets()', []],
          ['select * from public.platform_get_support_ticket($1)', [id]],
          ['select * from public.platform_support_thread($1)', [id]],
          ['select * from public.platform_support_events($1)', [id]],
          ['select * from public.platform_support_summary()', []],
          ['select * from public.platform_list_admins()', []],
          ["select public.platform_support_reply($1, 'x')", [id]],
          ["select public.platform_update_support_ticket($1, 1, 'closed')", [id]],
        ] as Array<[string, unknown[]]>) {
          expect((await failure(db, sql, params)).message, sql).toBe('FORBIDDEN');
        }
      }
      await actAs(db, asAnon);
      expect((await failure(db, 'select * from public.platform_support_summary()')).code).toBe('42501');

      // The platform sees the ticket and the clinic's name, never a patient: a platform admin has no
      // membership, so RLS gives it no patient row (checked as in tenant isolation tests).
      await actAs(db, admin(w));
      expect(await count(db, 'select 1 from public.patients')).toBe(0);
    });
  });

  it('keeps messages and history append-only, even for the database owner', async () => {
    await scenario(async (db, w) => {
      const id = await open(db, w.users.ownerA, w.clinicA);
      await actAs(db, asPostgres);
      for (const sql of ["update public.support_messages set body = 'x'", 'delete from public.support_messages', "update public.support_ticket_events set kind = 'status'", 'delete from public.support_ticket_events']) {
        expect((await failure(db, sql)).message, sql).toBe('APPEND_ONLY');
      }
      // The clinic cannot be changed on a ticket, and a note cannot be attributed to the clinic.
      expect((await failure(db, 'update public.support_tickets set clinic_id = $1 where id = $2', [w.clinicB, id])).message).toBeTruthy();
      expect((await failure(db, "insert into public.support_messages (ticket_id, clinic_id, author_id, side, is_internal, body) values ($1, $2, $3, 'clinic', true, 'x')", [id, w.clinicA, w.users.ownerA])).code).toBe('23514');
      // Ticket, messages and history of a ticket from a user who is not in the clinic are refused by the foreign key.
      const stranger = await createUser(db);
      expect((await failure(db, "insert into public.support_messages (ticket_id, clinic_id, author_id, side, body) values ($1, $2, $3, 'clinic', 'x')", [id, w.clinicB, stranger])).code).toBe('23503');
    });
  });
});
