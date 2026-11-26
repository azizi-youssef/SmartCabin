import 'server-only';

import { z } from 'zod';

import { toErrorCode } from '@/shared/lib/errors';
import type { Loaded } from '@/shared/lib/result';
import { getSupabase } from '@/shared/lib/supabase/server';

import {
  NOTIFICATION_CHANNELS, NOTIFICATION_EVENTS, NOTIFICATION_STATUSES, SKIP_REASONS,
  type MessageLogEntry, type NotificationStatus,
} from './queries';

/*
 * Notification dashboard data (module 9 extension): clinic-level overview,
 * notification log with filters, scheduled reminders, and automation rules.
 */

// ---------------------------------------------------------------------------
// Dashboard stats
// ---------------------------------------------------------------------------

export interface NotificationDashboardStats {
  totalCount: number;
  scheduledCount: number;
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  skippedCount: number;
  cancelledCount: number;
  smsCount: number;
  emailCount: number;
  whatsappCount: number;
  pushCount: number;
}

const statsRow = z.object({
  total_count: z.coerce.number(),
  scheduled_count: z.coerce.number(),
  sent_count: z.coerce.number(),
  delivered_count: z.coerce.number(),
  failed_count: z.coerce.number(),
  skipped_count: z.coerce.number(),
  cancelled_count: z.coerce.number(),
  sms_count: z.coerce.number(),
  email_count: z.coerce.number(),
  whatsapp_count: z.coerce.number(),
  push_count: z.coerce.number(),
});

export async function loadNotificationStats(clinicId: string, days = 30): Promise<Loaded<NotificationDashboardStats>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase.rpc('notification_dashboard_stats', { p_clinic_id: clinicId, p_days: days });
  if (error) {
    const code = toErrorCode(error);
    return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
  }
  const parsed = z.array(statsRow).safeParse(data);
  if (!parsed.success || parsed.data.length === 0) return { status: 'error', code: 'INTERNAL' };
  const r = parsed.data[0]!;
  return {
    status: 'ok',
    data: {
      totalCount: r.total_count,
      scheduledCount: r.scheduled_count,
      sentCount: r.sent_count,
      deliveredCount: r.delivered_count,
      failedCount: r.failed_count,
      skippedCount: r.skipped_count,
      cancelledCount: r.cancelled_count,
      smsCount: r.sms_count,
      emailCount: r.email_count,
      whatsappCount: r.whatsapp_count,
      pushCount: r.push_count,
    },
  };
}

// ---------------------------------------------------------------------------
// Notification log (clinic-wide, with filters)
// ---------------------------------------------------------------------------

export interface NotificationLogFilters {
  status?: NotificationStatus | null;
  channel?: (typeof NOTIFICATION_CHANNELS)[number] | null;
  eventType?: (typeof NOTIFICATION_EVENTS)[number] | null;
  limit?: number;
}

const logRow = z.object({
  id: z.uuid(),
  event_type: z.enum(NOTIFICATION_EVENTS),
  channel: z.enum(NOTIFICATION_CHANNELS),
  status: z.enum(NOTIFICATION_STATUSES),
  scheduled_for: z.string(),
  sent_at: z.string().nullable(),
  failed_at: z.string().nullable(),
  skip_reason: z.enum(SKIP_REASONS).nullable(),
  recipient_masked: z.string().nullable(),
  attempt_count: z.number().int(),
});

export async function loadNotificationLog(clinicId: string, filters: NotificationLogFilters = {}): Promise<Loaded<MessageLogEntry[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  let query = supabase
    .from('notifications')
    .select('id, event_type, channel, status, scheduled_for, sent_at, failed_at, skip_reason, recipient_masked, attempt_count')
    .eq('clinic_id', clinicId)
    .order('scheduled_for', { ascending: false })
    .limit(filters.limit ?? 50);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.channel) query = query.eq('channel', filters.channel);
  if (filters.eventType) query = query.eq('event_type', filters.eventType);
  const { data, error } = await query;
  if (error) {
    const code = toErrorCode(error);
    return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
  }
  const parsed = z.array(logRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: parsed.data.map((r) => ({
      id: r.id,
      eventType: r.event_type,
      channel: r.channel,
      status: r.status,
      scheduledFor: r.scheduled_for,
      sentAt: r.sent_at,
      failedAt: r.failed_at,
      skipReason: r.skip_reason,
      recipientMasked: r.recipient_masked,
      attemptCount: r.attempt_count,
    })),
  };
}

