import 'server-only';

import { z } from 'zod';

import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { CLINIC_ROLES, type ClinicRoleValue, type MemberStatus } from './user-values';

/*
 * One staff account for the platform (migration 0045): the account, its memberships and what the
 * platform did to it. Platform admins with MFA only (checked in the database); organization data.
 */

function failed(error: unknown): Loaded<never> {
  const code = toErrorCode(error);
  return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
}


export interface PlatformUser {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  locale: string | null;
  isPlatformAdmin: boolean;
  blocked: boolean;
  lastSignInAt: string | null;
  createdAt: string;
}
export interface UserMembership {
  memberId: string;
  clinicId: string;
  clinicName: string;
  clinicStatus: 'pending_approval' | 'active' | 'suspended' | 'closed';
  role: ClinicRoleValue;
  status: MemberStatus;
  joinedAt: string;
  statusChangedAt: string;
}
export interface UserHistoryEntry {
  id: number;
  at: string;
  action: string;
  actorName: string | null;
  clinicName: string | null;
  reason: string | null;
  from: string | null;
  to: string | null;
}

const userRow = z.object({
  user_id: z.uuid(), full_name: z.string().nullable(), email: z.string().nullable(), phone: z.string().nullable(), locale: z.string().nullable(),
  is_platform_admin: z.boolean(), blocked: z.boolean(), last_sign_in_at: z.string().nullable(), created_at: z.string(),
});
const membershipRow = z.object({
  member_id: z.uuid(), clinic_id: z.uuid(), clinic_name: z.string(), clinic_status: z.enum(['pending_approval', 'active', 'suspended', 'closed']),
  role: z.enum(CLINIC_ROLES), status: z.enum(['active', 'suspended', 'removed']), joined_at: z.string(), status_changed_at: z.string(),
});
const historyRow = z.object({
  log_id: z.coerce.number(), occurred_at: z.string(), action: z.string(), actor_name: z.string().nullable(), clinic_name: z.string().nullable(),
  reason: z.string().nullable(), change_from: z.string().nullable(), change_to: z.string().nullable(),
});

export async function loadPlatformUser(userId: string): Promise<Loaded<{ user: PlatformUser; memberships: UserMembership[]; history: UserHistoryEntry[] }>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const [account, members, history] = await Promise.all([
    supabase.rpc('platform_get_user', { p_user_id: userId }),
    supabase.rpc('platform_user_memberships', { p_user_id: userId }),
    supabase.rpc('platform_user_history', { p_user_id: userId, p_limit: 50 }),
  ]);
  const error = account.error ?? members.error ?? history.error;
  if (error) return failed(error);
  const a = z.array(userRow).length(1).safeParse(account.data);
  const m = z.array(membershipRow).safeParse(members.data);
  const h = z.array(historyRow).safeParse(history.data);
  if (!a.success || !m.success || !h.success) return { status: 'error', code: 'INTERNAL' };
  const r = a.data[0]!;
  return {
    status: 'ok',
    data: {
      user: {
        id: r.user_id, fullName: r.full_name, email: r.email, phone: r.phone, locale: r.locale, isPlatformAdmin: r.is_platform_admin,
        blocked: r.blocked, lastSignInAt: r.last_sign_in_at, createdAt: r.created_at,
      },
      memberships: m.data.map((x) => ({
        memberId: x.member_id, clinicId: x.clinic_id, clinicName: x.clinic_name, clinicStatus: x.clinic_status, role: x.role, status: x.status,
        joinedAt: x.joined_at, statusChangedAt: x.status_changed_at,
      })),
      history: h.data.map((x) => ({
        id: x.log_id, at: x.occurred_at, action: x.action, actorName: x.actor_name, clinicName: x.clinic_name, reason: x.reason, from: x.change_from, to: x.change_to,
      })),
    },
  };
}
