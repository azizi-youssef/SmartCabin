-- =============================================================================
-- SmartCabin 0043 — Message type for support answers.
--
-- Only the enum value: a value added to an enum cannot be used in the same transaction, so the
-- template, the planning and the worker change come in the next migration (0044).
--   support_reply: the SmartCabin team answered a clinic's support ticket.
-- =============================================================================

alter type public.notification_event add value if not exists 'support_reply';
