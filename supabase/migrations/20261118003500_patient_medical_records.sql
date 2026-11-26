-- =============================================================================
-- SmartCabin 0035 — Patient medical history and consultation notes (clinical data).
--
-- Rewritten on 2026-11-22: the first version never applied anywhere (it inserted into
-- permissions(id, module, access_level) and role_permissions(permission_id) with roles 'owner',
-- none of which exist). Same tables, columns and function for the application, built the way
-- the rest of the schema is:
--   * permissions medical_records.view / medical_records.write, granted to clinic owners and to
--     the doctor role only. Never receptionists, accountants, administrators or the platform;
--   * a practitioner-only member (doctor role) sees and writes only their own patients, exactly
--     like patients.view (private.my_doctor_patient_ids), and signs notes as one of their own
--     doctors; owners require MFA (aal2) through private.clinics_with_permission, as everywhere;
--   * composite tenant foreign keys (clinic, patient / doctor / appointment), clinic_id and
--     patient_id immutable, sizes checked in the database;
--   * consultation notes are append-only (no UPDATE or DELETE privilege, plus a guard trigger);
--   * every change is in audit_logs (field names only, never values), and opening a medical file
--     writes 'patient.medical_file_viewed' (like 'patient.viewed', BR-D-03).
-- This changes BR-D-01 (clinical data is now collected, for owners and treating doctors only).
-- No real patient data before the CNDP clearance is recorded (BR-D-05).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Permissions (O = owner, D = doctor role)
-- ---------------------------------------------------------------------------
insert into public.permissions (key, context, access, description) values
  ('medical_records.view',  'patients', 'read',  'View medical history and consultation notes (doctors: own patients only)'),
  ('medical_records.write', 'patients', 'write', 'Record medical history and consultation notes (doctors: own patients only)');

insert into public.role_permissions (role, permission_key) values
  ('clinic_owner', 'medical_records.view'),
  ('clinic_owner', 'medical_records.write'),
  ('doctor',       'medical_records.view'),
  ('doctor',       'medical_records.write');

create type public.blood_group as enum ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown');

