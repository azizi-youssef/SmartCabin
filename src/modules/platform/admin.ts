import 'server-only';

import { z } from 'zod';

import { SUBSCRIPTION_STATUSES, type SubscriptionStatus } from '@/modules/subscriptions/domain';
import { CLINIC_STATUSES, type ClinicStatus } from '@/modules/tenancy/workspace';
import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { PLATFORM_PAGE_SIZE, type PlatformFilters } from './domain';

/*
 * Platform administration (migrations 0037–0038): headline figures, clinic search with filters,
 * follow-up lists and sort orders, one clinic's page and activity history, plan usage. Platform
 * admins with MFA only (checked in the database); organization data and counts, never a patient row.
 */

function loadFailed(error: unknown): Loaded<never> {
  const code = toErrorCode(error);
  return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
}

const money = z.union([z.number(), z.string()]).transform((v) => Number(v).toFixed(2));

export interface PlatformSummary {
  total: number;
  pending: number;
  active: number;
  suspended: number;
  closed: number;
  trialsEnding: number;
  pastDue: number;
  expired: number;
  openRequests: number;
  paying: number;
  /** Monthly prices of the paid subscriptions of active clinics (decimal string, MAD). */
  mrrMad: string;
  /** Monthly prices of the unpaid (past due) subscriptions, to collect. */
  pastDueMad: string;
}

const summaryRow = z.object({
  clinics_total: z.number().int(), pending: z.number().int(), active: z.number().int(), suspended: z.number().int(),
  closed: z.number().int(), trials_ending: z.number().int(), past_due: z.number().int(), expired: z.number().int(),
  open_requests: z.number().int(), paying: z.number().int(), mrr_mad: money, past_due_mad: money,
});

export async function loadPlatformSummary(): Promise<Loaded<PlatformSummary>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_summary');
  if (error) return loadFailed(error);
  const parsed = z.array(summaryRow).length(1).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  const r = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      total: r.clinics_total, pending: r.pending, active: r.active, suspended: r.suspended, closed: r.closed,
      trialsEnding: r.trials_ending, pastDue: r.past_due, expired: r.expired, openRequests: r.open_requests,
      paying: r.paying, mrrMad: r.mrr_mad, pastDueMad: r.past_due_mad,
    },
  };
}

export interface PlatformClinicRow {
  id: string;
  slug: string;
  displayName: string;
  city: string;
  clinicEmail: string | null;
  status: ClinicStatus;
  createdAt: string;
  /** Suspension, rejection or closure reason. */
  statusReason: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerPhone: string | null;
  planCode: string | null;
  planNameFr: string | null;
  planNameAr: string | null;
  subscriptionStatus: SubscriptionStatus | null;
  trialEndsAt: string | null;
  periodEnd: string | null;
  openRequestPlanCode: string | null;
  activeMembers: number;
  activeDoctors: number;
  appointments30d: number;
}

const searchRow = z.object({
  clinic_id: z.uuid(), slug: z.string(), display_name: z.string(), city: z.string(), clinic_email: z.string().nullable(),
  status: z.enum(CLINIC_STATUSES), created_at: z.string(), status_reason: z.string().nullable(), owner_name: z.string().nullable(),
  owner_email: z.string().nullable(), owner_phone: z.string().nullable(),
  plan_code: z.string().nullable(), plan_name_fr: z.string().nullable(), plan_name_ar: z.string().nullable(),
  subscription_status: z.enum(SUBSCRIPTION_STATUSES).nullable(), trial_ends_at: z.string().nullable(),
  current_period_end: z.string().nullable(), open_request_plan_code: z.string().nullable(),
  active_members: z.number().int(), active_doctors: z.number().int(), appointments_30d: z.number().int(), total_count: z.number().int(),
});

/** One page of clinics matching the filters, in the chosen order (platform_search_clinics). */
export async function searchPlatformClinics(f: PlatformFilters, limit = PLATFORM_PAGE_SIZE): Promise<Loaded<{ rows: PlatformClinicRow[]; total: number }>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_search_clinics', {
    p_query: f.q, p_status: f.status, p_attention: f.attention, p_plan: f.plan, p_subscription: f.subscription,
    p_created_from: f.from, p_created_to: f.to, p_sort: f.sort, p_limit: limit, p_offset: (f.page - 1) * limit,
  });
  if (error) return loadFailed(error);
  const parsed = z.array(searchRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: {
      total: parsed.data[0]?.total_count ?? 0,
      rows: parsed.data.map((r) => ({
        id: r.clinic_id, slug: r.slug, displayName: r.display_name, city: r.city, clinicEmail: r.clinic_email, status: r.status,
        createdAt: r.created_at, statusReason: r.status_reason, ownerName: r.owner_name, ownerEmail: r.owner_email,
        ownerPhone: r.owner_phone, planCode: r.plan_code,
        planNameFr: r.plan_name_fr, planNameAr: r.plan_name_ar, subscriptionStatus: r.subscription_status,
        trialEndsAt: r.trial_ends_at, periodEnd: r.current_period_end, openRequestPlanCode: r.open_request_plan_code,
        activeMembers: r.active_members, activeDoctors: r.active_doctors, appointments30d: r.appointments_30d,
      })),
    },
  };
}