// ---------------------------------------------------------------------------
// Automation rules
// ---------------------------------------------------------------------------

export interface NotificationRule {
  id: string;
  clinicId: string | null;
  eventType: (typeof NOTIFICATION_EVENTS)[number];
  channel: (typeof NOTIFICATION_CHANNELS)[number];
  isEnabled: boolean;
  offsetsMinutes: number[];
  activeFromHour: number | null;
  activeToHour: number | null;
}

const ruleRow = z.object({
  id: z.uuid(),
  clinic_id: z.uuid().nullable(),
  event_type: z.enum(NOTIFICATION_EVENTS),
  channel: z.enum(NOTIFICATION_CHANNELS),
  is_enabled: z.boolean(),
  offsets_minutes: z.array(z.number().int()),
  active_from_hour: z.number().int().nullable(),
  active_to_hour: z.number().int().nullable(),
});

export async function loadNotificationRules(clinicId: string): Promise<Loaded<NotificationRule[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase
    .from('notification_rules')
    .select('id, clinic_id, event_type, channel, is_enabled, offsets_minutes, active_from_hour, active_to_hour')
    .or(`clinic_id.is.null,clinic_id.eq.${clinicId}`)
    .order('event_type')
    .order('channel');
  if (error) {
    const code = toErrorCode(error);
    return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
  }
  const parsed = z.array(ruleRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: parsed.data.map((r) => ({
      id: r.id,
      clinicId: r.clinic_id,
      eventType: r.event_type,
      channel: r.channel,
      isEnabled: r.is_enabled,
      offsetsMinutes: r.offsets_minutes,
      activeFromHour: r.active_from_hour,
      activeToHour: r.active_to_hour,
    })),
  };
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export interface NotificationTemplate {
  id: string;
  clinicId: string | null;
  eventType: (typeof NOTIFICATION_EVENTS)[number];
  channel: (typeof NOTIFICATION_CHANNELS)[number];
  locale: string;
  version: number;
  subject: string | null;
  body: string;
  isActive: boolean;
}

const templateRow = z.object({
  id: z.uuid(),
  clinic_id: z.uuid().nullable(),
  event_type: z.enum(NOTIFICATION_EVENTS),
  channel: z.enum(NOTIFICATION_CHANNELS),
  locale: z.string(),
  version: z.number().int(),
  subject: z.string().nullable(),
  body: z.string(),
  is_active: z.boolean(),
});

export async function loadNotificationTemplates(clinicId: string): Promise<Loaded<NotificationTemplate[]>> {
  const supabase = await getSupabase();
  if (!supabase) return { status: 'unavailable' };
  const { data, error } = await supabase
    .from('notification_templates')
    .select('id, clinic_id, event_type, channel, locale, version, subject, body, is_active')
    .or(`clinic_id.is.null,clinic_id.eq.${clinicId}`)
    .order('event_type')
    .order('channel')
    .order('locale');
  if (error) {
    const code = toErrorCode(error);
    return code === 'UNAVAILABLE' ? { status: 'unavailable' } : { status: 'error', code };
  }
  const parsed = z.array(templateRow).safeParse(data);
  if (!parsed.success) return { status: 'error', code: 'INTERNAL' };
  return {
    status: 'ok',
    data: parsed.data.map((r) => ({
      id: r.id,
      clinicId: r.clinic_id,
      eventType: r.event_type,
      channel: r.channel,
      locale: r.locale,
      version: r.version,
      subject: r.subject,
      body: r.body,
      isActive: r.is_active,
    })),
  };
}
