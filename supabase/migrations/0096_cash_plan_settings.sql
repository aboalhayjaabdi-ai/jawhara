-- Admin → Startsida → Vinstuttag: what the owner can take out each Friday (docs/vinstuttag.md).
-- One row per setting. Kept out of store_settings because that table is publicly readable and
-- the bank balance is private.
create table if not exists cash_plan_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table cash_plan_settings enable row level security;
drop policy if exists "admin only" on cash_plan_settings;
create policy "admin only" on cash_plan_settings for all using (is_admin());

-- The owner said on 2026-12-29 that every order up to and including 24 Dec is purchased.
insert into cash_plan_settings (key, value) values ('purchased_through', '"2026-12-24"')
on conflict (key) do nothing;
