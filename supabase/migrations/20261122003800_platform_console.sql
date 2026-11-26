-- =============================================================================
-- SmartCabin 0038 — Platform console: clinic list filters and sorting, editing a clinic's
-- organization details, a clinic's activity history, and plan activation and usage.
--
-- Platform admins with MFA only (private.require_platform_admin), organization data and counts
-- only, never a patient row (MD-18, RBAC §4):
--   1. platform_search_clinics gains a subscription-status filter, a creation-date range (dates
--      in Africa/Casablanca), the clinic's e-mail in the text search, the clinic e-mail and the
--      owner's phone in the rows, and a sort order (priority | newest | oldest | name | activity);
--   2. platform_update_clinic: name, legal name, ICE, city, address, phone, e-mail. Never the
--      slug (public URLs), the time zone or the status. Refused for a closed clinic. Audited by the
--      existing clinics trigger (field names only), as a platform_admin actor;
--   3. platform_clinic_history: the clinic's audit trail restricted to organization entities
--      (clinic, settings, team, invitations, closures, doctors, services, schedules, subscriptions).
--      Patients, appointments, billing and medical records are excluded entirely;
--   4. platform_set_plan_active: retire or reactivate a plan without touching its other fields.
--      A plan is never deleted (the subscriptions foreign key also refuses it);
--   5. platform_plan_usage: per plan, the clinics on it by subscription status, MRR, and how many
--      clinics have reached a limit.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Clinic search: more filters, sort orders (replaces the 0037 version)
-- ---------------------------------------------------------------------------
drop function public.platform_search_clinics(text, public.clinic_status, text, text, integer, integer);

-- p_query: name, slug, city, clinic e-mail or owner (name or e-mail), without case or accents.
-- p_attention: pending | trial_ending | past_due | expired | requests.
-- p_sort: priority (waiting clinics first, oldest first, then newest) | newest | oldest | name
-- | activity (appointments over the last 30 days, most first).
create function public.platform_search_clinics(
  p_query        text                       default null,
  p_status       public.clinic_status       default null,
  p_attention    text                       default null,
  p_plan         text                       default null,
  p_limit        integer                    default 25,
  p_offset       integer                    default 0,
  p_subscription public.subscription_status default null,
  p_created_from date                       default null,
  p_created_to   date                       default null,
  p_sort         text                       default 'priority')
