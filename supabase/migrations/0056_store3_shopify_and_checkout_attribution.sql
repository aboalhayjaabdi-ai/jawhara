-- Third Shopify checkout store (see lib/shopify/stores.ts, docs/store3-shopify-switch.md).
--
-- 1) The third store's own ids for the shared catalog, next to the legacy (shopify_*) and second
--    (new_shopify_*) stores' ids, which stay untouched. Additive and nullable: nothing reads these
--    columns unless SHOPIFY_ACTIVE_STORE=store3, so applying this changes nothing on the live site.
alter table products add column if not exists store3_shopify_product_id text unique;
alter table product_variants add column if not exists store3_shopify_variant_id text unique;
alter table discounts add column if not exists store3_shopify_discount_id text unique;

-- 2) Meta matching data for a checkout, kept HERE instead of on the Shopify cart. With the third
--    store the site sends Shopify no tracking attributes at all (no _fbp/_fbc/visitor id/user
--    agent/content ids): they are stored against the Shopify cart token and read back by the
--    server-side Conversions API Purchase via the order's cartToken (lib/marketing/capi-purchase.ts).
--    Only written with the visitor's marketing consent. Service role only (RLS on, no policies).
create table if not exists checkout_attribution (
  cart_token text primary key,
  attributes jsonb not null,
  updated_at timestamptz not null default now()
);
alter table checkout_attribution enable row level security;
create index if not exists checkout_attribution_updated_at_idx on checkout_attribution (updated_at);
