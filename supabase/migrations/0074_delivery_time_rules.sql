-- Leveranstider per produkt, kollektion och standard. Redigeras i admin (E-post -> Inställningar)
-- och används av Claude-kundservicen för att ange rätt leveranstid per produkt och order.
-- Dagar räknas i arbetsdagar. Hanteringstid = från beställning till skickat; leveranstid = från
-- skickat till framme. Mest specifik regel gäller: produkt, sedan kollektion, sedan standard.

create table if not exists delivery_time_rules (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('default', 'collection', 'product')),
  collection_id uuid references collections(id) on delete cascade,
  product_id uuid references products(id) on delete cascade,
  handling_min int not null check (handling_min >= 0),
  handling_max int not null,
  transit_min int not null check (transit_min >= 0),
  transit_max int not null,
  note text,
  position int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  check (handling_max >= handling_min and transit_max >= transit_min),
  check (
    (scope = 'default' and collection_id is null and product_id is null)
    or (scope = 'collection' and collection_id is not null and product_id is null)
    or (scope = 'product' and product_id is not null and collection_id is null)
  )
);

create unique index if not exists delivery_time_rules_one_default on delivery_time_rules ((scope)) where scope = 'default';
create unique index if not exists delivery_time_rules_collection on delivery_time_rules (collection_id) where scope = 'collection';
create unique index if not exists delivery_time_rules_product on delivery_time_rules (product_id) where scope = 'product';

alter table delivery_time_rules enable row level security;
drop policy if exists "admin only" on delivery_time_rules;
create policy "admin only" on delivery_time_rules for all using (is_admin()) with check (is_admin());

-- Standard enligt köpvillkoren: hanteringstid 2–5 och leveranstid 5–10 arbetsdagar.
insert into delivery_time_rules (scope, handling_min, handling_max, transit_min, transit_max, note)
select 'default', 2, 5, 5, 10, 'Enligt köpvillkoren. Ändra här om det inte stämmer.'
where not exists (select 1 from delivery_time_rules where scope = 'default');
