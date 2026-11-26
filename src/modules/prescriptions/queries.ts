import 'server-only';

import { z } from 'zod';

import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { PRESCRIPTION_STATUSES, type PrescriptionStatus } from './domain';
import { prescriptionFileSchema, type PrescriptionFile } from './file';

/*
 * Prescription reads (migration 0048). Every read is a database function that checks the permission, MFA
 * and the doctor's own-patient scope, and writes the audit entry. The application never reads the tables.
 */
function failed(error: unknown): Loaded<never> {
  const code = toErrorCode(error);
  return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
}

export interface PrescriptionRow {
  id: string;
  rootId: string;
  version: number;
  number: string | null;
  status: PrescriptionStatus;
  doctorName: string;
  doctorNameAr: string | null;
  createdAt: string;
  signedAt: string | null;
  items: number;
  hasDocument: boolean;
  isMine: boolean;
}

const listRow = z.object({
  prescription_id: z.uuid(), root_id: z.uuid(), version: z.number().int(), number: z.string().nullable(), status: z.enum(PRESCRIPTION_STATUSES),
  doctor_name: z.string(), doctor_name_ar: z.string().nullable(), created_at: z.string(), signed_at: z.string().nullable(), items: z.number().int(),
  has_document: z.boolean(), is_mine: z.boolean(),
});

/** The prescriptions of one patient, newest first. Opening the list is audited (patient.prescriptions_viewed). */
export async function loadPrescriptions(patientId: string): Promise<Loaded<PrescriptionRow[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('prescription_list', { p_patient_id: patientId });
  if (error) return failed(error);
  const parsed = z.array(listRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: parsed.data.map((r) => ({
      id: r.prescription_id, rootId: r.root_id, version: r.version, number: r.number, status: r.status, doctorName: r.doctor_name,
      doctorNameAr: r.doctor_name_ar, createdAt: r.created_at, signedAt: r.signed_at, items: r.items, hasDocument: r.has_document, isMine: r.is_mine,
    })),
  };
}

/** One prescription with the identities the document shows. Opening it is audited (prescription.viewed). */
export async function loadPrescription(id: string): Promise<Loaded<PrescriptionFile>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('prescription_get', { p_id: id });
  if (error) return failed(error);
  const parsed = prescriptionFileSchema.safeParse(data);
  return parsed.success ? { status: 'ok', data: parsed.data } : { status: 'error', code: 'INTERNAL' };
}

export interface PrescriptionDraftRow {
  id: string;
  patientId: string;
  patientName: string;
  version: number;
  updatedAt: string;
}

/** The signed-in doctor's own drafts, for the doctor's dashboard (names and dates only). */
export async function loadMyDrafts(clinicId: string): Promise<Loaded<PrescriptionDraftRow[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('prescription_my_drafts', { p_clinic_id: clinicId });
  if (error) return failed(error);
  const parsed = z.array(z.object({ prescription_id: z.uuid(), patient_id: z.uuid(), patient_name: z.string(), version: z.number().int(), updated_at: z.string() })).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return { status: 'ok', data: parsed.data.map((r) => ({ id: r.prescription_id, patientId: r.patient_id, patientName: r.patient_name, version: r.version, updatedAt: r.updated_at })) };
}
