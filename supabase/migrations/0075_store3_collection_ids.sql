-- Store3 (the third checkout store) keeps only the collections its discounts scope to, under random
-- titles and handles (scripts/store3-shopify/scrub-collections.ts), so a collection can no longer be
-- found there by the site's own handle. The discount sync (lib/shopify/discount-sync.ts) reads the
-- store3 collection id from this column instead.
alter table public.collections add column if not exists store3_shopify_collection_id text;
