import { z } from 'zod';

import { normalizePhone } from '@/shared/lib/phone';

/*
 * The signed-in person's own profile (user_profiles: full_name, phone_e164, locale). Pure helpers:
 * the form's rules, shared by the page, the Server Action and the tests. The database enforces the
 * same limits (name up to 120 characters, E.164 phone, fr or ar) and row-level security lets a person
 * update only their own row, and only these three columns.
 */
export const PROFILE_NAME_MIN = 2;
export const PROFILE_NAME_MAX = 120;
export const PROFILE_LOCALES = ['fr', 'ar'] as const;

export const profileSchema = z.object({
  fullName: z.string().trim().min(PROFILE_NAME_MIN).max(PROFILE_NAME_MAX),
  /** What the person typed ("06 12 34 56 78"); empty means no phone. */
  phone: z.string().trim().max(30).refine((v) => v === '' || normalizePhone(v) !== null),
  /** Language of the e-mails SmartCabin sends to this account. */
  locale: z.enum(PROFILE_LOCALES),
});
export type ProfileInput = z.input<typeof profileSchema>;

/** The E.164 form to store, or null for no phone. Call after `profileSchema` accepted the input. */
export function phoneToStore(input: string): string | null {
  return input.trim() === '' ? null : normalizePhone(input);
}
