import { z } from 'zod';

/*
 * Support center (migration 0042). Pure helpers: the vocabularies, the moves a status allows
 * (the database re-validates), and the address-bar filters of the platform ticket list.
 */

export const TICKET_CATEGORIES = ['billing', 'technical', 'account', 'feature', 'other'] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const TICKET_STATUSES = ['open', 'in_progress', 'waiting_clinic', 'resolved', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const SUBJECT_MIN = 3;
export const SUBJECT_MAX = 120;
export const BODY_MAX = 2000;

/** Statuses a ticket can be moved to from `status` (closed is final; resolved is reopened or closed). */
export function statusMoves(status: TicketStatus): TicketStatus[] {
  switch (status) {
    case 'open':
      return ['in_progress', 'waiting_clinic', 'resolved', 'closed'];
    case 'in_progress':
      return ['open', 'waiting_clinic', 'resolved', 'closed'];
    case 'waiting_clinic':
      return ['open', 'in_progress', 'resolved', 'closed'];
    case 'resolved':
      return ['open', 'closed'];
    case 'closed':
      return [];
  }
}

export const isActive = (status: TicketStatus) => status === 'open' || status === 'in_progress' || status === 'waiting_clinic';

// ---------------------------------------------------------------- platform list filters
export const SUPPORT_PAGE_SIZE = 25;
export const STATUS_FILTERS = ['active', ...TICKET_STATUSES] as const;
export const ASSIGNEE_FILTERS = ['me', 'unassigned'] as const;

export interface TicketFilters {
  q: string | null;
  status: (typeof STATUS_FILTERS)[number] | null;
  priority: TicketPriority | null;
  assignee: (typeof ASSIGNEE_FILTERS)[number] | null;
  page: number;
}
export const NO_TICKET_FILTERS: TicketFilters = { q: null, status: 'active', priority: null, assignee: null, page: 1 };

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function read<S extends z.ZodType>(schema: S, value: string | string[] | undefined): z.output<S> | null {
  const v = first(value);
  if (v === undefined || v === '') return null;
  const parsed = schema.safeParse(v);
  return parsed.success ? (parsed.data as z.output<S>) : null;
}

const query = z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(80));

/** The list opens on the active tickets; "all" (statut=tous) lifts that filter. */
export function parseTicketFilters(params: Params): TicketFilters {
  const rawStatus = first(params['statut']);
  return {
    q: read(query, params['q']),
    status: rawStatus === 'tous' ? null : (read(z.enum(STATUS_FILTERS), params['statut']) ?? 'active'),
    priority: read(z.enum(TICKET_PRIORITIES), params['priorite']),
    assignee: read(z.enum(ASSIGNEE_FILTERS), params['assigne']),
    page: read(z.coerce.number().int().min(1).max(4000), params['page']) ?? 1,
  };
}

/** Filters that narrow the default view (the default "active" status does not count). */
export const activeTicketFilterCount = (f: TicketFilters) => [f.q, f.status !== 'active' ? 'x' : null, f.priority, f.assignee].filter(Boolean).length;

export function supportHref(current: TicketFilters, change: Partial<TicketFilters> = {}): string {
  const next = { ...current, ...change };
  if (!('page' in change)) next.page = 1;
  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.status === null) params.set('statut', 'tous');
  else if (next.status !== 'active') params.set('statut', next.status);
  if (next.priority) params.set('priorite', next.priority);
  if (next.assignee) params.set('assigne', next.assignee);
  if (next.page > 1) params.set('page', String(next.page));
  const q = params.toString();
  return q ? `/platform/support?${q}` : '/platform/support';
}

// ---------------------------------------------------------------- forms
export const newTicketSchema = z.object({
  subject: z.string().trim().min(SUBJECT_MIN).max(SUBJECT_MAX),
  category: z.enum(TICKET_CATEGORIES),
  body: z.string().trim().min(1).max(BODY_MAX),
});
export type NewTicketInput = z.input<typeof newTicketSchema>;
export const messageSchema = z.string().trim().min(1).max(BODY_MAX);
