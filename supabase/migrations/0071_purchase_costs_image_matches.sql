-- 0071: Inköpspriser för sålda produkter som saknade pris, matchade 2026-12-10 genom att jämföra
-- butikens produktbilder med 1688-bilderna i docs/inkopsberakning.md (ägarens uppdrag: "matcha
-- noga; samma modell = samma pris"). Status 'uncertain' tills ägaren bekräftar i admin → Kostnader.
--
-- Produkter med samma namn som en produkt med pris (t.ex. alla "H armband") behöver ingen rad här:
-- lib/profit/calc.ts ger dem samma modells pris. Här står bara matchningar mellan olika namn:
--
--   Spik armband (alla färger)  = samma spikarmband som "Spik armband diamant"; 1688-inköpen av
--                                  den modellen omfattar även den släta varianten (钉子手镯光面金).
--                                  Läggs på spik-armband (slät guld); övriga "Spik armband" ärver.
--   Yana armband                = Yvonne armband i silver (samma YSL-kedja).
--   Camille gift set            = Carmen gift set i annan färg (samma Coach-set, 樱桃挂饰月牙包套装).
--   Hoop örhänge                = 1688 镶钻耳圈 ED-221, samma vara som Vesta örhänge (2026-07-28).
--   Kira armband                = 1688-order 5122174755230027537, L876 (925 silver, zirkonia).
--   Vera armband                = 1688-order 5122174755230027537, L875 (tre droppar).
-- Idempotent: source_ref är unikt.

-- Copies of another product's 1688 price points (same model, other name/colour).
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select t.id, null, c.unit_cost_sek, c.valid_from, 'uncertain', '1688', m.note || coalesce(' · ' || c.note, ''), 'match:' || left(t.id::text, 8) || ':' || c.id
from (values
  ('39c3354c', 'b9134c5c', 'Samma modell som Spik armband diamant (bildjämförelse)'),
  ('1c86637f', '18b80ee7', 'Samma modell som Yvonne armband, silver (bildjämförelse)'),
  ('55c1f33b', '0fe04ace', 'Samma set som Carmen gift set, annan färg (bildjämförelse)')
) as m (target, src, note)
join products t on left(t.id::text, 8) = m.target
join products s on left(s.id::text, 8) = m.src
join purchase_costs c on c.product_id = s.id
on conflict (source_ref) do nothing;

-- Hoop örhänge: the one 1688 line that is this earring (bought as Vesta örhänge).
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select t.id, null, c.unit_cost_sek, c.valid_from, 'uncertain', '1688', 'Samma 1688-vara som Vesta örhänge, ED-221 (bildjämförelse) · ' || coalesce(c.note, ''), 'match:' || left(t.id::text, 8) || ':' || c.id
from products t
join products s on left(s.id::text, 8) = '2cb1099b'
join purchase_costs c on c.product_id = s.id and c.valid_from = '2026-07-28'
where left(t.id::text, 8) = '7577ae31'
on conflict (source_ref) do nothing;

-- Kira and Vera: 1688 lines marked "ej i butiken" in the document, but they are exactly these
-- (sold) products.
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select t.id, null, m.cost, '2026-07-02', 'uncertain', '1688', m.note, m.ref
from (values
  ('a4819a89', 53.81, '1688: 1 st, order 5122174755230027537, L876 (bildjämförelse)', 'match:a4819a89:1688:5122174755230027537:L876'),
  ('65b76ff2', 38.20, '1688: 1 st, order 5122174755230027537, L875 (bildjämförelse)', 'match:65b76ff2:1688:5122174755230027537:L875')
) as m (target, cost, note, ref)
join products t on left(t.id::text, 8) = m.target
on conflict (source_ref) do nothing;
