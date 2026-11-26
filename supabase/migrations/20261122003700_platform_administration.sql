-- =============================================================================
-- SmartCabin 0037 — Platform administration P1 (analysis 2026-11-22).
--
-- 1. Rejecting or closing a clinic needs a reason, kept in clinics.closure_reason (like the
--    suspension reason): platform_set_clinic_status is replaced, same signature and rules.
-- 2. Clinic owners are told by e-mail when the platform approves, rejects, suspends, reactivates
--    or closes their clinic, and 7 days before their trial ends. Messages go through the
--    notification pipeline (module 9): planned from the outbox (clinic.* events) or by the
--    trial check, one per active owner, idempotent. The worker (jobs_claim_notifications,
--    replaced; body of 0029 with one new branch) sends account messages to staff without the
--    patient consent rules, to the account's current e-mail, and skips them as stale when the
--    status changed in between. Templates use {clinic} and {date} only.
-- 3. Platform reads for the administration screens, aggregates and organization data only (no
--    patient-level data, RBAC §4): platform_summary() (counts, MRR), platform_search_clinics()
--    (search, filters, follow-up lists, pages) and platform_get_clinic() (one clinic: contacts,
--    owners, subscription and its history, plan limits and usage, open request, activity counts).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Reason for rejecting or closing a clinic
-- ---------------------------------------------------------------------------
alter table public.clinics add column closure_reason text;
alter table public.clinics add constraint clinics_closure_reason_length
  check (closure_reason is null or char_length(closure_reason) <= 300);
alter table public.clinics add constraint clinics_closure_reason_coherent
  check (status = 'closed' or closure_reason is null);
comment on column public.clinics.closure_reason is 'Why the platform rejected (pending → closed) or closed the clinic.';

create or replace function public.platform_set_clinic_status(p_clinic_id uuid, p_status public.clinic_status, p_reason text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old public.clinic_status;
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);

  select c.status into v_old from public.clinics c where c.id = p_clinic_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if not ((v_old, p_status) in (
      ('pending_approval'::public.clinic_status, 'active'::public.clinic_status),
      ('pending_approval', 'closed'), ('active', 'suspended'), ('suspended', 'active'),
      ('active', 'closed'), ('suspended', 'closed'))) then
    raise exception using errcode = 'P0001', message = 'CLINIC_INVALID_TRANSITION',
      detail = format('%s -> %s is not allowed', v_old, p_status);
  end if;
  if p_status = 'suspended' and coalesce(btrim(p_reason), '') = '' then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'a suspension needs a reason';
  end if;
  if p_status = 'closed' and char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'a rejection or closure needs a reason';
  end if;
  if p_reason is not null and char_length(btrim(p_reason)) > 300 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'reason too long';
  end if;

  if p_status in ('suspended', 'closed') then
    update public.clinic_settings set online_booking_enabled = false where clinic_id = p_clinic_id and online_booking_enabled;
  end if;
  update public.clinics c
     set status           = p_status,
         approved_at      = case when p_status = 'active' and c.approved_at is null then now() else c.approved_at end,
         approved_by      = case when p_status = 'active' and c.approved_by is null then auth.uid() else c.approved_by end,
         suspended_reason = case when p_status = 'suspended' then btrim(p_reason) end,
         closure_reason   = case when p_status = 'closed' then btrim(p_reason) end,
         closed_at        = case when p_status = 'closed' then now() end
   where c.id = p_clinic_id;

  perform private.emit_event(p_clinic_id, 'clinic', p_clinic_id,
    case
      when v_old = 'pending_approval' and p_status = 'active' then 'clinic.approved'
      when v_old = 'pending_approval' and p_status = 'closed' then 'clinic.rejected'
      when p_status = 'suspended' then 'clinic.suspended'
      when p_status = 'active' then 'clinic.reactivated'
      else 'clinic.closed'
    end);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2a. Default e-mail templates for owners (platform defaults: clinic_id null)
