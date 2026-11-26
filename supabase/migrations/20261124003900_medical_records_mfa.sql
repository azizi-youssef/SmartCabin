-- SmartCabin — migration 0039: MFA per permission; the medical record requires it for every role.
--
-- Why: the doctor role works with an aal1 session (MFA optional, RBAC_PERMISSION_MATRIX §5), yet it
-- reads and writes the medical record of its own patients: diagnoses, prescriptions (migration 0035).
-- Until now only roles were held to aal2 (owner, admin, accountant). The 🔐 marks of the matrix were
-- met only because no other role held those permissions.
--
-- What:
--   * permissions.requires_mfa: a permission marked 🔐 needs an aal2 session, whatever the role. Set
--     for the eight 🔐 permissions of RBAC_PERMISSION_MATRIX §3 (tests/db/rbac.test.ts compares them);
--   * private.clinics_with_permission(), used by every RLS policy and command: adds that condition.
--     Body of migration 0029 otherwise unchanged;
--   * private.require_permission(): answers MFA_REQUIRED, not FORBIDDEN, when only the session strength
--     is missing. Body of migration 0008 otherwise unchanged;
--   * public.get_my_clinic_access(): also returns mfa_locked_permissions, the permissions the caller's
--     role holds but that wait for an aal2 session, so the interface can offer MFA instead of hiding them.
--
-- Effect: only doctor-role members see a change. Without MFA they no longer see or write medical records;
-- their agenda, queue and patients are unchanged. Owners, admins and accountants were already on aal2.

alter table public.permissions add column requires_mfa boolean not null default false;

comment on column public.permissions.requires_mfa is
  'Needs an aal2 (MFA) session whatever the role (🔐 in RBAC_PERMISSION_MATRIX §3)';

update public.permissions
set requires_mfa = true
where key in ('clinic.close', 'ownership.transfer', 'legal.accept_clinic_dpa', 'patients.export',
              'medical_records.view', 'medical_records.write', 'invoices.void', 'payments.reverse');

do $$
begin
  if (select count(*) from public.permissions where requires_mfa) <> 8 then
    raise exception 'MIGRATION_0039: expected 8 permissions marked requires_mfa';
  end if;
end;
$$;

-- BR-P-01 (0029) plus BR-T-06: a role held to MFA, or a permission marked requires_mfa, needs aal2.
create or replace function private.clinics_with_permission(p_permission text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.clinic_id
  from public.clinic_members m
  join public.clinics c           on c.id = m.clinic_id
  join public.role_permissions rp on rp.role = m.role and rp.permission_key = p_permission
  join public.permissions p       on p.key = rp.permission_key
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and (c.status in ('active', 'pending_approval') or (c.status = 'suspended' and p.access = 'read'))
    and (p.access = 'read' or p.key = 'subscription.request_change' or not private.subscription_expired(c.id))
    and ((not private.role_requires_mfa(m.role) and not p.requires_mfa) or private.session_aal() = 'aal2');
$$;

-- First statement of every command function (RBAC_PERMISSION_MATRIX §6). MFA_REQUIRED when the role
-- holds the permission and only the session strength is missing.
create or replace function private.require_permission(p_clinic_id uuid, p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.clinic_role;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'UNAUTHENTICATED';
  end if;
  if private.has_permission(p_clinic_id, p_permission) then
    return;
  end if;
  v_role := private.member_role(p_clinic_id);
  if v_role is not null and private.session_aal() <> 'aal2'
     and exists (select 1
                 from public.role_permissions rp
                 join public.permissions p on p.key = rp.permission_key
                 where rp.role = v_role and rp.permission_key = p_permission
                   and (private.role_requires_mfa(v_role) or p.requires_mfa)) then
    raise exception using errcode = '42501', message = 'MFA_REQUIRED';
  end if;
  raise exception using errcode = '42501', message = 'FORBIDDEN', detail = p_permission;
end;
$$;

-- The caller's effective permissions in a clinic right now (0029), plus the permissions their role
-- holds that wait for an aal2 session. The database still checks every call.
drop function public.get_my_clinic_access(uuid);

create function public.get_my_clinic_access(p_clinic_id uuid)
returns table (permissions text[], read_only_reason text, mfa_locked_permissions text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_clinic_access(p_clinic_id);
  return query
  select coalesce(array(
           select rp.permission_key
           from public.clinic_members m
           join public.role_permissions rp on rp.role = m.role
           where m.clinic_id = p_clinic_id and m.user_id = (select auth.uid()) and m.status = 'active'
             and private.has_permission(p_clinic_id, rp.permission_key)
           order by rp.permission_key), '{}'::text[]),
         private.clinic_read_only_reason(p_clinic_id),
         coalesce(array(
           select rp.permission_key
           from public.clinic_members m
           join public.role_permissions rp on rp.role = m.role
           join public.permissions p       on p.key = rp.permission_key
           where m.clinic_id = p_clinic_id and m.user_id = (select auth.uid()) and m.status = 'active'
             and private.session_aal() <> 'aal2'
             and (p.requires_mfa or private.role_requires_mfa(m.role))
           order by rp.permission_key), '{}'::text[]);
end;
$$;

revoke all on function public.get_my_clinic_access(uuid) from public, anon;
grant execute on function public.get_my_clinic_access(uuid) to authenticated;
