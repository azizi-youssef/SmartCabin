import 'server-only';

import { z } from 'zod';

import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { FINANCE_PAGE_SIZE, type PaymentFilters, type PaymentKind, type PaymentMethod } from './finance-filters';

/*
 * Platform finance (migration 0041): payments received from clinics for their subscription and
 * refunds, with month and year comparisons. Platform admins with MFA only (checked in the database).
 * Organization data and amounts; never a patient's payment.
 */

function loadFailed(error: unknown): Loaded<never> {
  const code = toErrorCode(error);
  return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
}

const money = z.union([z.number(), z.string()]).transform((v) => Number(v).toFixed(2));
const int = z.number().int();

export interface FinanceSummary {
  netThisMonth: string;
  netPrevMonth: string;
  netYtd: string;
  netPrevYtd: string;
  refundsThisMonth: string;
  paymentsThisMonth: number;
  outstandingClinics: number;
  outstandingMad: string;
}

const summaryRow = z.object({
  net_this_month: money, net_prev_month: money, net_ytd: money, net_prev_ytd: money, refunds_this_month: money,
  payments_count_this_month: int, outstanding_clinics: int, outstanding_mad: money,
});

export async function loadFinanceSummary(): Promise<Loaded<FinanceSummary>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_finance_summary');
  if (error) return loadFailed(error);
  const parsed = z.array(summaryRow).length(1).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  const r = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      netThisMonth: r.net_this_month, netPrevMonth: r.net_prev_month, netYtd: r.net_ytd, netPrevYtd: r.net_prev_ytd,
      refundsThisMonth: r.refunds_this_month, paymentsThisMonth: r.payments_count_this_month,
      outstandingClinics: r.outstanding_clinics, outstandingMad: r.outstanding_mad,
    },
  };
}

export interface RevenueMonth {
  /** First day of the month, YYYY-MM-DD. */
  month: string;
  payments: string;
  refunds: string;
  net: string;
}

const monthRow = z.object({ month: z.string(), payments: money, refunds: money, net: money });

export async function loadRevenueByMonth(months = 12): Promise<Loaded<RevenueMonth[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_revenue_by_month', { p_months: months });
  if (error) return loadFailed(error);
  const parsed = z.array(monthRow).safeParse(data);
  return parsed.success ? { status: 'ok', data: parsed.data } : { status: 'error', code: 'INTERNAL' };
}

export interface SubscriptionPaymentRow {
  id: string;
  clinicId: string;
  clinicName: string;
  planCode: string;
  kind: PaymentKind;
  amountMad: string;
  method: PaymentMethod;
  reference: string | null;
  /** YYYY-MM-DD, Africa/Casablanca. */
  paidOn: string;
  refundOf: string | null;
  /** For a payment: what was refunded so far. */
  refundedMad: string | null;
  note: string | null;
  recordedBy: string | null;
  createdAt: string;
}

const paymentRow = z.object({
  payment_id: z.uuid(), clinic_id: z.uuid(), clinic_name: z.string(), plan_code: z.string(), kind: z.enum(['payment', 'refund']),
  amount_mad: money, method: z.enum(['bank_transfer', 'cash', 'cheque', 'card', 'other']), reference: z.string().nullable(), paid_on: z.string(),
  refund_of: z.uuid().nullable(), refunded_mad: money.nullable(), note: z.string().nullable(), recorded_by_name: z.string().nullable(),
  created_at: z.string(), total_count: int,
});

export async function searchSubscriptionPayments(
  f: PaymentFilters, limit = FINANCE_PAGE_SIZE, offset = (f.page - 1) * limit,
): Promise<Loaded<{ rows: SubscriptionPaymentRow[]; total: number }>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_search_subscription_payments', {
    p_query: f.q, p_kind: f.kind, p_method: f.method, p_from: f.from, p_to: f.to, p_limit: limit, p_offset: offset,
  });
  if (error) return loadFailed(error);
  const parsed = z.array(paymentRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: {
      total: parsed.data[0]?.total_count ?? 0,
      rows: parsed.data.map((r) => ({
        id: r.payment_id, clinicId: r.clinic_id, clinicName: r.clinic_name, planCode: r.plan_code, kind: r.kind, amountMad: r.amount_mad,
        method: r.method, reference: r.reference, paidOn: r.paid_on, refundOf: r.refund_of, refundedMad: r.refunded_mad, note: r.note,
        recordedBy: r.recorded_by_name, createdAt: r.created_at,
      })),
    },
  };
}