returns table (
  clinic_id uuid, slug text, display_name text, city text, clinic_email text, status public.clinic_status,
  created_at timestamptz, status_reason text, owner_name text, owner_email text, owner_phone text,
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
  v_sort   text    := coalesce(p_sort, 'priority');
begin
  perform private.require_platform_admin();
  if char_length(coalesce(p_query, '')) > 80 or v_limit not between 1 and 100 or v_offset not between 0 and 100000
     or (p_attention is not null and p_attention not in ('pending', 'trial_ending', 'past_due', 'expired', 'requests'))
     or char_length(coalesce(p_plan, '')) > 30
     or v_sort not in ('priority', 'newest', 'oldest', 'name', 'activity')
     or (p_created_from is not null and p_created_to is not null and p_created_from > p_created_to) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'clinic search';
  end if;

  return query
  with base as (
    select c.id as c_id, c.slug::text as c_slug, c.display_name as c_name, c.city as c_city, c.email::text as c_email,
           c.status as c_status, c.created_at as c_created, coalesce(c.suspended_reason, c.closure_reason) as c_reason,
           o.full_name as o_name, o.email as o_email, o.phone as o_phone,
           p.code as p_code, p.name_fr as p_fr, p.name_ar as p_ar, s.status as s_status, s.trial_ends_at as s_trial,
           s.current_period_end as s_end, rp.code as r_code
    from public.clinics c
    left join lateral (
      select nullif(up.full_name, '') as full_name, u.email::text as email, up.phone_e164 as phone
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
      and (p_subscription is null or b.s_status = p_subscription)
      and (p_created_from is null or (b.c_created at time zone 'Africa/Casablanca')::date >= p_created_from)
      and (p_created_to is null or (b.c_created at time zone 'Africa/Casablanca')::date <= p_created_to)
      and (p_attention is null
           or (p_attention = 'pending' and b.c_status = 'pending_approval')
           or (p_attention = 'trial_ending' and b.c_status <> 'closed' and b.s_status = 'trialing'
               and b.s_trial > now() and b.s_trial <= now() + interval '7 days')
           or (p_attention = 'past_due' and b.c_status <> 'closed' and b.s_status = 'past_due')
           or (p_attention = 'expired' and b.c_status <> 'closed' and b.s_status = 'expired')
           or (p_attention = 'requests' and b.r_code is not null))
      and (v_query is null
           or strpos(private.search_fold(concat_ws(' ', b.c_name, b.c_slug, b.c_city, b.c_email, b.o_name, b.o_email)), v_query) > 0)
  ),
  counted as (
    select f.*,
           (select count(*)::integer from public.clinic_members m where m.clinic_id = f.c_id and m.status = 'active') as n_members,
           (select count(*)::integer from public.doctors d where d.clinic_id = f.c_id and d.status = 'active') as n_doctors,
           (select count(*)::integer from public.appointments a
             where a.clinic_id = f.c_id and a.starts_at >= now() - interval '30 days' and a.starts_at < now()) as n_appts,
           private.search_fold(f.c_name) as c_sort_name
    from filtered f
  ),
  ordered as (
    select k.*, row_number() over (order by
             case when v_sort = 'priority' then (k.c_status = 'pending_approval') end desc,
             case when v_sort = 'priority' and k.c_status = 'pending_approval' then k.c_created end asc,
             case when v_sort = 'activity' then k.n_appts end desc,
             case when v_sort = 'name' then k.c_sort_name end asc,
             case when v_sort = 'oldest' then k.c_created end asc,
             k.c_created desc, k.c_id) as rn
    from counted k
  )
  select o.c_id, o.c_slug, o.c_name, o.c_city, o.c_email, o.c_status, o.c_created, o.c_reason, o.o_name, o.o_email, o.o_phone,
         o.p_code, o.p_fr, o.p_ar, o.s_status, o.s_trial, o.s_end, o.r_code,
         o.n_members, o.n_doctors, o.n_appts, o.total
  from ordered o
  where o.rn > v_offset and o.rn <= v_offset + v_limit
  order by o.rn;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Edit a clinic's organization details
-- ---------------------------------------------------------------------------
-- Empty optional values clear the field. Formats and sizes are the clinics table's own checks.
create function public.platform_update_clinic(
  p_clinic_id    uuid,
  p_display_name text,
  p_legal_name   text,
  p_ice          text,
  p_city         text,
  p_address_line text,
  p_phone_e164   text,
  p_email        text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status public.clinic_status;
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  select c.status into v_status from public.clinics c where c.id = p_clinic_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_status = 'closed' then
    raise exception using errcode = 'P0001', message = 'CLINIC_NOT_ACTIVE', detail = 'closed clinic';
  end if;
  begin
    update public.clinics c
       set display_name = btrim(p_display_name),
           legal_name   = nullif(btrim(p_legal_name), ''),
           ice          = nullif(btrim(p_ice), ''),
           city         = btrim(p_city),
           address_line = nullif(btrim(p_address_line), ''),
           phone_e164   = nullif(btrim(p_phone_e164), ''),
           email        = nullif(btrim(p_email), '')::extensions.citext
     where c.id = p_clinic_id;
  exception when check_violation or not_null_violation then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'clinic details';
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. A clinic's activity history (organization entities only)
-- ---------------------------------------------------------------------------
-- Field names only (audit rows never hold values, BR-D-04). The actor is named for platform
-- admins and clinic users (profile name; platform admins fall back to their e-mail).
create function public.platform_clinic_history(p_clinic_id uuid, p_limit integer default 40)
returns table (occurred_at timestamptz, actor_type public.actor_type, actor_name text, action text,
               entity_type text, changed_fields text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  if coalesce(p_limit, 40) not between 1 and 100 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'history limit';
  end if;
  if not exists (select 1 from public.clinics c where c.id = p_clinic_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;

  return query
  select l.occurred_at, l.actor_type,
         case
           when l.actor_type = 'platform_admin' then coalesce(nullif(up.full_name, ''), u.email::text)
           when l.actor_type = 'user' then nullif(up.full_name, '')
         end,
         l.action, l.entity_type, l.changed_fields
  from public.audit_logs l
  left join public.user_profiles up on up.id = l.actor_user_id
  left join auth.users u on u.id = l.actor_user_id and l.actor_type = 'platform_admin'
  where l.clinic_id = p_clinic_id
    and l.entity_type in ('clinics', 'clinic_settings', 'clinic_members', 'clinic_invitations', 'clinic_closures',
                          'doctors', 'services', 'doctor_services', 'doctor_schedules', 'doctor_time_off', 'subscriptions')
  order by l.occurred_at desc, l.id desc
  limit coalesce(p_limit, 40);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Retire or reactivate a plan
-- ---------------------------------------------------------------------------
-- A retired plan keeps its subscriptions; clinics can no longer choose it.
create function public.platform_set_plan_active(p_plan_id uuid, p_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  if p_active is null then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'plan state';
  end if;
  update public.subscription_plans p set is_active = p_active where p.id = p_plan_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Plan usage
-- ---------------------------------------------------------------------------
-- Clinics counted by their current subscription; closed clinics are left out. MRR follows
-- platform_summary: active subscriptions of active clinics. "At limit": clinics with a live
-- subscription whose active doctors, active members or SMS this month reached the plan's limit.
create function public.platform_plan_usage()
returns table (plan_id uuid, clinics integer, trialing integer, active integer, past_due integer, cancelled integer,
               expired integer, paying integer, mrr_mad numeric, at_doctor_limit integer, at_staff_limit integer,
               at_sms_quota integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  return query
  with cur as (
    select c.id as c_id, c.status as c_status, s.plan_id as s_plan, s.status as s_status
    from public.clinics c
    cross join lateral (select (private.current_subscription(c.id)).*) s
    where c.status <> 'closed' and s.id is not null
  ),
  measured as (
    select k.*, p.monthly_price_mad as price,
           k.s_status in ('trialing', 'active', 'past_due', 'cancelled') as live,
           private.plan_limits(p.id) as lim,
           (select count(*) from public.doctors d where d.clinic_id = k.c_id and d.status = 'active') as n_doctors,
           (select count(*) from public.clinic_members m where m.clinic_id = k.c_id and m.status = 'active') as n_members,
           private.sms_sent_this_month(k.c_id) as n_sms
    from cur k
    join public.subscription_plans p on p.id = k.s_plan
  )
  select p.id,
         (count(m.c_id) filter (where m.live))::integer,
         (count(m.c_id) filter (where m.s_status = 'trialing'))::integer,
         (count(m.c_id) filter (where m.s_status = 'active'))::integer,
         (count(m.c_id) filter (where m.s_status = 'past_due'))::integer,
         (count(m.c_id) filter (where m.s_status = 'cancelled'))::integer,
         (count(m.c_id) filter (where m.s_status = 'expired'))::integer,
         (count(m.c_id) filter (where m.c_status = 'active' and m.s_status = 'active' and m.price > 0))::integer,
         coalesce(sum(m.price) filter (where m.c_status = 'active' and m.s_status = 'active'), 0)::numeric(12, 2),
         (count(m.c_id) filter (where m.live and (m.lim ->> 'max_doctors') is not null
                                  and m.n_doctors >= (m.lim ->> 'max_doctors')::integer))::integer,
         (count(m.c_id) filter (where m.live and (m.lim ->> 'max_staff') is not null
                                  and m.n_members >= (m.lim ->> 'max_staff')::integer))::integer,
         (count(m.c_id) filter (where m.live and (m.lim ->> 'monthly_sms_quota') is not null
                                  and m.n_sms >= (m.lim ->> 'monthly_sms_quota')::integer))::integer
  from public.subscription_plans p
  left join measured m on m.s_plan = p.id
  group by p.id
  order by p.id;
end;
$$;

revoke all on function public.platform_search_clinics(text, public.clinic_status, text, text, integer, integer,
  public.subscription_status, date, date, text) from public, anon;
revoke all on function public.platform_update_clinic(uuid, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.platform_clinic_history(uuid, integer) from public, anon;
revoke all on function public.platform_set_plan_active(uuid, boolean) from public, anon;
revoke all on function public.platform_plan_usage() from public, anon;
grant execute on function public.platform_search_clinics(text, public.clinic_status, text, text, integer, integer,
  public.subscription_status, date, date, text) to authenticated;
grant execute on function public.platform_update_clinic(uuid, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.platform_clinic_history(uuid, integer) to authenticated;
grant execute on function public.platform_set_plan_active(uuid, boolean) to authenticated;
grant execute on function public.platform_plan_usage() to authenticated;
