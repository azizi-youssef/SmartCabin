'use server';

import { z } from 'zod';

import { loadWorkspace } from '@/modules/tenancy/workspace';
import { toErrorCode } from '@/shared/lib/errors';
import type { ActionResult } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import { messageSchema, newTicketSchema, TICKET_PRIORITIES, TICKET_STATUSES, type NewTicketInput } from './domain';

async function rpc(fn: string, args: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { error } = await supabase.rpc(fn, args);
  return error ? { ok: false, code: toErrorCode(error) } : { ok: true, data: undefined };
}

/** A clinic's owner or admin opens a ticket. The clinic comes from their own membership; the database re-checks it. */
export async function openSupportTicket(clinicSlug: string, input: NewTicketInput): Promise<ActionResult<{ id: string }>> {
  const parsed = newTicketSchema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0])] = issue.message;
    return { ok: false, code: 'VALIDATION_FAILED', fields };
  }
  const workspace = await loadWorkspace(clinicSlug);
  if (workspace.status !== 'ok') return { ok: false, code: workspace.status === 'unavailable' ? 'UNAVAILABLE' : 'FORBIDDEN' };
  const supabase = await getSupabase();
  if (!supabase) return { ok: false, code: 'UNAVAILABLE' };
  const { data, error } = await supabase.rpc('support_open_ticket', {
    p_clinic_id: workspace.workspace.clinic.id, p_subject: parsed.data.subject, p_category: parsed.data.category, p_body: parsed.data.body,
  });
  if (error) return { ok: false, code: toErrorCode(error) };
  const id = z.uuid().safeParse(data);
  return id.success ? { ok: true, data: { id: id.data } } : { ok: false, code: 'INTERNAL' };
}

/** The clinic answers on its own ticket (a waiting or resolved ticket goes back to "open"). */
export async function replyToSupportTicket(ticketId: string, body: string): Promise<ActionResult> {
  const parsed = z.object({ ticketId: z.uuid(), body: messageSchema }).safeParse({ ticketId, body });
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('support_reply', { p_ticket_id: parsed.data.ticketId, p_body: parsed.data.body });
}

/** Platform admin (MFA): a public answer, or an internal note the clinic never sees. */
export async function platformSupportReply(ticketId: string, body: string, internal: boolean): Promise<ActionResult> {
  const parsed = z.object({ ticketId: z.uuid(), body: messageSchema, internal: z.boolean() }).safeParse({ ticketId, body, internal });
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  return rpc('platform_support_reply', { p_ticket_id: parsed.data.ticketId, p_body: parsed.data.body, p_internal: parsed.data.internal });
}

/** Platform admin (MFA): status, priority and assignee in one call, checked against the version that was read. */
export async function updateSupportTicket(input: {
  ticketId: string;
  version: number;
  status: string | null;
  priority: string | null;
  /** A platform admin's id, 'none' to remove the assignee, null to leave it. */
  assignee: string | null;
}): Promise<ActionResult> {
  const parsed = z.object({
    ticketId: z.uuid(),
    version: z.number().int().min(1),
    status: z.enum(TICKET_STATUSES).nullable(),
    priority: z.enum(TICKET_PRIORITIES).nullable(),
    assignee: z.union([z.uuid(), z.literal('none')]).nullable(),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
  const d = parsed.data;
  return rpc('platform_update_support_ticket', {
    p_ticket_id: d.ticketId,
    p_version: d.version,
    p_status: d.status,
    p_priority: d.priority,
    p_assignee: d.assignee && d.assignee !== 'none' ? d.assignee : null,
    p_unassign: d.assignee === 'none',
  });
}
