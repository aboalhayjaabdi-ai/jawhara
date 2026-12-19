-- 0080: Ägaren 2026-12-14: "H väska liten" köps för 65 RMB → 65 × 1,54 = 100,10 kr, inget påslag.
-- Läggs på alla fyra färgerna (samma modell). Inga tidigare köp → gäller alla ordrar.
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, null, 100.10, '2026-12-14', 'verified', 'manual', 'Ägaren: 65 RMB × 1,54', 'owner:h-vaska-liten/65rmb:' || left(p.id::text, 8)
from products p
where p.title = 'H väska liten'
on conflict (source_ref) do nothing;
