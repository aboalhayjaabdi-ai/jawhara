-- 1) Which Shopify store each order belongs to (lib/shopify/stores.ts StoreKey). Set by the order
--    sync and the webhook from the store the order was read from. Lets fulfilment, tracking, the
--    Meta Purchase report and the ERP API go straight to the owning store instead of asking every
--    configured store in turn, which sent one store's order and fulfilment ids to the other stores'
--    Admin APIs. Nullable: an order not yet re-synced falls back to the old lookup.
alter table orders add column if not exists shopify_store text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_shopify_store_check') then
    alter table orders add constraint orders_shopify_store_check check (shopify_store in ('legacy', 'new', 'store3'));
  end if;
end $$;

-- 2) Fixed search_path for functions the Supabase security advisor flags (lint 0011). Every table
--    they read lives in public; auth.uid() is schema-qualified. is_admin() is SECURITY DEFINER, so
--    a caller-controlled search_path could otherwise shadow admin_users.
alter function public.is_admin() set search_path = public, pg_temp;
alter function public.analytics_summary(date, date, text) set search_path = public, pg_temp;
alter function public.analytics_top_products(date, date, text, integer) set search_path = public, pg_temp;
alter function public.analytics_traffic_sources(date, date, text) set search_path = public, pg_temp;
alter function public.analytics_daily_visits(date, date, text) set search_path = public, pg_temp;
