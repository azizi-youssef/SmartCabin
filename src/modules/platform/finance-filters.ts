import { z } from 'zod';

import { CONSOLE_PAGE_SIZE } from './console-filters';

/*
 * Subscription payments list (migration 0041): address-bar filters and the money helpers of the
 * finance page. Pure; the database validates again and does the sums.
 */

export const PAYMENT_METHODS = ['bank_transfer', 'cash', 'cheque', 'card', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_KINDS = ['payment', 'refund'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export interface PaymentFilters {
  q: string | null;
  kind: PaymentKind | null;
  method: PaymentMethod | null;
  from: string | null;
  to: string | null;
  page: number;
}
export const NO_PAYMENT_FILTERS: PaymentFilters = { q: null, kind: null, method: null, from: null, to: null, page: 1 };
export const FINANCE_PAGE_SIZE = CONSOLE_PAGE_SIZE;
/** Most rows one CSV export carries (20 pages of 500): a bigger ledger is exported by period. */
export const EXPORT_PAGE_SIZE = 500;
export const EXPORT_MAX_ROWS = 10_000;

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s));

function read<S extends z.ZodType>(schema: S, value: string | string[] | undefined): z.output<S> | null {
  const v = first(value);
  if (v === undefined || v === '') return null;
  const parsed = schema.safeParse(v);
  return parsed.success ? (parsed.data as z.output<S>) : null;
}

const query = z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(80));

export function parsePaymentFilters(params: Params): PaymentFilters {
  let from = read(localDate, params['du']);
  let to = read(localDate, params['au']);
  if (from && to && from > to) [from, to] = [to, from];
  return {
    q: read(query, params['q']),
    kind: read(z.enum(PAYMENT_KINDS), params['type']),
    method: read(z.enum(PAYMENT_METHODS), params['mode']),
    from,
    to,
    page: read(z.coerce.number().int().min(1).max(4000), params['page']) ?? 1,
  };
}

export const activePaymentFilterCount = (f: PaymentFilters) => [f.q, f.kind, f.method, f.from, f.to].filter(Boolean).length;

function paramsOf(f: PaymentFilters, withPage: boolean): URLSearchParams {
  const params = new URLSearchParams();
  if (f.q) params.set('q', f.q);
  if (f.kind) params.set('type', f.kind);
  if (f.method) params.set('mode', f.method);
  if (f.from) params.set('du', f.from);
  if (f.to) params.set('au', f.to);
  if (withPage && f.page > 1) params.set('page', String(f.page));
  return params;
}

export function financeHref(current: PaymentFilters, change: Partial<PaymentFilters> = {}): string {
  const next = { ...current, ...change };
  if (!('page' in change)) next.page = 1;
  const query = paramsOf(next, true).toString();
  return query ? `/platform/finance?${query}` : '/platform/finance';
}

/** The CSV export of the same filters (never a page: the export is the whole selection). */
export function exportHref(f: PaymentFilters): string {
  const query = paramsOf(f, false).toString();
  return query ? `/api/platform/payments?${query}` : '/api/platform/payments';
}

/** Change from a previous figure to a current one, as a ratio (0.25 = +25 %); null without a positive base. */
export function changeRatio(current: string | number, previous: string | number): number | null {
  const base = Number(previous);
  return base > 0 ? (Number(current) - base) / base : null;
}

/** One CSV cell: quoted, quotes doubled, and a leading = + - @ tab or CR neutralized (spreadsheet formula injection). */
export function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return /[",\r\n;]/.test(safe) || safe !== text ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function csvLine(cells: Array<string | number | null>): string {
  return cells.map(csvCell).join(',');
}
