import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asAnon, asPostgres, asUser, count, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * User management by the platform (migration 0045): one staff account, its memberships and history,
 * and the actions (block sign-in, suspend, reactivate or remove a membership, change a role), each with
 * a reason, audited, and under the clinic's own guarantees (last owner, removed members, closed clinic).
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
const REASON = 'Demande du gérant';

async function memberOf(db: Db, clinic: string, user: string): Promise<string> {
  await actAs(db, asPostgres);
  return (await one<{ id: string }>(db, 'select id from public.clinic_members where clinic_id = $1 and user_id = $2', [clinic, user])).id;
}
async function memberRow(db: Db, id: string): Promise<{ status: string; role: string }> {
  await actAs(db, asPostgres);
  return one(db, 'select status::text, role::text from public.clinic_members where id = $1', [id]);
}

describe('user management (migration 0045)', () => {
  it('serves platform admins with MFA only', async () => {
    await scenario(async (db, w) => {
      const member = await memberOf(db, w.clinicA, w.users.receptionA);
      for (const who of [asUser(w.users.platformAdmin, 'aal1'), asUser(w.users.ownerA), asUser(w.users.receptionA), asUser(w.users.outsider)]) {
        await actAs(db, who);
        for (const [sql, params] of [
          ['select * from public.platform_get_user($1)', [w.users.receptionA]],
          ['select * from public.platform_user_memberships($1)', [w.users.receptionA]],
          ['select * from public.platform_user_history($1)', [w.users.receptionA]],
          ['select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, REASON]],
          ['select public.platform_set_member_status($1, $2, $3)', [member, 'suspended', REASON]],
          ['select public.platform_set_member_role($1, $2, $3)', [member, 'accountant', REASON]],
        ] as Array<[string, unknown[]]>) {
          expect((await failure(db, sql, params)).message, sql).toBe('FORBIDDEN');
        }
      }
      await actAs(db, asAnon);
      expect((await failure(db, 'select * from public.platform_get_user($1)', [w.users.receptionA])).code).toBe('42501');
    });
  });

  it('shows a staff account and its memberships, never a patient portal account or a stranger', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      const user = await one<Record<string, unknown>>(db, 'select * from public.platform_get_user($1)', [w.users.ownerA]);
      expect(user).toMatchObject({ user_id: w.users.ownerA, email: `${w.users.ownerA}@example.test`, is_platform_admin: false, blocked: false });
      const memberships = (await db.query<{ clinic_id: string; role: string; status: string }>('select clinic_id, role::text, status::text from public.platform_user_memberships($1)', [w.users.ownerA])).rows;
      expect(memberships).toEqual([{ clinic_id: w.clinicA, role: 'clinic_owner', status: 'active' }]);
      expect((await one<{ is_platform_admin: boolean }>(db, 'select is_platform_admin from public.platform_get_user($1)', [w.users.platformAdmin])).is_platform_admin).toBe(true);
      for (const stranger of [w.users.patientAccount, w.users.outsider, randomUUID()]) {
        expect((await failure(db, 'select * from public.platform_get_user($1)', [stranger])).message).toBe('NOT_FOUND');
        expect((await failure(db, 'select * from public.platform_user_memberships($1)', [stranger])).message).toBe('NOT_FOUND');
        expect((await failure(db, 'select public.platform_set_user_blocked($1, true, $2)', [stranger, REASON])).message).toBe('NOT_FOUND');
      }
    });
  });

  it('blocks and unblocks sign-in everywhere, ends the open sessions, and shows it in the directory', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asPostgres);
      await db.query('insert into auth.sessions (user_id) values ($1), ($1)', [w.users.receptionA]);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, REASON]);

      await actAs(db, asPostgres);
      expect(await count(db, 'select 1 from auth.sessions where user_id = $1', [w.users.receptionA])).toBe(0);
      expect((await one<{ blocked: boolean }>(db, 'select banned_until > now() as blocked from auth.users where id = $1', [w.users.receptionA])).blocked).toBe(true);

      await actAs(db, admin(w));
      expect((await one<{ blocked: boolean }>(db, 'select blocked from public.platform_get_user($1)', [w.users.receptionA])).blocked).toBe(true);
      const listed = (await db.query<{ user_id: string; account_status: string; blocked: boolean }>("select user_id, account_status, blocked from public.platform_search_users(null, null, 'blocked', 100)")).rows;
      expect(listed.map((r) => r.user_id)).toEqual([w.users.receptionA]);
      expect(listed[0]).toMatchObject({ account_status: 'blocked', blocked: true });

      await db.query('select public.platform_set_user_blocked($1, false, $2)', [w.users.receptionA, 'Erreur de saisie']);
      await actAs(db, asPostgres);
      expect((await one<{ banned_until: string | null }>(db, 'select banned_until::text from auth.users where id = $1', [w.users.receptionA])).banned_until).toBeNull();

      await actAs(db, admin(w));
      const history = (await db.query<{ action: string; reason: string | null; actor_name: string | null }>('select action, reason, actor_name from public.platform_user_history($1)', [w.users.receptionA])).rows;
      expect(history.map((h) => [h.action, h.reason])).toEqual([['user_accounts.unblocked', 'Erreur de saisie'], ['user_accounts.blocked', REASON]]);
      expect(history[0]?.actor_name).toBe(`${w.users.platformAdmin}@example.test`);
    });
  });

  it('refuses to block a platform admin, needs a reason, and records a repeated block once', async () => {
    await scenario(async (db, w) => {
      await actAs(db, admin(w));
      expect((await failure(db, 'select public.platform_set_user_blocked($1, true, $2)', [w.users.platformAdmin, REASON])).message).toBe('FORBIDDEN');
      for (const bad of ['', 'ab', 'x'.repeat(301)]) {
        expect((await failure(db, 'select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, bad])).message).toBe('VALIDATION_FAILED');
      }
      expect((await failure(db, 'select public.platform_set_user_blocked($1, null, $2)', [w.users.receptionA, REASON])).message).toBe('VALIDATION_FAILED');
      await db.query('select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, REASON]);
      await db.query('select public.platform_set_user_blocked($1, true, $2)', [w.users.receptionA, REASON]);
      expect((await db.query('select * from public.platform_user_history($1)', [w.users.receptionA])).rows).toHaveLength(1);
    });
  });

  it('suspends, reactivates and removes a membership, with the reason in the history and the audit trail', async () => {
    await scenario(async (db, w) => {
      const member = await memberOf(db, w.clinicA, w.users.receptionA);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_status($1, $2, $3)', [member, 'suspended', 'Compte partagé']);
      expect(await memberRow(db, member)).toEqual({ status: 'suspended', role: 'receptionist' });
      // The person no longer holds the clinic's permissions.
      await actAs(db, asUser(w.users.receptionA));
      expect(await count(db, "select 1 from private.clinics_with_permission('appointments.book')")).toBe(0);

      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_status($1, $2, $3)', [member, 'active', 'Vérifié avec le gérant']);
      expect((await memberRow(db, member)).status).toBe('active');
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_status($1, $2, $3)', [member, 'removed', 'A quitté la clinique']);
      expect((await memberRow(db, member)).status).toBe('removed');
      await actAs(db, admin(w));
      expect((await failure(db, 'select public.platform_set_member_status($1, $2, $3)', [member, 'active', REASON])).message).toBe('MEMBER_REMOVED');

      const history = (await db.query<{ action: string; reason: string; change_from: string | null; change_to: string | null; clinic_name: string }>(
        'select action, reason, change_from, change_to, clinic_name from public.platform_user_history($1)', [w.users.receptionA])).rows;
      expect(history.map((h) => [h.action, h.reason, h.change_from, h.change_to])).toEqual([
        ['user_accounts.member_removed', 'A quitté la clinique', 'active', 'removed'],
        ['user_accounts.member_reactivated', 'Vérifié avec le gérant', 'suspended', 'active'],
        ['user_accounts.member_suspended', 'Compte partagé', 'active', 'suspended']]);
      expect(history[0]?.clinic_name).toBe('Test Clinic A');

      // Two entries for one change: the membership's own (field names) and the platform's (with the reason).
      const trail = (await db.query<{ action: string; entity_type: string; actor_type: string }>(
        'select action, entity_type, actor_type::text from public.platform_audit_search(null, null, null, $1)', [w.clinicA])).rows;
      expect(trail.some((r) => r.entity_type === 'clinic_members' && r.actor_type === 'platform_admin')).toBe(true);
      expect(trail.some((r) => r.entity_type === 'user_accounts' && r.action === 'user_accounts.member_removed')).toBe(true);
      expect((await db.query("select * from public.platform_audit_search(null, 'user_accounts')")).rows.length).toBeGreaterThanOrEqual(3);
    });
  });

  it('keeps the last owner of a clinic, in every way it could be taken', async () => {
    await scenario(async (db, w) => {
      const owner = await memberOf(db, w.clinicB, w.users.ownerB);
      await actAs(db, admin(w));
      expect((await failure(db, 'select public.platform_set_member_role($1, $2, $3)', [owner, 'receptionist', REASON])).message).toBe('LAST_OWNER');
      expect((await failure(db, 'select public.platform_set_member_status($1, $2, $3)', [owner, 'suspended', REASON])).message).toBe('LAST_OWNER');
      expect((await failure(db, 'select public.platform_set_member_status($1, $2, $3)', [owner, 'removed', REASON])).message).toBe('LAST_OWNER');
      expect(await memberRow(db, owner)).toEqual({ status: 'active', role: 'clinic_owner' });

      // With a second owner, the first can go.
      const second = await memberOf(db, w.clinicB, w.users.receptionB);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_role($1, $2, $3)', [second, 'clinic_owner', 'Nouveau gérant']);
      await db.query('select public.platform_set_member_role($1, $2, $3)', [owner, 'doctor', 'Passage de relais']);
      expect((await memberRow(db, owner)).role).toBe('doctor');
    });
  });

  it('changes the role of an active member only, with a reason, and not in a closed clinic', async () => {
    await scenario(async (db, w) => {
      const reception = await memberOf(db, w.clinicA, w.users.receptionA);
      const suspended = await memberOf(db, w.clinicA, w.users.suspendedA);
      await actAs(db, admin(w));
      await db.query('select public.platform_set_member_role($1, $2, $3)', [reception, 'accountant', 'Change de poste']);
      expect((await memberRow(db, reception)).role).toBe('accountant');
      await actAs(db, admin(w));
      expect((await failure(db, 'select public.platform_set_member_role($1, $2, $3)', [suspended, 'accountant', REASON])).message).toBe('MEMBER_NOT_ACTIVE');
      for (const bad of ['', 'ab']) {
        expect((await failure(db, 'select public.platform_set_member_role($1, $2, $3)', [reception, 'receptionist', bad])).message).toBe('VALIDATION_FAILED');
      }
      expect((await failure(db, 'select public.platform_set_member_role($1, $2, $3)', [randomUUID(), 'receptionist', REASON])).message).toBe('NOT_FOUND');
      // The same role: nothing changes and nothing is recorded.
      const before = (await db.query('select * from public.platform_user_history($1)', [w.users.receptionA])).rows.length;
      await db.query('select public.platform_set_member_role($1, $2, $3)', [reception, 'accountant', REASON]);
      expect((await db.query('select * from public.platform_user_history($1)', [w.users.receptionA])).rows).toHaveLength(before);

      const inB = await memberOf(db, w.clinicB, w.users.receptionB);
      await actAs(db, admin(w));
      await db.query("select public.platform_set_clinic_status($1, 'closed', 'Fermeture demandée')", [w.clinicB]);
      expect((await failure(db, 'select public.platform_set_member_role($1, $2, $3)', [inB, 'accountant', REASON])).message).toBe('CLINIC_NOT_ACTIVE');
    });
  });
});
