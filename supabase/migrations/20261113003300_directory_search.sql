-- =============================================================================
-- SmartCabin 0033 — Doctor directory: availability computed in the background, search,
-- filters, sorting and pagination; a check that every scheduled job exists.
--
-- Why: public_list_directory_doctors() (0032) computed 14 days of free slots for every listed
-- doctor on each anonymous call, so anyone holding the public key could load the database
-- (analysis 2026-11-13, N1). The next free slot is now computed by a scheduled job into
-- private.directory_availability; the public functions only read it. Listing conditions
-- (clinic consent, online booking open, doctor and service bookable) are still read live, so a
-- doctor leaves the directory at once when they stop. The booking page always recomputes the
-- real slots, so a cached next slot is indicative only.
--
-- Availability shown to visitors (never inferred from an active account):
--   available  the job found a free online slot, it is still in the future, checked < 30 min ago
--   none       the job found no free online slot in the next 14 days, checked < 30 min ago
--   unknown    not computed yet, or the last check is too old: no claim either way
--
-- Scheduled jobs: migrations 0025–0030 schedule their jobs only when pg_cron already exists
-- (N2). private.ensure_job_schedules() (re)creates all of them, this one included, and is run
-- at the end of this migration; run it again after enabling pg_cron (and pg_net + Vault for the
-- notification dispatch).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Text folding for searches: lower case, no Latin accents, no Arabic diacritics or tatweel,
-- hamza forms of alef folded to alef, teh marbuta to heh, alef maksura to yeh.
-- Does not depend on the database collation (ASCII lower() only after folding).
-- ---------------------------------------------------------------------------
create function private.search_fold(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(
    lower(translate(
      regexp_replace(normalize(coalesce(p_text, ''), nfd), '[̀-ͯـً-ٰٟ]', '', 'g'),
      'ةى', 'هي')),
    '\s+', ' ', 'g'));
