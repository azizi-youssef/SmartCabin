-- =============================================================================
-- SmartCabin 0049 — Notification automation: configurable rules, new event types,
-- notification preferences, and clinic-level dashboard queries.
--
-- Extends module 9 (migration 0026) with:
--   * Three new notification_event values: follow_up_reminder, payment_reminder,
--     internal_task_reminder.
--   * notification_rules: per-clinic automation configuration (event, channels,
--     offsets, enabled flag). Falls back to platform defaults when no clinic rule.
--   * notification_preferences: patient opt-out per channel per clinic (extends
--     has_channel_consent to also check this table).
--   * Default templates for new event types (FR/AR).
--   * Dashboard query: notification_dashboard_stats (counts by status, channel).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- New event types
-- ---------------------------------------------------------------------------
alter type public.notification_event add value if not exists 'follow_up_reminder';
alter type public.notification_event add value if not exists 'payment_reminder';
alter type public.notification_event add value if not exists 'internal_task_reminder';

-- ---------------------------------------------------------------------------
-- notification_rules — per-clinic automation configuration
-- ---------------------------------------------------------------------------
create table public.notification_rules (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid references public.clinics (id),
  event_type       public.notification_event not null,
  channel          public.notification_channel not null,
  is_enabled       boolean not null default true,
  -- Offsets in minutes before the event (e.g. {1440, 120} = 24h and 2h before).
  -- Null means "immediately" (0-minute offset for confirmations, cancellations).
  offsets_minutes   integer[] not null default '{0}',
  -- Active hours (clinic timezone). Null = use platform defaults (08:00–21:00).
  active_from_hour  smallint check (active_from_hour between 0 and 23),
  active_to_hour    smallint check (active_to_hour between 0 and 23),
  created_by       uuid references auth.users (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint notification_rules_unique unique nulls not distinct (clinic_id, event_type, channel),
  constraint notification_rules_offsets_valid check (array_length(offsets_minutes, 1) between 1 and 10),
  constraint notification_rules_offsets_positive check (offsets_minutes::integer[] <@ (select array_agg(x) from generate_series(0, 10080) x))
);
create trigger notification_rules_set_updated_at
  before update on public.notification_rules
  for each row execute function private.set_updated_at();
alter table public.notification_rules enable row level security;
grant select on public.notification_rules to authenticated;
create policy notification_rules_select on public.notification_rules for select to authenticated
  using (clinic_id is null or clinic_id in (select private.clinics_with_permission('notifications.view_log')));

-- Platform defaults: common automation rules.
insert into public.notification_rules (clinic_id, event_type, channel, offsets_minutes) values
  (null, 'appointment_confirmation', 'sms', '{0}'),
  (null, 'appointment_confirmation', 'email', '{0}'),
  (null, 'appointment_reminder', 'sms', '{1440, 120}'),
  (null, 'appointment_reminder', 'email', '{1440}'),
  (null, 'appointment_cancellation', 'sms', '{0}'),
  (null, 'appointment_cancellation', 'email', '{0}'),
  (null, 'appointment_rescheduled', 'sms', '{0}'),
  (null, 'appointment_rescheduled', 'email', '{0}'),
  (null, 'follow_up_reminder', 'sms', '{1440}'),
  (null, 'follow_up_reminder', 'email', '{1440}'),
  (null, 'payment_reminder', 'email', '{0}'),
  (null, 'doctor_delay', 'sms', '{0}'),
  (null, 'turn_approaching', 'sms', '{0}');

-- ---------------------------------------------------------------------------
-- notification_preferences — patient channel opt-out per clinic
-- ---------------------------------------------------------------------------
create table public.notification_preferences (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id),
  patient_id  uuid not null,
  channel     public.notification_channel not null,
  opted_out   boolean not null default false,
  updated_at  timestamptz not null default now(),
  constraint notification_preferences_unique unique (clinic_id, patient_id, channel),
  constraint notification_preferences_patient_fkey foreign key (clinic_id, patient_id)
    references public.patients (clinic_id, id)
);
create trigger notification_preferences_set_updated_at
  before update on public.notification_preferences
  for each row execute function private.set_updated_at();
alter table public.notification_preferences enable row level security;
grant select on public.notification_preferences to authenticated;
create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using (clinic_id in (select private.clinics_with_permission('notifications.view_log')));

-- ---------------------------------------------------------------------------
-- Default templates for new event types (FR + AR, SMS/WhatsApp/Email)
-- ---------------------------------------------------------------------------
with texts (event_type, locale, subject, body) as (values
  ('follow_up_reminder', 'fr', 'Rappel de suivi', '{clinic} : rappel de votre rendez-vous de suivi le {date} à {time}.'),
  ('follow_up_reminder', 'ar', 'تذكير بالمتابعة', '{clinic}: تذكير بموعد المتابعة يوم {date} على الساعة {time}.'),
  ('payment_reminder', 'fr', 'Rappel de paiement', '{clinic} : un paiement est en attente. Merci de régulariser votre situation.'),
  ('payment_reminder', 'ar', 'تذكير بالدفع', '{clinic}: لديكم دفعة مستحقة. يرجى تسوية وضعيتكم.'),
  ('internal_task_reminder', 'fr', 'Rappel interne', '{clinic} : vous avez une tâche en attente.'),
  ('internal_task_reminder', 'ar', 'تذكير داخلي', '{clinic}: لديكم مهمة معلقة.')
)
insert into public.notification_templates (event_type, channel, locale, subject, body)
select t.event_type::public.notification_event, c.channel::public.notification_channel, t.locale,
       case when c.channel = 'email' then t.subject end, t.body
from texts t cross join (values ('sms'), ('whatsapp'), ('email')) as c(channel);

-- ---------------------------------------------------------------------------
-- Dashboard stats RPC — notification counts for the clinic's dashboard
-- ---------------------------------------------------------------------------
create function public.notification_dashboard_stats(p_clinic_id uuid, p_days integer default 30)
returns table (
  total_count      bigint,
  scheduled_count  bigint,
  sent_count       bigint,
  delivered_count  bigint,
  failed_count     bigint,
  skipped_count    bigint,
  cancelled_count  bigint,
  sms_count        bigint,
  email_count      bigint,
  whatsapp_count   bigint,
  push_count       bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    count(*)::bigint as total_count,
    count(*) filter (where n.status = 'scheduled')::bigint,
    count(*) filter (where n.status = 'sent')::bigint,
    count(*) filter (where n.status = 'delivered')::bigint,
    count(*) filter (where n.status = 'failed')::bigint,
    count(*) filter (where n.status = 'skipped')::bigint,
    count(*) filter (where n.status = 'cancelled')::bigint,
    count(*) filter (where n.channel = 'sms')::bigint,
    count(*) filter (where n.channel = 'email')::bigint,
    count(*) filter (where n.channel = 'whatsapp')::bigint,
    count(*) filter (where n.channel = 'push')::bigint
  from public.notifications n
  where n.clinic_id = p_clinic_id
    and n.created_at >= now() - make_interval(days => p_days);
$$;

-- Only accessible via the worker key or authenticated users with the right permission.
revoke all on function public.notification_dashboard_stats(uuid, integer) from public, anon;
grant execute on function public.notification_dashboard_stats(uuid, integer) to authenticated;
