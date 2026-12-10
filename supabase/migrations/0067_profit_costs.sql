-- 0067: Vinstberäkning (admin → Startsida, Kostnader, ordersidan). Purely additive: four new
-- tables, read only by the admin. Nothing in the webshop, checkout, e-mail or integrations reads
-- or writes them. docs/vinstberakning.md has the full picture.
--
--   purchase_costs        purchase price per product (or one variant), valid from a date. A new
--                         price is a new row, so older orders keep the price that applied to them.
--   order_cost_overrides  manual correction of one order's purchase and/or freight cost
--   ad_spend_rates        daily ad cost, valid from a date until the next rate
--   ad_spend_days         ad cost for one specific day (overrides the rate; 0 = ads were off)

create table if not exists purchase_costs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products (id) on delete cascade,
  -- null = applies to every variant of the product (sizes of one model cost the same)
  variant_id uuid references product_variants (id) on delete cascade,
  unit_cost_sek numeric(10, 2) not null check (unit_cost_sek >= 0),
  valid_from date not null,
  -- 'uncertain' = matched from the 1688 data but not confirmed by the owner
  status text not null default 'verified' check (status in ('verified', 'uncertain')),
  source text not null default 'manual' check (source in ('1688', 'manual')),
  note text,
  -- set for seeded 1688 rows so the seed can be re-run without duplicates
  source_ref text unique,
  created_at timestamptz not null default now(),
  created_by uuid references admin_users (id) on delete set null
);
create index if not exists purchase_costs_product_idx on purchase_costs (product_id, valid_from);

create table if not exists order_cost_overrides (
  order_id uuid primary key references orders (id) on delete cascade,
  purchase_cost_sek numeric(10, 2) check (purchase_cost_sek >= 0),
  freight_cost_sek numeric(10, 2) check (freight_cost_sek >= 0),
  note text,
  updated_at timestamptz not null default now(),
  updated_by uuid references admin_users (id) on delete set null
);

create table if not exists ad_spend_rates (
  id uuid primary key default gen_random_uuid(),
  valid_from date not null unique,
  daily_sek numeric(10, 2) not null check (daily_sek >= 0),
  created_at timestamptz not null default now(),
  created_by uuid references admin_users (id) on delete set null
);

create table if not exists ad_spend_days (
  day date primary key,
  amount_sek numeric(10, 2) not null check (amount_sek >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references admin_users (id) on delete set null
);

alter table purchase_costs enable row level security;
create policy "admin only" on purchase_costs for all using (is_admin());
alter table order_cost_overrides enable row level security;
create policy "admin only" on order_cost_overrides for all using (is_admin());
alter table ad_spend_rates enable row level security;
create policy "admin only" on ad_spend_rates for all using (is_admin());
alter table ad_spend_days enable row level security;
create policy "admin only" on ad_spend_days for all using (is_admin());
