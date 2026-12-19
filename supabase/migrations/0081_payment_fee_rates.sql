-- 0081: Shopify-avgifter i vinstberäkningen (admin → Kostnader → Shopify-avgift).
-- Avgift per betald order via Shopify Payments = ordersumma × procent / 100 + fast belopp,
-- från ett datum tills nästa rad. Avgiften ligger kvar om ordern återbetalas.
create table if not exists payment_fee_rates (
  id uuid primary key default gen_random_uuid(),
  valid_from date not null unique,
  percent numeric(6, 3) not null check (percent >= 0 and percent < 100),
  fixed_sek numeric(10, 2) not null default 0 check (fixed_sek >= 0),
  created_at timestamptz not null default now(),
  created_by uuid references admin_users (id) on delete set null
);

alter table payment_fee_rates enable row level security;
drop policy if exists "admin only" on payment_fee_rates;
create policy "admin only" on payment_fee_rates for all using (is_admin());
