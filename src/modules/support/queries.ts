import 'server-only';

import { z } from 'zod';

import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import {
  SUPPORT_PAGE_SIZE, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES, type TicketCategory, type TicketFilters, type TicketPriority, type TicketStatus,
} from './domain';

/*
 * Support center reads (migration 0042). Every read goes through a function: the tables are
 * closed to API roles. The clinic side never receives a priority, an assignee, an internal note
 * or the name of the platform person who answered.
 */

function failed(error: unknown): Loaded<never> {
  const code = toErrorCode(error);
  return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
}

const int = z.number().int();
const category = z.enum(TICKET_CATEGORIES);
const priority = z.enum(TICKET_PRIORITIES);
const status = z.enum(TICKET_STATUSES);

// ---------------------------------------------------------------- clinic side
export interface ClinicTicketRow {
  id: string;
  number: number;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  messages: number;
}

const clinicRow = z.object({
  ticket_id: z.uuid(), number: z.coerce.number(), subject: z.string(), category, status, created_at: z.string(), updated_at: z.string(), messages: int,
});

export async function loadClinicTickets(clinicId: string): Promise<Loaded<ClinicTicketRow[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('support_list_tickets', { p_clinic_id: clinicId });
  if (error) return failed(error);
  const parsed = z.array(clinicRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: parsed.data.map((r) => ({ id: r.ticket_id, number: r.number, subject: r.subject, category: r.category, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, messages: r.messages })),
  };
}

export interface ThreadMessage {
  id: string;
  side: 'clinic' | 'platform';
  authorName: string | null;
  body: string;
  at: string;
}
export interface ClinicThread {
  ticket: { id: string; number: number; subject: string; category: TicketCategory; status: TicketStatus; createdAt: string; resolvedAt: string | null };
  messages: ThreadMessage[];
}

const threadRow = z.object({
  ticket_id: z.uuid(), number: z.coerce.number(), subject: z.string(), category, status, created_at: z.string(), resolved_at: z.string().nullable(),
  message_id: z.uuid(), side: z.enum(['clinic', 'platform']), author_name: z.string().nullable(), body: z.string(), message_at: z.string(),
});

export async function loadClinicThread(ticketId: string): Promise<Loaded<ClinicThread>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('support_get_thread', { p_ticket_id: ticketId });
  if (error) return failed(error);
  const parsed = z.array(threadRow).min(1).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'NOT_FOUND' };
  const first = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      ticket: { id: first.ticket_id, number: first.number, subject: first.subject, category: first.category, status: first.status, createdAt: first.created_at, resolvedAt: first.resolved_at },
      messages: parsed.data.map((r) => ({ id: r.message_id, side: r.side, authorName: r.author_name, body: r.body, at: r.message_at })),
    },
  };
}

// ---------------------------------------------------------------- platform side
export interface SupportSummary {
  active: number;
  unassigned: number;
  urgent: number;
  mine: number;
  waitingClinic: number;
  resolved30d: number;
  avgResolutionHours: number | null;
}

const summaryRow = z.object({
  active: int, unassigned: int, urgent: int, mine: int, waiting_clinic: int, resolved_30d: int,
  avg_resolution_hours: z.union([z.number(), z.string()]).nullable(),
});

export async function loadSupportSummary(): Promise<Loaded<SupportSummary>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_support_summary');
  if (error) return failed(error);
  const parsed = z.array(summaryRow).length(1).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  const r = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      active: r.active, unassigned: r.unassigned, urgent: r.urgent, mine: r.mine, waitingClinic: r.waiting_clinic, resolved30d: r.resolved_30d,
      avgResolutionHours: r.avg_resolution_hours === null ? null : Number(r.avg_resolution_hours),
    },
  };
}

export interface PlatformTicketRow {
  id: string;
  number: number;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  clinicId: string;
  clinicName: string;
  requesterName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  createdAt: string;
  updatedAt: string;
  messages: number;
}

const platformRow = z.object({
  ticket_id: z.uuid(), number: z.coerce.number(), subject: z.string(), category, priority, status, clinic_id: z.uuid(), clinic_name: z.string(),
  requester_name: z.string().nullable(), assignee_id: z.uuid().nullable(), assignee_name: z.string().nullable(), created_at: z.string(),
  updated_at: z.string(), messages: int, total_count: int,
});

