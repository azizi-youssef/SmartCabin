'use server';

import { getSessionState } from '@/shared/lib/auth/session';
import { toErrorCode } from '@/shared/lib/errors';
import type { ActionResult } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { phoneToStore, profileSchema, type ProfileInput } from './profile';

/** Updates the caller's own profile. Row-level security allows the caller's own row and these columns only. */
export async function updateMyProfile(input: ProfileInput): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0])] = issue.message;
    return { ok: false, code: 'VALIDATION_FAILED', fields };
  }
  const state = await getSessionState();
  if (state.status === 'unavailable') return { ok: false, code: 'UNAVAILABLE' };
  if (state.status === 'anonymous') return { ok: false, code: 'UNAUTHENTICATED' };
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { data, error } = await supabase
    .from('user_profiles')
    .update({ full_name: parsed.data.fullName, phone_e164: phoneToStore(parsed.data.phone), locale: parsed.data.locale })
    .eq('id', state.session.userId)
    .select('id');
  if (error) return { ok: false, code: toErrorCode(error) };
  return data.length === 1 ? { ok: true, data: undefined } : { ok: false, code: 'NOT_FOUND' };
}
