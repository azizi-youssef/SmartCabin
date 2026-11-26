-- =============================================================================
-- SmartCabin 0048 — Prescriptions: drafts, signed prescriptions, corrections, documents.
--
-- The doctor stays responsible for every clinical decision: nothing here suggests, completes or
-- checks a medication (no catalog, no interaction engine). The system records what the doctor
-- wrote, keeps it, and prints it.
--
-- Model
--   prescriptions        one version of one prescription: draft, signed, cancelled or archived.
--                        A correction is a NEW row (version n+1, previous_id) that replaces the
--                        signed one when it is signed; nothing signed is ever edited.
--   prescription_items   its medication lines (name, strength, form, dosage, frequency, duration,
--                        instructions). Editable only while the prescription is a draft.
--   prescription_documents  the PDF of a signed prescription, kept in the database, private:
--                        RLS on, no policy, no grant; only prescription_get_document returns it.
--
-- Access (permissions prescriptions.view / prescriptions.write, both held to MFA like the medical
-- record): clinic owners and the doctor role. A doctor-role member sees and writes only their own
-- patients. To create, change, sign, cancel, correct or archive, the caller must also be an active
-- doctor of the clinic (a row in doctors with their user id): an owner who is not a practitioner
-- cannot prescribe. Tenant isolation: composite foreign keys, clinic_id and patient_id immutable.
--
-- Integrity
--   * signed content is immutable (trigger): only the status can move on (signed to cancelled or
--     archived, cancelled to archived), with its reason and dates;
--   * signing computes a SHA-256 of the canonical content (patient, doctor, number, version,
--     instructions, items): a reference to detect any later alteration. It is NOT an electronic
--     signature in the legal sense, and the documents say so;
--   * numbers are gapless per clinic and year (ORD-2026-00001), assigned at signing;
--   * every sensitive action is in audit_logs: created, updated, signed, cancelled, corrected,
--     archived, viewed, listed, document stored and downloaded (field names and ids, never content).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Permissions (O = owner, D = doctor role); both need an aal2 session, as the medical record does
-- ---------------------------------------------------------------------------
insert into public.permissions (key, context, access, description, requires_mfa) values
  ('prescriptions.view',  'patients', 'read',  'View prescriptions and their documents (doctors: own patients only)', true),
  ('prescriptions.write', 'patients', 'write', 'Create, sign, cancel, correct and archive prescriptions (an active doctor of the clinic only; doctors: own patients only)', true);

insert into public.role_permissions (role, permission_key) values
  ('clinic_owner', 'prescriptions.view'),
  ('clinic_owner', 'prescriptions.write'),
  ('doctor',       'prescriptions.view'),
  ('doctor',       'prescriptions.write');

