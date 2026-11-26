import { z } from 'zod';

/*
 * Prescriptions (migration 0048). Pure helpers: vocabularies, the draft form's rules, what a
 * prescription still lacks before it can be signed (the database checks the same), the document's
 * text limits, and the short-lived signed link of a document.
 *
 * Nothing here suggests, completes or checks a medication: the doctor writes every line.
 */

export const PRESCRIPTION_STATUSES = ['draft', 'signed', 'cancelled', 'archived'] as const;
export type PrescriptionStatus = (typeof PRESCRIPTION_STATUSES)[number];

export const MAX_ITEMS = 20;
export const LIMITS = { name: 200, strength: 60, form: 60, dosage: 120, frequency: 120, duration: 80, itemInstructions: 300, instructions: 1000 } as const;

/** Pharmaceutical forms offered as suggestions in the form: a convenience, never a restriction. */
export const FORM_SUGGESTIONS = ['comprimé', 'gélule', 'sirop', 'solution buvable', 'suspension buvable', 'injectable', 'pommade', 'crème', 'collyre', 'suppositoire', 'sachet', 'spray'] as const;

export const itemSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.name),
  strength: z.string().trim().max(LIMITS.strength),
  form: z.string().trim().max(LIMITS.form),
  dosage: z.string().trim().max(LIMITS.dosage),
  frequency: z.string().trim().max(LIMITS.frequency),
  duration: z.string().trim().max(LIMITS.duration),
  instructions: z.string().trim().max(LIMITS.itemInstructions),
});
export type PrescriptionItemInput = z.input<typeof itemSchema>;

export const draftSchema = z.object({
  instructions: z.string().trim().max(LIMITS.instructions),
  items: z.array(itemSchema).max(MAX_ITEMS),
});
export type DraftInput = z.input<typeof draftSchema>;

export const EMPTY_ITEM: PrescriptionItemInput = { name: '', strength: '', form: '', dosage: '', frequency: '', duration: '', instructions: '' };

/** The fields the doctor must still fill before signing: at least one line, each with dosage, frequency and duration. */
export type RequiredField = 'name' | 'dosage' | 'frequency' | 'duration';
export function missingForSigning(items: PrescriptionItemInput[]): { empty: boolean; lines: Array<{ index: number; fields: RequiredField[] }> } {
  const filled = items.filter((i) => i.name.trim() !== '');
  const lines: Array<{ index: number; fields: RequiredField[] }> = [];
  filled.forEach((item, index) => {
    const fields = (['dosage', 'frequency', 'duration'] as const).filter((f) => item[f].trim() === '');
    if (fields.length > 0) lines.push({ index, fields });
  });
  return { empty: filled.length === 0, lines };
}
export const readyToSign = (items: PrescriptionItemInput[]) => {
  const m = missingForSigning(items);
  return !m.empty && m.lines.length === 0;
};

/** Lines to send: blank rows are dropped (a name is the minimum of a line). */
export const itemsToSend = (items: PrescriptionItemInput[]) => items.filter((i) => i.name.trim() !== '').map((i) => itemSchema.parse(i));

// ---------------------------------------------------------------- PDF text
/**
 * The PDF uses the standard Helvetica font (Latin text: WinAnsi). Anything else (Arabic script, for example)
 * cannot be drawn there. The printable page of the browser handles every script, so the form warns and
 * points to it instead of silently dropping letters.
 */
const PDF_SAFE = /^[ -~ -ÿ‘’“”–—…€Œœ•\n\r\t]*$/;
export const isPdfSafe = (text: string) => PDF_SAFE.test(text);
/** The text as the PDF draws it: tabs and carriage returns become spaces, an unsupported character becomes "?". */
export function pdfText(text: string): string {
  return [...text].map((ch) => (/[\t\r]/.test(ch) ? ' ' : ch === '\n' || PDF_SAFE.test(ch) ? ch : '?')).join('');
}
export function hasUnsupportedText(input: { instructions: string; items: PrescriptionItemInput[] }): boolean {
  return [input.instructions, ...input.items.flatMap((i) => [i.name, i.strength, i.form, i.dosage, i.frequency, i.duration, i.instructions])].some((v) => !isPdfSafe(v));
}

// ---------------------------------------------------------------- signed links
export const DOCUMENT_LINK_TTL_SECONDS = 120;
export const documentLinkPayload = (id: string, userId: string, exp: number) => `${id}.${userId}.${exp}`;
