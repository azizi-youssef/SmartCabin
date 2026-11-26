-- =============================================================================
-- SmartCabin 0036 — Message types for clinic owners (platform administration, P1).
--
-- Only the enum values: a value added to an enum cannot be used in the same transaction,
-- so templates, planning and the worker that use them come in the next migration.
--   clinic_approved / clinic_rejected / clinic_suspended / clinic_reactivated / clinic_closed:
--     the platform changed the clinic's status (platform_set_clinic_status);
--   trial_ending: the clinic's trial ends within 7 days.
-- =============================================================================

alter type public.notification_event add value if not exists 'clinic_approved';
alter type public.notification_event add value if not exists 'clinic_rejected';
alter type public.notification_event add value if not exists 'clinic_suspended';
alter type public.notification_event add value if not exists 'clinic_reactivated';
alter type public.notification_event add value if not exists 'clinic_closed';
alter type public.notification_event add value if not exists 'trial_ending';
