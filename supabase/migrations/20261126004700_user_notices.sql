-- =============================================================================
-- SmartCabin 0047 — E-mail to a person when the platform changes their access.
--
-- Uses the notification pipeline as it is (module 9): a row in public.notifications, planned here,
-- sent by the signed worker (jobs_claim_notifications) in the person's language, to the account's
-- e-mail as it is when the worker runs, with retries and the attempt log. New:
--   * the five events of 0046 and their fr/ar templates:
--       account_blocked / account_unblocked          sign-in blocked or allowed again (0045);
--       membership_suspended / _reactivated / _removed   one clinic's membership changed (0045);
--   * private.plan_user_notice: one e-mail to the person concerned, at most one per event, person and
--     clinic every 5 minutes (a double click is one message). For a block, which concerns no one clinic,
--     the clinic recorded on the message is the person's oldest active membership;
--   * platform_set_user_blocked and platform_set_member_status (0045) call it, only when something
--     really changed;
--   * the worker (replaced; body of 0044 with two changes): these five go to the person concerned
--     even when they are no longer a member (the point of the message), and are skipped as stale when
--     the state changed again before sending (blocked then unblocked, suspended then reactivated...).
-- The e-mail never carries the reason written by the platform: it says what happened and whom to
-- ask (the clinic's owner or SmartCabin support). A role change sends nothing.
-- =============================================================================

insert into public.notification_templates (clinic_id, event_type, channel, locale, subject, body) values
  (null, 'account_blocked', 'email', 'fr', 'SmartCabin : votre accès est bloqué',
   'L''équipe SmartCabin a bloqué la connexion à votre compte. Vous ne pouvez plus vous connecter pour le moment. Pour en savoir plus, adressez-vous au gérant de votre cabinet ou au support SmartCabin.'),
  (null, 'account_blocked', 'email', 'ar', 'SmartCabin: تم حظر دخولكم',
   'قام فريق SmartCabin بحظر الدخول إلى حسابكم، ولا يمكنكم تسجيل الدخول حالياً. لمعرفة المزيد، تواصلوا مع مسؤول عيادتكم أو مع دعم SmartCabin.'),
  (null, 'account_unblocked', 'email', 'fr', 'SmartCabin : votre accès est rétabli',
   'La connexion à votre compte SmartCabin est de nouveau possible. Vous pouvez vous reconnecter.'),
  (null, 'account_unblocked', 'email', 'ar', 'SmartCabin: تمت إعادة دخولكم',
   'أصبح الدخول إلى حسابكم في SmartCabin ممكناً من جديد. يمكنكم تسجيل الدخول.'),
  (null, 'membership_suspended', 'email', 'fr', 'SmartCabin : votre accès à {clinic} est suspendu',
   'Votre accès au cabinet {clinic} est suspendu par l''équipe SmartCabin. Pour en savoir plus, adressez-vous au gérant du cabinet ou au support SmartCabin.'),
  (null, 'membership_suspended', 'email', 'ar', 'SmartCabin: تم تعليق وصولكم إلى {clinic}',
   'علّق فريق SmartCabin وصولكم إلى عيادة {clinic}. لمعرفة المزيد، تواصلوا مع مسؤول العيادة أو مع دعم SmartCabin.'),
  (null, 'membership_reactivated', 'email', 'fr', 'SmartCabin : votre accès à {clinic} est rétabli',
   'Votre accès au cabinet {clinic} est de nouveau actif. Vous pouvez vous connecter à SmartCabin.'),
  (null, 'membership_reactivated', 'email', 'ar', 'SmartCabin: تمت إعادة وصولكم إلى {clinic}',
   'أصبح وصولكم إلى عيادة {clinic} نشطاً من جديد. يمكنكم تسجيل الدخول إلى SmartCabin.'),
  (null, 'membership_removed', 'email', 'fr', 'SmartCabin : vous ne faites plus partie de {clinic}',
   'Vous ne faites plus partie de l''équipe du cabinet {clinic} sur SmartCabin. Pour y revenir, une nouvelle invitation du gérant sera nécessaire.'),
  (null, 'membership_removed', 'email', 'ar', 'SmartCabin: لم تعودوا ضمن فريق {clinic}',
   'لم تعودوا ضمن فريق عيادة {clinic} على SmartCabin. للعودة، يلزم دعوة جديدة من مسؤول العيادة.');

-- One e-mail to the person concerned, in their language. p_clinic_id null: the person's oldest active
-- (else oldest) membership carries the message.
create function private.plan_user_notice(p_user_id uuid, p_clinic_id uuid, p_event public.notification_event)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := p_clinic_id;
  v_count  integer;
begin
  if v_clinic is null then
    select m.clinic_id into v_clinic from public.clinic_members m
    where m.user_id = p_user_id
    order by (m.status = 'active') desc, m.created_at, m.id
    limit 1;
  end if;
  if v_clinic is null then
    return 0;
  end if;
  insert into public.notifications (clinic_id, user_id, event_type, channel, locale, scheduled_for, idempotency_key)
  select v_clinic, p_user_id, p_event, 'email', coalesce(up.locale, c.default_locale, 'fr'), now(),
         format('%s:%s:%s:%s', p_event, p_user_id, v_clinic, floor(extract(epoch from now()) / 300)::bigint)
  from public.clinics c
  left join public.user_profiles up on up.id = p_user_id
  where c.id = v_clinic
  on conflict (idempotency_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.plan_user_notice(uuid, uuid, public.notification_event) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The two actions of 0045, plus the e-mail
-- ---------------------------------------------------------------------------
create or replace function public.platform_set_user_blocked(p_user_id uuid, p_blocked boolean, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason  text := nullif(btrim(p_reason), '');
  v_blocked boolean;
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  if p_blocked is null or v_reason is null or char_length(v_reason) not between 3 and 300 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'block needs a reason';
  end if;
  if p_user_id is null or not private.is_staff_account(p_user_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if p_user_id = auth.uid() or exists (select 1 from public.platform_admins a where a.user_id = p_user_id and a.revoked_at is null) then
    raise exception using errcode = '42501', message = 'FORBIDDEN', detail = 'platform admins are not managed from here';
  end if;
  select coalesce(u.banned_until > now(), false) into v_blocked from auth.users u where u.id = p_user_id for update;
  if v_blocked = p_blocked then
    return;
  end if;
  update auth.users set banned_until = case when p_blocked then now() + interval '100 years' end where id = p_user_id;
  if p_blocked then
    delete from auth.sessions where user_id = p_user_id;
  end if;
  perform private.record_user_action(p_user_id, null, case when p_blocked then 'user_accounts.blocked' else 'user_accounts.unblocked' end,
    jsonb_build_object('reason', v_reason));
  perform private.plan_user_notice(p_user_id, null,
    case when p_blocked then 'account_blocked' else 'account_unblocked' end::public.notification_event);
end;
$$;

create or replace function public.platform_set_member_status(p_member_id uuid, p_status public.member_status, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_clinic uuid;
  v_member public.clinic_members;
  v_cstatus public.clinic_status;
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  if p_status is null or v_reason is null or char_length(v_reason) not between 3 and 300 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'member status needs a reason';
  end if;
  select m.clinic_id into v_clinic from public.clinic_members m where m.id = p_member_id;
  if v_clinic is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  select c.status into v_cstatus from public.clinics c where c.id = v_clinic for update;
  select * into v_member from public.clinic_members m where m.id = p_member_id for update;
  if v_member.user_id = auth.uid() then
    raise exception using errcode = '42501', message = 'FORBIDDEN', detail = 'a platform admin cannot change their own membership';
  end if;
  if v_cstatus = 'closed' then
    raise exception using errcode = 'P0001', message = 'CLINIC_NOT_ACTIVE';
  end if;
  if v_member.status = 'removed' then
    raise exception using errcode = 'P0001', message = 'MEMBER_REMOVED', detail = 'a removed member returns only through a new invitation';
  end if;
  if v_member.status = p_status then
    return;
  end if;
  perform private.assert_keeps_owner(v_member, p_status, v_member.role);
  update public.clinic_members set status = p_status, status_changed_at = now() where id = p_member_id;
  perform private.record_user_action(v_member.user_id, v_clinic,
    case p_status when 'suspended' then 'user_accounts.member_suspended' when 'removed' then 'user_accounts.member_removed' else 'user_accounts.member_reactivated' end,
    jsonb_build_object('reason', v_reason, 'from', v_member.status, 'to', p_status, 'role', v_member.role));
  perform private.plan_user_notice(v_member.user_id, v_clinic,
    case p_status when 'suspended' then 'membership_suspended' when 'removed' then 'membership_removed' else 'membership_reactivated' end::public.notification_event);
end;
$$;

-- ---------------------------------------------------------------------------
-- Worker: the 0044 body, two changes (see the header)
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
      -- Account messages to clinic staff (owners; owners and admins for a support reply; the person concerned for a notice
      -- about their own account, who may no longer be a member): no patient consent rules; still a member, status
      -- unchanged since planning, and the account's e-mail as it is now.
      if (v_n.event_type = 'support_reply' and v_clinic.status = 'closed')
         or (v_n.event_type = 'account_blocked'
             and not coalesce((select u.banned_until > now() from auth.users u where u.id = v_n.user_id), false))
         or (v_n.event_type = 'account_unblocked'
             and coalesce((select u.banned_until > now() from auth.users u where u.id = v_n.user_id), false))
         or (v_n.event_type = 'membership_suspended' and not exists (
               select 1 from public.clinic_members m where m.clinic_id = v_n.clinic_id and m.user_id = v_n.user_id and m.status = 'suspended'))
         or (v_n.event_type = 'membership_reactivated' and not exists (
               select 1 from public.clinic_members m where m.clinic_id = v_n.clinic_id and m.user_id = v_n.user_id and m.status = 'active'))
         or (v_n.event_type = 'membership_removed' and not exists (
               select 1 from public.clinic_members m where m.clinic_id = v_n.clinic_id and m.user_id = v_n.user_id and m.status = 'removed'))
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
      if v_skip is null and v_n.event_type not in ('account_blocked', 'account_unblocked', 'membership_suspended', 'membership_reactivated', 'membership_removed') and not exists (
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
