-- =============================================================================
-- SmartCabin 0041 — Subscription payments and refunds (platform finance).
--
-- Until now a subscription payment was only "marked" (platform_mark_subscription_paid moved the
-- paid period) and left no record. This migration adds the record, and nothing else:
--   * public.subscription_payments: what the clinic paid SmartCabin, and what was refunded.
--     Append-only (a correction is a refund plus a new payment, like the clinics' invoices),
--     audited by the generic row trigger (field names only, never amounts), RLS on.
--     Not to be confused with public.payments, which holds patients' payments to a clinic.
--   * platform functions (platform admin with MFA, private.require_platform_admin):
--       platform_record_subscription_payment   records a payment, optionally extending the paid period
--       platform_refund_subscription_payment   records a (partial) refund of a payment
--       platform_search_subscription_payments  list with filters and pages
--       platform_finance_summary               month and year comparisons, refunds, outstanding
--       platform_revenue_by_month              the last N months
--   * platform_audit_search lists the new entity too.
-- A clinic's owner, admin or accountant (subscription.view) reads their own clinic's payments.
-- Amounts are in MAD, two decimals; dates are Africa/Casablanca calendar dates. Payment data is
-- organization data: no card number or bank account is ever stored, only a free reference.
-- =============================================================================

create table public.subscription_payments (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics (id),
  subscription_id uuid not null,
  kind            text not null default 'payment',
  amount_mad      numeric(12, 2) not null,
  method          text not null,
  reference       text,
  paid_on         date not null,
  refund_of       uuid references public.subscription_payments (id),
  note            text,
  recorded_by     uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  constraint subscription_payments_subscription_fk foreign key (clinic_id, subscription_id)
    references public.subscriptions (clinic_id, id),
  constraint subscription_payments_kind check (kind in ('payment', 'refund')),
  constraint subscription_payments_amount check (amount_mad > 0 and amount_mad <= 1000000),
  constraint subscription_payments_method check (method in ('bank_transfer', 'cash', 'cheque', 'card', 'other')),
  constraint subscription_payments_reference check (reference is null or char_length(reference) between 1 and 80),
  constraint subscription_payments_note check (note is null or char_length(note) <= 300),
  -- A refund points at the payment it returns; a payment never does.
  constraint subscription_payments_refund_link check ((kind = 'refund') = (refund_of is not null))
);
comment on table public.subscription_payments is
  'Platform finance: payments received from clinics for their subscription, and refunds. Append-only. Not the patients'' payments (public.payments).';
create index subscription_payments_clinic_idx on public.subscription_payments (clinic_id, paid_on desc);
create index subscription_payments_paid_on_idx on public.subscription_payments (paid_on desc);
create index subscription_payments_refund_of_idx on public.subscription_payments (refund_of) where refund_of is not null;
-- One reference per clinic: the same bank transfer cannot be recorded twice.
create unique index subscription_payments_reference_key on public.subscription_payments (clinic_id, lower(reference))
  where kind = 'payment' and reference is not null;

create trigger subscription_payments_append_only
  before update or delete on public.subscription_payments
  for each row execute function private.forbid_mutation();
create trigger subscription_payments_audit
  after insert on public.subscription_payments
  for each row execute function private.audit_row_change();

alter table public.subscription_payments enable row level security;
revoke all on public.subscription_payments from anon, authenticated;
grant select on public.subscription_payments to authenticated;
create policy subscription_payments_select on public.subscription_payments for select to authenticated
  using (clinic_id in (select private.clinics_with_permission('subscription.view')));

-- ---------------------------------------------------------------------------
-- Record a payment
-- ---------------------------------------------------------------------------
-- p_paid_until (optional, a local date): the same call extends the paid period, through the
-- existing platform_mark_subscription_paid, so the payment and the access it buys cannot drift
-- apart. The payment is attached to the clinic's subscription after that change.
create function public.platform_record_subscription_payment(
  p_clinic_id  uuid,
  p_amount     numeric,
  p_method     text,
  p_paid_on    date,
  p_reference  text default null,
  p_note       text default null,
  p_paid_until date default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today  date := (now() at time zone 'Africa/Casablanca')::date;
  v_amount numeric(12, 2) := round(p_amount, 2);
  v_ref    text := nullif(btrim(p_reference), '');
  v_note   text := nullif(btrim(p_note), '');
  v_sub    public.subscriptions;
  v_id     uuid;
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  if v_amount is null or v_amount <= 0 or v_amount > 1000000
     or p_method is null or p_method not in ('bank_transfer', 'cash', 'cheque', 'card', 'other')
     or p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 730
     or (v_ref is not null and char_length(v_ref) > 80) or (v_note is not null and char_length(v_note) > 300) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'subscription payment';
  end if;
  if not exists (select 1 from public.clinics c where c.id = p_clinic_id for update) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  if v_ref is not null and exists (
       select 1 from public.subscription_payments sp
       where sp.clinic_id = p_clinic_id and sp.kind = 'payment' and lower(sp.reference) = lower(v_ref)) then
    raise exception using errcode = 'P0001', message = 'DUPLICATE', detail = 'payment reference';
  end if;

  if p_paid_until is not null then
    perform public.platform_mark_subscription_paid(p_clinic_id, p_paid_until, v_note);
  end if;
  v_sub := private.current_subscription(p_clinic_id);
  if v_sub.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND', detail = 'no subscription';
  end if;

  insert into public.subscription_payments (clinic_id, subscription_id, kind, amount_mad, method, reference, paid_on, note, recorded_by)
  values (p_clinic_id, v_sub.id, 'payment', v_amount, p_method, v_ref, p_paid_on, v_note, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Refund (whole or part) of a payment
-- ---------------------------------------------------------------------------
create function public.platform_refund_subscription_payment(p_payment_id uuid, p_amount numeric, p_reason text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today    date := (now() at time zone 'Africa/Casablanca')::date;
  v_amount   numeric(12, 2) := round(p_amount, 2);
  v_reason   text := nullif(btrim(p_reason), '');
  v_payment  public.subscription_payments;
  v_refunded numeric(12, 2);
  v_id       uuid;
begin
  perform private.require_platform_admin();
  perform set_config('smartcabin.actor_type', 'platform_admin', true);
  if v_amount is null or v_amount <= 0 or v_reason is null or char_length(v_reason) not between 3 and 300 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'refund';
  end if;
  -- The payment's row is the lock that serializes concurrent refunds of the same payment.
  select * into v_payment from public.subscription_payments sp where sp.id = p_payment_id and sp.kind = 'payment' for update;
  if v_payment.id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  select coalesce(sum(r.amount_mad), 0) into v_refunded from public.subscription_payments r where r.refund_of = v_payment.id;
  if v_amount > v_payment.amount_mad - v_refunded then
    raise exception using errcode = 'P0001', message = 'REFUND_EXCEEDS_PAYMENT',
      detail = format('refundable %s', v_payment.amount_mad - v_refunded);
  end if;

  insert into public.subscription_payments (clinic_id, subscription_id, kind, amount_mad, method, paid_on, refund_of, note, recorded_by)
  values (v_payment.clinic_id, v_payment.subscription_id, 'refund', v_amount, v_payment.method, v_today, v_payment.id, v_reason, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payment list
-- ---------------------------------------------------------------------------
-- p_query: clinic name, slug or reference, without case or accents. p_kind: payment | refund.
-- Dates are paid_on (a refund's is the day it was recorded). Newest first.
create function public.platform_search_subscription_payments(
  p_query  text    default null,
  p_kind   text    default null,
  p_method text    default null,
  p_from   date    default null,
  p_to     date    default null,
  p_limit  integer default 25,
  p_offset integer default 0)
returns table (
  payment_id uuid, clinic_id uuid, clinic_name text, plan_code text, kind text, amount_mad numeric, method text,
  reference text, paid_on date, refund_of uuid, refunded_mad numeric, note text, recorded_by_name text,
  created_at timestamptz, total_count integer)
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
  if char_length(coalesce(p_query, '')) > 80 or v_limit not between 1 and 500 or v_offset not between 0 and 100000
     or (p_kind is not null and p_kind not in ('payment', 'refund'))
     or (p_method is not null and p_method not in ('bank_transfer', 'cash', 'cheque', 'card', 'other'))
     or (p_from is not null and p_to is not null and p_from > p_to) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'payment search';
  end if;

  return query
  with matched as (
    select sp.id as sp_id, sp.clinic_id as sp_clinic, c.display_name as c_name, pl.code as pl_code, sp.kind as sp_kind,
           sp.amount_mad as sp_amount, sp.method as sp_method, sp.reference as sp_ref, sp.paid_on as sp_paid, sp.refund_of as sp_of,
           case when sp.kind = 'payment'
                then (select coalesce(sum(r.amount_mad), 0) from public.subscription_payments r where r.refund_of = sp.id) end as sp_refunded,
           sp.note as sp_note, sp.created_at as sp_created, sp.recorded_by as sp_by,
           (count(*) over ())::integer as total
    from public.subscription_payments sp
    join public.clinics c on c.id = sp.clinic_id
    join public.subscriptions s on s.id = sp.subscription_id
    join public.subscription_plans pl on pl.id = s.plan_id
    where (p_kind is null or sp.kind = p_kind)
      and (p_method is null or sp.method = p_method)
      and (p_from is null or sp.paid_on >= p_from)
      and (p_to is null or sp.paid_on <= p_to)
      and (v_query is null or strpos(private.search_fold(concat_ws(' ', c.display_name, c.slug::text, sp.reference)), v_query) > 0)
    order by sp.paid_on desc, sp.created_at desc, sp.id
    offset v_offset limit v_limit
  )
  select m.sp_id, m.sp_clinic, m.c_name, m.pl_code, m.sp_kind, m.sp_amount, m.sp_method, m.sp_ref, m.sp_paid, m.sp_of,
         m.sp_refunded, m.sp_note, coalesce(nullif(up.full_name, ''), u.email::text), m.sp_created, m.total
  from matched m
  left join public.user_profiles up on up.id = m.sp_by
  left join auth.users u on u.id = m.sp_by
  order by m.sp_paid desc, m.sp_created desc, m.sp_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Comparisons
-- ---------------------------------------------------------------------------
-- Net = payments - refunds, by paid_on. "Year to date" covers 1 January to today; the previous
-- year's figure covers 1 January to the same calendar day, so the two are comparable.
-- Outstanding = clinics (not closed) whose current subscription is past due, and the monthly
-- price they owe (the same measure as platform_summary.past_due_mad).
create function public.platform_finance_summary()
returns table (
  net_this_month numeric, net_prev_month numeric, net_ytd numeric, net_prev_ytd numeric,
  refunds_this_month numeric, payments_count_this_month integer, outstanding_clinics integer, outstanding_mad numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Africa/Casablanca')::date;
  v_month date := date_trunc('month', (now() at time zone 'Africa/Casablanca'))::date;
  v_prev  date := (date_trunc('month', (now() at time zone 'Africa/Casablanca')) - interval '1 month')::date;
  v_year  date := date_trunc('year', (now() at time zone 'Africa/Casablanca'))::date;
  v_pyear date := (date_trunc('year', (now() at time zone 'Africa/Casablanca')) - interval '1 year')::date;
  v_pday  date := (v_today - interval '1 year')::date;
begin
  perform private.require_platform_admin();
  return query
  with money as (
    select sp.paid_on, case when sp.kind = 'payment' then sp.amount_mad else -sp.amount_mad end as signed, sp.kind
    from public.subscription_payments sp
  ),
  owed as (
    select coalesce(p.monthly_price_mad, 0) as price
    from public.clinics c
    left join lateral (select (private.current_subscription(c.id)).*) s on true
    left join public.subscription_plans p on p.id = s.plan_id
    where c.status <> 'closed' and s.status = 'past_due'
  )
  select
    (select coalesce(sum(signed) filter (where paid_on >= v_month and paid_on <= v_today), 0)::numeric(12, 2) from money),
    (select coalesce(sum(signed) filter (where paid_on >= v_prev and paid_on < v_month), 0)::numeric(12, 2) from money),
    (select coalesce(sum(signed) filter (where paid_on >= v_year and paid_on <= v_today), 0)::numeric(12, 2) from money),
    (select coalesce(sum(signed) filter (where paid_on >= v_pyear and paid_on <= v_pday), 0)::numeric(12, 2) from money),
    (select coalesce(sum(-signed) filter (where kind = 'refund' and paid_on >= v_month and paid_on <= v_today), 0)::numeric(12, 2) from money),
    (select (count(*) filter (where kind = 'payment' and paid_on >= v_month and paid_on <= v_today))::integer from money),
    (select count(*)::integer from owed),
    (select coalesce(sum(price), 0)::numeric(12, 2) from owed);
end;
$$;

create function public.platform_revenue_by_month(p_months integer default 12)
returns table (month date, payments numeric, refunds numeric, net numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_first date;
begin
  perform private.require_platform_admin();
  if coalesce(p_months, 12) not between 1 and 36 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'months';
  end if;
  v_first := (date_trunc('month', (now() at time zone 'Africa/Casablanca')) - make_interval(months => coalesce(p_months, 12) - 1))::date;
  return query
  select g.m::date,
         coalesce(sum(sp.amount_mad) filter (where sp.kind = 'payment'), 0)::numeric(12, 2),
         coalesce(sum(sp.amount_mad) filter (where sp.kind = 'refund'), 0)::numeric(12, 2),
         coalesce(sum(case when sp.kind = 'payment' then sp.amount_mad else -sp.amount_mad end), 0)::numeric(12, 2)
  from generate_series(v_first::timestamp, v_first::timestamp + make_interval(months => coalesce(p_months, 12) - 1), interval '1 month') as g(m)
  left join public.subscription_payments sp on sp.paid_on >= g.m::date and sp.paid_on < (g.m + interval '1 month')::date
  group by g.m
  order by g.m;
end;
$$;

-- ---------------------------------------------------------------------------
-- The audit view lists the new entity (same function as 0040, one more entity)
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
                                      'subscription_payments'];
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

revoke all on function public.platform_record_subscription_payment(uuid, numeric, text, date, text, text, date) from public, anon;
revoke all on function public.platform_refund_subscription_payment(uuid, numeric, text) from public, anon;
revoke all on function public.platform_search_subscription_payments(text, text, text, date, date, integer, integer) from public, anon;
revoke all on function public.platform_finance_summary() from public, anon;
revoke all on function public.platform_revenue_by_month(integer) from public, anon;
grant execute on function public.platform_record_subscription_payment(uuid, numeric, text, date, text, text, date) to authenticated;
grant execute on function public.platform_refund_subscription_payment(uuid, numeric, text) to authenticated;
grant execute on function public.platform_search_subscription_payments(text, text, text, date, date, integer, integer) to authenticated;
grant execute on function public.platform_finance_summary() to authenticated;
grant execute on function public.platform_revenue_by_month(integer) to authenticated;
