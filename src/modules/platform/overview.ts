import 'server-only';

import { z } from 'zod';

import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { CONSOLE_PAGE_SIZE, type AuditFilters, type UserFilters } from './console-filters';
import type { PlatformKpiCounts } from './kpis';

/*
 * Super admin overview (migration 0040): headline figures, staff accounts, audit trail and
 * monitoring counts. Platform admins with MFA only (checked in the database again); organization
 * data and counts, never a patient row, a message or a recipient.
 */

function loadFailed(error: unknown): Loaded<never> {
  const code = toErrorCode(error);
  return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
}

const money = z.union([z.number(), z.string()]).transform((v) => Number(v).toFixed(2));
const int = z.number().int();

const kpiRow = z.object({
  clinics_total: int, clinics_active: int, clinics_pending: int, clinics_suspended: int, users_total: int, active_subscriptions: int,
  mrr_mad: money, churn_base: int, churned_30d: int, trial_cohort: int, trial_converted: int, new_clinics_30d: int, new_clinics_prev_30d: int,
});

export async function loadPlatformKpis(): Promise<Loaded<PlatformKpiCounts>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_kpis');
  if (error) return loadFailed(error);
  const parsed = z.array(kpiRow).length(1).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  const r = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      clinicsTotal: r.clinics_total, clinicsActive: r.clinics_active, clinicsPending: r.clinics_pending, clinicsSuspended: r.clinics_suspended,
      usersTotal: r.users_total, activeSubscriptions: r.active_subscriptions, mrrMad: r.mrr_mad, churnBase: r.churn_base,
      churned30d: r.churned_30d, trialCohort: r.trial_cohort, trialConverted: r.trial_converted,
      newClinics30d: r.new_clinics_30d, newClinicsPrev30d: r.new_clinics_prev_30d,
    },
  };
}

// ---------------------------------------------------------------- users
export interface PlatformUserRow {
  id: string;
  fullName: string | null;
  email: string | null;
  isPlatformAdmin: boolean;
  status: 'active' | 'suspended' | 'inactive' | 'blocked';
  clinics: number;
  roles: string[];
  lastSignInAt: string | null;
  createdAt: string;
}

const userRow = z.object({
  user_id: z.uuid(), full_name: z.string().nullable(), email: z.string().nullable(), is_platform_admin: z.boolean(),
  account_status: z.enum(['active', 'suspended', 'inactive', 'blocked']), clinics: int, roles: z.array(z.string()),
  last_sign_in_at: z.string().nullable(), created_at: z.string(), total_count: int,
});

export async function searchPlatformUsers(f: UserFilters, limit = CONSOLE_PAGE_SIZE): Promise<Loaded<{ rows: PlatformUserRow[]; total: number }>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_search_users', {
    p_query: f.q, p_role: f.role, p_status: f.status, p_limit: limit, p_offset: (f.page - 1) * limit,
  });
  if (error) return loadFailed(error);
  const parsed = z.array(userRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: {
      total: parsed.data[0]?.total_count ?? 0,
      rows: parsed.data.map((r) => ({
        id: r.user_id, fullName: r.full_name, email: r.email, isPlatformAdmin: r.is_platform_admin, status: r.account_status,
        clinics: r.clinics, roles: r.roles, lastSignInAt: r.last_sign_in_at, createdAt: r.created_at,
      })),
    },
  };
}

// ---------------------------------------------------------------- audit
export interface PlatformAuditRow {
  id: number;
  occurredAt: string;
  actorType: 'user' | 'patient' | 'platform_admin' | 'system';
  actorName: string | null;
  clinicId: string | null;
  clinicName: string | null;
  action: string;
  entityType: string;
  changedFields: string[];
  requestId: string | null;
}

const auditRow = z.object({
  log_id: z.union([z.number(), z.string()]).transform(Number), occurred_at: z.string(),
  actor_type: z.enum(['user', 'patient', 'platform_admin', 'system']), actor_name: z.string().nullable(), clinic_id: z.uuid().nullable(),
  clinic_name: z.string().nullable(), action: z.string(), entity_type: z.string(), changed_fields: z.array(z.string()),
  request_id: z.string().nullable(), total_count: int,
});

export async function searchPlatformAudit(f: AuditFilters, limit = CONSOLE_PAGE_SIZE): Promise<Loaded<{ rows: PlatformAuditRow[]; total: number }>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_audit_search', {
    p_actor: f.actor, p_entity: f.entity, p_action: f.action, p_from: f.from, p_to: f.to, p_limit: limit, p_offset: (f.page - 1) * limit,
  });
  if (error) return loadFailed(error);
  const parsed = z.array(auditRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: {
      total: parsed.data[0]?.total_count ?? 0,
      rows: parsed.data.map((r) => ({
        id: r.log_id, occurredAt: r.occurred_at, actorType: r.actor_type, actorName: r.actor_name, clinicId: r.clinic_id,
        clinicName: r.clinic_name, action: r.action, entityType: r.entity_type, changedFields: r.changed_fields, requestId: r.request_id,
      })),
    },
  };
}

// ---------------------------------------------------------------- monitoring
export interface PlatformMonitoring {
  checkedAt: string;
  dbSizeBytes: number;
  dbConnections: number;
  notificationsSent24h: number;
  notificationsFailed24h: number;
  notificationsLate: number;
  oldestLateMinutes: number;
  notificationsRetrying: number;
  lastNotificationSentAt: string | null;
  signIns24h: number;
}

const monitoringRow = z.object({
  checked_at: z.string(), db_size_bytes: z.coerce.number(), db_connections: int, notif_sent_24h: int, notif_failed_24h: int,
  notif_late: int, notif_oldest_late_minutes: int, notif_retrying: int, last_notification_sent_at: z.string().nullable(), signins_24h: int,
});

export async function loadPlatformMonitoring(): Promise<Loaded<PlatformMonitoring>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_monitoring');
  if (error) return loadFailed(error);
  const parsed = z.array(monitoringRow).length(1).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  const r = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      checkedAt: r.checked_at, dbSizeBytes: r.db_size_bytes, dbConnections: r.db_connections, notificationsSent24h: r.notif_sent_24h,
      notificationsFailed24h: r.notif_failed_24h, notificationsLate: r.notif_late, oldestLateMinutes: r.notif_oldest_late_minutes,
      notificationsRetrying: r.notif_retrying, lastNotificationSentAt: r.last_notification_sent_at, signIns24h: r.signins_24h,
    },
  };
}
