-- =============================================================================
-- SmartCabin 0042 — Support center: tickets from clinics, handled by the platform.
--
--   support_tickets         one conversation: subject, category, priority, status, assignee
--   support_messages        its messages; a platform message can be an internal note (never shown
--                           to the clinic). Append-only.
--   support_ticket_events   the history: creation, status, priority and assignee changes, with who
--                           and when (the resolution history). Append-only.
--
-- Access is by functions only: the three tables have RLS on, no policy and no grant, so neither the
-- clinic nor a platform admin reads a row directly.
--   * Clinic side (owner and admin of a clinic, MFA, also when the clinic is suspended or its
--     subscription expired: that is when it most needs to write): support_open_ticket,
--     support_reply, support_list_tickets, support_get_thread. The clinic never sees the priority,
--     the assignee, the internal notes or the name of the platform person who answered.
--   * Platform side (platform admin with MFA): platform_search_support_tickets,
--     platform_get_support_ticket, platform_support_thread, platform_support_events,
--     platform_support_summary, platform_update_support_ticket, platform_support_reply,
--     platform_list_admins.
-- Tickets carry no patient data by rule: a free text of at most 2,000 characters, no attachment,
-- and the forms say so. Rate limit: 10 tickets per clinic per hour.
-- =============================================================================

create table public.support_tickets (
  id           uuid primary key default gen_random_uuid(),
  number       bigint generated always as identity,
  clinic_id    uuid not null references public.clinics (id),
  subject      text not null,
  category     text not null default 'other',
  priority     text not null default 'normal',
  status       text not null default 'open',
  requester_id uuid not null references auth.users (id),
  assignee_id  uuid references auth.users (id),
  resolved_at  timestamptz,
  closed_at    timestamptz,
  version      integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint support_tickets_number_key unique (number),
  constraint support_tickets_clinic_id_id_key unique (clinic_id, id),
  constraint support_tickets_subject check (char_length(btrim(subject)) between 3 and 120),
  constraint support_tickets_category check (category in ('billing', 'technical', 'account', 'feature', 'other')),
  constraint support_tickets_priority check (priority in ('low', 'normal', 'high', 'urgent')),
  constraint support_tickets_status check (status in ('open', 'in_progress', 'waiting_clinic', 'resolved', 'closed')),
  constraint support_tickets_closed_coherent check ((status = 'closed') = (closed_at is not null)),
  constraint support_tickets_version check (version >= 1)
);
comment on table public.support_tickets is 'Support center. Read and written through functions only; no patient data by rule.';
create index support_tickets_clinic_idx on public.support_tickets (clinic_id, created_at desc);
create index support_tickets_active_idx on public.support_tickets (status, priority, created_at) where status not in ('resolved', 'closed');
create index support_tickets_assignee_idx on public.support_tickets (assignee_id) where assignee_id is not null;
create trigger support_tickets_set_updated_at before update on public.support_tickets
  for each row execute function private.set_updated_at();
create trigger support_tickets_tenant_immutable before update on public.support_tickets
  for each row execute function private.forbid_clinic_id_change();

create table public.support_messages (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null,
  clinic_id   uuid not null,
  author_id   uuid not null references auth.users (id),
  side        text not null,
  is_internal boolean not null default false,
  body        text not null,
  -- clock_timestamp: messages of one transaction keep their order.
  created_at  timestamptz not null default clock_timestamp(),
  constraint support_messages_ticket_fk foreign key (clinic_id, ticket_id) references public.support_tickets (clinic_id, id),
  constraint support_messages_side check (side in ('clinic', 'platform')),
  constraint support_messages_body check (char_length(btrim(body)) between 1 and 2000),
  -- An internal note is the platform's alone.
  constraint support_messages_internal_side check (not is_internal or side = 'platform')
);
create index support_messages_ticket_idx on public.support_messages (ticket_id, created_at);
create trigger support_messages_append_only before update or delete on public.support_messages
  for each row execute function private.forbid_mutation();