export interface PlatformClinicDetail {
  id: string;
  slug: string;
  displayName: string;
  legalName: string | null;
  ice: string | null;
  city: string;
  addressLine: string | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  status: ClinicStatus;
  createdAt: string;
  approvedAt: string | null;
  closedAt: string | null;
  suspendedReason: string | null;
  closureReason: string | null;
  owners: Array<{ name: string | null; email: string; phone: string | null; since: string }>;
  subscription: {
    planCode: string; planNameFr: string; planNameAr: string; monthlyPriceMad: string; status: SubscriptionStatus;
    periodStart: string | null; periodEnd: string | null; trialEndsAt: string | null; notes: string | null;
  } | null;
  limits: { maxDoctors: number | null; maxStaff: number | null; monthlySmsQuota: number | null };
  usage: { doctors: number; staff: number; smsThisMonth: number };
  openRequest: { planCode: string; planNameFr: string; planNameAr: string; note: string | null; createdAt: string } | null;
  history: Array<{
    planCode: string; status: SubscriptionStatus; startedAt: string; periodStart: string | null; periodEnd: string | null;
    trialEndsAt: string | null; endedAt: string | null; notes: string | null;
  }>;
  activity: { appointments30d: number; completed30d: number; onlineBookings30d: number; patientsTotal: number };
}

const nullableInt = z.number().int().nullable();
const detailRow = z.object({
  clinic_id: z.uuid(), slug: z.string(), display_name: z.string(), legal_name: z.string().nullable(), ice: z.string().nullable(),
  city: z.string(), address_line: z.string().nullable(), phone_e164: z.string().nullable(), email: z.string().nullable(),
  timezone: z.string(), status: z.enum(CLINIC_STATUSES), created_at: z.string(), approved_at: z.string().nullable(),
  closed_at: z.string().nullable(), suspended_reason: z.string().nullable(), closure_reason: z.string().nullable(),
  owners: z.array(z.object({ name: z.string().nullable(), email: z.string(), phone: z.string().nullable(), since: z.string() })),
  subscription: z.object({
    plan_code: z.string(), plan_name_fr: z.string(), plan_name_ar: z.string(), monthly_price_mad: money,
    status: z.enum(SUBSCRIPTION_STATUSES), period_start: z.string().nullable(), period_end: z.string().nullable(),
    trial_ends_at: z.string().nullable(), notes: z.string().nullable(),
  }).nullable(),
  limits: z.object({ max_doctors: nullableInt, max_staff: nullableInt, monthly_sms_quota: nullableInt }),
  usage: z.object({ doctors: z.number().int(), staff: z.number().int(), sms_this_month: z.number().int() }),
  open_request: z.object({
    plan_code: z.string(), plan_name_fr: z.string(), plan_name_ar: z.string(), note: z.string().nullable(), created_at: z.string(),
  }).nullable(),
  history: z.array(z.object({
    plan_code: z.string(), status: z.enum(SUBSCRIPTION_STATUSES), started_at: z.string(), period_start: z.string().nullable(),
    period_end: z.string().nullable(), trial_ends_at: z.string().nullable(), ended_at: z.string().nullable(), notes: z.string().nullable(),
  })),
  activity: z.object({
    appointments_30d: z.number().int(), completed_30d: z.number().int(), online_bookings_30d: z.number().int(), patients_total: z.number().int(),
  }),
});

