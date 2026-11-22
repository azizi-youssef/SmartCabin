-- =============================================================================
-- SmartCabin 0034 — Public doctor profile (/medecins/<id>), patient portal phase 4.
--
-- One function for anonymous readers. It shows only what the directory and the clinic's
-- booking page already make public, for a doctor the directory may list right now
-- (private.directory_listed_doctors(), migration 0033: clinic consent BR-P-04, online
-- booking open, doctor and service bookable online):
--   identity (names, specialty), the clinic (name, address, city, phone, time zone),
--   the services open to online booking with their duration and price,
--   the weekly hours of the schedule that applies today (an override beats the regular one).
-- Never: INPE, the doctor's phone, the linked account, time off reasons, appointments or
-- anything about patients. Free slots are read separately through public_get_available_slots()
-- (0030), which computes them live.
-- =============================================================================

create function public.public_get_doctor_profile(p_doctor_id uuid)
returns table (
  doctor_id uuid, doctor_name text, doctor_name_ar text,
  specialty_code text, specialty_name_fr text, specialty_name_ar text,
  clinic_slug text, clinic_name text, clinic_city text, clinic_address text, clinic_phone text, clinic_timezone text,
  services jsonb, weekly_hours jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_clinic_id   uuid;
  v_today       date;
  v_schedule_id uuid;
begin
  select l.clinic_id into v_clinic_id from private.directory_listed_doctors() l where l.doctor_id = p_doctor_id;
  if v_clinic_id is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND';
  end if;

  select (now() at time zone c.timezone)::date into v_today from public.clinics c where c.id = v_clinic_id;
  select s.id into v_schedule_id
  from public.doctor_schedules s
  where s.clinic_id = v_clinic_id and s.doctor_id = p_doctor_id
    and s.valid_from <= v_today and (s.valid_until is null or s.valid_until >= v_today)
  order by (s.kind = 'override') desc
  limit 1;

  return query
  select d.id, d.full_name, d.full_name_ar,
         sp.code::text, sp.name_fr, sp.name_ar,
         c.slug::text, c.display_name, c.city, c.address_line, c.phone_e164, c.timezone,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'service_id', sv.id, 'name_fr', sv.name_fr, 'name_ar', sv.name_ar,
                    'duration_minutes', coalesce(ds.duration_minutes, sv.default_duration_minutes),
                    'price_mad', coalesce(ds.price_mad, sv.price_mad))
                  order by coalesce(ds.price_mad, sv.price_mad), sv.name_fr)
           from public.doctor_services ds
           join public.services sv on sv.clinic_id = ds.clinic_id and sv.id = ds.service_id
           where ds.clinic_id = v_clinic_id and ds.doctor_id = p_doctor_id
             and ds.is_active and ds.online_bookable and sv.status = 'active' and sv.online_bookable), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'weekday', a.weekday, 'start', left(a.start_time::text, 5), 'end', left(a.end_time::text, 5))
                  order by a.weekday, a.start_time)
           from public.doctor_availability a
           where a.schedule_id = v_schedule_id), '[]'::jsonb)
  from public.doctors d
  join public.clinics c on c.id = d.clinic_id
  left join public.specialties sp on sp.id = d.specialty_id
  where d.id = p_doctor_id;
end;
$$;

revoke all on function public.public_get_doctor_profile(uuid) from public;
grant execute on function public.public_get_doctor_profile(uuid) to anon, authenticated;
