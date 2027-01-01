-- Control of which Klarna option an order was paid with (lib/payment-review, docs/klarna-kontroll.md).
-- Additive only: no existing table changes. Server-side only (service role).

create table if not exists public.payment_review_settings (
  id smallint primary key default 1 check (id = 1),
  -- off: nothing is read. test: orders are read and the decision is saved, nothing is changed in
  -- Shopify and nothing is sent. live: orders placed from live_started_at are acted on.
  mode text not null default 'test' check (mode in ('off', 'test', 'live')),
  live_started_at timestamptz,
  -- What the owner has confirmed before live can be switched on (who and when).
  terms_confirmed_at timestamptz,
  terms_confirmed_by uuid,
  test_order_confirmed_at timestamptz,
  test_order_confirmed_by uuid,
  -- Last run, granted Shopify scopes.
  diagnostics jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  check (mode <> 'live' or (live_started_at is not null and terms_confirmed_at is not null and test_order_confirmed_at is not null))
);
insert into public.payment_review_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.payment_reviews (
  -- One review per order: the primary key is what makes a second one impossible.
  order_id uuid primary key references public.orders(id) on delete cascade,
  action_mode text not null check (action_mode in ('test', 'live')),
  method text check (method in ('klarna', 'other', 'unknown', 'none')),
  method_name text,
  klarna_category text,
  -- Where in Shopify's data the answer was found. Never the receipt itself (it holds personal data).
  evidence jsonb,
  decision text not null default 'pending' check (decision in ('pending', 'approved', 'denied', 'manual_review', 'not_applicable')),
  decision_reason text,
  decided_at timestamptz,
  decided_by uuid,
  authorization_expires_at timestamptz,
  hold_status text check (hold_status in ('held', 'released', 'failed')),
  capture_status text check (capture_status in ('requested', 'done', 'failed')),
  capture_requested_at timestamptz,
  capture_attempts integer not null default 0,
  cancel_status text check (cancel_status in ('requested', 'done', 'failed')),
  cancel_requested_at timestamptz,
  cancel_attempts integer not null default 0,
  cancelled_at timestamptz,
  refund_status text check (refund_status in ('voided', 'pending', 'done', 'failed', 'not_needed')),
  discount_id uuid unique,
  discount_code text unique,
  discount_status text check (discount_status in ('created', 'failed')),
  email_status text check (email_status in ('sending', 'sent', 'failed', 'no_address')),
  email_claimed_at timestamptz,
  email_sent_at timestamptz,
  last_error text,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists payment_reviews_open_idx on public.payment_reviews (updated_at) where closed_at is null;
create index if not exists payment_reviews_created_idx on public.payment_reviews (created_at desc);

create table if not exists public.payment_review_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  event text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists payment_review_events_order_idx on public.payment_review_events (order_id, created_at);

alter table public.payment_review_settings enable row level security;
alter table public.payment_reviews enable row level security;
alter table public.payment_review_events enable row level security;