create table public.support_ticket_events (
  id         bigint generated always as identity primary key,
  ticket_id  uuid not null,
  clinic_id  uuid not null,
  actor_id   uuid references auth.users (id),
  side       text not null,
  kind       text not null,
  from_value text,
  to_value   text,
  created_at timestamptz not null default now(),
  constraint support_events_ticket_fk foreign key (clinic_id, ticket_id) references public.support_tickets (clinic_id, id),
  constraint support_events_side check (side in ('clinic', 'platform')),
  constraint support_events_kind check (kind in ('created', 'status', 'priority', 'assignee'))
);
create index support_events_ticket_idx on public.support_ticket_events (ticket_id, id);
create trigger support_events_append_only before update or delete on public.support_ticket_events
  for each row execute function private.forbid_mutation();

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_ticket_events enable row level security;
revoke all on public.support_tickets, public.support_messages, public.support_ticket_events from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
-- The clinic's owner or admin, active, MFA satisfied, clinic not closed.
create function private.require_support_access(p_clinic_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
       select 1
       from public.clinic_members m
       join public.clinics c on c.id = m.clinic_id
       where m.clinic_id = p_clinic_id and m.user_id = auth.uid() and m.status = 'active'
         and m.role in ('clinic_owner', 'clinic_admin') and c.status <> 'closed'
         and (not private.role_requires_mfa(m.role) or private.session_aal() = 'aal2')) then
    raise exception using errcode = '42501', message = 'FORBIDDEN', detail = 'support access';
  end if;
end;
$$;

