-- =============================================================================
-- SmartCabin 0046 — Message types for what the platform does to an account.
--
-- Only the enum values: a value added to an enum cannot be used in the same transaction, so the
-- templates, the planning and the worker change come in the next migration (0047).
--   account_blocked / account_unblocked: the platform blocked or allowed the account's sign-in;
--   membership_suspended / membership_reactivated / membership_removed: the platform changed the
--     account's membership in one clinic.
-- =============================================================================

alter type public.notification_event add value if not exists 'account_blocked';
alter type public.notification_event add value if not exists 'account_unblocked';
alter type public.notification_event add value if not exists 'membership_suspended';
alter type public.notification_event add value if not exists 'membership_reactivated';
alter type public.notification_event add value if not exists 'membership_removed';