-- ---------------------------------------------------------------------------
-- 1. patient_medical_history: one background record per patient and clinic
-- ---------------------------------------------------------------------------
create table public.patient_medical_history (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null references public.clinics (id),
  patient_id         uuid not null,
  blood_group        public.blood_group not null default 'unknown',
  allergies          text,
  chronic_conditions text,
  surgical_history   text,
  family_history     text,
  current_medication text,
  updated_by         uuid references auth.users (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint patient_medical_history_patient_key unique (clinic_id, patient_id),
  constraint patient_medical_history_patient_fkey foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  constraint patient_medical_history_lengths check (
    coalesce(char_length(allergies), 0) <= 1000 and coalesce(char_length(chronic_conditions), 0) <= 1000
    and coalesce(char_length(surgical_history), 0) <= 1000 and coalesce(char_length(family_history), 0) <= 1000
    and coalesce(char_length(current_medication), 0) <= 1000)
);
comment on table public.patient_medical_history is 'Clinical background of a patient (owners and treating doctors only, migration 0035).';

-- ---------------------------------------------------------------------------
-- 2. patient_consultation_notes: one note per consultation, append-only
-- ---------------------------------------------------------------------------
create table public.patient_consultation_notes (
  id                   uuid primary key default gen_random_uuid(),
  clinic_id            uuid not null references public.clinics (id),
  patient_id           uuid not null,
  appointment_id       uuid,
  doctor_id            uuid not null,
  consultation_date    timestamptz not null default now(),
  chief_complaint      text not null,
  clinical_examination text,
  diagnosis            text,
  prescription         text,
  recommendations      text,
  created_by           uuid not null references auth.users (id),
  created_at           timestamptz not null default now(),
  constraint patient_consultation_notes_clinic_id_id_key unique (clinic_id, id),
  constraint patient_consultation_notes_patient_fkey foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  constraint patient_consultation_notes_doctor_fkey foreign key (clinic_id, doctor_id) references public.doctors (clinic_id, id),
  constraint patient_consultation_notes_appointment_fkey foreign key (clinic_id, appointment_id)
    references public.appointments (clinic_id, id),
  constraint patient_consultation_notes_lengths check (
    char_length(btrim(chief_complaint)) between 1 and 1000
    and coalesce(char_length(clinical_examination), 0) <= 2000 and coalesce(char_length(diagnosis), 0) <= 1000
    and coalesce(char_length(prescription), 0) <= 2000 and coalesce(char_length(recommendations), 0) <= 1000)
);
create index patient_consultation_notes_patient_idx on public.patient_consultation_notes (clinic_id, patient_id, consultation_date desc);
comment on table public.patient_consultation_notes is 'Consultation notes, append-only (owners and treating doctors only, migration 0035).';

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
-- Who changed the history, and the patient a history belongs to never changes.
create function private.medical_history_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.patient_id is distinct from old.patient_id then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'patient_id cannot change';
  end if;
  new.updated_by := auth.uid();
  return new;
end;
$$;
revoke all on function private.medical_history_guard() from public, anon, authenticated;

-- A note linked to an appointment must be about that appointment's patient.
create function private.consultation_note_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.appointment_id is not null and not exists (
      select 1 from public.appointments a
      where a.clinic_id = new.clinic_id and a.id = new.appointment_id and a.patient_id = new.patient_id) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'appointment of another patient';
  end if;
  return new;
end;
$$;
revoke all on function private.consultation_note_guard() from public, anon, authenticated;

create trigger patient_medical_history_guard before insert or update on public.patient_medical_history
  for each row execute function private.medical_history_guard();
create trigger patient_medical_history_set_updated_at before update on public.patient_medical_history
  for each row execute function private.set_updated_at();
create trigger patient_medical_history_tenant_immutable before update on public.patient_medical_history
  for each row execute function private.forbid_clinic_id_change();
create trigger patient_medical_history_audit after insert or update or delete on public.patient_medical_history
  for each row execute function private.audit_row_change();

create trigger patient_consultation_notes_guard before insert on public.patient_consultation_notes
  for each row execute function private.consultation_note_guard();
create trigger patient_consultation_notes_append_only before update or delete on public.patient_consultation_notes
  for each row execute function private.forbid_mutation();
create trigger patient_consultation_notes_audit after insert on public.patient_consultation_notes
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Row-level security and privileges
-- ---------------------------------------------------------------------------
alter table public.patient_medical_history enable row level security;
alter table public.patient_consultation_notes enable row level security;

create policy patient_medical_history_select on public.patient_medical_history for select to authenticated
  using (clinic_id in (select private.clinics_with_permission('medical_records.view'))
         and (clinic_id not in (select private.practitioner_only_clinics())
              or patient_id in (select private.my_doctor_patient_ids())));
create policy patient_medical_history_insert on public.patient_medical_history for insert to authenticated
  with check (clinic_id in (select private.clinics_with_permission('medical_records.write'))
              and (clinic_id not in (select private.practitioner_only_clinics())
                   or patient_id in (select private.my_doctor_patient_ids())));
create policy patient_medical_history_update on public.patient_medical_history for update to authenticated
  using (clinic_id in (select private.clinics_with_permission('medical_records.write'))
         and (clinic_id not in (select private.practitioner_only_clinics())
              or patient_id in (select private.my_doctor_patient_ids())))
  with check (clinic_id in (select private.clinics_with_permission('medical_records.write')));

create policy patient_consultation_notes_select on public.patient_consultation_notes for select to authenticated
  using (clinic_id in (select private.clinics_with_permission('medical_records.view'))
         and (clinic_id not in (select private.practitioner_only_clinics())
              or patient_id in (select private.my_doctor_patient_ids())));
create policy patient_consultation_notes_insert on public.patient_consultation_notes for insert to authenticated
  with check (clinic_id in (select private.clinics_with_permission('medical_records.write'))
              and created_by = (select auth.uid())
              and (clinic_id not in (select private.practitioner_only_clinics())
                   or (patient_id in (select private.my_doctor_patient_ids())
                       and doctor_id in (select private.my_doctor_ids()))));

-- The application upserts the history (insert + update of the same columns: PostgREST sets every
-- sent column on conflict, so clinic_id and patient_id need UPDATE too; the triggers refuse a change).
grant select on public.patient_medical_history to authenticated;
grant insert (clinic_id, patient_id, blood_group, allergies, chronic_conditions, surgical_history, family_history,
              current_medication, updated_at) on public.patient_medical_history to authenticated;
grant update (clinic_id, patient_id, blood_group, allergies, chronic_conditions, surgical_history, family_history,
              current_medication, updated_at) on public.patient_medical_history to authenticated;
grant select on public.patient_consultation_notes to authenticated;
grant insert (clinic_id, patient_id, appointment_id, doctor_id, consultation_date, chief_complaint, clinical_examination,
              diagnosis, prescription, recommendations, created_by) on public.patient_consultation_notes to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The medical file of one patient (history + notes, newest first), audited
-- ---------------------------------------------------------------------------
create function public.get_patient_medical_file(p_patient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_patient public.patients := private.require_patient_access(p_patient_id, 'medical_records.view');
  v_history public.patient_medical_history;
  v_notes   jsonb;
begin
  insert into public.audit_logs (actor_type, actor_user_id, clinic_id, action, entity_type, entity_id, request_id)
  values (private.current_actor_type(), auth.uid(), v_patient.clinic_id, 'patient.medical_file_viewed', 'patients',
          v_patient.id, private.current_request_id());

  select * into v_history from public.patient_medical_history h
  where h.clinic_id = v_patient.clinic_id and h.patient_id = v_patient.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', n.id, 'consultation_date', n.consultation_date, 'appointment_id', n.appointment_id,
           'doctor_id', n.doctor_id, 'doctor_name', d.full_name, 'doctor_name_ar', d.full_name_ar,
           'chief_complaint', n.chief_complaint, 'clinical_examination', n.clinical_examination,
           'diagnosis', n.diagnosis, 'prescription', n.prescription, 'recommendations', n.recommendations,
           'created_at', n.created_at)
         order by n.consultation_date desc, n.created_at desc), '[]'::jsonb)
    into v_notes
  from public.patient_consultation_notes n
  join public.doctors d on d.clinic_id = n.clinic_id and d.id = n.doctor_id
  where n.clinic_id = v_patient.clinic_id and n.patient_id = v_patient.id;

  return jsonb_build_object(
    'history', case when v_history.id is null then null else jsonb_build_object(
      'id', v_history.id, 'blood_group', v_history.blood_group, 'allergies', v_history.allergies,
      'chronic_conditions', v_history.chronic_conditions, 'surgical_history', v_history.surgical_history,
      'family_history', v_history.family_history, 'current_medication', v_history.current_medication,
      'updated_at', v_history.updated_at) end,
    'consultations', v_notes);
end;
$$;

revoke all on function public.get_patient_medical_file(uuid) from public, anon;
grant execute on function public.get_patient_medical_file(uuid) to authenticated;