-- The clinic of a ticket the caller may reach; a missing ticket and someone else's look the same.
create function private.require_support_ticket(p_ticket_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic uuid;
begin
  select t.clinic_id into v_clinic from public.support_tickets t where t.id = p_ticket_id;
  if v_clinic is null or not exists (
       select 1
       from public.clinic_members m
       join public.clinics c on c.id = m.clinic_id
       where m.clinic_id = v_clinic and m.user_id = auth.uid() and m.status = 'active'
         and m.role in ('clinic_owner', 'clinic_admin') and c.status <> 'closed'
         and (not private.role_requires_mfa(m.role) or private.session_aal() = 'aal2')) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return v_clinic;
end;
$$;

revoke all on function private.require_support_access(uuid) from public, anon, authenticated;
revoke all on function private.require_support_ticket(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Clinic side
-- ---------------------------------------------------------------------------
create function public.support_open_ticket(p_clinic_id uuid, p_subject text, p_category text, p_body text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_subject text := btrim(p_subject);
  v_body    text := btrim(p_body);
  v_id      uuid;
begin
  perform private.require_support_access(p_clinic_id);
  if v_subject is null or char_length(v_subject) not between 3 and 120
     or p_category is null or p_category not in ('billing', 'technical', 'account', 'feature', 'other')
     or v_body is null or char_length(v_body) not between 1 and 2000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'ticket';
  end if;
  perform 1 from public.clinics c where c.id = p_clinic_id for update;
  if (select count(*) from public.support_tickets t where t.clinic_id = p_clinic_id and t.created_at > now() - interval '1 hour') >= 10 then
    raise exception using errcode = 'P0001', message = 'RATE_LIMITED', detail = 'support tickets';
  end if;

  insert into public.support_tickets (clinic_id, subject, category, requester_id)
  values (p_clinic_id, v_subject, p_category, auth.uid())
  returning id into v_id;
  insert into public.support_messages (ticket_id, clinic_id, author_id, side, body) values (v_id, p_clinic_id, auth.uid(), 'clinic', v_body);
  insert into public.support_ticket_events (ticket_id, clinic_id, actor_id, side, kind, to_value) values (v_id, p_clinic_id, auth.uid(), 'clinic', 'created', 'open');
  return v_id;
end;
$$;

-- A clinic reply on a ticket waiting for it, or already resolved, puts the ticket back to "open".
create function public.support_reply(p_ticket_id uuid, p_body text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_clinic uuid := private.require_support_ticket(p_ticket_id);
  v_body   text := btrim(p_body);
  v_status text;
begin
  if v_body is null or char_length(v_body) not between 1 and 2000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'message';
  end if;
  select t.status into v_status from public.support_tickets t where t.id = p_ticket_id for update;
  if v_status = 'closed' then
    raise exception using errcode = 'P0001', message = 'TICKET_CLOSED';
  end if;
  insert into public.support_messages (ticket_id, clinic_id, author_id, side, body) values (p_ticket_id, v_clinic, auth.uid(), 'clinic', v_body);
  if v_status in ('waiting_clinic', 'resolved') then
    update public.support_tickets t set status = 'open', resolved_at = null, version = t.version + 1 where t.id = p_ticket_id;
    insert into public.support_ticket_events (ticket_id, clinic_id, actor_id, side, kind, from_value, to_value)
    values (p_ticket_id, v_clinic, auth.uid(), 'clinic', 'status', v_status, 'open');
  else
    update public.support_tickets t set version = t.version + 1 where t.id = p_ticket_id;
  end if;
end;
$$;

create function public.support_list_tickets(p_clinic_id uuid)
returns table (ticket_id uuid, number bigint, subject text, category text, status text, created_at timestamptz, updated_at timestamptz, messages integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_support_access(p_clinic_id);
  return query
  select t.id, t.number, t.subject, t.category, t.status, t.created_at, t.updated_at,
         (select count(*)::integer from public.support_messages m where m.ticket_id = t.id and not m.is_internal)
  from public.support_tickets t
  where t.clinic_id = p_clinic_id
  order by (t.status in ('resolved', 'closed')), t.updated_at desc
  limit 200;
end;
$$;

-- The conversation as the clinic may see it: no internal note, and the platform's people are "the SmartCabin team".
create function public.support_get_thread(p_ticket_id uuid)
returns table (
  ticket_id uuid, number bigint, subject text, category text, status text, created_at timestamptz, resolved_at timestamptz,
  message_id uuid, side text, author_name text, body text, message_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_clinic uuid := private.require_support_ticket(p_ticket_id);
begin
  return query
  select t.id, t.number, t.subject, t.category, t.status, t.created_at, t.resolved_at,
         m.id, m.side, case when m.side = 'clinic' then nullif(up.full_name, '') end, m.body, m.created_at
  from public.support_tickets t
  join public.support_messages m on m.ticket_id = t.id and not m.is_internal
  left join public.user_profiles up on up.id = m.author_id
  where t.id = p_ticket_id and t.clinic_id = v_clinic
  order by m.created_at, m.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Platform side
-- ---------------------------------------------------------------------------
create function public.platform_list_admins()
returns table (user_id uuid, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return query
  select a.user_id, coalesce(nullif(up.full_name, ''), u.email::text)
  from public.platform_admins a
  join auth.users u on u.id = a.user_id
  left join public.user_profiles up on up.id = a.user_id
  where a.revoked_at is null
  order by 2;
end;
$$;

create function public.platform_support_summary()
returns table (
  active integer, unassigned integer, urgent integer, mine integer, waiting_clinic integer, resolved_30d integer,
  avg_resolution_hours numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return query
  select (count(*) filter (where t.status in ('open', 'in_progress', 'waiting_clinic')))::integer,
         (count(*) filter (where t.status in ('open', 'in_progress', 'waiting_clinic') and t.assignee_id is null))::integer,
         (count(*) filter (where t.status in ('open', 'in_progress', 'waiting_clinic') and t.priority = 'urgent'))::integer,
         (count(*) filter (where t.status in ('open', 'in_progress', 'waiting_clinic') and t.assignee_id = auth.uid()))::integer,
         (count(*) filter (where t.status = 'waiting_clinic'))::integer,
         (count(*) filter (where t.resolved_at >= now() - interval '30 days'))::integer,
         (round(avg(extract(epoch from t.resolved_at - t.created_at) / 3600.0) filter (where t.resolved_at >= now() - interval '30 days'), 1))::numeric
  from public.support_tickets t;
end;
$$;

-- p_status: a status, or 'active' (open, in progress, waiting for the clinic). p_assignee: me | unassigned.
-- Active tickets first, urgent first, then the oldest first; closed ones last.
create function public.platform_search_support_tickets(
  p_query    text    default null,
  p_status   text    default null,
  p_priority text    default null,
  p_assignee text    default null,
  p_limit    integer default 25,
  p_offset   integer default 0)
returns table (
  ticket_id uuid, number bigint, subject text, category text, priority text, status text, clinic_id uuid, clinic_name text,
  requester_name text, assignee_id uuid, assignee_name text, created_at timestamptz, updated_at timestamptz,
  messages integer, total_count integer)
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
     or (p_status is not null and p_status not in ('active', 'open', 'in_progress', 'waiting_clinic', 'resolved', 'closed'))
     or (p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent'))
     or (p_assignee is not null and p_assignee not in ('me', 'unassigned')) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'ticket search';
  end if;

  return query
  with matched as (
    select t.id as t_id, t.number as t_number, t.subject as t_subject, t.category as t_cat, t.priority as t_prio, t.status as t_status,
           t.clinic_id as t_clinic, c.display_name as c_name, t.assignee_id as t_assignee, t.created_at as t_created, t.updated_at as t_updated,
           t.requester_id as t_requester,
           (count(*) over ())::integer as total
    from public.support_tickets t
    join public.clinics c on c.id = t.clinic_id
    where (p_status is null or t.status = p_status or (p_status = 'active' and t.status in ('open', 'in_progress', 'waiting_clinic')))
      and (p_priority is null or t.priority = p_priority)
      and (p_assignee is null or (p_assignee = 'me' and t.assignee_id = auth.uid()) or (p_assignee = 'unassigned' and t.assignee_id is null))
      and (v_query is null or strpos(private.search_fold(concat_ws(' ', t.subject, c.display_name, t.number::text)), v_query) > 0)
    order by (t.status in ('resolved', 'closed')),
             case t.priority when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 else 1 end desc,
             t.created_at, t.id
    offset v_offset limit v_limit
  )
  select m.t_id, m.t_number, m.t_subject, m.t_cat, m.t_prio, m.t_status, m.t_clinic, m.c_name,
         coalesce(nullif(rp.full_name, ''), ru.email::text), m.t_assignee, coalesce(nullif(ap.full_name, ''), au.email::text),
         m.t_created, m.t_updated, (select count(*)::integer from public.support_messages sm where sm.ticket_id = m.t_id), m.total
  from matched m
  left join public.user_profiles rp on rp.id = m.t_requester
  left join auth.users ru on ru.id = m.t_requester
  left join public.user_profiles ap on ap.id = m.t_assignee
  left join auth.users au on au.id = m.t_assignee
  order by (m.t_status in ('resolved', 'closed')),
           case m.t_prio when 'urgent' then 4 when 'high' then 3 when 'normal' then 2 else 1 end desc,
           m.t_created, m.t_id;
end;
$$;

create function public.platform_get_support_ticket(p_ticket_id uuid)
returns table (
  ticket_id uuid, number bigint, subject text, category text, priority text, status text, clinic_id uuid, clinic_name text,
  requester_name text, requester_email text, assignee_id uuid, assignee_name text, created_at timestamptz, updated_at timestamptz,
  resolved_at timestamptz, closed_at timestamptz, version integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  return query
  select t.id, t.number, t.subject, t.category, t.priority, t.status, t.clinic_id, c.display_name,
         nullif(rp.full_name, ''), ru.email::text, t.assignee_id, coalesce(nullif(ap.full_name, ''), au.email::text),
         t.created_at, t.updated_at, t.resolved_at, t.closed_at, t.version
  from public.support_tickets t
  join public.clinics c on c.id = t.clinic_id
  left join public.user_profiles rp on rp.id = t.requester_id
  left join auth.users ru on ru.id = t.requester_id
  left join public.user_profiles ap on ap.id = t.assignee_id
  left join auth.users au on au.id = t.assignee_id
  where t.id = p_ticket_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
end;
$$;

create function public.platform_support_thread(p_ticket_id uuid)
returns table (message_id uuid, side text, is_internal boolean, author_name text, body text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  if not exists (select 1 from public.support_tickets t where t.id = p_ticket_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return query
  select m.id, m.side, m.is_internal, coalesce(nullif(up.full_name, ''), u.email::text), m.body, m.created_at
  from public.support_messages m
  left join public.user_profiles up on up.id = m.author_id
  left join auth.users u on u.id = m.author_id
  where m.ticket_id = p_ticket_id
  order by m.created_at, m.id;
end;
$$;

create function public.platform_support_events(p_ticket_id uuid)
returns table (event_id bigint, side text, kind text, from_value text, to_value text, actor_name text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_platform_admin();
  if not exists (select 1 from public.support_tickets t where t.id = p_ticket_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return query
  select e.id, e.side, e.kind, e.from_value, e.to_value, coalesce(nullif(up.full_name, ''), u.email::text), e.created_at
  from public.support_ticket_events e
  left join public.user_profiles up on up.id = e.actor_id
  left join auth.users u on u.id = e.actor_id
  where e.ticket_id = p_ticket_id
  order by e.id;
end;
$$;

-- Status, priority and assignee in one call, each written to the history when it changes.
-- p_version: the version the page was read at (STALE_STATE if the ticket moved since).
-- p_assignee null leaves the assignee alone; p_unassign true removes it.
create function public.platform_update_support_ticket(
  p_ticket_id uuid,
  p_version   integer,
  p_status    text    default null,
  p_priority  text    default null,
  p_assignee  uuid    default null,
  p_unassign  boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  if (p_status is not null and p_status not in ('open', 'in_progress', 'waiting_clinic', 'resolved', 'closed'))
     or (p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent'))
     or (p_assignee is not null and coalesce(p_unassign, false)) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'ticket update';
  end if;
  select * into v_t from public.support_tickets t where t.id = p_ticket_id for update;
  if v_t.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if p_version is distinct from v_t.version then
    raise exception using errcode = 'P0001', message = 'STALE_STATE';
  end if;
  if v_t.status = 'closed' then
    raise exception using errcode = 'P0001', message = 'TICKET_CLOSED';
  end if;
  if p_assignee is not null and not exists (select 1 from public.platform_admins a where a.user_id = p_assignee and a.revoked_at is null) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'assignee';
  end if;
  -- Closed is final; resolved can only be reopened or closed.
  if p_status is not null and p_status <> v_t.status and v_t.status = 'resolved' and p_status not in ('open', 'closed') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'status transition';
  end if;

  if p_status is not null and p_status <> v_t.status then
    insert into public.support_ticket_events (ticket_id, clinic_id, actor_id, side, kind, from_value, to_value)
    values (v_t.id, v_t.clinic_id, auth.uid(), 'platform', 'status', v_t.status, p_status);
  end if;
  if p_priority is not null and p_priority <> v_t.priority then
    insert into public.support_ticket_events (ticket_id, clinic_id, actor_id, side, kind, from_value, to_value)
    values (v_t.id, v_t.clinic_id, auth.uid(), 'platform', 'priority', v_t.priority, p_priority);
  end if;
  if (p_assignee is not null and p_assignee is distinct from v_t.assignee_id) or (coalesce(p_unassign, false) and v_t.assignee_id is not null) then
    insert into public.support_ticket_events (ticket_id, clinic_id, actor_id, side, kind, from_value, to_value)
    values (v_t.id, v_t.clinic_id, auth.uid(), 'platform', 'assignee', v_t.assignee_id::text, case when coalesce(p_unassign, false) then null else p_assignee::text end);
  end if;

  update public.support_tickets t
     set status = coalesce(p_status, t.status),
         priority = coalesce(p_priority, t.priority),
         assignee_id = case when coalesce(p_unassign, false) then null else coalesce(p_assignee, t.assignee_id) end,
         resolved_at = case when coalesce(p_status, t.status) in ('resolved', 'closed') then coalesce(t.resolved_at, now())
                            when p_status is not null then null else t.resolved_at end,
         closed_at = case when coalesce(p_status, t.status) = 'closed' then coalesce(t.closed_at, now()) else t.closed_at end,
         version = t.version + 1
   where t.id = v_t.id;
end;
$$;

-- A public answer goes to the clinic and puts an open or in-progress ticket "waiting for the clinic";
-- an internal note is never shown to the clinic and changes nothing else.
create function public.platform_support_reply(p_ticket_id uuid, p_body text, p_internal boolean default false)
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
end;
$$;

revoke all on function public.support_open_ticket(uuid, text, text, text) from public, anon;
revoke all on function public.support_reply(uuid, text) from public, anon;
revoke all on function public.support_list_tickets(uuid) from public, anon;
revoke all on function public.support_get_thread(uuid) from public, anon;
revoke all on function public.platform_list_admins() from public, anon;
revoke all on function public.platform_support_summary() from public, anon;
revoke all on function public.platform_search_support_tickets(text, text, text, text, integer, integer) from public, anon;
revoke all on function public.platform_get_support_ticket(uuid) from public, anon;
revoke all on function public.platform_support_thread(uuid) from public, anon;
revoke all on function public.platform_support_events(uuid) from public, anon;
revoke all on function public.platform_update_support_ticket(uuid, integer, text, text, uuid, boolean) from public, anon;
revoke all on function public.platform_support_reply(uuid, text, boolean) from public, anon;
grant execute on function public.support_open_ticket(uuid, text, text, text) to authenticated;
grant execute on function public.support_reply(uuid, text) to authenticated;
grant execute on function public.support_list_tickets(uuid) to authenticated;
grant execute on function public.support_get_thread(uuid) to authenticated;
grant execute on function public.platform_list_admins() to authenticated;
grant execute on function public.platform_support_summary() to authenticated;
grant execute on function public.platform_search_support_tickets(text, text, text, text, integer, integer) to authenticated;
grant execute on function public.platform_get_support_ticket(uuid) to authenticated;
grant execute on function public.platform_support_thread(uuid) to authenticated;
grant execute on function public.platform_support_events(uuid) to authenticated;
grant execute on function public.platform_update_support_ticket(uuid, integer, text, text, uuid, boolean) to authenticated;
grant execute on function public.platform_support_reply(uuid, text, boolean) to authenticated;
