-- Chinese domestic tracking numbers per order line: the parcels travelling inside China to the
-- freight forwarder. Shown under each product on the order page for freight staff
-- (role fulfillment_staff) only -- not in the owner's admin view, never to customers, never sent
-- to Shopify, 17TRACK or any e-mail. The owner gives the numbers to Claude, who inserts them
-- (see CLAUDE.md). One line may have several numbers. Additive only: no existing table changes.
create table if not exists public.china_tracking (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  tracking_number text not null check (tracking_number ~ '^[A-Z0-9]{6,40}$'),
  source text not null default 'admin' check (source in ('admin', 'claude')),
  created_by uuid references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists china_tracking_item_number_idx on public.china_tracking (order_item_id, tracking_number);
create index if not exists china_tracking_number_idx on public.china_tracking (tracking_number);
create index if not exists china_tracking_order_idx on public.china_tracking (order_id);
create index if not exists china_tracking_created_idx on public.china_tracking (created_at desc);

alter table public.china_tracking enable row level security;
create policy "admin only" on public.china_tracking for all using (is_admin()) with check (is_admin());
