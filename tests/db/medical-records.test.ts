import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';

import { actAs, asPostgres, asUser, count, createPool, failure, one, withRollback, type Db } from './helpers/db';
import { createWorld, type World } from './helpers/fixtures';

/**
 * Medical history and consultation notes (migration 0035): owners and treating doctors only.
 * A doctor-role member sees and writes only their own patients and signs as their own doctor;
 * receptionists, accountants, administrators, other clinics and the platform see nothing.
 * Notes are append-only; reading a medical file is audited.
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

const UPSERT_HISTORY = `insert into public.patient_medical_history (clinic_id, patient_id, blood_group, allergies)
  values ($1, $2, $3, $4)
  on conflict (clinic_id, patient_id) do update set clinic_id = excluded.clinic_id, patient_id = excluded.patient_id,
    blood_group = excluded.blood_group, allergies = excluded.allergies`;
const ADD_NOTE = `insert into public.patient_consultation_notes (clinic_id, patient_id, doctor_id, appointment_id, chief_complaint, diagnosis, created_by)
  values ($1, $2, $3, $4, $5, $6, $7)`;

interface MedicalFile { history: { blood_group: string; allergies: string | null } | null; consultations: Array<{ chief_complaint: string; doctor_name: string }> }
async function medicalFile(db: Db, patientId: string): Promise<MedicalFile> {
  return (await one<{ f: MedicalFile }>(db, 'select public.get_patient_medical_file($1) as f', [patientId])).f;
}

describe('medical records (migration 0035)', () => {
  it('lets the owner record a history and notes, read the file, and audits the reading', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asUser(w.users.ownerA));
      await db.query(UPSERT_HISTORY, [w.clinicA, w.patientA2, 'O+', 'Pénicilline']);
      await db.query(UPSERT_HISTORY, [w.clinicA, w.patientA2, 'O+', 'Pénicilline, arachide']); // upsert: one row
      await db.query(ADD_NOTE, [w.clinicA, w.patientA2, w.doctorA1, w.apptA2, 'Douleur thoracique', 'Bilan normal', w.users.ownerA]);
      const file = await medicalFile(db, w.patientA2);
      expect(file.history).toMatchObject({ blood_group: 'O+', allergies: 'Pénicilline, arachide' });
      expect(file.consultations.map((n) => [n.chief_complaint, n.doctor_name])).toEqual([['Douleur thoracique', 'Doctor A1 (owner)']]);

      await actAs(db, asPostgres);
      expect(await count(db, "select 1 from public.audit_logs where action = 'patient.medical_file_viewed' and entity_id = $1", [w.patientA2])).toBe(1);
      const h = await one<{ updated_by: string }>(db, 'select updated_by from public.patient_medical_history where patient_id = $1', [w.patientA2]);
      expect(h.updated_by).toBe(w.users.ownerA);
      // The audit trail keeps field names, never the clinical values.
      const changes = await db.query<{ t: string }>(
        "select changed_fields::text || metadata::text as t from public.audit_logs where entity_type = 'patient_medical_history'");
      expect(changes.rows.some((r) => r.t.includes('Pénicilline'))).toBe(false);
    });
  });

  it('gives receptionists, accountants, administrators, owners without MFA, other clinics and the platform nothing', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asUser(w.users.ownerA));
      await db.query(UPSERT_HISTORY, [w.clinicA, w.patientA1, 'A+', null]);
      for (const user of [asUser(w.users.receptionA), asUser(w.users.accountantA), asUser(w.users.adminA),
        asUser(w.users.ownerA, 'aal1'), asUser(w.users.ownerB), asUser(w.users.platformAdmin)]) {
        await actAs(db, user);
        expect(await count(db, 'select 1 from public.patient_medical_history')).toBe(0);
        expect((await failure(db, 'select public.get_patient_medical_file($1)', [w.patientA1])).message).toMatch(/FORBIDDEN|NOT_FOUND|MFA_REQUIRED/);
        expect((await failure(db, UPSERT_HISTORY, [w.clinicA, w.patientA1, 'B+', null])).code).toBe('42501');
        expect((await failure(db, ADD_NOTE, [w.clinicA, w.patientA1, w.doctorA1, null, 'x', null, w.users.ownerA])).code).toBe('42501');
      }
    });
  });

  it('limits a doctor-role member to their own patients, signing as their own doctor', async () => {
    await scenario(async (db, w) => {
      // doctorA (doctor role) is doctor A2, who sees patient A1 (appointment A1), not patient A2.
      await actAs(db, asUser(w.users.ownerA));
      await db.query(UPSERT_HISTORY, [w.clinicA, w.patientA2, 'AB-', 'Latex']);
      await actAs(db, asUser(w.users.doctorA));
      await db.query(UPSERT_HISTORY, [w.clinicA, w.patientA1, 'B-', null]);
      await db.query(ADD_NOTE, [w.clinicA, w.patientA1, w.doctorA2, w.apptA1, 'Contrôle', null, w.users.doctorA]);
      expect((await medicalFile(db, w.patientA1)).consultations).toHaveLength(1);

      expect(await count(db, 'select 1 from public.patient_medical_history where patient_id = $1', [w.patientA2])).toBe(0);
      expect((await failure(db, 'select public.get_patient_medical_file($1)', [w.patientA2])).message).toBe('NOT_FOUND');
      expect((await failure(db, UPSERT_HISTORY, [w.clinicA, w.patientA2, 'O-', null])).code).toBe('42501');
      // Signing as another doctor, or as someone else, is refused.
      expect((await failure(db, ADD_NOTE, [w.clinicA, w.patientA1, w.doctorA1, null, 'x', null, w.users.doctorA])).code).toBe('42501');
      expect((await failure(db, ADD_NOTE, [w.clinicA, w.patientA1, w.doctorA2, null, 'x', null, w.users.ownerA])).code).toBe('42501');
    });
  });

  it('asks a doctor for MFA before the medical record, and nothing else changes for them (BR-T-06, 0039)', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asUser(w.users.ownerA));
      await db.query(UPSERT_HISTORY, [w.clinicA, w.patientA1, 'B-', 'Iode']);

      // Doctor A2 without MFA: no medical row, and the refusal says why.
      await actAs(db, asUser(w.users.doctorA, 'aal1'));
      expect(await count(db, 'select 1 from public.patient_medical_history')).toBe(0);
      expect(await count(db, 'select 1 from public.patient_consultation_notes')).toBe(0);
      expect((await failure(db, 'select public.get_patient_medical_file($1)', [w.patientA1])).message).toBe('MFA_REQUIRED');
      expect((await failure(db, UPSERT_HISTORY, [w.clinicA, w.patientA1, 'O-', null])).code).toBe('42501');
      expect((await failure(db, ADD_NOTE, [w.clinicA, w.patientA1, w.doctorA2, w.apptA1, 'Contrôle', null, w.users.doctorA])).code).toBe('42501');
      // The rest of the doctor's day still works without MFA: own patient, own appointment.
      expect(await count(db, 'select 1 from public.patients where id = $1', [w.patientA1])).toBe(1);
      expect(await count(db, 'select 1 from public.appointments where id = $1', [w.apptA1])).toBe(1);
      // The interface learns that MFA unlocks the record, instead of just losing the section.
      const locked = await one<{ permissions: string[]; mfa_locked_permissions: string[] }>(db,
        'select permissions, mfa_locked_permissions from public.get_my_clinic_access($1)', [w.clinicA]);
      expect(locked.permissions).toContain('patients.view');
      expect(locked.permissions).not.toContain('medical_records.view');
      expect(locked.permissions).not.toContain('medical_records.write');
      // The record and, since migration 0048, the prescriptions: both wait for MFA.
      expect(locked.mfa_locked_permissions).toEqual(['medical_records.view', 'medical_records.write', 'prescriptions.view', 'prescriptions.write']);

      // The same doctor with MFA.
      await actAs(db, asUser(w.users.doctorA, 'aal2'));
      expect((await medicalFile(db, w.patientA1)).history).toMatchObject({ blood_group: 'B-', allergies: 'Iode' });
      const unlocked = await one<{ permissions: string[]; mfa_locked_permissions: string[] }>(db,
        'select permissions, mfa_locked_permissions from public.get_my_clinic_access($1)', [w.clinicA]);
      expect(unlocked.permissions).toEqual(expect.arrayContaining(['medical_records.view', 'medical_records.write']));
      expect(unlocked.mfa_locked_permissions).toEqual([]);
    });
  });

  it('keeps notes append-only, inside their clinic, and tied to the right appointment', async () => {
    await scenario(async (db, w) => {
      await actAs(db, asUser(w.users.ownerA));
      await db.query(ADD_NOTE, [w.clinicA, w.patientA2, w.doctorA1, null, 'Fièvre', null, w.users.ownerA]);
      expect((await failure(db, "update public.patient_consultation_notes set diagnosis = 'changé'")).code).toBe('42501');
      expect((await failure(db, 'delete from public.patient_consultation_notes')).code).toBe('42501');
      await actAs(db, asPostgres);
      expect((await failure(db, "update public.patient_consultation_notes set diagnosis = 'changé'")).message).toMatch(/APPEND_ONLY|IMMUTABLE|not allowed|mutation/i);

      await actAs(db, asUser(w.users.ownerA));
      // Appointment of another patient, doctor of another clinic.
      expect((await failure(db, ADD_NOTE, [w.clinicA, w.patientA2, w.doctorA1, w.apptA1, 'x', null, w.users.ownerA])).message).toBe('VALIDATION_FAILED');
      expect((await failure(db, ADD_NOTE, [w.clinicA, w.patientA2, w.doctorB1, null, 'x', null, w.users.ownerA])).code).toBe('23503');
      // The history's patient and clinic never change.
      await db.query(UPSERT_HISTORY, [w.clinicA, w.patientA2, 'O+', null]);
      expect((await failure(db, 'update public.patient_medical_history set patient_id = $1 where patient_id = $2', [w.patientA1, w.patientA2])).message).toBe('VALIDATION_FAILED');
      expect((await failure(db, 'update public.patient_medical_history set clinic_id = $1 where patient_id = $2', [w.clinicB, w.patientA2])).message)
        .toMatch(/TENANT_IMMUTABLE|row-level security/);
      // Sizes are checked in the database.
      expect((await failure(db, ADD_NOTE, [w.clinicA, w.patientA2, w.doctorA1, null, '   ', null, w.users.ownerA])).code).toBe('23514');
    });
  });
});