/** One clinic for its platform page (platform_get_clinic); NOT_FOUND for an unknown id. */
export async function loadPlatformClinic(clinicId: string): Promise<Loaded<PlatformClinicDetail>> {
  if (!z.uuid().safeParse(clinicId).success) return { status: 'error', code: 'NOT_FOUND' };
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_get_clinic', { p_clinic_id: clinicId });
  if (error) return loadFailed(error);
  const parsed = z.array(detailRow).length(1).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  const r = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      id: r.clinic_id, slug: r.slug, displayName: r.display_name, legalName: r.legal_name, ice: r.ice, city: r.city,
      addressLine: r.address_line, phone: r.phone_e164, email: r.email, timezone: r.timezone, status: r.status,
      createdAt: r.created_at, approvedAt: r.approved_at, closedAt: r.closed_at, suspendedReason: r.suspended_reason,
      closureReason: r.closure_reason, owners: r.owners,
      subscription: r.subscription ? {
        planCode: r.subscription.plan_code, planNameFr: r.subscription.plan_name_fr, planNameAr: r.subscription.plan_name_ar,
        monthlyPriceMad: r.subscription.monthly_price_mad, status: r.subscription.status, periodStart: r.subscription.period_start,
        periodEnd: r.subscription.period_end, trialEndsAt: r.subscription.trial_ends_at, notes: r.subscription.notes,
      } : null,
      limits: { maxDoctors: r.limits.max_doctors, maxStaff: r.limits.max_staff, monthlySmsQuota: r.limits.monthly_sms_quota },
      usage: { doctors: r.usage.doctors, staff: r.usage.staff, smsThisMonth: r.usage.sms_this_month },
      openRequest: r.open_request ? {
        planCode: r.open_request.plan_code, planNameFr: r.open_request.plan_name_fr, planNameAr: r.open_request.plan_name_ar,
        note: r.open_request.note, createdAt: r.open_request.created_at,
      } : null,
      history: r.history.map((h) => ({
        planCode: h.plan_code, status: h.status, startedAt: h.started_at, periodStart: h.period_start, periodEnd: h.period_end,
        trialEndsAt: h.trial_ends_at, endedAt: h.ended_at, notes: h.notes,
      })),
      activity: {
        appointments30d: r.activity.appointments_30d, completed30d: r.activity.completed_30d,
        onlineBookings30d: r.activity.online_bookings_30d, patientsTotal: r.activity.patients_total,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Activity history and plan usage (migration 0038)
// ---------------------------------------------------------------------------

/** Organization entities listed in a clinic's history (platform_clinic_history; never patients). */
export const HISTORY_ENTITIES = [
  'clinics', 'clinic_settings', 'clinic_members', 'clinic_invitations', 'clinic_closures', 'doctors', 'services',
  'doctor_services', 'doctor_schedules', 'doctor_time_off', 'subscriptions',
] as const;
export type HistoryEntity = (typeof HISTORY_ENTITIES)[number];

export interface ClinicHistoryEntry {
  occurredAt: string;
  actorType: 'user' | 'patient' | 'platform_admin' | 'system';
  actorName: string | null;
  entity: HistoryEntity;
  operation: 'insert' | 'update' | 'delete';
  changedFields: string[];
}

const historyRow = z.object({
  occurred_at: z.string(), actor_type: z.enum(['user', 'patient', 'platform_admin', 'system']), actor_name: z.string().nullable(),
  action: z.string(), entity_type: z.enum(HISTORY_ENTITIES), changed_fields: z.array(z.string()),
});

/** The latest changes to a clinic's organization data, newest first (field names, never values). */
export async function loadClinicHistory(clinicId: string, limit = 40): Promise<Loaded<ClinicHistoryEntry[]>> {
  if (!z.uuid().safeParse(clinicId).success) return { status: 'error', code: 'NOT_FOUND' };
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_clinic_history', { p_clinic_id: clinicId, p_limit: limit });
  if (error) return loadFailed(error);
  const parsed = z.array(historyRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: parsed.data.map((r) => {
      const op = r.action.slice(r.action.indexOf('.') + 1);
      return {
        occurredAt: r.occurred_at, actorType: r.actor_type, actorName: r.actor_name, entity: r.entity_type,
        operation: op === 'insert' || op === 'delete' ? op : 'update', changedFields: r.changed_fields,
      };
    }),
  };
}

export interface PlanUsage {
  planId: string;
  /** Clinics (not closed) whose current subscription to the plan is live: trial, active, past due, cancelled. */
  clinics: number;
  byStatus: Record<SubscriptionStatus, number>;
  paying: number;
  mrrMad: string;
  atDoctorLimit: number;
  atStaffLimit: number;
  atSmsQuota: number;
}

const usageRow = z.object({
  plan_id: z.uuid(), clinics: z.number().int(), trialing: z.number().int(), active: z.number().int(), past_due: z.number().int(),
  cancelled: z.number().int(), expired: z.number().int(), paying: z.number().int(), mrr_mad: money,
  at_doctor_limit: z.number().int(), at_staff_limit: z.number().int(), at_sms_quota: z.number().int(),
});

/** Per plan: clinics by subscription status, MRR and clinics at a limit (platform_plan_usage). */
export async function loadPlanUsage(): Promise<Loaded<Map<string, PlanUsage>>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_plan_usage');
  if (error) return loadFailed(error);
  const parsed = z.array(usageRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: new Map(parsed.data.map((r) => [r.plan_id, {
      planId: r.plan_id, clinics: r.clinics,
      byStatus: { trialing: r.trialing, active: r.active, past_due: r.past_due, cancelled: r.cancelled, expired: r.expired },
      paying: r.paying, mrrMad: r.mrr_mad, atDoctorLimit: r.at_doctor_limit, atStaffLimit: r.at_staff_limit, atSmsQuota: r.at_sms_quota,
    }])),
  };
}
