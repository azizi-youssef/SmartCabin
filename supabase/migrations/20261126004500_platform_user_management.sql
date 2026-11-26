-- =============================================================================
-- SmartCabin 0045 — User management by the platform: one account, its memberships, and the actions.
--
-- Until now the directory (0040) was read-only. A platform admin (MFA) can now, for a staff account
-- (a member of a clinic or a platform admin; never a patient portal account):
--   * block or unblock sign-in everywhere (auth.users.banned_until, and the open sessions end);
--   * suspend, reactivate or remove one membership in one clinic (the clinic_members status the
--     clinic's own owner already manages through set_member_status);
--   * change one membership's role.
-- Every action needs a reason (3 to 300 characters), is recorded in audit_logs as
-- 'user_accounts.*' with the reason, and shows in the user's history and in the audit view. The
-- membership changes also pass through the existing triggers, so the guarantees stay: the last
-- owner of a clinic cannot be demoted, suspended or removed (LAST_OWNER), plan limits apply when a
-- member is reactivated, a removed member returns only through a new invitation (MEMBER_REMOVED).
-- No new table, no RLS change. Platform admins cannot be blocked from here, nor act on themselves.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Audit helper (not callable by API roles)
-- ---------------------------------------------------------------------------
create function private.record_user_action(p_user_id uuid, p_clinic_id uuid, p_action text, p_meta jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.audit_logs (actor_type, actor_user_id, clinic_id, action, entity_type, entity_id, changed_fields, metadata, request_id)
  values ('platform_admin', auth.uid(), p_clinic_id, p_action, 'user_accounts', p_user_id, '{}', coalesce(p_meta, '{}'), private.current_request_id());
$$;
revoke all on function private.record_user_action(uuid, uuid, text, jsonb) from public, anon, authenticated;

-- The clinic keeps an active owner. The database also checks it at commit (deferred trigger); asking
-- here too gives the platform the same clear error at once, before anything is written.
create function private.assert_keeps_owner(p_member public.clinic_members, p_new_status public.member_status, p_new_role public.clinic_role)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_member.role = 'clinic_owner' and p_member.status = 'active' and (p_new_status <> 'active' or p_new_role <> 'clinic_owner')
     and not exists (
       select 1 from public.clinic_members m
       where m.clinic_id = p_member.clinic_id and m.role = 'clinic_owner' and m.status = 'active' and m.id <> p_member.id) then
    raise exception using errcode = 'P0001', message = 'LAST_OWNER', detail = 'a clinic must keep at least one active owner';
  end if;
end;
$$;
revoke all on function private.assert_keeps_owner(public.clinic_members, public.member_status, public.clinic_role) from public, anon, authenticated;

-- A staff account: a member of a clinic, or a platform admin.
create function private.is_staff_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.clinic_members m where m.user_id = p_user_id)
      or exists (select 1 from public.platform_admins a where a.user_id = p_user_id);
$$;
revoke all on function private.is_staff_account(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The directory gains the "blocked" flag (same function as 0040, one more column)
-- ---------------------------------------------------------------------------
drop function public.platform_search_users(text, text, text, integer, integer);
create function public.platform_search_users(
  p_query  text    default null,
  p_role   text    default null,
  p_status text    default null,
  p_limit  integer default 25,
  p_offset integer default 0)
returns table (
  user_id uuid, full_name text, email text, is_platform_admin boolean, account_status text,
  clinics integer, roles text[], last_sign_in_at timestamptz, created_at timestamptz, total_count integer, blocked boolean)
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
     or (p_status is not null and p_status not in ('active', 'suspended', 'inactive', 'blocked')) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'user search';
  end if;

  return query
  with people as (
    select u.id as u_id, nullif(up.full_name, '') as u_name, u.email::text as u_email,
           u.last_sign_in_at as u_last, u.created_at as u_created,
           exists (select 1 from public.platform_admins a where a.user_id = u.id and a.revoked_at is null) as u_admin,
           coalesce(u.banned_until > now(), false) as u_blocked,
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
           case when p.u_blocked then 'blocked'
                when p.u_admin or p.n_active > 0 then 'active'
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
  select f.u_id, f.u_name, f.u_email, f.u_admin, f.u_status, f.n_active, f.u_roles, f.u_last, f.u_created, f.total, f.u_blocked
  from filtered f
  order by f.u_created desc, f.u_id
  offset v_offset limit v_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- One account
-- ---------------------------------------------------------------------------
create function public.platform_get_user(p_user_id uuid)
returns table (
  user_id uuid, full_name text, email text, phone text, locale text, is_platform_admin boolean, blocked boolean,
  last_sign_in_at timestamptz, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  if p_user_id is null or not private.is_staff_account(p_user_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return query
  select u.id, nullif(up.full_name, ''), u.email::text, up.phone_e164, up.locale,
         exists (select 1 from public.platform_admins a where a.user_id = u.id and a.revoked_at is null),
         coalesce(u.banned_until > now(), false), u.last_sign_in_at, u.created_at
  from auth.users u
  left join public.user_profiles up on up.id = u.id
  where u.id = p_user_id;
end;
$$;

-- The account's memberships: clinic, role and status (organization data; no patient row).
create function public.platform_user_memberships(p_user_id uuid)
returns table (
  member_id uuid, clinic_id uuid, clinic_name text, clinic_status public.clinic_status, role public.clinic_role,
  status public.member_status, joined_at timestamptz, status_changed_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  if p_user_id is null or not private.is_staff_account(p_user_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return query
  select m.id, m.clinic_id, c.display_name, c.status, m.role, m.status, m.joined_at, m.status_changed_at
  from public.clinic_members m
  join public.clinics c on c.id = m.clinic_id
  where m.user_id = p_user_id
  order by (m.status = 'active') desc, c.display_name, m.id;
end;
$$;

-- What the platform did to the account, with the reasons (admin-written, never patient data).
create function public.platform_user_history(p_user_id uuid, p_limit integer default 50)
returns table (log_id bigint, occurred_at timestamptz, action text, actor_name text, clinic_name text, reason text, change_from text, change_to text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  if coalesce(p_limit, 50) not between 1 and 200 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'history limit';
  end if;
  if p_user_id is null or not private.is_staff_account(p_user_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return query
  select l.id, l.occurred_at, l.action, coalesce(nullif(up.full_name, ''), u.email::text), c.display_name,
         l.metadata ->> 'reason', l.metadata ->> 'from', l.metadata ->> 'to'
  from public.audit_logs l
  left join public.user_profiles up on up.id = l.actor_user_id
  left join auth.users u on u.id = l.actor_user_id
  left join public.clinics c on c.id = l.clinic_id
  where l.entity_type = 'user_accounts' and l.entity_id = p_user_id
  order by l.occurred_at desc, l.id desc
  limit coalesce(p_limit, 50);
end;
$$;

-- ---------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------
-- Sign-in blocked or allowed again, everywhere. A blocked account's open sessions end now (a token
-- already issued still lives until it expires, at most an hour).
create function public.platform_set_user_blocked(p_user_id uuid, p_blocked boolean, p_reason text)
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
end;
$$;

-- One membership: active, suspended or removed. Locks the clinic first (as the clinic's own commands do),
-- so the last-owner check sees committed state.
create function public.platform_set_member_status(p_member_id uuid, p_status public.member_status, p_reason text)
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
end;
$$;

-- One membership's role (an active member only). The last-owner rule still applies.
create function public.platform_set_member_role(p_member_id uuid, p_role public.clinic_role, p_reason text)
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
  if p_role is null or v_reason is null or char_length(v_reason) not between 3 and 300 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'role change needs a reason';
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
  if v_member.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'MEMBER_NOT_ACTIVE';
  end if;
  if v_member.role = p_role then
    return;
  end if;
  perform private.assert_keeps_owner(v_member, v_member.status, p_role);
  update public.clinic_members set role = p_role where id = p_member_id;
  perform private.record_user_action(v_member.user_id, v_clinic, 'user_accounts.role_changed',
    jsonb_build_object('reason', v_reason, 'from', v_member.role, 'to', p_role));
end;
$$;

-- ---------------------------------------------------------------------------
-- The audit view lists the new entity (same function as 0041, one more entity)
-- ---------------------------------------------------------------------------
create or replace function public.platform_audit_search(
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
                                      'doctors', 'services', 'doctor_services', 'doctor_schedules', 'doctor_time_off', 'subscriptions',
                                      'subscription_payments', 'user_accounts'];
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

revoke all on function public.platform_search_users(text, text, text, integer, integer) from public, anon;
revoke all on function public.platform_get_user(uuid) from public, anon;
revoke all on function public.platform_user_memberships(uuid) from public, anon;
revoke all on function public.platform_user_history(uuid, integer) from public, anon;
revoke all on function public.platform_set_user_blocked(uuid, boolean, text) from public, anon;
revoke all on function public.platform_set_member_status(uuid, public.member_status, text) from public, anon;
revoke all on function public.platform_set_member_role(uuid, public.clinic_role, text) from public, anon;
grant execute on function public.platform_search_users(text, text, text, integer, integer) to authenticated;
grant execute on function public.platform_get_user(uuid) to authenticated;
grant execute on function public.platform_user_memberships(uuid) to authenticated;
grant execute on function public.platform_user_history(uuid, integer) to authenticated;
grant execute on function public.platform_set_user_blocked(uuid, boolean, text) to authenticated;
grant execute on function public.platform_set_member_status(uuid, public.member_status, text) to authenticated;
grant execute on function public.platform_set_member_role(uuid, public.clinic_role, text) to authenticated;
