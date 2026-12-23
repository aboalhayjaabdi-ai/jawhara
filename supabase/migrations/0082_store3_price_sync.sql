-- 0082: Prissynk till kassabutiken (store3). Senaste pris och jämförpris som skickats till store3,
-- per variant. lib/shopify/store3-price-sync.ts skickar varianter vars pris skiljer sig och
-- uppdaterar kolumnerna när Shopify har tagit emot priset. Bara pris och jämförpris skickas,
-- inget annat (inga handles, länkar eller texter).
alter table product_variants add column if not exists store3_synced_price numeric(12, 2);
alter table product_variants add column if not exists store3_synced_compare_at numeric(12, 2);

-- Utgångsläge: katalogen i store3 verifierades mot sajtens priser vid importen
-- (scripts/store3-shopify/verify-and-map.ts), så nuvarande priser räknas som synkade.
update product_variants
set store3_synced_price = price, store3_synced_compare_at = compare_at_price
where store3_shopify_variant_id is not null and store3_synced_price is null;
