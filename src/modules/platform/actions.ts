'use server';

import { z } from 'zod';

import { SUBSCRIPTION_STATUSES } from '@/modules/subscriptions/domain';
import { CLINIC_STATUSES } from '@/modules/tenancy/workspace';
import { toErrorCode } from '@/shared/lib/errors';
import { normalizePhone } from '@/shared/lib/phone';
import type { ActionResult } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { platformClinicSchema, type PlatformClinicInput } from './domain';

const input = z
  .object({ clinicId: z.uuid(), status: z.enum(CLINIC_STATUSES), reason: z.string().trim().max(300).optional() })
  .refine((v) => (v.status !== 'suspended' && v.status !== 'closed') || (v.reason && v.reason.length >= 3), { path: ['reason'] });

/** Platform path: approve, suspend, reactivate or close a clinic (aal2 platform admin, checked in the database). */
export async function setClinicStatus(values: z.input<typeof input>): Promise<ActionResult> {
  const parsed = input.safeParse(values);
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { error } = await supabase.rpc('platform_set_clinic_status', {
    p_clinic_id: parsed.data.clinicId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason || null,
  });
  return error ? { ok: false, code: toErrorCode(error) } : { ok: true, data: undefined };
}

const planCode = z.string().regex(/^[a-z][a-z0-9_]{1,29}$/);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const limit = z.number().int().min(0).max(1_000_000).nullable();

async function rpc(fn: string, args: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { error } = await supabase.rpc(fn, args);
  return error ? { ok: false, code: toErrorCode(error) } : { ok: true, data: undefined };
}

