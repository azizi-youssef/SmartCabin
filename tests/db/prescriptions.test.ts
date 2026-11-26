import { createHash, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asAnon, asPostgres, asUser, count, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * Prescriptions (migration 0048): drafts, signing, cancellation, corrections as new versions,
 * documents, permissions and tenant isolation. The doctor stays the author of every clinical decision:
 * the database only records, freezes and audits what was written.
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

const ITEM = { name: 'Paracétamol', strength: '1 g', form: 'comprimé', dosage: '1 comprimé', frequency: '3 fois par jour', duration: '5 jours', instructions: 'Après les repas' };
const CREATE = 'select public.prescription_create_draft($1, $2, $3::jsonb, $4)';
const json = (items: unknown[]) => JSON.stringify(items);

/** A draft by `who` for `patient`, with one complete item unless told otherwise. */
async function draft(db: Db, who: string, patient: string, items: unknown[] = [ITEM], instructions: string | null = 'Boire beaucoup d\'eau'): Promise<string> {
  await actAs(db, asUser(who));
  return (await one<{ id: string }>(db, `${CREATE} as id`, [patient, instructions, json(items), null])).id;
}
async function sign(db: Db, who: string, id: string): Promise<string> {
  await actAs(db, asUser(who));
  return (await one<{ n: string }>(db, 'select public.prescription_sign($1) as n', [id])).n;
}
async function row(db: Db, id: string): Promise<Record<string, unknown>> {
  await actAs(db, asPostgres);
  return one(db, 'select status, number, version, previous_id, superseded_by, content_hash, signed_at, cancel_reason from public.prescriptions where id = $1', [id]);
}

describe('prescriptions (migration 0048)', () => {
  it('lets a doctor draft for their own patient, an owner-practitioner for any, and no one else', async () => {
    await scenario(async (db, w) => {
      const own = await draft(db, w.users.doctorA, w.patientA1);
      expect((await row(db, own))['status']).toBe('draft');
      // A doctor-role member prescribes only for their own patients (patientA2 has no appointment with doctorA2).
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, CREATE, [w.patientA2, null, json([ITEM]), null])).message).toBe('NOT_FOUND');
      // The owner is also a practitioner (doctorA1): any patient of the clinic.
      expect(await draft(db, w.users.ownerA, w.patientA2)).toBeTruthy();

      // Not allowed: reception, accountant, admin (no permission), someone outside, another clinic's owner and doctor, a platform admin.
      for (const [who, expected] of [
        [asUser(w.users.receptionA), 'FORBIDDEN'], [asUser(w.users.accountantA), 'FORBIDDEN'], [asUser(w.users.adminA), 'FORBIDDEN'],
        [asUser(w.users.outsider), 'FORBIDDEN'], [asUser(w.users.ownerB), 'FORBIDDEN'], [asUser(w.users.doctorB), 'FORBIDDEN'],
        [asUser(w.users.platformAdmin), 'FORBIDDEN'], [asUser(w.users.doctorA, 'aal1'), 'MFA_REQUIRED'], [asUser(w.users.ownerA, 'aal1'), 'MFA_REQUIRED'],
      ] as const) {
        await actAs(db, who);
        const err = await failure(db, CREATE, [w.patientA1, null, json([ITEM]), null]);
        expect(['FORBIDDEN', 'NOT_FOUND', 'MFA_REQUIRED'], JSON.stringify(who)).toContain(err.message);
        if (expected === 'MFA_REQUIRED') expect(err.message).toBe('MFA_REQUIRED');
      }
      await actAs(db, asAnon);
      expect((await failure(db, CREATE, [w.patientA1, null, json([ITEM]), null])).code).toBe('42501');
    });
  });

  it('refuses an owner who is not a practitioner: only an active doctor of the clinic prescribes', async () => {
    await scenario(async (db, w) => {
      // ownerB owns clinic B but has no doctor row there.
      await actAs(db, asUser(w.users.ownerB));
      expect((await failure(db, CREATE, [w.patientB1, null, json([ITEM]), null])).message).toBe('FORBIDDEN');
      // A deactivated doctor no longer prescribes.
      await actAs(db, asPostgres);
      await db.query("update public.doctors set status = 'inactive' where id = $1", [w.doctorA2]);
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, CREATE, [w.patientA1, null, json([ITEM]), null])).message).toBe('FORBIDDEN');
    });
  });

  it('keeps the tables closed to every API role: writes, documents, and the other clinic\'s rows', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      for (const who of [asUser(w.users.doctorA), asUser(w.users.ownerA), asUser(w.users.platformAdmin)]) {
        await actAs(db, who);
        for (const sql of [
          "update public.prescriptions set status = 'signed'", 'delete from public.prescriptions',
          "insert into public.prescription_items (clinic_id, prescription_id, position, medication_name) values (gen_random_uuid(), gen_random_uuid(), 1, 'x')",
          'select * from public.prescription_documents', 'delete from public.prescription_items',
        ]) {
          expect((await failure(db, sql)).code, sql).toBe('42501');
        }
      }
      // Reads: own patients for the doctor; everything of the clinic for the owner; nothing across clinics or for non-prescribing roles.
      await actAs(db, asUser(w.users.ownerA));
      await db.query(CREATE, [w.patientA2, null, json([ITEM]), null]);
      const visible = async (who: string, aal: 'aal1' | 'aal2' = 'aal2') => {
        await actAs(db, asUser(who, aal));
        return (await db.query<{ patient_id: string }>('select patient_id from public.prescriptions')).rows.map((r) => r.patient_id).sort();
      };
      expect(await visible(w.users.doctorA)).toEqual([w.patientA1]);
      expect(await visible(w.users.ownerA)).toEqual([w.patientA1, w.patientA2].sort());
      expect(await visible(w.users.ownerB)).toEqual([]);
      expect(await visible(w.users.doctorB)).toEqual([]);
      expect(await visible(w.users.receptionA)).toEqual([]);
      expect(await visible(w.users.accountantA)).toEqual([]);
      expect(await visible(w.users.platformAdmin)).toEqual([]);
      expect(await visible(w.users.doctorA, 'aal1')).toEqual([]);
      void id;
    });
  });

  it('validates a draft: names, sizes, at most 20 items, no unknown field; a draft may be incomplete', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asUser(w.users.doctorA));
      expect(await one(db, `${CREATE} as id`, [w.patientA1, null, json([]), null])).toHaveProperty('id');
      expect(await one(db, `${CREATE} as id`, [w.patientA1, null, json([{ name: 'Amoxicilline' }]), null])).toHaveProperty('id');
      for (const bad of [
        [{ strength: '500 mg' }], [{ name: '   ' }], [{ name: 'X', surprise: 'y' }], Array.from({ length: 21 }, () => ITEM),
      ]) {
        expect((await failure(db, CREATE, [w.patientA1, null, json(bad), null])).message, JSON.stringify(bad).slice(0, 40)).toBe('VALIDATION_FAILED');
      }
      expect((await failure(db, CREATE, [w.patientA1, null, '{"name":"x"}', null])).message).toBe('VALIDATION_FAILED');
      expect((await failure(db, CREATE, [w.patientA1, 'x'.repeat(1001), json([ITEM]), null])).message).toBe('VALIDATION_FAILED');
      // Sizes of a field are checked by the table (the application maps 23514 to VALIDATION_FAILED).
      expect((await failure(db, CREATE, [w.patientA1, null, json([{ ...ITEM, name: 'x'.repeat(201) }]), null])).code).toBe('23514');
      // An appointment of another patient is refused; an archived patient too.
      expect((await failure(db, CREATE, [w.patientA1, null, json([ITEM]), w.apptA2])).message).toBe('VALIDATION_FAILED');
      expect(await one(db, `${CREATE} as id`, [w.patientA1, null, json([ITEM]), w.apptA1])).toHaveProperty('id');
    });
  });

  it('edits a draft, and refuses another doctor\'s draft', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      await actAs(db, asUser(w.users.doctorA));
      await db.query('select public.prescription_update_draft($1, $2, $3::jsonb)', [id, 'Nouvelles consignes', json([ITEM, { ...ITEM, name: 'Ibuprofène' }])]);
      await actAs(db, asPostgres);
      expect((await db.query<{ medication_name: string }>('select medication_name from public.prescription_items where prescription_id = $1 order by position', [id])).rows.map((r) => r.medication_name))
        .toEqual(['Paracétamol', 'Ibuprofène']);
      // The owner-practitioner is a doctor too, but not this prescription's author: nothing of it is theirs to change.
      await actAs(db, asUser(w.users.ownerA));
      for (const sql of ["select public.prescription_update_draft($1, 'x', '[]')", 'select public.prescription_sign($1)', "select public.prescription_cancel($1, 'Motif valable')"]) {
        expect((await failure(db, sql, [id])).message, sql).toBe('NOT_FOUND');
      }
      expect((await failure(db, "select public.prescription_update_draft($1, 'x', '[]')", [randomUUID()])).message).toBe('NOT_FOUND');
    });
  });

  it('signs with a gapless number and a hash, and refuses an incomplete or empty prescription', async () => {
    await scenario(async (db, w) => {
      const empty = await draft(db, w.users.doctorA, w.patientA1, []);
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_sign($1)', [empty])).message).toBe('VALIDATION_FAILED');
      for (const missing of ['dosage', 'frequency', 'duration']) {
        const incomplete = await draft(db, w.users.doctorA, w.patientA1, [{ ...ITEM, [missing]: null }]);
        await actAs(db, asUser(w.users.doctorA));
        expect((await failure(db, 'select public.prescription_sign($1)', [incomplete])).message, missing).toBe('VALIDATION_FAILED');
      }
      const year = (await one<{ y: string }>(db, "select to_char(now() at time zone 'Africa/Casablanca', 'YYYY') as y")).y;
      const a = await draft(db, w.users.doctorA, w.patientA1);
      const b = await draft(db, w.users.ownerA, w.patientA2);
      expect(await sign(db, w.users.doctorA, a)).toBe(`ORD-${year}-00001`);
      expect(await sign(db, w.users.ownerA, b)).toBe(`ORD-${year}-00002`);
      // A failed signature takes no number.
      const bad = await draft(db, w.users.doctorA, w.patientA1, [{ ...ITEM, duration: '' }]);
      await actAs(db, asUser(w.users.doctorA));
      await failure(db, 'select public.prescription_sign($1)', [bad]);
      const c = await draft(db, w.users.doctorA, w.patientA1);
      expect(await sign(db, w.users.doctorA, c)).toBe(`ORD-${year}-00003`);

      // The hash covers the content: recomputed from the stored rows, it is the stored one.
      const r = await row(db, a);
      expect(r['status']).toBe('signed');
      await actAs(db, asPostgres);
      const recomputed = await one<{ h: string }>(db, "select encode(extensions.digest(private.prescription_canonical($1, $2), 'sha256'), 'hex') as h", [a, r['number']]);
      expect(r['content_hash']).toBe(recomputed.h);
      expect(String(r['content_hash'])).toMatch(/^[0-9a-f]{64}$/);
      // Signing twice is refused.
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_sign($1)', [a])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
    });
  });

  it('freezes a signed prescription, even against the database owner', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      await sign(db, w.users.doctorA, id);
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, "select public.prescription_update_draft($1, 'autre', '[]')", [id])).message).toBe('PRESCRIPTION_IMMUTABLE');

      await actAs(db, asPostgres);
      for (const [sql, message] of [
        ["update public.prescriptions set instructions = 'changé' where id = $1", 'PRESCRIPTION_IMMUTABLE'],
        ["update public.prescriptions set number = 'ORD-2026-99999' where id = $1", 'PRESCRIPTION_IMMUTABLE'],
        ["update public.prescriptions set content_hash = repeat('a', 64) where id = $1", 'PRESCRIPTION_IMMUTABLE'],
        ["update public.prescriptions set patient_id = (select id from public.patients where id <> prescriptions.patient_id limit 1) where id = $1", 'PRESCRIPTION_IMMUTABLE'],
        ["update public.prescriptions set status = 'draft' where id = $1", 'PRESCRIPTION_INVALID_TRANSITION'],
        ['delete from public.prescriptions where id = $1', 'APPEND_ONLY'],
        ["update public.prescription_items set dosage = '10 comprimés' where prescription_id = $1", 'PRESCRIPTION_IMMUTABLE'],
        ['delete from public.prescription_items where prescription_id = $1', 'PRESCRIPTION_IMMUTABLE'],
        ["insert into public.prescription_items (clinic_id, prescription_id, position, medication_name) select clinic_id, id, 2, 'Ajout' from public.prescriptions where id = $1", 'PRESCRIPTION_IMMUTABLE'],
      ] as const) {
        expect((await failure(db, sql, [id])).message, sql).toBe(message);
      }
    });
  });

  it('cancels with a reason, archives, and treats archived as final', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      await sign(db, w.users.doctorA, id);
      await actAs(db, asUser(w.users.doctorA));
      for (const bad of ['', 'ab', 'x'.repeat(301)]) {
        expect((await failure(db, 'select public.prescription_cancel($1, $2)', [id, bad])).message).toBe('VALIDATION_FAILED');
      }
      await db.query('select public.prescription_cancel($1, $2)', [id, 'Erreur de patient']);
      expect(await row(db, id)).toMatchObject({ status: 'cancelled', cancel_reason: 'Erreur de patient' });
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, "select public.prescription_cancel($1, 'Encore une fois')", [id])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
      expect((await failure(db, 'select public.prescription_correct($1)', [id])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
      await db.query('select public.prescription_archive($1)', [id]);
      expect((await row(db, id))['status']).toBe('archived');
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_archive($1)', [id])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
      await actAs(db, asPostgres);
      expect((await failure(db, "update public.prescriptions set cancel_reason = 'autre' where id = $1", [id])).message).toBe('PRESCRIPTION_IMMUTABLE');

      // A draft is cancelled, never signed; a draft cannot be archived.
      const d = await draft(db, w.users.doctorA, w.patientA1);
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_archive($1)', [d])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
      await db.query("select public.prescription_cancel($1, 'Brouillon abandonné')", [d]);
      expect((await row(db, d))).toMatchObject({ status: 'cancelled', number: null });
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_sign($1)', [d])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
    });
  });

  it('corrects as a new version: a draft copy, the signed one stays until the correction is signed, then it is superseded', async () => {
    await scenario(async (db, w) => {
      const v1 = await draft(db, w.users.doctorA, w.patientA1);
      const n1 = await sign(db, w.users.doctorA, v1);
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_correct($1)', [await draft(db, w.users.doctorA, w.patientA1)])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
      await actAs(db, asUser(w.users.doctorA));
      const v2 = (await one<{ id: string }>(db, 'select public.prescription_correct($1) as id', [v1])).id;
      expect(await row(db, v2)).toMatchObject({ status: 'draft', version: 2, previous_id: v1, number: null });
      // v1 is still the valid, signed one while v2 is being written; a second correction is refused.
      expect((await row(db, v1))['status']).toBe('signed');
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_correct($1)', [v1])).message).toBe('DUPLICATE');
      // The copy has the same items, and is edited freely.
      await db.query('select public.prescription_update_draft($1, $2, $3::jsonb)', [v2, 'Dose corrigée', json([{ ...ITEM, dosage: '2 comprimés' }])]);
      const n2 = await sign(db, w.users.doctorA, v2);
      expect(n2).not.toBe(n1);

      const after1 = await row(db, v1);
      expect(after1).toMatchObject({ status: 'cancelled', superseded_by: v2, cancel_reason: 'Remplacée par la version 2' });
      expect(await row(db, v2)).toMatchObject({ status: 'signed', version: 2, previous_id: v1 });
      expect((await row(db, v2))['content_hash']).not.toBe(after1['content_hash']);
      // The first version's content is untouched.
      await actAs(db, asPostgres);
      expect((await one<{ dosage: string }>(db, 'select dosage from public.prescription_items where prescription_id = $1', [v1])).dosage).toBe('1 comprimé');

      // Both versions are listed on the prescription, in order.
      await actAs(db, asUser(w.users.doctorA));
      const got = await one<{ j: { versions: Array<{ version: number; status: string }>; prescription: { version: number } } }>(db, 'select public.prescription_get($1) as j', [v2]);
      expect(got.j.versions.map((v) => [v.version, v.status])).toEqual([[1, 'cancelled'], [2, 'signed']]);
    });
  });

  it('returns the identities the document shows, and nothing of another clinic', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      await sign(db, w.users.doctorA, id);
      await actAs(db, asUser(w.users.doctorA));
      const j = (await one<{ j: Record<string, Record<string, unknown>> & { items: Array<Record<string, unknown>> } }>(db, 'select public.prescription_get($1) as j', [id])).j;
      expect(j['clinic']).toMatchObject({ display_name: 'Test Clinic A' });
      expect(j['doctor']).toMatchObject({ full_name: 'Doctor A2' });
      expect(j['patient']).toMatchObject({ id: w.patientA1 });
      expect(j.items).toHaveLength(1);
      expect(j.items[0]).toMatchObject({ name: 'Paracétamol', dosage: '1 comprimé' });

      for (const who of [asUser(w.users.ownerB), asUser(w.users.doctorB), asUser(w.users.receptionA), asUser(w.users.platformAdmin), asUser(w.users.doctorA, 'aal1')]) {
        await actAs(db, who);
        expect(['FORBIDDEN', 'NOT_FOUND', 'MFA_REQUIRED']).toContain((await failure(db, 'select public.prescription_get($1)', [id])).message);
        expect(['FORBIDDEN', 'NOT_FOUND', 'MFA_REQUIRED']).toContain((await failure(db, 'select * from public.prescription_list($1)', [w.patientA1])).message);
      }
      // A doctor sees the list of their own patient only.
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select * from public.prescription_list($1)', [w.patientA2])).message).toBe('NOT_FOUND');
      const list = (await db.query<{ number: string; is_mine: boolean; has_document: boolean; items: number }>('select number, is_mine, has_document, items from public.prescription_list($1)', [w.patientA1])).rows;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ is_mine: true, has_document: false, items: 1 });
      // The owner-practitioner sees it too, and it is not theirs.
      await actAs(db, asUser(w.users.ownerA));
      expect((await one<{ is_mine: boolean }>(db, 'select is_mine from public.prescription_list($1)', [w.patientA1])).is_mine).toBe(false);
    });
  });

  it('stores one private PDF per signed prescription and serves it only to those who may read it', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('x'.repeat(300))]);
      const sha = createHash('sha256').update(pdf).digest('hex');
      await actAs(db, asUser(w.users.doctorA));
      // A draft has no document.
      expect((await failure(db, 'select public.prescription_store_document($1, $2, $3)', [id, pdf, sha])).message).toBe('PRESCRIPTION_INVALID_TRANSITION');
      expect((await failure(db, 'select * from public.prescription_get_document($1)', [id])).message).toBe('NOT_FOUND');

      await sign(db, w.users.doctorA, id);
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, 'select public.prescription_store_document($1, $2, $3)', [id, pdf, 'f'.repeat(64)])).message).toBe('VALIDATION_FAILED');
      const notPdf = Buffer.from('not a pdf document'.padEnd(200, '.'));
      expect((await failure(db, 'select public.prescription_store_document($1, $2, $3)', [id, notPdf, createHash('sha256').update(notPdf).digest('hex')])).code).toBe('23514');
      await db.query('select public.prescription_store_document($1, $2, $3)', [id, pdf, sha]);
      // Stored once: a second call does not replace it.
      const other = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('y'.repeat(300))]);
      await db.query('select public.prescription_store_document($1, $2, $3)', [id, other, createHash('sha256').update(other).digest('hex')]);

      const got = await one<{ content: Buffer; sha256: string; number: string; status: string }>(db, 'select * from public.prescription_get_document($1)', [id]);
      expect(Buffer.compare(got.content, pdf)).toBe(0);
      expect(got.sha256).toBe(sha);
      expect(got.status).toBe('signed');

      for (const who of [asUser(w.users.ownerB), asUser(w.users.doctorB), asUser(w.users.receptionA), asUser(w.users.accountantA), asUser(w.users.platformAdmin), asUser(w.users.doctorA, 'aal1')]) {
        await actAs(db, who);
        expect(['FORBIDDEN', 'NOT_FOUND', 'MFA_REQUIRED']).toContain((await failure(db, 'select * from public.prescription_get_document($1)', [id])).message);
      }
      await actAs(db, asPostgres);
      expect((await failure(db, 'delete from public.prescription_documents')).message).toBe('APPEND_ONLY');
    });
  });

  it('audits every sensitive action, with ids and no content', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      await actAs(db, asUser(w.users.doctorA));
      await db.query("select public.prescription_update_draft($1, 'Consigne secrète 0612345678', $2::jsonb)", [id, json([ITEM])]);
      await sign(db, w.users.doctorA, id);
      await actAs(db, asUser(w.users.doctorA));
      await db.query('select public.prescription_get($1)', [id]);
      await db.query('select * from public.prescription_list($1)', [w.patientA1]);
      const v2 = (await one<{ id: string }>(db, 'select public.prescription_correct($1) as id', [id])).id;
      await db.query("select public.prescription_cancel($1, 'Abandon de la correction')", [v2]);
      await db.query("select public.prescription_cancel($1, 'Erreur de patient')", [id]);
      await db.query('select public.prescription_archive($1)', [id]);

      await actAs(db, asPostgres);
      const actions = (await db.query<{ action: string }>(
        "select distinct action from public.audit_logs where clinic_id = $1 and (action like 'prescription.%' or action = 'patient.prescriptions_viewed')", [w.clinicA])).rows.map((r) => r.action);
      for (const a of ['prescription.created', 'prescription.updated', 'prescription.signed', 'prescription.viewed', 'patient.prescriptions_viewed',
        'prescription.corrected', 'prescription.cancelled', 'prescription.archived']) {
        expect(actions, a).toContain(a);
      }
      const logged = JSON.stringify((await db.query('select action, entity_type, changed_fields, metadata from public.audit_logs where clinic_id = $1', [w.clinicA])).rows);
      for (const secret of ['Consigne secrète', '0612345678', 'Paracétamol', 'Erreur de patient']) expect(logged).not.toContain(secret);
      expect(await count(db, "select 1 from public.audit_logs where action = 'prescription.signed' and actor_user_id = $1", [w.users.doctorA])).toBe(1);
    });
  });

  it('refuses writes while the clinic is suspended', async () => {
    await scenario(async (db, w) => {
      const id = await draft(db, w.users.doctorA, w.patientA1);
      await actAs(db, asUser(w.users.platformAdmin));
      await db.query("select public.platform_set_clinic_status($1, 'suspended', 'Impayé répété')", [w.clinicA]);
      await actAs(db, asUser(w.users.doctorA));
      expect((await failure(db, CREATE, [w.patientA1, null, json([ITEM]), null])).message).toBe('FORBIDDEN');
      expect((await failure(db, 'select public.prescription_sign($1)', [id])).message).toBe('FORBIDDEN');
    });
  });

  it('shows the prescription permissions to the roles that hold them, held to MFA', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asPostgres);
      const held = (await db.query<{ role: string; permission_key: string }>(
        "select role::text, permission_key from public.role_permissions where permission_key like 'prescriptions.%' order by 1, 2")).rows;
      expect(held.map((r) => `${r.role}:${r.permission_key}`)).toEqual([
        'clinic_owner:prescriptions.view', 'clinic_owner:prescriptions.write', 'doctor:prescriptions.view', 'doctor:prescriptions.write']);
      expect((await db.query<{ key: string; requires_mfa: boolean }>("select key, requires_mfa from public.permissions where key like 'prescriptions.%'")).rows.every((r) => r.requires_mfa)).toBe(true);
      void w;
    });
  });
});