export async function searchSupportTickets(f: TicketFilters, limit = SUPPORT_PAGE_SIZE): Promise<Loaded<{ rows: PlatformTicketRow[]; total: number }>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_search_support_tickets', {
    p_query: f.q, p_status: f.status, p_priority: f.priority, p_assignee: f.assignee, p_limit: limit, p_offset: (f.page - 1) * limit,
  });
  if (error) return failed(error);
  const parsed = z.array(platformRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: {
      total: parsed.data[0]?.total_count ?? 0,
      rows: parsed.data.map((r) => ({
        id: r.ticket_id, number: r.number, subject: r.subject, category: r.category, priority: r.priority, status: r.status, clinicId: r.clinic_id,
        clinicName: r.clinic_name, requesterName: r.requester_name, assigneeId: r.assignee_id, assigneeName: r.assignee_name, createdAt: r.created_at,
        updatedAt: r.updated_at, messages: r.messages,
      })),
    },
  };
}

export interface PlatformTicketDetail extends Omit<PlatformTicketRow, 'messages'> {
  requesterEmail: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  version: number;
}
export interface PlatformMessage {
  id: string;
  side: 'clinic' | 'platform';
  internal: boolean;
  authorName: string | null;
  body: string;
  at: string;
}
export interface TicketEvent {
  id: number;
  side: 'clinic' | 'platform';
  kind: 'created' | 'status' | 'priority' | 'assignee';
  from: string | null;
  to: string | null;
  actorName: string | null;
  at: string;
}

const detailRow = z.object({
  ticket_id: z.uuid(), number: z.coerce.number(), subject: z.string(), category, priority, status, clinic_id: z.uuid(), clinic_name: z.string(),
  requester_name: z.string().nullable(), requester_email: z.string().nullable(), assignee_id: z.uuid().nullable(), assignee_name: z.string().nullable(),
  created_at: z.string(), updated_at: z.string(), resolved_at: z.string().nullable(), closed_at: z.string().nullable(), version: int,
});
const messageRow = z.object({
  message_id: z.uuid(), side: z.enum(['clinic', 'platform']), is_internal: z.boolean(), author_name: z.string().nullable(), body: z.string(), created_at: z.string(),
});
const eventRow = z.object({
  event_id: z.coerce.number(), side: z.enum(['clinic', 'platform']), kind: z.enum(['created', 'status', 'priority', 'assignee']),
  from_value: z.string().nullable(), to_value: z.string().nullable(), actor_name: z.string().nullable(), created_at: z.string(),
});

export async function loadPlatformTicket(ticketId: string): Promise<Loaded<{ ticket: PlatformTicketDetail; messages: PlatformMessage[]; events: TicketEvent[] }>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const [detail, thread, events] = await Promise.all([
    supabase.rpc('platform_get_support_ticket', { p_ticket_id: ticketId }),
    supabase.rpc('platform_support_thread', { p_ticket_id: ticketId }),
    supabase.rpc('platform_support_events', { p_ticket_id: ticketId }),
  ]);
  const error = detail.error ?? thread.error ?? events.error;
  if (error) return failed(error);
  const d = z.array(detailRow).length(1).safeParse(detail.data);
  const m = z.array(messageRow).safeParse(thread.data);
  const e = z.array(eventRow).safeParse(events.data);
  if (!d.success || !m.success || !e.success) return { status: 'error', code: 'INTERNAL' };
  const r = d.data[0]!;
  return {
    status: 'ok',
    data: {
      ticket: {
        id: r.ticket_id, number: r.number, subject: r.subject, category: r.category, priority: r.priority, status: r.status, clinicId: r.clinic_id,
        clinicName: r.clinic_name, requesterName: r.requester_name, requesterEmail: r.requester_email, assigneeId: r.assignee_id, assigneeName: r.assignee_name,
        createdAt: r.created_at, updatedAt: r.updated_at, resolvedAt: r.resolved_at, closedAt: r.closed_at, version: r.version,
      },
      messages: m.data.map((x) => ({ id: x.message_id, side: x.side, internal: x.is_internal, authorName: x.author_name, body: x.body, at: x.created_at })),
      events: e.data.map((x) => ({ id: x.event_id, side: x.side, kind: x.kind, from: x.from_value, to: x.to_value, actorName: x.actor_name, at: x.created_at })),
    },
  };
}

export interface PlatformAdminOption {
  id: string;
  name: string;
}
export async function loadPlatformAdmins(): Promise<Loaded<PlatformAdminOption[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('platform_list_admins');
  if (error) return failed(error);
  const parsed = z.array(z.object({ user_id: z.uuid(), name: z.string() })).safeParse(data);
  return parsed.success ? { status: 'ok', data: parsed.data.map((r) => ({ id: r.user_id, name: r.name })) } : { status: 'error', code: 'INTERNAL' };
}
