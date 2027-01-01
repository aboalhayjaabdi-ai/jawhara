-- 0087: Valutaavgift (ägaren 2026-12-22): 2 % av varje betald order, oavsett betalsätt.
-- Ligger på samma daterade rader som Shopify-avgiften (payment_fee_rates) och kan ändras i admin → Kostnader → Shopify-avgift.
alter table payment_fee_rates add column if not exists currency_percent numeric(6,3) not null default 0;
update payment_fee_rates set currency_percent = 2;