-- ---------------------------------------------------------------------------
-- prescriptions
-- ---------------------------------------------------------------------------
create table public.prescriptions (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references public.clinics (id),
  patient_id     uuid not null,
  doctor_id      uuid not null,
  appointment_id uuid,
  root_id        uuid not null,
  version        integer not null default 1,
  previous_id    uuid,
  superseded_by  uuid,
  number         text,
  status         text not null default 'draft',
  instructions   text,
  content_hash   text,
  signed_at      timestamptz,
  signed_by      uuid references auth.users (id),
  cancelled_at   timestamptz,
  cancelled_by   uuid references auth.users (id),
  cancel_reason  text,
  archived_at    timestamptz,
  created_by     uuid not null references auth.users (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint prescriptions_clinic_id_id_key unique (clinic_id, id),
  constraint prescriptions_root_version_key unique (root_id, version),
  constraint prescriptions_patient_fkey foreign key (clinic_id, patient_id) references public.patients (clinic_id, id),
  constraint prescriptions_doctor_fkey foreign key (clinic_id, doctor_id) references public.doctors (clinic_id, id),
  constraint prescriptions_appointment_fkey foreign key (clinic_id, appointment_id) references public.appointments (clinic_id, id),
  constraint prescriptions_previous_fkey foreign key (clinic_id, previous_id) references public.prescriptions (clinic_id, id),
  constraint prescriptions_superseded_fkey foreign key (clinic_id, superseded_by) references public.prescriptions (clinic_id, id),
  constraint prescriptions_status check (status in ('draft', 'signed', 'cancelled', 'archived')),
  constraint prescriptions_version check (version >= 1),
  constraint prescriptions_instructions check (instructions is null or char_length(instructions) <= 1000),
  constraint prescriptions_cancel_reason check (cancel_reason is null or char_length(cancel_reason) between 3 and 300),
  -- A number, a hash and a signature exist together, from the moment of signing.
  constraint prescriptions_signed_together check (
    (number is null) = (signed_at is null) and (number is null) = (content_hash is null) and (number is null) = (signed_by is null)),
  constraint prescriptions_draft_unsigned check (status <> 'draft' or number is null),
  constraint prescriptions_signed_has_number check (status <> 'signed' or number is not null),
  constraint prescriptions_cancelled_coherent check ((status = 'cancelled') <= (cancelled_at is not null and cancel_reason is not null)),
  constraint prescriptions_archived_coherent check ((status = 'archived') = (archived_at is not null))
);
comment on table public.prescriptions is 'One version of a prescription. Signed content is immutable; a correction is a new version (migration 0048).';
create unique index prescriptions_number_key on public.prescriptions (clinic_id, number) where number is not null;
-- One open draft per prescription (a correction in progress).
create unique index prescriptions_one_draft on public.prescriptions (root_id) where status = 'draft';
create index prescriptions_patient_idx on public.prescriptions (clinic_id, patient_id, created_at desc);
create index prescriptions_doctor_idx on public.prescriptions (clinic_id, doctor_id, status);

create table public.prescription_items (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null,
  prescription_id uuid not null,
  position        smallint not null,
  medication_name text not null,
  strength        text,
  form            text,
  dosage          text,
  frequency       text,
  duration        text,
  instructions    text,
  constraint prescription_items_prescription_fkey foreign key (clinic_id, prescription_id) references public.prescriptions (clinic_id, id),
  constraint prescription_items_position_key unique (prescription_id, position),
  constraint prescription_items_position check (position between 1 and 20),
  constraint prescription_items_lengths check (
    char_length(btrim(medication_name)) between 1 and 200
    and coalesce(char_length(strength), 0) <= 60 and coalesce(char_length(form), 0) <= 60
    and coalesce(char_length(dosage), 0) <= 120 and coalesce(char_length(frequency), 0) <= 120
    and coalesce(char_length(duration), 0) <= 80 and coalesce(char_length(instructions), 0) <= 300)
);
comment on table public.prescription_items is 'Medication lines of a prescription; editable while the prescription is a draft only (migration 0048).';

create table public.prescription_documents (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null,
  prescription_id uuid not null,
  content         bytea not null,
  sha256          text not null,
  size_bytes      integer not null,
  generated_by    uuid not null references auth.users (id),
  created_at      timestamptz not null default now(),
  constraint prescription_documents_prescription_fkey foreign key (clinic_id, prescription_id) references public.prescriptions (clinic_id, id),
  constraint prescription_documents_one_key unique (prescription_id),
  constraint prescription_documents_size check (size_bytes between 100 and 2000000 and size_bytes = octet_length(content)),
  constraint prescription_documents_pdf check (substring(content from 1 for 5) = '\x255044462d'::bytea),
  constraint prescription_documents_sha check (sha256 ~ '^[0-9a-f]{64}$')
);
comment on table public.prescription_documents is 'PDF of a signed prescription. Private: no policy, no grant; read only through prescription_get_document (migration 0048).';

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
-- What may change on a prescription row, by status. Everything else is frozen.
create function private.prescription_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  -- Columns that never change after the row exists.
  v_frozen constant text[] := array['id', 'clinic_id', 'patient_id', 'doctor_id', 'appointment_id', 'root_id', 'version', 'previous_id', 'created_by', 'created_at'];
  v_key text;
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = 'P0001', message = 'APPEND_ONLY', detail = 'prescriptions are never deleted';
  end if;
  foreach v_key in array v_frozen loop
    if v_old -> v_key is distinct from v_new -> v_key then
      raise exception using errcode = 'P0001', message = 'PRESCRIPTION_IMMUTABLE', detail = v_key || ' cannot change';
    end if;
  end loop;

  if old.status = 'draft' then
    -- A draft's text can change; signing sets the number, hash and signature together.
    if new.status not in ('draft', 'signed', 'cancelled') then
      raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = format('%s -> %s', old.status, new.status);
    end if;
  elsif old.status = 'signed' then
    if new.status not in ('signed', 'cancelled', 'archived') then
      raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = format('%s -> %s', old.status, new.status);
    end if;
  elsif old.status = 'cancelled' then
    if new.status not in ('cancelled', 'archived') then
      raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = format('%s -> %s', old.status, new.status);
    end if;
  else
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_IMMUTABLE', detail = 'an archived prescription never changes';
  end if;

  if old.status <> 'draft' then
    -- The signed content is frozen, whatever happens to the status.
    foreach v_key in array array['instructions', 'number', 'content_hash', 'signed_at', 'signed_by'] loop
      if v_old -> v_key is distinct from v_new -> v_key then
        raise exception using errcode = 'P0001', message = 'PRESCRIPTION_IMMUTABLE', detail = v_key || ' of a signed prescription cannot change';
      end if;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.prescription_guard() from public, anon, authenticated;

-- Items change only under a draft.
create function private.prescription_item_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_id     uuid := coalesce(new.prescription_id, old.prescription_id);
begin
  select p.status into v_status from public.prescriptions p where p.id = v_id;
  if v_status is distinct from 'draft' then
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_IMMUTABLE', detail = 'items change only while the prescription is a draft';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.prescription_item_guard() from public, anon, authenticated;

create trigger prescriptions_guard before update or delete on public.prescriptions
  for each row execute function private.prescription_guard();
create trigger prescriptions_set_updated_at before update on public.prescriptions
  for each row execute function private.set_updated_at();
create trigger prescriptions_audit after insert or update on public.prescriptions
  for each row execute function private.audit_row_change();
create trigger prescription_items_guard before insert or update or delete on public.prescription_items
  for each row execute function private.prescription_item_guard();
create trigger prescription_documents_append_only before update or delete on public.prescription_documents
  for each row execute function private.forbid_mutation();
create trigger prescription_documents_audit after insert on public.prescription_documents
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Row-level security: reads under the permission (and own patients for a doctor); no write privilege at all.
-- The commands below are the only way in.
-- ---------------------------------------------------------------------------
alter table public.prescriptions enable row level security;
alter table public.prescription_items enable row level security;
alter table public.prescription_documents enable row level security;
revoke all on public.prescriptions, public.prescription_items, public.prescription_documents from anon, authenticated;
grant select on public.prescriptions, public.prescription_items to authenticated;

create policy prescriptions_select on public.prescriptions for select to authenticated
  using (clinic_id in (select private.clinics_with_permission('prescriptions.view'))
         and (clinic_id not in (select private.practitioner_only_clinics())
              or patient_id in (select private.my_doctor_patient_ids())));
create policy prescription_items_select on public.prescription_items for select to authenticated
  using (clinic_id in (select private.clinics_with_permission('prescriptions.view'))
         and prescription_id in (select p.id from public.prescriptions p where p.clinic_id = prescription_items.clinic_id));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- The caller's own doctor row in a clinic (active), or FORBIDDEN: only a practitioner prescribes.
create function private.require_prescriber(p_clinic_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_doctor uuid;
begin
  select d.id into v_doctor from public.doctors d
  where d.clinic_id = p_clinic_id and d.user_id = auth.uid() and d.status = 'active';
  if v_doctor is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN', detail = 'only an active doctor of the clinic prescribes';
  end if;
  return v_doctor;
end;
$$;
revoke all on function private.require_prescriber(uuid) from public, anon, authenticated;

-- Loads a prescription for a read (view permission, own patients for a doctor) and returns it.
create function private.require_prescription_view(p_id uuid)
returns public.prescriptions
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.prescriptions;
begin
  select * into v_row from public.prescriptions p where p.id = p_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  perform private.require_patient_access(v_row.patient_id, 'prescriptions.view');
  return v_row;
end;
$$;
revoke all on function private.require_prescription_view(uuid) from public, anon, authenticated;

-- Loads a prescription for a change: write permission on its patient, the caller is its prescriber,
-- and the row is locked. Another doctor's prescription answers NOT_FOUND.
create function private.require_prescription_author(p_id uuid)
returns public.prescriptions
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row    public.prescriptions;
  v_doctor uuid;
begin
  select * into v_row from public.prescriptions p where p.id = p_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  perform private.require_patient_access(v_row.patient_id, 'prescriptions.write');
  v_doctor := private.require_prescriber(v_row.clinic_id);
  if v_row.doctor_id <> v_doctor then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;
  return v_row;
end;
$$;
revoke all on function private.require_prescription_author(uuid) from public, anon, authenticated;

-- Normalizes the items of a draft: at most 20, each a name and trimmed optional fields. Required
-- fields for signing are checked by prescription_sign.
create function private.normalize_prescription_items(p_items jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_out  jsonb := '[]'::jsonb;
  v_key  text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 20 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'items';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' or nullif(btrim(coalesce(v_item ->> 'name', '')), '') is null then
      raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'medication name';
    end if;
    for v_key in select jsonb_object_keys(v_item) loop
      if v_key not in ('name', 'strength', 'form', 'dosage', 'frequency', 'duration', 'instructions') then
        raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'unknown item field';
      end if;
    end loop;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'name', btrim(v_item ->> 'name'),
      'strength', nullif(btrim(coalesce(v_item ->> 'strength', '')), ''),
      'form', nullif(btrim(coalesce(v_item ->> 'form', '')), ''),
      'dosage', nullif(btrim(coalesce(v_item ->> 'dosage', '')), ''),
      'frequency', nullif(btrim(coalesce(v_item ->> 'frequency', '')), ''),
      'duration', nullif(btrim(coalesce(v_item ->> 'duration', '')), ''),
      'instructions', nullif(btrim(coalesce(v_item ->> 'instructions', '')), '')));
  end loop;
  return v_out;
end;
$$;

-- Replaces a draft's items with the normalized list (the guard allows it under a draft only).
create function private.write_prescription_items(p_prescription public.prescriptions, p_items jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.prescription_items i where i.prescription_id = p_prescription.id;
  insert into public.prescription_items (clinic_id, prescription_id, position, medication_name, strength, form, dosage, frequency, duration, instructions)
  select p_prescription.clinic_id, p_prescription.id, e.ord::smallint, e.item ->> 'name', e.item ->> 'strength', e.item ->> 'form',
         e.item ->> 'dosage', e.item ->> 'frequency', e.item ->> 'duration', e.item ->> 'instructions'
  from jsonb_array_elements(p_items) with ordinality as e(item, ord);
end;
$$;
revoke all on function private.write_prescription_items(public.prescriptions, jsonb) from public, anon, authenticated;

-- A sensitive action in the audit trail: who, what, which prescription. Ids only, never content.
create function private.record_prescription_event(p_clinic_id uuid, p_prescription_id uuid, p_action text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.audit_logs (actor_type, actor_user_id, clinic_id, action, entity_type, entity_id, request_id)
  values (private.current_actor_type(), auth.uid(), p_clinic_id, p_action, 'prescriptions', p_prescription_id, private.current_request_id());
$$;
revoke all on function private.record_prescription_event(uuid, uuid, text) from public, anon, authenticated;

-- The canonical content a signature hash covers: patient, doctor, number, version, instructions, items in order.
create function private.prescription_canonical(p_id uuid, p_number text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'clinic', p.clinic_id, 'patient', p.patient_id, 'doctor', p.doctor_id, 'number', p_number, 'version', p.version,
           'instructions', p.instructions,
           'items', coalesce((select jsonb_agg(jsonb_build_array(i.position, i.medication_name, i.strength, i.form, i.dosage, i.frequency, i.duration, i.instructions) order by i.position)
                              from public.prescription_items i where i.prescription_id = p.id), '[]'::jsonb))::text
  from public.prescriptions p where p.id = p_id;
$$;
revoke all on function private.prescription_canonical(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Commands
-- ---------------------------------------------------------------------------
create function public.prescription_create_draft(p_patient_id uuid, p_instructions text, p_items jsonb, p_appointment_id uuid default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_patient public.patients := private.require_patient_access(p_patient_id, 'prescriptions.write');
  v_doctor  uuid := private.require_prescriber(v_patient.clinic_id);
  v_text    text := nullif(btrim(coalesce(p_instructions, '')), '');
  v_items   jsonb := private.normalize_prescription_items(p_items);
  v_id      uuid := gen_random_uuid();
  v_row     public.prescriptions;
begin
  if v_patient.status <> 'active' or (v_text is not null and char_length(v_text) > 1000) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'patient or instructions';
  end if;
  if p_appointment_id is not null and not exists (
      select 1 from public.appointments a where a.clinic_id = v_patient.clinic_id and a.id = p_appointment_id and a.patient_id = p_patient_id) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'appointment of another patient';
  end if;
  insert into public.prescriptions (id, clinic_id, patient_id, doctor_id, appointment_id, root_id, instructions, created_by)
  values (v_id, v_patient.clinic_id, p_patient_id, v_doctor, p_appointment_id, v_id, v_text, auth.uid())
  returning * into v_row;
  perform private.write_prescription_items(v_row, v_items);
  perform private.record_prescription_event(v_row.clinic_id, v_id, 'prescription.created');
  return v_id;
end;
$$;

create function public.prescription_update_draft(p_id uuid, p_instructions text, p_items jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row   public.prescriptions := private.require_prescription_author(p_id);
  v_text  text := nullif(btrim(coalesce(p_instructions, '')), '');
  v_items jsonb := private.normalize_prescription_items(p_items);
begin
  if v_row.status <> 'draft' then
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_IMMUTABLE', detail = 'only a draft can be edited';
  end if;
  if v_text is not null and char_length(v_text) > 1000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'instructions';
  end if;
  update public.prescriptions set instructions = v_text where id = p_id;
  perform private.write_prescription_items(v_row, v_items);
  perform private.record_prescription_event(v_row.clinic_id, p_id, 'prescription.updated');
end;
$$;

-- Signing: every item has its name, dosage, frequency and duration; at least one item; the patient is
-- active. The number (gapless per clinic and year) and the hash are set in this transaction. A correction
-- replaces the version it corrects, which becomes cancelled ("superseded").
create function public.prescription_sign(p_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row     public.prescriptions := private.require_prescription_author(p_id);
  v_tz      text;
  v_year    text;
  v_number  text;
  v_status  text;
begin
  if v_row.status <> 'draft' then
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = format('%s -> signed', v_row.status);
  end if;
  select p.status into v_status from public.patients p where p.clinic_id = v_row.clinic_id and p.id = v_row.patient_id;
  if v_status <> 'active' then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'patient is not active';
  end if;
  if not exists (select 1 from public.prescription_items i where i.prescription_id = p_id) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'a prescription needs at least one medication';
  end if;
  if exists (select 1 from public.prescription_items i
             where i.prescription_id = p_id
               and (nullif(btrim(coalesce(i.dosage, '')), '') is null or nullif(btrim(coalesce(i.frequency, '')), '') is null
                    or nullif(btrim(coalesce(i.duration, '')), '') is null)) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'dosage, frequency and duration are required';
  end if;

  select c.timezone into v_tz from public.clinics c where c.id = v_row.clinic_id;
  v_year := to_char(now() at time zone v_tz, 'YYYY');
  v_number := format('ORD-%s-%s', v_year, lpad(private.next_counter_value(v_row.clinic_id, 'prescription:' || v_year)::text, 5, '0'));

  -- The number is part of what the hash covers, so the hash is computed for it before the row changes.
  update public.prescriptions
     set status = 'signed', number = v_number, signed_at = now(), signed_by = auth.uid(),
         content_hash = encode(extensions.digest(private.prescription_canonical(p_id, v_number), 'sha256'), 'hex')
   where id = p_id;

  if v_row.previous_id is not null then
    update public.prescriptions
       set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
           cancel_reason = format('Remplacée par la version %s', v_row.version), superseded_by = p_id
     where id = v_row.previous_id and status = 'signed';
    perform private.record_prescription_event(v_row.clinic_id, v_row.previous_id, 'prescription.superseded');
  end if;
  perform private.record_prescription_event(v_row.clinic_id, p_id, 'prescription.signed');
  return v_number;
end;
$$;

-- Cancels a draft (never signed) or a signed prescription, with a reason. The document stays.
create function public.prescription_cancel(p_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row    public.prescriptions := private.require_prescription_author(p_id);
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_reason is null or char_length(v_reason) not between 3 and 300 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'a cancellation needs a reason';
  end if;
  if v_row.status not in ('draft', 'signed') then
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = format('%s -> cancelled', v_row.status);
  end if;
  update public.prescriptions set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason where id = p_id;
  perform private.record_prescription_event(v_row.clinic_id, p_id, 'prescription.cancelled');
end;
$$;

-- A correction: a new draft, version n+1, with the same patient and a copy of the content; the signed
-- version stays valid until the correction is signed.
create function public.prescription_correct(p_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.prescriptions := private.require_prescription_author(p_id);
  v_id  uuid := gen_random_uuid();
  v_new public.prescriptions;
begin
  if v_row.status <> 'signed' then
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = 'only a signed prescription is corrected';
  end if;
  if exists (select 1 from public.prescriptions p where p.root_id = v_row.root_id and p.status = 'draft') then
    raise exception using errcode = 'P0001', message = 'DUPLICATE', detail = 'a correction is already in progress';
  end if;
  insert into public.prescriptions (id, clinic_id, patient_id, doctor_id, appointment_id, root_id, version, previous_id, instructions, created_by)
  values (v_id, v_row.clinic_id, v_row.patient_id, v_row.doctor_id, v_row.appointment_id, v_row.root_id,
          (select max(p.version) + 1 from public.prescriptions p where p.root_id = v_row.root_id), p_id, v_row.instructions, auth.uid())
  returning * into v_new;
  insert into public.prescription_items (clinic_id, prescription_id, position, medication_name, strength, form, dosage, frequency, duration, instructions)
  select i.clinic_id, v_id, i.position, i.medication_name, i.strength, i.form, i.dosage, i.frequency, i.duration, i.instructions
  from public.prescription_items i where i.prescription_id = p_id;
  perform private.record_prescription_event(v_row.clinic_id, v_id, 'prescription.corrected');
  return v_id;
end;
$$;

create function public.prescription_archive(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.prescriptions := private.require_prescription_author(p_id);
begin
  if v_row.status not in ('signed', 'cancelled') then
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = format('%s -> archived', v_row.status);
  end if;
  update public.prescriptions set status = 'archived', archived_at = now() where id = p_id;
  perform private.record_prescription_event(v_row.clinic_id, p_id, 'prescription.archived');
end;
$$;

-- ---------------------------------------------------------------------------
-- Reads (audited)
-- ---------------------------------------------------------------------------
create function public.prescription_list(p_patient_id uuid)
returns table (
  prescription_id uuid, root_id uuid, version integer, number text, status text, doctor_name text, doctor_name_ar text,
  created_at timestamptz, signed_at timestamptz, items integer, has_document boolean, is_mine boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_patient public.patients := private.require_patient_access(p_patient_id, 'prescriptions.view');
begin
  perform private.record_prescription_event(v_patient.clinic_id, null, 'patient.prescriptions_viewed');
  return query
  select p.id, p.root_id, p.version, p.number, p.status, d.full_name, d.full_name_ar, p.created_at, p.signed_at,
         (select count(*)::integer from public.prescription_items i where i.prescription_id = p.id),
         exists (select 1 from public.prescription_documents x where x.prescription_id = p.id),
         d.user_id = auth.uid()
  from public.prescriptions p
  join public.doctors d on d.clinic_id = p.clinic_id and d.id = p.doctor_id
  where p.clinic_id = v_patient.clinic_id and p.patient_id = p_patient_id
  order by p.created_at desc, p.id;
end;
$$;

-- One prescription with what the document and the screen show: identities of the clinic, the doctor
-- and the patient, the items, and the versions of the same prescription.
create function public.prescription_get(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.prescriptions := private.require_prescription_view(p_id);
  v_doc jsonb;
begin
  perform private.record_prescription_event(v_row.clinic_id, p_id, 'prescription.viewed');
  select jsonb_build_object(
    'prescription', jsonb_build_object(
      'id', p.id, 'root_id', p.root_id, 'version', p.version, 'previous_id', p.previous_id, 'superseded_by', p.superseded_by,
      'number', p.number, 'status', p.status, 'instructions', p.instructions, 'content_hash', p.content_hash,
      'created_at', p.created_at, 'signed_at', p.signed_at, 'cancelled_at', p.cancelled_at, 'cancel_reason', p.cancel_reason,
      'archived_at', p.archived_at, 'appointment_id', p.appointment_id,
      'has_document', exists (select 1 from public.prescription_documents x where x.prescription_id = p.id),
      'is_mine', d.user_id = auth.uid()),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'position', i.position, 'name', i.medication_name, 'strength', i.strength, 'form', i.form, 'dosage', i.dosage,
        'frequency', i.frequency, 'duration', i.duration, 'instructions', i.instructions) order by i.position)
      from public.prescription_items i where i.prescription_id = p.id), '[]'::jsonb),
    'clinic', jsonb_build_object('display_name', c.display_name, 'legal_name', c.legal_name, 'ice', c.ice, 'address_line', c.address_line,
      'city', c.city, 'phone', c.phone_e164, 'email', c.email, 'timezone', c.timezone, 'slug', c.slug),
    'doctor', jsonb_build_object('id', d.id, 'full_name', d.full_name, 'full_name_ar', d.full_name_ar, 'inpe', d.inpe,
      'specialty_fr', s.name_fr, 'specialty_ar', s.name_ar),
    'patient', jsonb_build_object('id', pa.id, 'file_number', pa.file_number, 'first_name', pa.first_name, 'last_name', pa.last_name,
      'first_name_ar', pa.first_name_ar, 'last_name_ar', pa.last_name_ar, 'date_of_birth', pa.date_of_birth, 'sex', pa.sex),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'status', v.status, 'number', v.number,
        'signed_at', v.signed_at, 'created_at', v.created_at) order by v.version)
      from public.prescriptions v where v.root_id = p.root_id and v.clinic_id = p.clinic_id), '[]'::jsonb))
  into v_doc
  from public.prescriptions p
  join public.clinics c on c.id = p.clinic_id
  join public.doctors d on d.clinic_id = p.clinic_id and d.id = p.doctor_id
  left join public.specialties s on s.id = d.specialty_id
  join public.patients pa on pa.clinic_id = p.clinic_id and pa.id = p.patient_id
  where p.id = p_id;
  return v_doc;
end;
$$;

-- The caller's own drafts, for the doctor's dashboard: no clinical content, only who and when.
create function public.prescription_my_drafts(p_clinic_id uuid)
returns table (prescription_id uuid, patient_id uuid, patient_name text, version integer, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_doctor uuid;
begin
  perform private.require_clinic_access(p_clinic_id);
  perform private.require_permission(p_clinic_id, 'prescriptions.write');
  v_doctor := private.require_prescriber(p_clinic_id);
  return query
  select p.id, p.patient_id, pa.first_name || ' ' || pa.last_name, p.version, p.updated_at
  from public.prescriptions p
  join public.patients pa on pa.clinic_id = p.clinic_id and pa.id = p.patient_id
  where p.clinic_id = p_clinic_id and p.doctor_id = v_doctor and p.status = 'draft'
  order by p.updated_at desc
  limit 20;
end;
$$;

-- ---------------------------------------------------------------------------
-- Documents: stored once per signed prescription, read through a guarded, audited function
-- ---------------------------------------------------------------------------
create function public.prescription_store_document(p_id uuid, p_content bytea, p_sha256 text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.prescriptions := private.require_prescription_view(p_id);
begin
  -- Whoever may read a signed prescription may have its document produced (the first time, once).
  perform private.require_patient_access(v_row.patient_id, 'prescriptions.view');
  if v_row.status = 'draft' then
    raise exception using errcode = 'P0001', message = 'PRESCRIPTION_INVALID_TRANSITION', detail = 'a draft has no document';
  end if;
  if p_content is null or p_sha256 is null or p_sha256 <> encode(extensions.digest(p_content, 'sha256'), 'hex') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_FAILED', detail = 'document checksum';
  end if;
  insert into public.prescription_documents (clinic_id, prescription_id, content, sha256, size_bytes, generated_by)
  values (v_row.clinic_id, p_id, p_content, p_sha256, octet_length(p_content), auth.uid())
  on conflict (prescription_id) do nothing;
end;
$$;

create function public.prescription_get_document(p_id uuid)
returns table (content bytea, sha256 text, number text, status text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_row public.prescriptions := private.require_prescription_view(p_id);
begin
  if not exists (select 1 from public.prescription_documents x where x.prescription_id = p_id) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND', detail = 'no document yet';
  end if;
  perform private.record_prescription_event(v_row.clinic_id, p_id, 'prescription.document_downloaded');
  return query
  select x.content, x.sha256, v_row.number, v_row.status
  from public.prescription_documents x where x.prescription_id = p_id;
end;
$$;

revoke all on function public.prescription_create_draft(uuid, text, jsonb, uuid) from public, anon;
revoke all on function public.prescription_update_draft(uuid, text, jsonb) from public, anon;
revoke all on function public.prescription_sign(uuid) from public, anon;
revoke all on function public.prescription_cancel(uuid, text) from public, anon;
revoke all on function public.prescription_correct(uuid) from public, anon;
revoke all on function public.prescription_archive(uuid) from public, anon;
revoke all on function public.prescription_list(uuid) from public, anon;
revoke all on function public.prescription_get(uuid) from public, anon;
revoke all on function public.prescription_my_drafts(uuid) from public, anon;
revoke all on function public.prescription_store_document(uuid, bytea, text) from public, anon;
revoke all on function public.prescription_get_document(uuid) from public, anon;
grant execute on function public.prescription_create_draft(uuid, text, jsonb, uuid) to authenticated;
grant execute on function public.prescription_update_draft(uuid, text, jsonb) to authenticated;
grant execute on function public.prescription_sign(uuid) to authenticated;
grant execute on function public.prescription_cancel(uuid, text) to authenticated;
grant execute on function public.prescription_correct(uuid) to authenticated;
grant execute on function public.prescription_archive(uuid) to authenticated;
grant execute on function public.prescription_list(uuid) to authenticated;
grant execute on function public.prescription_get(uuid) to authenticated;
grant execute on function public.prescription_my_drafts(uuid) to authenticated;
grant execute on function public.prescription_store_document(uuid, bytea, text) to authenticated;
grant execute on function public.prescription_get_document(uuid) to authenticated;
