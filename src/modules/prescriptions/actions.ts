'use server';

import { z } from 'zod';

import { getSessionState } from '@/shared/lib/auth/session';
import { toErrorCode } from '@/shared/lib/errors';
import type { ActionResult } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { draftSchema, itemsToSend, type DraftInput } from './domain';
import { prescriptionDocument } from './documents';
import { documentLinkSecret, signDocumentLink } from './signed-link';

/*
 * Prescription commands (migration 0048). The doctor decides and writes every line; each command is
 * a database function that re-checks the permission, MFA, the prescriber's identity and the patient
 * scope. Nothing here proposes, completes or corrects a medication.
 */
const id = z.uuid();

function fields(issues: z.ZodError['issues']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) out[issue.path.join('.')] = issue.message;
  return out;
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { error } = await supabase.rpc(fn, args);
  return error ? { ok: false, code: toErrorCode(error) } : { ok: true, data: undefined };
}

/** Saves a new draft for a patient. Blank lines are dropped; a line needs at least its name. */
export async function createPrescriptionDraft(patientId: string, input: DraftInput): Promise<ActionResult<{ id: string }>> {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success || !id.safeParse(patientId).success) return { ok: false, code: 'VALIDATION_FAILED', fields: parsed.success ? {} : fields(parsed.error.issues) };
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { data, error } = await supabase.rpc('prescription_create_draft', {
    p_patient_id: patientId, p_instructions: parsed.data.instructions || null, p_items: itemsToSend(parsed.data.items),
  });
  if (error) return { ok: false, code: toErrorCode(error) };
  const created = id.safeParse(data);
  return created.success ? { ok: true, data: { id: created.data } } : { ok: false, code: 'INTERNAL' };
}

export async function updatePrescriptionDraft(prescriptionId: string, input: DraftInput): Promise<ActionResult> {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success || !id.safeParse(prescriptionId).success) return { ok: false, code: 'VALIDATION_FAILED', fields: parsed.success ? {} : fields(parsed.error.issues) };
  return rpc('prescription_update_draft', { p_id: prescriptionId, p_instructions: parsed.data.instructions || null, p_items: itemsToSend(parsed.data.items) });
}

/**
 * Signs the prescription (the number and the integrity hash are set in the database), then prepares its
 * document. If the document cannot be prepared now, the signature stands and the document is made on first download.
 */
export async function signPrescription(prescriptionId: string): Promise<ActionResult<{ number: string | null }>> {
  if (!id.safeParse(prescriptionId).success) return { ok: false, code: 'VALIDATION_FAILED' };
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { data, error } = await supabase.rpc('prescription_sign', { p_id: prescriptionId });
  if (error) return { ok: false, code: toErrorCode(error) };
  await prescriptionDocument(prescriptionId).catch(() => undefined);
  return { ok: true, data: { number: typeof data === 'string' ? data : null } };
}

export async function cancelPrescription(prescriptionId: string, reason: string): Promise<ActionResult> {
  const parsed = z.object({ id, reason: z.string().trim().min(3).max(300) }).safeParse({ id: prescriptionId, reason });
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('prescription_cancel', { p_id: parsed.data.id, p_reason: parsed.data.reason });
}

/** Starts a correction: a new draft (next version) with the same content. The signed one stays valid until it is signed. */
export async function correctPrescription(prescriptionId: string): Promise<ActionResult<{ id: string }>> {
  if (!id.safeParse(prescriptionId).success) return { ok: false, code: 'VALIDATION_FAILED' };
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { data, error } = await supabase.rpc('prescription_correct', { p_id: prescriptionId });
  if (error) return { ok: false, code: toErrorCode(error) };
  const created = id.safeParse(data);
  return created.success ? { ok: true, data: { id: created.data } } : { ok: false, code: 'INTERNAL' };
}

export async function archivePrescription(prescriptionId: string): Promise<ActionResult> {
  if (!id.safeParse(prescriptionId).success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('prescription_archive', { p_id: prescriptionId });
}

/**
 * A signed link to the document, valid for two minutes, made for the person asking. The route that
 * serves it also needs their session and the database checks their rights again at download.
 */
export async function createDocumentLink(prescriptionId: string): Promise<ActionResult<{ path: string }>> {
  if (!id.safeParse(prescriptionId).success) return { ok: false, code: 'VALIDATION_FAILED' };
  const secret = documentLinkSecret();
  if (!secret) return { ok: false, code: 'UNAVAILABLE' };
  const state = await getSessionState();
  if (state.status === 'unavailable') return { ok: false, code: 'UNAVAILABLE' };
  if (state.status === 'anonymous') return { ok: false, code: 'UNAUTHENTICATED' };
  // Make the document first, so that a link that is given always leads to one (and a refusal comes now, with its reason).
  const made = await prescriptionDocument(prescriptionId);
  if (!made.ok) return { ok: false, code: made.code };
  return { ok: true, data: { path: signDocumentLink(secret, prescriptionId, state.session.userId).path } };
}