-- ---------------------------------------------------------------------------
insert into public.notification_templates (clinic_id, event_type, channel, locale, subject, body) values
  (null, 'clinic_approved', 'email', 'fr', 'SmartCabin : {clinic} est approuvé',
   'Bonne nouvelle : votre cabinet {clinic} a été approuvé. Vous pouvez maintenant ouvrir la réservation en ligne et inviter votre équipe depuis SmartCabin.'),
  (null, 'clinic_approved', 'email', 'ar', 'SmartCabin: تمت الموافقة على {clinic}',
   'خبر سار: تمت الموافقة على عيادتكم {clinic}. يمكنكم الآن فتح الحجز عبر الإنترنت ودعوة فريقكم من SmartCabin.'),
  (null, 'clinic_rejected', 'email', 'fr', 'SmartCabin : demande pour {clinic}',
   'Votre demande d''ouverture pour le cabinet {clinic} n''a pas été retenue. Connectez-vous à SmartCabin pour en voir le motif, ou répondez à ce message pour nous contacter.'),
  (null, 'clinic_rejected', 'email', 'ar', 'SmartCabin: طلب {clinic}',
   'لم يتم قبول طلب فتح عيادة {clinic}. سجّلوا الدخول إلى SmartCabin لمعرفة السبب، أو ردّوا على هذه الرسالة للتواصل معنا.'),
  (null, 'clinic_suspended', 'email', 'fr', 'SmartCabin : {clinic} est suspendu',
   'Votre cabinet {clinic} est suspendu : la réservation en ligne est fermée et les modifications sont bloquées. Vos données restent consultables. Connectez-vous à SmartCabin pour en voir le motif.'),
  (null, 'clinic_suspended', 'email', 'ar', 'SmartCabin: تم تعليق {clinic}',
   'تم تعليق عيادتكم {clinic}: الحجز عبر الإنترنت مغلق والتعديلات موقوفة. تبقى بياناتكم متاحة للاطلاع. سجّلوا الدخول إلى SmartCabin لمعرفة السبب.'),
  (null, 'clinic_reactivated', 'email', 'fr', 'SmartCabin : {clinic} est réactivé',
   'Votre cabinet {clinic} est de nouveau actif. Pensez à rouvrir la réservation en ligne dans les paramètres si vous la proposez.'),
  (null, 'clinic_reactivated', 'email', 'ar', 'SmartCabin: تمت إعادة تفعيل {clinic}',
   'عيادتكم {clinic} نشطة من جديد. لا تنسوا إعادة فتح الحجز عبر الإنترنت من الإعدادات إذا كنتم تقدّمونه.'),
  (null, 'clinic_closed', 'email', 'fr', 'SmartCabin : {clinic} est fermé',
   'Votre cabinet {clinic} a été fermé sur SmartCabin. Connectez-vous pour en voir le motif ou répondez à ce message pour toute question sur vos données.'),
  (null, 'clinic_closed', 'email', 'ar', 'SmartCabin: تم إغلاق {clinic}',
   'تم إغلاق عيادتكم {clinic} على SmartCabin. سجّلوا الدخول لمعرفة السبب أو ردّوا على هذه الرسالة لأي سؤال بخصوص بياناتكم.'),
  (null, 'trial_ending', 'email', 'fr', 'SmartCabin : la période d''essai de {clinic} se termine',
   'La période d''essai de votre cabinet {clinic} se termine le {date}. Choisissez une formule depuis la page Abonnement de SmartCabin pour continuer sans interruption.'),
  (null, 'trial_ending', 'email', 'ar', 'SmartCabin: الفترة التجريبية لـ {clinic} تنتهي قريباً',
   'تنتهي الفترة التجريبية لعيادتكم {clinic} يوم {date}. اختاروا صيغة اشتراك من صفحة الاشتراك في SmartCabin للاستمرار دون انقطاع.');

-- ---------------------------------------------------------------------------
-- 2b. Planning: owner messages from clinic.* events, and trial endings
-- ---------------------------------------------------------------------------