/** Creates (planId null) or updates a plan and its limits (null = unlimited). */
export async function savePlan(input: {
  planId: string | null;
  code: string;
  nameFr: string;
  nameAr: string;
  monthlyPriceMad: string;
  graceDays: number;
  isPublic: boolean;
  isActive: boolean;
  limits: { max_doctors: number | null; max_staff: number | null; monthly_sms_quota: number | null };
}): Promise<ActionResult> {
  const parsed = z.object({
    planId: z.uuid().nullable(),
    code: planCode,
    nameFr: z.string().trim().min(2).max(60),
    nameAr: z.string().trim().min(2).max(60),
    monthlyPriceMad: z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/),
    graceDays: z.number().int().min(0).max(60),
    isPublic: z.boolean(),
    isActive: z.boolean(),
    limits: z.object({ max_doctors: limit, max_staff: limit, monthly_sms_quota: limit }),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  const d = parsed.data;
  return rpc('platform_save_plan', {
    p_plan_id: d.planId,
    p_code: d.code,
    p_name_fr: d.nameFr,
    p_name_ar: d.nameAr,
    p_monthly_price_mad: d.monthlyPriceMad,
    p_grace_days: d.graceDays,
    p_is_public: d.isPublic,
    p_is_active: d.isActive,
    p_limits: d.limits,
  });
}

/** Plan, status and period of a clinic's subscription; dates are the clinic's local dates. */
export async function setSubscription(input: {
  clinicId: string;
  planCode: string;
  status: string;
  periodStart: string;
  periodEnd: string;
  trialEndsOn: string;
  notes: string;
}): Promise<ActionResult> {
  const parsed = z.object({
    clinicId: z.uuid(),
    planCode,
    status: z.enum(SUBSCRIPTION_STATUSES),
    periodStart: localDate.or(z.literal('')),
    periodEnd: localDate.or(z.literal('')),
    trialEndsOn: localDate.or(z.literal('')),
    notes: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  const d = parsed.data;
  return rpc('platform_set_subscription', {
    p_clinic_id: d.clinicId,
    p_plan_code: d.planCode,
    p_status: d.status,
    p_period_start: d.periodStart || null,
    p_period_end: d.periodEnd || null,
    p_trial_ends_on: d.trialEndsOn || null,
    p_notes: d.notes || null,
  });
}

/** A payment received: the subscription is active until that local date (included). */
export async function markSubscriptionPaid(input: { clinicId: string; paidUntil: string; notes: string }): Promise<ActionResult> {
  const parsed = z.object({ clinicId: z.uuid(), paidUntil: localDate, notes: z.string().trim().max(500) }).safeParse(input);
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('platform_mark_subscription_paid', {
    p_clinic_id: parsed.data.clinicId,
    p_paid_until: parsed.data.paidUntil,
    p_notes: parsed.data.notes || null,
  });
}

/** Corrects a clinic's name, legal name, ICE, city, address, phone or e-mail (refused once closed). */
export async function updateClinicDetails(clinicId: string, input: PlatformClinicInput): Promise<ActionResult> {
  const parsed = platformClinicSchema.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(clinicId).success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error?.issues ?? []) fields[String(issue.path[0])] = issue.message;
    return { ok: false, code: 'VALIDATION_FAILED', fields };
  }
  const v = parsed.data;
  return rpc('platform_update_clinic', {
    p_clinic_id: clinicId,
    p_display_name: v.displayName,
    p_legal_name: v.legalName || null,
    p_ice: v.ice || null,
    p_city: v.city,
    p_address_line: v.addressLine || null,
    p_phone_e164: v.phone ? normalizePhone(v.phone) : null,
    p_email: v.email || null,
  });
}

/** Retires (false) or reactivates (true) a plan; its subscriptions are kept either way. */
export async function setPlanActive(planId: string, active: boolean): Promise<ActionResult> {
  const parsed = z.object({ planId: z.uuid(), active: z.boolean() }).safeParse({ planId, active });
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('platform_set_plan_active', { p_plan_id: parsed.data.planId, p_active: parsed.data.active });
}

const amountText = z.string().trim().regex(/^\d{1,7}([.,]\d{1,2})?$/);
const paymentMethod = z.enum(['bank_transfer', 'cash', 'cheque', 'card', 'other']);

/**
 * A payment received from a clinic for its subscription (migration 0041). With `paidUntil`, the paid
 * period is extended in the same database call, so the record and the access it buys cannot drift.
 */
export async function recordSubscriptionPayment(input: {
  clinicId: string;
  amount: string;
  method: string;
  paidOn: string;
  reference: string;
  note: string;
  paidUntil: string;
}): Promise<ActionResult> {
  const parsed = z.object({
    clinicId: z.uuid(),
    amount: amountText,
    method: paymentMethod,
    paidOn: localDate,
    reference: z.string().trim().max(80),
    note: z.string().trim().max(300),
    paidUntil: localDate.or(z.literal('')),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  const d = parsed.data;
  return rpc('platform_record_subscription_payment', {
    p_clinic_id: d.clinicId,
    p_amount: d.amount.replace(',', '.'),
    p_method: d.method,
    p_paid_on: d.paidOn,
    p_reference: d.reference || null,
    p_note: d.note || null,
    p_paid_until: d.paidUntil || null,
  });
}

/** A whole or partial refund of a recorded payment, with a reason (3 to 300 characters). */
export async function refundSubscriptionPayment(input: { paymentId: string; amount: string; reason: string }): Promise<ActionResult> {
  const parsed = z.object({ paymentId: z.uuid(), amount: amountText, reason: z.string().trim().min(3).max(300) }).safeParse(input);
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('platform_refund_subscription_payment', {
    p_payment_id: parsed.data.paymentId,
    p_amount: parsed.data.amount.replace(',', '.'),
    p_reason: parsed.data.reason,
  });
}

const reason = z.string().trim().min(3).max(300);
const clinicRole = z.enum(['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'accountant']);

/** Blocks or allows a staff account's sign-in everywhere (migration 0045); the reason is kept in the account's history. */
export async function setUserBlocked(userId: string, blocked: boolean, why: string): Promise<ActionResult> {
  const parsed = z.object({ userId: z.uuid(), blocked: z.boolean(), why: reason }).safeParse({ userId, blocked, why });
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('platform_set_user_blocked', { p_user_id: parsed.data.userId, p_blocked: parsed.data.blocked, p_reason: parsed.data.why });
}

/** Suspends, reactivates or removes one membership. The clinic keeps its last owner (LAST_OWNER). */
export async function setMemberStatus(memberId: string, status: 'active' | 'suspended' | 'removed', why: string): Promise<ActionResult> {
  const parsed = z.object({ memberId: z.uuid(), status: z.enum(['active', 'suspended', 'removed']), why: reason }).safeParse({ memberId, status, why });
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('platform_set_member_status', { p_member_id: parsed.data.memberId, p_status: parsed.data.status, p_reason: parsed.data.why });
}

/** Changes one active membership's role. The clinic keeps its last owner (LAST_OWNER). */
export async function setMemberRole(memberId: string, role: string, why: string): Promise<ActionResult> {
  const parsed = z.object({ memberId: z.uuid(), role: clinicRole, why: reason }).safeParse({ memberId, role, why });
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('platform_set_member_role', { p_member_id: parsed.data.memberId, p_role: parsed.data.role, p_reason: parsed.data.why });
}
