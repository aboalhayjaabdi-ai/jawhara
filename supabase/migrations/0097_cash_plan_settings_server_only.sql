-- The bank balance must never be readable with a browser session, not even by fulfillment_staff
-- (is_admin() is true for every admin_users row). No policy = RLS denies everyone; only the
-- server (service role) reads and writes it, after requireAdmin + a full-admin check.
drop policy if exists "admin only" on cash_plan_settings;
revoke all on cash_plan_settings from anon, authenticated;