-- One e-mail per active owner of the clinic, in the owner's language. Idempotent per event and owner.
create function private.plan_owner_message(
  p_clinic_id uuid, p_event public.notification_event, p_key text, p_context timestamptz default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.notifications (clinic_id, user_id, event_type, channel, locale, scheduled_for, context_starts_at, idempotency_key)
  select p_clinic_id, m.user_id, p_event, 'email', coalesce(up.locale, c.default_locale, 'fr'), now(), p_context,
         format('%s:%s:%s', p_event, p_key, m.user_id)
  from public.clinic_members m
  join public.clinics c on c.id = m.clinic_id
  left join public.user_profiles up on up.id = m.user_id
  where m.clinic_id = p_clinic_id and m.role = 'clinic_owner' and m.status = 'active'
  on conflict (idempotency_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.plan_owner_message(uuid, public.notification_event, text, timestamptz) from public, anon, authenticated;

create function private.plan_clinic_event(p_event public.domain_events)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind public.notification_event;
begin
  if p_event.aggregate_type <> 'clinic' then
    return;
  end if;
  v_kind := case p_event.event_type
    when 'clinic.approved'    then 'clinic_approved'
    when 'clinic.rejected'    then 'clinic_rejected'
    when 'clinic.suspended'   then 'clinic_suspended'
    when 'clinic.reactivated' then 'clinic_reactivated'
    when 'clinic.closed'      then 'clinic_closed'
  end::public.notification_event;
  if v_kind is not null then
    perform private.plan_owner_message(p_event.clinic_id, v_kind, p_event.id::text);
  end if;
end;
$$;
revoke all on function private.plan_clinic_event(public.domain_events) from public, anon, authenticated;

-- Trials ending within 7 days, once per subscription, trial end and owner. The context holds
-- the last moment of the trial, so {date} is its last day and the worker can tell if it changed.
create function private.plan_trial_endings()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sub   record;
  v_count integer := 0;
begin
  for v_sub in
    select s.id, s.clinic_id, s.trial_ends_at
    from public.subscriptions s
    join public.clinics c on c.id = s.clinic_id
    where s.status = 'trialing' and s.trial_ends_at > now() and s.trial_ends_at <= now() + interval '7 days'
      and c.status in ('active', 'pending_approval')
  loop
    v_count := v_count + private.plan_owner_message(
      v_sub.clinic_id, 'trial_ending',
      format('%s:%s', v_sub.id, extract(epoch from v_sub.trial_ends_at)::bigint),
      v_sub.trial_ends_at - interval '1 second');
  end loop;
  return v_count;
end;
$$;
revoke all on function private.plan_trial_endings() from public, anon, authenticated;

-- The planner (0026), now also for clinic events and trial endings.
create or replace function private.plan_notifications(p_limit integer default 500)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_event public.domain_events;
  v_count integer := 0;
begin
  for v_event in
    select * from public.domain_events e
    where e.processed_at is null and e.attempts < 5
    order by e.id
    limit p_limit
    for update skip locked
  loop
    begin
      perform private.plan_for_event(v_event);
      perform private.plan_clinic_event(v_event);
      update public.domain_events set processed_at = now() where id = v_event.id;
      v_count := v_count + 1;
    exception when others then
      update public.domain_events set attempts = attempts + 1, last_error = left(sqlerrm, 200) where id = v_event.id;
    end;
  end loop;
  perform private.plan_turn_messages();
  perform private.plan_trial_endings();
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2c. Worker: the 0029 body, plus account messages to staff (user_id recipients)
-- ---------------------------------------------------------------------------
create or replace function public.jobs_claim_notifications(p_job_key text, p_limit integer default 50, p_lease_seconds integer default 120)
returns table (notification_id uuid, channel public.notification_channel, recipient text, sender text,
               subject text, body text, attempt_no integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_n         public.notifications;
  v_appt      public.appointments;
  v_patient   public.patients;
  v_clinic    public.clinics;
  v_sub       public.subscriptions;
  v_sender    text;
  v_template  public.notification_templates;
  v_ticket    integer;
  v_entry     public.queue_state;
  v_skip      text;
  v_to        text;
  v_text      text;
  v_subject   text;
begin
  perform private.require_job_key(p_job_key);

  -- A lease that expired means the worker died mid-send: record a timeout, then retry or fail.
  for v_n in
    select * from public.notifications n where n.status = 'processing' and n.locked_until < now()
    for update skip locked
  loop
    insert into public.notification_attempts (clinic_id, notification_id, attempt_no, recipient_masked, started_at, outcome)
    values (v_n.clinic_id, v_n.id, v_n.attempt_count, v_n.recipient_masked, v_n.processing_started_at, 'timeout')
    on conflict (notification_id, attempt_no) do nothing;
    if v_n.attempt_count >= 5 then
      update public.notifications set status = 'failed', failed_at = now(), locked_until = null, last_error = 'timeout' where id = v_n.id;
    else
      update public.notifications set status = 'scheduled', locked_until = null, next_attempt_at = now() + private.retry_delay(v_n.attempt_count)
      where id = v_n.id;
    end if;
  end loop;

  for v_n in
    select * from public.notifications n
    where n.status = 'scheduled' and n.scheduled_for <= now() and (n.next_attempt_at is null or n.next_attempt_at <= now())
    order by n.scheduled_for
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked
  loop
    v_skip := null;
    v_appt := null;
    v_to := null;
    select * into v_clinic from public.clinics c where c.id = v_n.clinic_id;

    if v_n.user_id is not null then
      -- Account messages to clinic staff (owners): no patient consent rules; still owner, status
      -- unchanged since planning, and the account's e-mail as it is now.
      if (v_n.event_type in ('clinic_approved', 'clinic_reactivated') and v_clinic.status is distinct from 'active')
         or (v_n.event_type = 'clinic_suspended' and v_clinic.status is distinct from 'suspended')
         or (v_n.event_type in ('clinic_rejected', 'clinic_closed') and v_clinic.status is distinct from 'closed') then
        v_skip := 'stale';
      elsif v_n.event_type = 'trial_ending' then
        v_sub := private.current_subscription(v_n.clinic_id);
        if v_sub.status is distinct from 'trialing' or v_sub.trial_ends_at - interval '1 second' is distinct from v_n.context_starts_at then
          v_skip := 'stale';
        end if;
      end if;
      if v_skip is null and not exists (
          select 1 from public.clinic_members m
          where m.clinic_id = v_n.clinic_id and m.user_id = v_n.user_id and m.role = 'clinic_owner' and m.status = 'active') then
        v_skip := 'stale';
      end if;
      select u.email::text into v_to from auth.users u where u.id = v_n.user_id;
      if v_skip is null and (v_n.channel <> 'email' or v_to is null) then
        v_skip := 'no_address';
      end if;
    else
      if v_n.appointment_id is not null then
        select * into v_appt from public.appointments a where a.id = v_n.appointment_id;
      end if;
      -- BR-N-02: re-read the appointment or queue entry right before sending.
      if v_n.event_type in ('appointment_confirmation', 'appointment_reminder')
         and (v_appt.status is distinct from 'confirmed' or v_appt.starts_at is distinct from v_n.context_starts_at) then
        v_skip := 'stale';
      elsif v_n.event_type = 'appointment_rescheduled'
         and (v_appt.status not in ('pending', 'confirmed') or v_appt.starts_at is distinct from v_n.context_starts_at) then
        v_skip := 'stale';
      elsif v_n.event_type = 'appointment_cancellation' and v_appt.status is distinct from 'cancelled' then
        v_skip := 'stale';
      elsif v_n.event_type = 'doctor_delay' and v_appt.status not in ('confirmed', 'checked_in') then
        v_skip := 'stale';
      elsif v_n.event_type = 'turn_approaching' then
        select q.state, q.ticket_number into v_entry, v_ticket from public.queue_entries q where q.id = v_n.queue_entry_id;
        if v_entry is distinct from 'waiting' then
          v_skip := 'stale';
        end if;
      end if;

      -- BR-N-04: consent for this channel, and the address as it is now.
      select * into v_patient from public.patients p where p.clinic_id = v_n.clinic_id and p.id = v_n.patient_id;
      if v_skip is null and not private.has_channel_consent(v_n.clinic_id, v_n.patient_id, v_n.channel) then
        v_skip := 'no_consent';
      end if;
      v_to := case v_n.channel when 'email' then v_patient.email::text else v_patient.phone_e164 end;
      if v_skip is null and v_to is null then
        v_skip := 'no_address';
      end if;
    end if;
    if v_skip is not null then
      update public.notifications set status = 'skipped', skip_reason = v_skip where id = v_n.id;
      continue;
    end if;

    -- BR-N-08: SMS beyond the plan's monthly quota are not sent (the email fallback is not built yet).
    if v_n.channel = 'sms' and private.sms_quota_reached(v_n.clinic_id) then
      update public.notifications set status = 'skipped', skip_reason = 'quota_exceeded' where id = v_n.id;
      continue;
    end if;

    select * into v_template from public.notification_templates t
    where t.event_type = v_n.event_type and t.channel = v_n.channel and t.locale = v_n.locale and t.is_active
      and (t.clinic_id = v_n.clinic_id or t.clinic_id is null)
    order by (t.clinic_id is null)
    limit 1;
    if not found then
      update public.notifications set status = 'skipped', skip_reason = 'no_template' where id = v_n.id;
      continue;
    end if;

    select s.sms_sender_name into v_sender from public.clinic_settings s where s.clinic_id = v_n.clinic_id;
    v_text := v_template.body;
    v_subject := v_template.subject;
    v_text := replace(v_text, '{clinic}', v_clinic.display_name);
    v_text := replace(v_text, '{date}', coalesce(to_char(v_n.context_starts_at at time zone v_clinic.timezone, 'DD/MM/YYYY'), ''));
    v_text := replace(v_text, '{time}', coalesce(to_char(v_n.context_starts_at at time zone v_clinic.timezone, 'HH24:MI'), ''));
    v_text := replace(v_text, '{ticket}', coalesce(v_ticket::text, ''));
    v_text := replace(v_text, '{delay}', coalesce(v_n.delay_minutes::text, ''));
    if v_subject is not null then
      v_subject := replace(v_subject, '{clinic}', v_clinic.display_name);
    end if;

    update public.notifications
       set status = 'processing', attempt_count = attempt_count + 1, locked_until = now() + make_interval(secs => greatest(p_lease_seconds, 30)),
           processing_started_at = now(), template_id = v_template.id, recipient_masked = private.mask_recipient(v_n.channel, v_to)
     where id = v_n.id;
    return query select v_n.id, v_n.channel, v_to, v_sender, v_subject, v_text, v_n.attempt_count + 1;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Platform reads (platform admins with MFA; organization data and counts only)
-- ---------------------------------------------------------------------------

-- Headline figures. MRR = monthly prices of the paid ('active') subscriptions of active clinics;
-- the amount of the 'past_due' ones is reported apart (to collect), trials count for nothing.
create function public.platform_summary()
returns table (
  clinics_total integer, pending integer, active integer, suspended integer, closed integer,
  trials_ending integer, past_due integer, expired integer, open_requests integer,
  paying integer, mrr_mad numeric, past_due_mad numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return query
  with cur as (
    select c.status as c_status, s.status as s_status, s.trial_ends_at as trial_end, p.monthly_price_mad as price
    from public.clinics c
    left join lateral (select (private.current_subscription(c.id)).*) s on true
    left join public.subscription_plans p on p.id = s.plan_id
  )
  select count(*)::integer,
         (count(*) filter (where c_status = 'pending_approval'))::integer,
         (count(*) filter (where c_status = 'active'))::integer,
         (count(*) filter (where c_status = 'suspended'))::integer,
         (count(*) filter (where c_status = 'closed'))::integer,
         (count(*) filter (where c_status <> 'closed' and s_status = 'trialing'
                             and trial_end > now() and trial_end <= now() + interval '7 days'))::integer,
         (count(*) filter (where c_status <> 'closed' and s_status = 'past_due'))::integer,
         (count(*) filter (where c_status <> 'closed' and s_status = 'expired'))::integer,
         (select count(*) from public.subscription_change_requests r where r.status = 'open')::integer,
         (count(*) filter (where c_status = 'active' and s_status = 'active' and price > 0))::integer,
         coalesce(sum(price) filter (where c_status = 'active' and s_status = 'active'), 0)::numeric(12, 2),
         coalesce(sum(price) filter (where c_status <> 'closed' and s_status = 'past_due'), 0)::numeric(12, 2)
  from cur;
end;
$$;

-- Clinics with search, filters and pages. p_query: name, slug, city or owner (name or e-mail),
-- without case or accents. p_attention: pending | trial_ending | past_due | expired | requests.
-- Clinics waiting for approval come first, oldest first; the others newest first.
create function public.platform_search_clinics(
  p_query     text                 default null,
  p_status    public.clinic_status default null,
  p_attention text                 default null,
  p_plan      text                 default null,
  p_limit     integer              default 25,
  p_offset    integer              default 0)
returns table (
  clinic_id uuid, slug text, display_name text, city text, status public.clinic_status, created_at timestamptz,
  status_reason text, owner_name text, owner_email text,
  plan_code text, plan_name_fr text, plan_name_ar text, subscription_status public.subscription_status,
  trial_ends_at timestamptz, current_period_end timestamptz, open_request_plan_code text,
  active_members integer, active_doctors integer, appointments_30d integer, total_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_query  text    := nullif(private.search_fold(p_query), '');
  v_limit  integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
begin
  perform private.require_platform_admin();
  if char_length(coalesce(p_query, '')) > 80 or v_limit not between 1 and 100 or v_offset not between 0 and 100000
     or (p_attention is not null and p_attention not in ('pending', 'trial_ending', 'past_due', 'expired', 'requests'))
     or char_length(coalesce(p_plan, '')) > 30 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'clinic search';
  end if;

  return query
  with base as (
    select c.id as c_id, c.slug::text as c_slug, c.display_name as c_name, c.city as c_city, c.status as c_status,
           c.created_at as c_created, coalesce(c.suspended_reason, c.closure_reason) as c_reason,
           o.full_name as o_name, o.email as o_email,
           p.code as p_code, p.name_fr as p_fr, p.name_ar as p_ar, s.status as s_status, s.trial_ends_at as s_trial,
           s.current_period_end as s_end, rp.code as r_code
    from public.clinics c
    left join lateral (
      select nullif(up.full_name, '') as full_name, u.email::text as email
      from public.clinic_members m
      join auth.users u on u.id = m.user_id
      left join public.user_profiles up on up.id = m.user_id
      where m.clinic_id = c.id and m.role = 'clinic_owner' and m.status = 'active'
      order by m.created_at
      limit 1) o on true
    left join lateral (select (private.current_subscription(c.id)).*) s on true
    left join public.subscription_plans p on p.id = s.plan_id
    left join public.subscription_change_requests r on r.clinic_id = c.id and r.status = 'open'
    left join public.subscription_plans rp on rp.id = r.plan_id
  ),
  filtered as (
    select b.*, (count(*) over ())::integer as total
    from base b
    where (p_status is null or b.c_status = p_status)
      and (p_plan is null or b.p_code = p_plan)
      and (p_attention is null
           or (p_attention = 'pending' and b.c_status = 'pending_approval')
           or (p_attention = 'trial_ending' and b.c_status <> 'closed' and b.s_status = 'trialing'
               and b.s_trial > now() and b.s_trial <= now() + interval '7 days')
           or (p_attention = 'past_due' and b.c_status <> 'closed' and b.s_status = 'past_due')
           or (p_attention = 'expired' and b.c_status <> 'closed' and b.s_status = 'expired')
           or (p_attention = 'requests' and b.r_code is not null))
      and (v_query is null
           or strpos(private.search_fold(concat_ws(' ', b.c_name, b.c_slug, b.c_city, b.o_name, b.o_email)), v_query) > 0)
  ),
  page as (
    select f.* from filtered f
    order by (f.c_status = 'pending_approval') desc,
             case when f.c_status = 'pending_approval' then f.c_created end asc,
             f.c_created desc, f.c_id
    limit v_limit offset v_offset
  )
  select pg.c_id, pg.c_slug, pg.c_name, pg.c_city, pg.c_status, pg.c_created, pg.c_reason, pg.o_name, pg.o_email,
         pg.p_code, pg.p_fr, pg.p_ar, pg.s_status, pg.s_trial, pg.s_end, pg.r_code,
         (select count(*)::integer from public.clinic_members m where m.clinic_id = pg.c_id and m.status = 'active'),
         (select count(*)::integer from public.doctors d where d.clinic_id = pg.c_id and d.status = 'active'),
         (select count(*)::integer from public.appointments a
           where a.clinic_id = pg.c_id and a.starts_at >= now() - interval '30 days' and a.starts_at < now()),
         pg.total
  from page pg
  order by (pg.c_status = 'pending_approval') desc,
           case when pg.c_status = 'pending_approval' then pg.c_created end asc,
           pg.c_created desc, pg.c_id;
end;
$$;

-- One clinic for its platform page: organization data, owners' contacts, the current subscription
-- with its plan limits and the clinic's usage, the open plan request, the last 12 subscriptions
-- (history and notes) and activity counts. Never a patient row.
create function public.platform_get_clinic(p_clinic_id uuid)
returns table (
  clinic_id uuid, slug text, display_name text, legal_name text, ice text, city text, address_line text,
  phone_e164 text, email text, timezone text, status public.clinic_status, created_at timestamptz,
  approved_at timestamptz, closed_at timestamptz, suspended_reason text, closure_reason text,
  owners jsonb, subscription jsonb, limits jsonb, usage jsonb, open_request jsonb, history jsonb, activity jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_clinic public.clinics;
  v_sub    public.subscriptions;
begin
  perform private.require_platform_admin();
  select * into v_clinic from public.clinics c where c.id = p_clinic_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  v_sub := private.current_subscription(p_clinic_id);

  return query
  select v_clinic.id, v_clinic.slug::text, v_clinic.display_name, v_clinic.legal_name, v_clinic.ice, v_clinic.city,
         v_clinic.address_line, v_clinic.phone_e164, v_clinic.email::text, v_clinic.timezone, v_clinic.status,
         v_clinic.created_at, v_clinic.approved_at, v_clinic.closed_at, v_clinic.suspended_reason, v_clinic.closure_reason,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', nullif(up.full_name, ''), 'email', u.email::text, 'phone', up.phone_e164, 'since', m.created_at)
                  order by m.created_at)
           from public.clinic_members m
           join auth.users u on u.id = m.user_id
           left join public.user_profiles up on up.id = m.user_id
           where m.clinic_id = p_clinic_id and m.role = 'clinic_owner' and m.status = 'active'), '[]'::jsonb),
         case when v_sub.id is null then null else (
           select jsonb_build_object(
             'plan_code', p.code, 'plan_name_fr', p.name_fr, 'plan_name_ar', p.name_ar, 'monthly_price_mad', p.monthly_price_mad,
             'status', v_sub.status, 'period_start', v_sub.current_period_start, 'period_end', v_sub.current_period_end,
             'trial_ends_at', v_sub.trial_ends_at, 'notes', v_sub.notes)
           from public.subscription_plans p where p.id = v_sub.plan_id) end,
         jsonb_build_object(
           'max_doctors', private.plan_limit(p_clinic_id, 'max_doctors'),
           'max_staff', private.plan_limit(p_clinic_id, 'max_staff'),
           'monthly_sms_quota', private.plan_limit(p_clinic_id, 'monthly_sms_quota')),
         jsonb_build_object(
           'doctors', (select count(*) from public.doctors d where d.clinic_id = p_clinic_id and d.status = 'active'),
           'staff', (select count(*) from public.clinic_members m where m.clinic_id = p_clinic_id and m.status = 'active'),
           'sms_this_month', private.sms_sent_this_month(p_clinic_id)),
         (select jsonb_build_object('plan_code', p.code, 'plan_name_fr', p.name_fr, 'plan_name_ar', p.name_ar,
                                    'note', r.note, 'created_at', r.created_at)
          from public.subscription_change_requests r
          join public.subscription_plans p on p.id = r.plan_id
          where r.clinic_id = p_clinic_id and r.status = 'open'
          limit 1),
         coalesce((
           select jsonb_agg(h.item order by h.started_at desc)
           from (
             select s.started_at, jsonb_build_object(
                      'plan_code', p.code, 'status', s.status, 'started_at', s.started_at,
                      'period_start', s.current_period_start, 'period_end', s.current_period_end,
                      'trial_ends_at', s.trial_ends_at, 'ended_at', s.ended_at, 'notes', s.notes) as item
             from public.subscriptions s
             join public.subscription_plans p on p.id = s.plan_id
             where s.clinic_id = p_clinic_id
             order by s.started_at desc
             limit 12) h), '[]'::jsonb),
         jsonb_build_object(
           'appointments_30d', (select count(*) from public.appointments a
                                 where a.clinic_id = p_clinic_id and a.starts_at >= now() - interval '30 days' and a.starts_at < now()),
           'completed_30d', (select count(*) from public.appointments a
                              where a.clinic_id = p_clinic_id and a.status = 'completed' and a.starts_at >= now() - interval '30 days'),
           'online_bookings_30d', (select count(*) from public.appointments a
                                    where a.clinic_id = p_clinic_id and a.source = 'online' and a.created_at >= now() - interval '30 days'),
           'patients_total', (select count(*) from public.patients pt where pt.clinic_id = p_clinic_id and pt.status = 'active'));
end;
$$;

revoke all on function public.platform_summary() from public, anon;
revoke all on function public.platform_search_clinics(text, public.clinic_status, text, text, integer, integer) from public, anon;
revoke all on function public.platform_get_clinic(uuid) from public, anon;
grant execute on function public.platform_summary() to authenticated;
grant execute on function public.platform_search_clinics(text, public.clinic_status, text, text, integer, integer) to authenticated;
grant execute on function public.platform_get_clinic(uuid) to authenticated;
