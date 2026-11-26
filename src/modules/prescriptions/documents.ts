import 'server-only';

import { createHash } from 'node:crypto';

import { toErrorCode, type ErrorCode } from '@/shared/lib/errors';
import { getSupabase } from '@/shared/lib/supabase/server';

import { buildPrescriptionPdf } from './pdf';
import { loadPrescription } from './queries';

/*
 * The document of a signed prescription. The PDF is built from the database's own copy of the
 * prescription, stored once in the private documents table (never in a public place), and read back
 * through prescription_get_document, which checks the permission, MFA and scope and audits the download.
 * A cancelled or replaced prescription is served with an "ANNULÉE" stamp, built on the fly (never stored).
 */
export type DocumentResult = { ok: true; bytes: Uint8Array; number: string } | { ok: false; code: ErrorCode };

function fromHex(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || !value.startsWith('\\x')) return null;
  return Uint8Array.from(Buffer.from(value.slice(2), 'hex'));
}

export async function prescriptionDocument(id: string): Promise<DocumentResult> {
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const file = await loadPrescription(id);
  if (file.status === 'unavailable') return { ok: false, code: 'UNAVAILABLE' };
  if (file.status === 'error') return { ok: false, code: file.code };
  const rx = file.data.prescription;
  if (rx.status === 'draft' || !rx.number) return { ok: false, code: 'PRESCRIPTION_INVALID_TRANSITION' };

  // A cancelled prescription (archived or not) is never served as if it were valid.
  if (rx.cancelled_at !== null) {
    // Opening the prescription was audited by prescription_get (prescription.viewed).
    return { ok: true, bytes: await buildPrescriptionPdf(file.data, { voided: true }), number: rx.number };
  }

  if (!rx.has_document) {
    const bytes = await buildPrescriptionPdf(file.data);
    const sha = createHash('sha256').update(bytes).digest('hex');
    const stored = await supabase.rpc('prescription_store_document', { p_id: id, p_content: `\\x${Buffer.from(bytes).toString('hex')}`, p_sha256: sha });
    if (stored.error) return { ok: false, code: toErrorCode(stored.error) };
  }
  const { data, error } = await supabase.rpc('prescription_get_document', { p_id: id });
  if (error) return { ok: false, code: toErrorCode(error) };
  const row = Array.isArray(data) ? data[0] : data;
  const bytes = fromHex(row?.content);
  if (!bytes) return { ok: false, code: 'INTERNAL' };
  return { ok: true, bytes, number: rx.number };
}
