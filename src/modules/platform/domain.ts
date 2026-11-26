import { z } from 'zod';

import { SUBSCRIPTION_STATUSES, type SubscriptionStatus } from '@/modules/subscriptions/domain';
import { clinicProfileSchema } from '@/modules/tenancy/schemas';

/*
 * Platform administration list (/platform): address-bar filters, links and pages. Pure helpers;
 * the database filters, orders and counts (platform_search_clinics, migrations 0037–0038).
 */

/** Same values as the clinic_status enum (tenancy/workspace.ts is server-only, so not imported here). */
export const CLINIC_STATUS_VALUES = ['pending_approval', 'active', 'suspended', 'closed'] as const;
export type ClinicStatusValue = (typeof CLINIC_STATUS_VALUES)[number];

export const PLATFORM_PAGE_SIZE = 25;
/** Plan every new clinic starts its trial on (private.start_clinic_subscription, migration 0029). */
export const TRIAL_PLAN_CODE = 'pilot';
/** Follow-up lists: what needs the platform's attention. */
export const ATTENTIONS = ['pending', 'trial_ending', 'past_due', 'expired', 'requests'] as const;
export type Attention = (typeof ATTENTIONS)[number];
/** List orders; "priority" (waiting clinics first, oldest first, then newest) is the default. */
export const CLINIC_SORTS = ['priority', 'newest', 'oldest', 'name', 'activity'] as const;
export type ClinicSort = (typeof CLINIC_SORTS)[number];

export interface PlatformFilters {
  q: string | null;
  status: ClinicStatusValue | null;
  attention: Attention | null;
  plan: string | null;
  subscription: SubscriptionStatus | null;
  /** Creation dates (YYYY-MM-DD, Africa/Casablanca), both included. */
  from: string | null;
  to: string | null;
  sort: ClinicSort;
  page: number;
}

export const NO_FILTERS: PlatformFilters = {
  q: null, status: null, attention: null, plan: null, subscription: null, from: null, to: null, sort: 'priority', page: 1,
};

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s));
const parsers = {
  q: z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(80)),
  statut: z.enum(CLINIC_STATUS_VALUES),
  suivi: z.enum(ATTENTIONS),
  formule: z.string().regex(/^[a-z][a-z0-9_]{1,29}$/),
  abonnement: z.enum(SUBSCRIPTION_STATUSES),
  du: localDate,
  au: localDate,
  tri: z.enum(CLINIC_SORTS),
  page: z.coerce.number().int().min(1).max(4000),
};

/** Filters from the address bar; an invalid value is ignored, never an error. Dates in the wrong order are swapped. */
export function parsePlatformFilters(params: Params): PlatformFilters {
  const read = <K extends keyof typeof parsers>(key: K): z.output<(typeof parsers)[K]> | null => {
    const value = first(params[key]);
    if (value === undefined || value === '') return null;
    const parsed = parsers[key].safeParse(value);
    return parsed.success ? (parsed.data as z.output<(typeof parsers)[K]>) : null;
  };
  let from = read('du');
  let to = read('au');
  if (from && to && from > to) [from, to] = [to, from];
  return {
    q: read('q'), status: read('statut'), attention: read('suivi'), plan: read('formule'), subscription: read('abonnement'),
    from, to, sort: read('tri') ?? 'priority', page: read('page') ?? 1,
  };
}

/** Filters that narrow the list (the sort order and the page do not). */
export function activeFilterCount(f: PlatformFilters): number {
  return [f.q, f.status, f.attention, f.plan, f.subscription, f.from, f.to].filter(Boolean).length;
}

export function hasPlatformFilters(f: PlatformFilters): boolean {
  return activeFilterCount(f) > 0;
}

/** Link to the list with some filters changed; any change but the page goes back to page 1. */
export function platformHref(current: PlatformFilters, change: Partial<PlatformFilters> = {}): string {
  const next: PlatformFilters = { ...current, ...change };
  if (!('page' in change)) next.page = 1;
  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.status) params.set('statut', next.status);
  if (next.attention) params.set('suivi', next.attention);
  if (next.plan) params.set('formule', next.plan);
  if (next.subscription) params.set('abonnement', next.subscription);
  if (next.from) params.set('du', next.from);
  if (next.to) params.set('au', next.to);
  if (next.sort !== 'priority') params.set('tri', next.sort);
  if (next.page > 1) params.set('page', String(next.page));
  const query = params.toString();
  return query ? `/platform?${query}` : '/platform';
}

/**
 * Sort cycle of a sortable column header: the column's first order, then its reverse when
 * there is one, then back to the default order.
 */
export function nextSort(current: ClinicSort, column: 'name' | 'created' | 'activity'): ClinicSort {
  switch (column) {
    case 'name':
      return current === 'name' ? 'priority' : 'name';
    case 'activity':
      return current === 'activity' ? 'priority' : 'activity';
    case 'created':
      return current === 'newest' ? 'oldest' : current === 'oldest' ? 'priority' : 'newest';
  }
}

export function platformPageCount(total: number, size = PLATFORM_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

/** "1–25" of a page, for "1–25 sur 60". */
export function pageRange(page: number, total: number, size = PLATFORM_PAGE_SIZE): { from: number; to: number } {
  if (total === 0) return { from: 0, to: 0 };
  return { from: (page - 1) * size + 1, to: Math.min(total, page * size) };
}

/** Status changes offered for a clinic (mirrors platform_set_clinic_status; the database re-validates). */
export type StatusMove = 'approve' | 'reject' | 'suspend' | 'reactivate' | 'close';
export function statusMoves(status: ClinicStatusValue): StatusMove[] {
  switch (status) {
    case 'pending_approval':
      return ['approve', 'reject'];
    case 'active':
      return ['suspend', 'close'];
    case 'suspended':
      return ['reactivate', 'close'];
    case 'closed':
      return [];
  }
}

/** The status a move leads to, and whether it needs a reason (at least 3 characters). */
export const MOVE_TARGET: Record<StatusMove, { status: ClinicStatusValue; reason: boolean; destructive: boolean }> = {
  approve: { status: 'active', reason: false, destructive: false },
  reactivate: { status: 'active', reason: false, destructive: false },
  suspend: { status: 'suspended', reason: true, destructive: true },
  reject: { status: 'closed', reason: true, destructive: true },
  close: { status: 'closed', reason: true, destructive: true },
};

/** Whole days from now until an instant (rounded up, never below 0), for "ends in 3 days". */
export function daysLeft(instant: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(instant).getTime() - now.getTime()) / 86_400_000));
}

/** Whole days elapsed since an instant (rounded down, never below 0), for "waiting for 3 days". */
export function daysSince(instant: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(instant).getTime()) / 86_400_000));
}

/** "4 / 10", or the count alone when the plan sets no limit (null). */
export function usageOf(used: number, limit: number | null): { used: number; limit: number | null; over: boolean } {
  return { used, limit, over: limit !== null && used > limit };
}


/** Organization details a platform admin may correct: the clinic settings' rules, without the language. */
export const platformClinicSchema = clinicProfileSchema.omit({ defaultLocale: true });
export type PlatformClinicInput = z.input<typeof platformClinicSchema>;
