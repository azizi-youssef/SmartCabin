-- =============================================================================
-- SmartCabin 0044 — E-mail to the clinic when the SmartCabin team answers a support ticket.
--
-- Uses the notification pipeline as it is (module 9): a row in public.notifications, planned
-- here, sent by the signed worker (jobs_claim_notifications), with the e-mail template of the
-- recipient's language, the account's e-mail as it is when the worker runs, retries and the
-- attempt log. What is new:
--   * the event 'support_reply' (value added in 0043) and its fr/ar templates;
--   * private.plan_support_reply: one e-mail to the person who opened the ticket, only while they
--     are still an active owner or admin of a clinic that is not closed; at most one per ticket and
--     recipient every 15 minutes (the idempotency key carries the 15-minute slot), so a burst of
--     answers is one message;
--   * platform_support_reply (0042) calls it for a public answer, never for an internal note;
--   * the worker (replaced; body of 0037 with two changes): a support_reply is also sent to an
--     admin, and is skipped as stale when the clinic has been closed.
-- The e-mail never carries the subject or the text of the ticket or of the answer: it says that an
-- answer is waiting and where to read it (Support page, after sign-in with MFA). Nothing about a
-- ticket leaves the application by e-mail.
-- =============================================================================

insert into public.notification_templates (clinic_id, event_type, channel, locale, subject, body) values
  (null, 'support_reply', 'email', 'fr', 'SmartCabin : réponse à votre demande de support',
   'L''équipe SmartCabin a répondu à votre demande de support pour {clinic}. Connectez-vous à SmartCabin et ouvrez la page Support pour lire la réponse.'),
  (null, 'support_reply', 'email', 'ar', 'SmartCabin: رد على طلب الدعم الخاص بكم',
   'ردّ فريق SmartCabin على طلب الدعم الخاص بعيادتكم {clinic}. سجّلوا الدخول إلى SmartCabin وافتحوا صفحة الدعم لقراءة الرد.');

-- One e-mail to the requester, if they are still an owner or admin of a clinic that is open.
create function private.plan_support_reply(p_ticket_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.notifications (clinic_id, user_id, event_type, channel, locale, scheduled_for, idempotency_key)
  select t.clinic_id, m.user_id, 'support_reply', 'email', coalesce(up.locale, c.default_locale, 'fr'), now(),
         format('support_reply:%s:%s:%s', t.id, m.user_id, floor(extract(epoch from now()) / 900)::bigint)
  from public.support_tickets t
  join public.clinics c on c.id = t.clinic_id
  join public.clinic_members m on m.clinic_id = t.clinic_id and m.user_id = t.requester_id
       and m.status = 'active' and m.role in ('clinic_owner', 'clinic_admin')
  left join public.user_profiles up on up.id = m.user_id
  where t.id = p_ticket_id and c.status <> 'closed'
  on conflict (idempotency_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.plan_support_reply(uuid) from public, anon, authenticated;

-- 0042's platform_support_reply, plus the e-mail for a public answer.
create or replace function public.platform_support_reply(p_ticket_id uuid, p_body text, p_internal boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t    public.support_tickets;
  v_body text := btrim(p_body);
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  if v_body is null or char_length(v_body) not between 1 and 2000 or p_internal is null then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'message';
  end if;
  select * into v_t from public.support_tickets t where t.id = p_ticket_id for update;
  if v_t.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_t.status = 'closed' then
    raise exception using errcode = 'P0001', message = 'TICKET_CLOSED';
  end if;
  insert into public.support_messages (ticket_id, clinic_id, author_id, side, is_internal, body)
  values (v_t.id, v_t.clinic_id, auth.uid(), 'platform', p_internal, v_body);
  if not p_internal and v_t.status in ('open', 'in_progress') then
    insert into public.support_ticket_events (ticket_id, clinic_id, actor_id, side, kind, from_value, to_value)
    values (v_t.id, v_t.clinic_id, auth.uid(), 'platform', 'status', v_t.status, 'waiting_clinic');
    update public.support_tickets t set status = 'waiting_clinic', version = t.version + 1 where t.id = v_t.id;
  else
    update public.support_tickets t set version = t.version + 1 where t.id = v_t.id;
  end if;
  if not p_internal then
    perform private.plan_support_reply(v_t.id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Worker: the 0037 body, two changes (see the header)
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
      -- Account messages to clinic staff (owners; owners and admins for a support reply): no patient consent rules; still a member, status
      -- unchanged since planning, and the account's e-mail as it is now.
      if (v_n.event_type = 'support_reply' and v_clinic.status = 'closed')
         or (v_n.event_type in ('clinic_approved', 'clinic_reactivated') and v_clinic.status is distinct from 'active')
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
          where m.clinic_id = v_n.clinic_id and m.user_id = v_n.user_id and m.status = 'active'
            and (m.role = 'clinic_owner' or (v_n.event_type = 'support_reply' and m.role = 'clinic_admin'))) then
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
