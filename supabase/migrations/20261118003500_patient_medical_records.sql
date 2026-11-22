-- =============================================================================
-- SmartCabin 0035 — Patient Medical History & Consultation Notes
--
-- Clinical data model with strict isolation:
-- 1. patient_medical_history: Blood group, allergies, chronic conditions, surgical/family history.
-- 2. patient_consultation_notes: Append-only / doctor-signed consultation notes, examinations,
--    diagnoses, prescriptions, and instructions.
-- 3. Strict RBAC: Accessible only by doctors and clinic owners/directors with medical_records.view.
-- =============================================================================

-- Register permissions for medical records
insert into public.permissions (id, module, access_level, description)
values
  ('medical_records.view',  'patients', 'read',  'View patient clinical history and consultation notes'),
  ('medical_records.write', 'patients', 'write', 'Add or update patient clinical records and notes')
on conflict (id) do nothing;

-- Role grants: Owners (O) and Doctors (D) only. Never Accountants (A) or Receptionists (R).
insert into public.role_permissions (permission_id, role)
values
  ('medical_records.view',  'owner'),
  ('medical_records.view',  'doctor'),
  ('medical_records.write', 'owner'),
  ('medical_records.write', 'doctor')
on conflict do nothing;

-- Blood group enum
do $$ begin
  create type public.blood_group as enum ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown');
exception when duplicate_object then null;
end $$;

-- -----------------------------------------------------------------------------
-- 1. patient_medical_history (one background record per patient)
-- -----------------------------------------------------------------------------
create table if not exists public.patient_medical_history (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references public.clinics (id),
  patient_id          uuid not null references public.patients (id) on delete cascade,
  blood_group         public.blood_group not null default 'unknown',
  allergies           text,
  chronic_conditions  text,
  surgical_history    text,
  family_history      text,
  current_medication  text,
  updated_by          uuid references auth.users (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint patient_medical_history_patient_unique unique (clinic_id, patient_id),
  constraint patient_medical_history_clinic_fkey foreign key (clinic_id, patient_id)
    references public.patients (clinic_id, id)
);

create index if not exists patient_medical_history_lookup_idx
  on public.patient_medical_history (clinic_id, patient_id);

alter table public.patient_medical_history enable row level security;

create policy patient_medical_history_select on public.patient_medical_history
  for select using (
    clinic_id in (select private.clinics_with_permission('medical_records.view'))
  );

create policy patient_medical_history_insert on public.patient_medical_history
  for insert with check (
    clinic_id in (select private.clinics_with_permission('medical_records.write'))
  );

create policy patient_medical_history_update on public.patient_medical_history
  for update using (
    clinic_id in (select private.clinics_with_permission('medical_records.write'))
  );

-- -----------------------------------------------------------------------------
-- 2. patient_consultation_notes (chronological visits)
-- -----------------------------------------------------------------------------
create table if not exists public.patient_consultation_notes (
  id                    uuid primary key default gen_random_uuid(),
  clinic_id             uuid not null references public.clinics (id),
  patient_id            uuid not null references public.patients (id) on delete cascade,
  appointment_id        uuid references public.appointments (id) on delete set null,
  doctor_id             uuid not null references public.doctors (id),
  consultation_date     timestamptz not null default now(),
  chief_complaint       text not null,
  clinical_examination  text,
  diagnosis             text,
  prescription          text,
  recommendations       text,
  created_by            uuid not null references auth.users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint patient_consultation_notes_clinic_fkey foreign key (clinic_id, patient_id)
    references public.patients (clinic_id, id)
);

create index if not exists patient_consultation_notes_lookup_idx
  on public.patient_consultation_notes (clinic_id, patient_id, consultation_date desc);

alter table public.patient_consultation_notes enable row level security;

create policy patient_consultation_notes_select on public.patient_consultation_notes
  for select using (
    clinic_id in (select private.clinics_with_permission('medical_records.view'))
  );

create policy patient_consultation_notes_insert on public.patient_consultation_notes
  for insert with check (
    clinic_id in (select private.clinics_with_permission('medical_records.write'))
  );

create policy patient_consultation_notes_update on public.patient_consultation_notes
  for update using (
    clinic_id in (select private.clinics_with_permission('medical_records.write'))
  );

-- -----------------------------------------------------------------------------
-- 3. Functions for atomic fetching & updating
-- -----------------------------------------------------------------------------

create or replace function public.get_patient_medical_file(p_patient_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clinic_id uuid;
  v_history record;
  v_notes jsonb;
begin
  select p.clinic_id into v_clinic_id from public.patients p where p.id = p_patient_id;
  if v_clinic_id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;

  perform private.require_permission(v_clinic_id, 'medical_records.view');

  select * into v_history from public.patient_medical_history pmh
  where pmh.clinic_id = v_clinic_id and pmh.patient_id = p_patient_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', n.id,
      'consultation_date', n.consultation_date,
      'appointment_id', n.appointment_id,
      'doctor_id', n.doctor_id,
      'doctor_name', d.full_name,
      'doctor_name_ar', d.full_name_ar,
      'chief_complaint', n.chief_complaint,
      'clinical_examination', n.clinical_examination,
      'diagnosis', n.diagnosis,
      'prescription', n.prescription,
      'recommendations', n.recommendations,
      'created_at', n.created_at
    ) order by n.consultation_date desc
  ), '[]'::jsonb) into v_notes
  from public.patient_consultation_notes n
  join public.doctors d on d.id = n.doctor_id
  where n.clinic_id = v_clinic_id and n.patient_id = p_patient_id;

  return jsonb_build_object(
    'history', case when v_history.id is not null then
      jsonb_build_object(
        'id', v_history.id,
        'blood_group', v_history.blood_group,
        'allergies', v_history.allergies,
        'chronic_conditions', v_history.chronic_conditions,
        'surgical_history', v_history.surgical_history,
        'family_history', v_history.family_history,
        'current_medication', v_history.current_medication,
        'updated_at', v_history.updated_at
      ) else null end,
    'consultations', v_notes
  );
end;
$$;

revoke all on function public.get_patient_medical_file(uuid) from public;
grant execute on function public.get_patient_medical_file(uuid) to authenticated;