$$;
revoke all on function private.search_fold(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The doctors the directory may show right now (same rules as 0032, BR-P-04) and their
-- lowest online price.
-- ---------------------------------------------------------------------------
create function private.directory_listed_doctors()
returns table (doctor_id uuid, clinic_id uuid, min_price_mad numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.clinic_id, min(coalesce(ds.price_mad, sv.price_mad))
  from public.clinics c
  join public.clinic_settings st on st.clinic_id = c.id
  join public.doctors d          on d.clinic_id = c.id
  join public.doctor_services ds on ds.clinic_id = d.clinic_id and ds.doctor_id = d.id
  join public.services sv        on sv.clinic_id = ds.clinic_id and sv.id = ds.service_id
  where st.listed_in_directory
    and c.status = 'active'
    and private.online_booking_open(c.id)
    and d.status = 'active' and d.online_bookable
    and ds.is_active and ds.online_bookable
    and sv.status = 'active' and sv.online_bookable
  group by d.id, d.clinic_id;
$$;
revoke all on function private.directory_listed_doctors() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Cached next free online slot per listed doctor (written by the job only).
-- ---------------------------------------------------------------------------
create table private.directory_availability (
  doctor_id    uuid primary key references public.doctors (id) on delete cascade,
  next_slot_at timestamptz,
  checked_at   timestamptz not null
);
alter table private.directory_availability enable row level security;
comment on table private.directory_availability is
  'Next free online slot of each listed doctor, computed by private.refresh_directory_availability(); null = none in 14 days.';

-- First free online slot of a doctor in the next p_days local days, over every service they
-- offer online. Day by day, so the usual case (a slot today or tomorrow) costs one or two days.
create function private.next_online_slot(p_clinic_id uuid, p_doctor_id uuid, p_days integer default 14)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_next  timestamptz;
begin
  select (now() at time zone c.timezone)::date into v_today from public.clinics c where c.id = p_clinic_id;
  if v_today is null then
    return null;
  end if;
  for i in 0 .. greatest(coalesce(p_days, 14), 1) - 1 loop
    select min(fs.slot_starts_at) into v_next
    from public.doctor_services ds
    join public.services sv on sv.clinic_id = ds.clinic_id and sv.id = ds.service_id
    cross join lateral private.free_online_slots(p_clinic_id, p_doctor_id, ds.service_id, v_today + i, v_today + i) fs
    where ds.clinic_id = p_clinic_id and ds.doctor_id = p_doctor_id
      and ds.is_active and ds.online_bookable and sv.status = 'active' and sv.online_bookable;
    if v_next is not null then
      return v_next;
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function private.next_online_slot(uuid, uuid, integer) from public, anon, authenticated;

-- The job: forgets doctors no longer listed, then recomputes at most p_max doctors, the least
-- recently checked first. Returns the number of doctors checked.
create function private.refresh_directory_availability(p_max integer default 500)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row  record;
  v_done integer := 0;
begin
  delete from private.directory_availability a
  where not exists (select 1 from private.directory_listed_doctors() l where l.doctor_id = a.doctor_id);

  for v_row in
    select l.doctor_id, l.clinic_id
    from private.directory_listed_doctors() l
    left join private.directory_availability a on a.doctor_id = l.doctor_id
    order by a.checked_at nulls first, l.doctor_id
    limit greatest(coalesce(p_max, 500), 1)
  loop
    begin
      insert into private.directory_availability (doctor_id, next_slot_at, checked_at)
      values (v_row.doctor_id, private.next_online_slot(v_row.clinic_id, v_row.doctor_id, 14), clock_timestamp())
      on conflict (doctor_id) do update set next_slot_at = excluded.next_slot_at, checked_at = excluded.checked_at;
      v_done := v_done + 1;
    exception when raise_exception then
      -- The doctor stopped being bookable during the run: no claim about them. Anything else fails the run.
      if sqlerrm <> 'SERVICE_NOT_OFFERED' then
        raise;
      end if;
      delete from private.directory_availability a where a.doctor_id = v_row.doctor_id;
    end;
  end loop;
  return v_done;
end;
$$;
revoke all on function private.refresh_directory_availability(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public reads (anon): search with filters, sorting and pagination; filter values with counts.
-- They read the cache and small catalog tables only. Nothing about patients.
-- ---------------------------------------------------------------------------
drop function public.public_list_directory_doctors();

-- p_specialty: a specialty code, or 'autres' for doctors without one. p_city: compared without
-- case or accents. p_clinic: a clinic slug. p_within_days: only doctors with a known free slot
-- in that many days. p_sort: 'specialty' (grouping order: specialty, soonest slot, name),
-- 'name', or 'next_slot'. p_locale orders names and specialties in the reader's language.
create function public.public_search_directory(
  p_query       text    default null,
  p_specialty   text    default null,
  p_city        text    default null,
  p_clinic      text    default null,
  p_max_price   numeric default null,
  p_within_days integer default null,
  p_sort        text    default 'specialty',
  p_locale      text    default 'fr',
  p_limit       integer default 24,
  p_offset      integer default 0)
returns table (
  doctor_id uuid, doctor_name text, doctor_name_ar text,
  specialty_code text, specialty_name_fr text, specialty_name_ar text,
  clinic_slug text, clinic_name text, clinic_city text, clinic_address text, clinic_timezone text,
  min_price_mad numeric, availability text, next_slot_at timestamptz, checked_at timestamptz, total_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_sort   text    := coalesce(p_sort, 'specialty');
  v_locale text    := coalesce(p_locale, 'fr');
  v_limit  integer := coalesce(p_limit, 24);
  v_offset integer := coalesce(p_offset, 0);
  v_query  text    := nullif(private.search_fold(p_query), '');
  v_city   text    := nullif(private.search_fold(p_city), '');
  v_clinic text    := nullif(lower(btrim(coalesce(p_clinic, ''))), '');
  v_spec   text    := nullif(btrim(coalesce(p_specialty, '')), '');
begin
  if char_length(coalesce(p_query, '')) > 80 or char_length(coalesce(p_city, '')) > 80
     or char_length(coalesce(p_clinic, '')) > 80 or char_length(coalesce(p_specialty, '')) > 40
     or v_sort not in ('specialty', 'name', 'next_slot') or v_locale not in ('fr', 'ar')
     or v_limit not between 1 and 50 or v_offset not between 0 and 10000
     or (p_within_days is not null and p_within_days not between 1 and 14)
     or (p_max_price is not null and p_max_price not between 0 and 1000000) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'directory search';
  end if;

  return query
  with base as (
    select d.id as d_id, d.full_name as d_name, d.full_name_ar as d_name_ar,
           sp.code::text as sp_code, sp.name_fr as sp_fr, sp.name_ar as sp_ar,
           c.slug::text as c_slug, c.display_name as c_name, c.city as c_city, c.address_line as c_address,
           c.timezone as c_tz, l.min_price_mad as price,
           case when a.checked_at is null or a.checked_at < now() - interval '30 minutes' then 'unknown'
                when a.next_slot_at is null then 'none'
                when a.next_slot_at <= now() then 'unknown'
                else 'available' end as avail,
           a.next_slot_at as raw_next, a.checked_at as checked
    from private.directory_listed_doctors() l
    join public.doctors d   on d.id = l.doctor_id
    join public.clinics c   on c.id = l.clinic_id
    left join public.specialties sp on sp.id = d.specialty_id
    left join private.directory_availability a on a.doctor_id = l.doctor_id
  ),
  filtered as (
    select b.*, case when b.avail = 'available' then b.raw_next end as next_at
    from base b
    where (v_spec is null or (v_spec = 'autres' and b.sp_code is null) or b.sp_code = v_spec)
      and (v_city is null or private.search_fold(b.c_city) = v_city)
      and (v_clinic is null or b.c_slug = v_clinic)
      and (p_max_price is null or b.price <= p_max_price)
      and (p_within_days is null
           or (b.avail = 'available' and b.raw_next < now() + make_interval(days => p_within_days)))
      and (v_query is null
           or strpos(private.search_fold(concat_ws(' ', b.d_name, b.d_name_ar, b.sp_fr, b.sp_ar, b.c_name, b.c_city)), v_query) > 0)
  )
  select f.d_id, f.d_name, f.d_name_ar, f.sp_code, f.sp_fr, f.sp_ar, f.c_slug, f.c_name, f.c_city, f.c_address, f.c_tz,
         f.price, f.avail, f.next_at, f.checked, (count(*) over ())::integer
  from filtered f
  order by
    case when v_sort = 'specialty' then f.sp_code is null end,
    case when v_sort = 'specialty' then
      private.search_fold(case when v_locale = 'ar' then coalesce(f.sp_ar, f.sp_fr) else coalesce(f.sp_fr, f.sp_ar) end) end,
    case when v_sort in ('specialty', 'next_slot') then f.next_at is null end,
    case when v_sort in ('specialty', 'next_slot') then f.next_at end,
    private.search_fold(case when v_locale = 'ar' then coalesce(f.d_name_ar, f.d_name) else f.d_name end),
    f.d_id
  limit v_limit offset v_offset;
end;
$$;

-- Filter values with their number of listed doctors. kind = 'specialty' (code, or 'autres'),
-- 'city' (code = the city as entered), 'clinic' (code = slug, detail = city).
create function public.public_directory_facets()
returns table (kind text, code text, label_fr text, label_ar text, detail text, doctors integer)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select d.specialty_id, c.slug::text as c_slug, c.display_name as c_name, c.city as c_city
    from private.directory_listed_doctors() l
    join public.doctors d on d.id = l.doctor_id
    join public.clinics c on c.id = l.clinic_id
  )
  select 'specialty'::text, coalesce(sp.code::text, 'autres'), sp.name_fr, sp.name_ar, null::text, count(*)::integer
  from base b left join public.specialties sp on sp.id = b.specialty_id
  group by sp.code, sp.name_fr, sp.name_ar
  union all
  select 'city'::text, min(b.c_city), min(b.c_city), null::text, null::text, count(*)::integer
  from base b
  group by private.search_fold(b.c_city)
  union all
  select 'clinic'::text, b.c_slug, b.c_name, null::text, b.c_city, count(*)::integer
  from base b
  group by b.c_slug, b.c_name, b.c_city;
$$;

revoke all on function public.public_search_directory(text, text, text, text, numeric, integer, text, text, integer, integer) from public;
revoke all on function public.public_directory_facets() from public;
grant execute on function public.public_search_directory(text, text, text, text, numeric, integer, text, text, integer, integer) to anon, authenticated;
grant execute on function public.public_directory_facets() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Scheduled jobs (N2): the full list in one place, an idempotent (re)scheduler and a status read.
-- ---------------------------------------------------------------------------
create function private.expected_jobs()
returns table (job_name text, schedule text, command text, needs_net boolean)
language sql
immutable
set search_path = ''
as $$
  values
    ('smartcabin-duration-stats',         '30 2 * * *',   'select private.rebuild_consultation_duration_stats()', false),
    ('smartcabin-overdue-estimates',      '* * * * *',    'select private.refresh_overdue_estimates()',          false),
    ('smartcabin-close-stale-sessions',   '10 0 * * *',   'select private.close_stale_sessions()',               false),
    ('smartcabin-plan-notifications',     '* * * * *',    'select private.plan_notifications()',                 false),
    ('smartcabin-dispatch-notifications', '* * * * *',    'select private.call_dispatch()',                      true),
    ('smartcabin-subscription-states',    '15 1 * * *',   'select private.refresh_subscription_states()',        false),
    ('smartcabin-expire-pending',         '*/10 * * * *', 'select private.expire_pending_appointments()',        false),
    ('smartcabin-directory-availability', '*/2 * * * *',  'select private.refresh_directory_availability()',     false);
$$;
revoke all on function private.expected_jobs() from public, anon, authenticated;

-- Creates or updates every job (pg_cron updates a job scheduled again under the same name).
-- state: scheduled | pg_cron_missing | pg_net_or_vault_missing.
create function private.ensure_job_schedules()
returns table (job_name text, state text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_job  record;
  v_cron boolean := exists (select 1 from pg_namespace where nspname = 'cron');
  v_net  boolean := exists (select 1 from pg_namespace where nspname = 'net')
                    and exists (select 1 from pg_namespace where nspname = 'vault');
begin
  for v_job in select * from private.expected_jobs() loop
    job_name := v_job.job_name;
    if not v_cron then
      state := 'pg_cron_missing';
    elsif v_job.needs_net and not v_net then
      state := 'pg_net_or_vault_missing';
    else
      perform cron.schedule(v_job.job_name, v_job.schedule, v_job.command);
      state := 'scheduled';
    end if;
    return next;
  end loop;
end;
$$;
revoke all on function private.ensure_job_schedules() from public, anon, authenticated;

-- What is actually scheduled, for a health check (deployment, platform administration).
create function private.job_schedule_status()
returns table (job_name text, expected_schedule text, scheduled boolean, active boolean, actual_schedule text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from pg_namespace where nspname = 'cron') then
    return query select e.job_name, e.schedule, false, false, null::text from private.expected_jobs() e;
    return;
  end if;
  return query
  select e.job_name, e.schedule, j.jobid is not null, coalesce(j.active, false), j.schedule::text
  from private.expected_jobs() e
  left join cron.job j on j.jobname = e.job_name;
end;
$$;
revoke all on function private.job_schedule_status() from public, anon, authenticated;

-- Fill the cache once and schedule the jobs where pg_cron exists.
do $$
begin
  perform private.refresh_directory_availability();
  perform private.ensure_job_schedules();
end;
$$;
