-- =============================================================================
-- SmartCabin 0040 — Super admin: platform KPIs, user directory, audit trail, monitoring.
--
-- Everything here is read-only and built on the existing tables (clinics, subscriptions,
-- subscription_plans, clinic_members, platform_admins, audit_logs, notifications): no new table.
-- Platform admins with MFA only (private.require_platform_admin). Organization data and counts,
-- never a patient row, a medical record, a message body or a recipient (MD-18, RBAC §4).
--
--   1. platform_kpis: the raw counts behind every headline figure. The ratios are computed by the
--      application (src/modules/platform/kpis.ts), with the formulas documented there.
--        MRR            = sum of monthly prices of 'active' subscriptions of 'active' clinics
--        ARR            = 12 x MRR
--        Churn (30 d)   = paying subscriptions that ended or were cancelled in the last 30 days
--                         / paying subscriptions live at the start of that window
--        Trial conversion (90 d) = clinics whose trial ended in the last 90 days and that have had
--                         a paid period on a priced plan / clinics whose trial ended in that window
--        New registrations = clinics created in the last 30 days (and in the 30 days before)
--   2. platform_search_users: staff accounts (members of a clinic and platform admins) with their
--      account status, roles and last sign-in. Patient portal accounts are never listed.
--   3. platform_audit_search: the audit trail restricted to organization entities (the same list
--      as platform_clinic_history), filterable. Field names only, never values, never metadata.
--   4. platform_monitoring: counts and ages only (database size, connections, notification worker
--      health, sign-ins). No log line, secret, address or patient datum.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Headline figures
-- ---------------------------------------------------------------------------
create function public.platform_kpis()
returns table (
  clinics_total integer, clinics_active integer, clinics_pending integer, clinics_suspended integer,
  users_total integer, active_subscriptions integer, mrr_mad numeric,
  churn_base integer, churned_30d integer, trial_cohort integer, trial_converted integer,
  new_clinics_30d integer, new_clinics_prev_30d integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := now() - interval '30 days';
  v_trials timestamptz := now() - interval '90 days';
begin
  perform private.require_platform_admin();
  return query
  with cur as (
    select c.status as c_status, s.status as s_status, p.monthly_price_mad as price
    from public.clinics c
    left join lateral (select (private.current_subscription(c.id)).*) s on true
    left join public.subscription_plans p on p.id = s.plan_id
  ),
  paid as (
    -- A paid subscription: priced plan and a billing period (a trial never has one).
    select s.clinic_id, s.started_at, coalesce(s.ended_at, s.cancelled_at) as ended
    from public.subscriptions s
    join public.subscription_plans p on p.id = s.plan_id
    where p.monthly_price_mad > 0 and s.current_period_start is not null
  ),
  trials as (
    select distinct s.clinic_id
    from public.subscriptions s
    where s.trial_ends_at is not null and s.trial_ends_at <= now() and s.trial_ends_at >= v_trials
  )
  select
    (select count(*)::integer from cur),
    (select count(*) filter (where c_status = 'active')::integer from cur),
    (select count(*) filter (where c_status = 'pending_approval')::integer from cur),
    (select count(*) filter (where c_status = 'suspended')::integer from cur),
    (select count(*)::integer from (
       select m.user_id from public.clinic_members m where m.status = 'active'
       union
       select a.user_id from public.platform_admins a where a.revoked_at is null) u),
    (select count(*) filter (where c_status = 'active' and s_status = 'active')::integer from cur),
    (select coalesce(sum(price) filter (where c_status = 'active' and s_status = 'active'), 0)::numeric(12, 2) from cur),
    (select count(*)::integer from paid where started_at < v_window and (ended is null or ended >= v_window)),
    (select count(*)::integer from paid where started_at < v_window and ended is not null and ended >= v_window),
    (select count(*)::integer from trials),
    (select count(*)::integer from trials t where exists (select 1 from paid d where d.clinic_id = t.clinic_id)),
    (select count(*)::integer from public.clinics c where c.created_at >= v_window),
    (select count(*)::integer from public.clinics c
      where c.created_at >= now() - interval '60 days' and c.created_at < v_window);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Staff accounts
-- ---------------------------------------------------------------------------
-- p_query: name, e-mail, without case or accents. p_role: a clinic role or 'platform_admin'.
-- p_status: active (an active membership, or an active platform admin) | suspended (members
-- only, all suspended) | inactive (only removed memberships).
create function public.platform_search_users(
  p_query  text    default null,
  p_role   text    default null,
  p_status text    default null,
  p_limit  integer default 25,
  p_offset integer default 0)
returns table (
  user_id uuid, full_name text, email text, is_platform_admin boolean, account_status text,
  clinics integer, roles text[], last_sign_in_at timestamptz, created_at timestamptz, total_count integer)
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
     or (p_role is not null and p_role not in ('platform_admin', 'clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'accountant'))
     or (p_status is not null and p_status not in ('active', 'suspended', 'inactive')) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'user search';
  end if;

  return query
  with people as (
    select u.id as u_id, nullif(up.full_name, '') as u_name, u.email::text as u_email,
           u.last_sign_in_at as u_last, u.created_at as u_created,
           exists (select 1 from public.platform_admins a where a.user_id = u.id and a.revoked_at is null) as u_admin,
           mm.n_active, mm.n_suspended, mm.n_all, coalesce(mm.role_list, '{}') as u_roles
    from auth.users u
    left join public.user_profiles up on up.id = u.id
    left join lateral (
      select (count(*) filter (where m.status = 'active'))::integer as n_active,
             (count(*) filter (where m.status = 'suspended'))::integer as n_suspended,
             count(*)::integer as n_all,
             array_agg(distinct m.role::text order by m.role::text) filter (where m.status = 'active') as role_list
      from public.clinic_members m where m.user_id = u.id) mm on true
    where mm.n_all > 0 or exists (select 1 from public.platform_admins a where a.user_id = u.id)
  ),
  shaped as (
    select p.*,
           case when p.u_admin or p.n_active > 0 then 'active'
                when p.n_suspended > 0 then 'suspended'
                else 'inactive' end as u_status
    from people p
  ),
  filtered as (
    select s.*, (count(*) over ())::integer as total
    from shaped s
    where (p_status is null or s.u_status = p_status)
      and (p_role is null or (p_role = 'platform_admin' and s.u_admin) or p_role = any (s.u_roles))
      and (v_query is null or strpos(private.search_fold(concat_ws(' ', s.u_name, s.u_email)), v_query) > 0)
  )
  select f.u_id, f.u_name, f.u_email, f.u_admin, f.u_status, f.n_active, f.u_roles, f.u_last, f.u_created, f.total
  from filtered f
  order by f.u_created desc, f.u_id
  offset v_offset limit v_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Audit trail
-- ---------------------------------------------------------------------------
-- Organization entities only: patients, appointments, billing and medical records are never
-- returned. p_actor: user | platform_admin | system. p_entity: one of the entity types below.
-- p_action: a prefix of the action ("clinics.", "clinic_members.update"). Dates are in Africa/Casablanca.
create function public.platform_audit_search(
  p_actor     text    default null,
  p_entity    text    default null,
  p_action    text    default null,
  p_clinic_id uuid    default null,
  p_from      date    default null,
  p_to        date    default null,
  p_limit     integer default 25,
  p_offset    integer default 0)
returns table (
  log_id bigint, occurred_at timestamptz, actor_type public.actor_type, actor_name text, clinic_id uuid,
  clinic_name text, action text, entity_type text, changed_fields text[], request_id text, total_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_limit  integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_entities constant text[] := array['clinics', 'clinic_settings', 'clinic_members', 'clinic_invitations', 'clinic_closures',
                                      'doctors', 'services', 'doctor_services', 'doctor_schedules', 'doctor_time_off', 'subscriptions'];
begin
  perform private.require_platform_admin();
  if v_limit not between 1 and 100 or v_offset not between 0 and 100000
     or (p_actor is not null and p_actor not in ('user', 'platform_admin', 'system'))
     or (p_entity is not null and not (p_entity = any (v_entities)))
     or char_length(coalesce(p_action, '')) > 60 or coalesce(p_action, '') !~ '^[a-z_.]*$'
     or (p_from is not null and p_to is not null and p_from > p_to) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'audit search';
  end if;

  return query
  with matched as (
    select l.id as l_id, l.occurred_at as l_at, l.actor_type as l_actor, l.actor_user_id as l_user, l.clinic_id as l_clinic,
           l.action as l_action, l.entity_type as l_entity, l.changed_fields as l_fields, l.request_id as l_request,
           (count(*) over ())::integer as total
    from public.audit_logs l
    where l.entity_type = any (v_entities)
      and (p_actor is null or l.actor_type::text = p_actor)
      and (p_entity is null or l.entity_type = p_entity)
      and (p_action is null or p_action = '' or l.action like p_action || '%')
      and (p_clinic_id is null or l.clinic_id = p_clinic_id)
      and (p_from is null or (l.occurred_at at time zone 'Africa/Casablanca')::date >= p_from)
      and (p_to is null or (l.occurred_at at time zone 'Africa/Casablanca')::date <= p_to)
    order by l.occurred_at desc, l.id desc
    offset v_offset limit v_limit
  )
  select m.l_id, m.l_at, m.l_actor,
         case
           when m.l_actor = 'platform_admin' then coalesce(nullif(up.full_name, ''), u.email::text)
           when m.l_actor = 'user' then nullif(up.full_name, '')
         end,
         m.l_clinic, c.display_name, m.l_action, m.l_entity, m.l_fields, m.l_request, m.total
  from matched m
  left join public.clinics c on c.id = m.l_clinic
  left join public.user_profiles up on up.id = m.l_user
  left join auth.users u on u.id = m.l_user and m.l_actor = 'platform_admin'
  order by m.l_at desc, m.l_id desc;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Monitoring
-- ---------------------------------------------------------------------------
-- Counts and ages only. A notification is "late" when it is still scheduled 15 minutes after its
-- time (the worker runs every minute); "retrying" when it failed an attempt and waits for the next.
create function public.platform_monitoring()
returns table (
  checked_at timestamptz, db_size_bytes bigint, db_connections integer,
  notif_sent_24h integer, notif_failed_24h integer, notif_late integer, notif_oldest_late_minutes integer,
  notif_retrying integer, last_notification_sent_at timestamptz, signins_24h integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return query
  select now(),
         pg_database_size(current_database()),
         (select count(*)::integer from pg_stat_activity a where a.datname = current_database()),
         (select count(*) filter (where n.status in ('sent', 'delivered') and n.sent_at >= now() - interval '24 hours')::integer
            from public.notifications n where n.created_at >= now() - interval '2 days'),
         (select count(*) filter (where n.status = 'failed' and n.failed_at >= now() - interval '24 hours')::integer
            from public.notifications n where n.created_at >= now() - interval '2 days'),
         (select count(*)::integer from public.notifications n
           where n.status = 'scheduled' and n.scheduled_for < now() - interval '15 minutes'),
         (select coalesce(floor(extract(epoch from now() - min(n.scheduled_for)) / 60), 0)::integer from public.notifications n
           where n.status = 'scheduled' and n.scheduled_for < now() - interval '15 minutes'),
         (select count(*)::integer from public.notifications n where n.status = 'scheduled' and n.attempt_count > 0),
         (select max(n.sent_at) from public.notifications n where n.sent_at is not null),
         (select count(*)::integer from auth.users u where u.last_sign_in_at >= now() - interval '24 hours');
end;
$$;

revoke all on function public.platform_kpis() from public, anon;
revoke all on function public.platform_search_users(text, text, text, integer, integer) from public, anon;
revoke all on function public.platform_audit_search(text, text, text, uuid, date, date, integer, integer) from public, anon;
revoke all on function public.platform_monitoring() from public, anon;
grant execute on function public.platform_kpis() to authenticated;
grant execute on function public.platform_search_users(text, text, text, integer, integer) to authenticated;
grant execute on function public.platform_audit_search(text, text, text, uuid, date, date, integer, integer) to authenticated;
grant execute on function public.platform_monitoring() to authenticated;
