import { z } from 'zod';

import { PRESCRIPTION_STATUSES } from './domain';

/* The prescription as prescription_get returns it (migration 0048): the document and the screen show the same data. */
const nullableString = z.string().nullable();

export const prescriptionFileSchema = z.object({
  prescription: z.object({
    id: z.uuid(), root_id: z.uuid(), version: z.number().int(), previous_id: z.uuid().nullable(), superseded_by: z.uuid().nullable(),
    number: nullableString, status: z.enum(PRESCRIPTION_STATUSES), instructions: nullableString, content_hash: nullableString,
    created_at: z.string(), signed_at: nullableString, cancelled_at: nullableString, cancel_reason: nullableString, archived_at: nullableString,
    appointment_id: z.uuid().nullable(), has_document: z.boolean(), is_mine: z.boolean(),
  }),
  items: z.array(z.object({
    position: z.number().int(), name: z.string(), strength: nullableString, form: nullableString, dosage: nullableString,
    frequency: nullableString, duration: nullableString, instructions: nullableString,
  })),
  clinic: z.object({
    display_name: z.string(), legal_name: nullableString, ice: nullableString, address_line: nullableString, city: z.string(),
    phone: nullableString, email: nullableString, timezone: z.string(), slug: z.string(),
  }),
  doctor: z.object({ id: z.uuid(), full_name: z.string(), full_name_ar: nullableString, inpe: nullableString, specialty_fr: nullableString, specialty_ar: nullableString }),
  patient: z.object({
    id: z.uuid(), file_number: z.string(), first_name: z.string(), last_name: z.string(), first_name_ar: nullableString, last_name_ar: nullableString,
    date_of_birth: nullableString, sex: nullableString,
  }),
  versions: z.array(z.object({ id: z.uuid(), version: z.number().int(), status: z.enum(PRESCRIPTION_STATUSES), number: nullableString, signed_at: nullableString, created_at: z.string() })),
});
export type PrescriptionFile = z.infer<typeof prescriptionFileSchema>;
export type PrescriptionItemRow = PrescriptionFile['items'][number];
