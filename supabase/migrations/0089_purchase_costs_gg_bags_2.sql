-- 0089: Inköpspriser för tre GG-väskor (ägaren 2026-12-22), i CNY exkl. frakt, × 1,54, inget påslag.
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, null, x.cost, '2026-12-18', 'verified', 'manual', x.note, x.ref
from (values
  ('clementine-vaska', 154.00, 'Ägaren: 100 CNY × 1,54', 'owner:clementine-vaska/100cny'),
  ('hilma-vaska', 238.70, 'Ägaren: 155 CNY × 1,54', 'owner:hilma-vaska/155cny'),
  ('alexandra-vaska', 231.00, 'Ägaren: 150 CNY × 1,54', 'owner:alexandra-vaska/150cny')
) as x (handle, cost, note, ref)
join products p on p.handle = x.handle and p.created_at >= '2026-12-18'
on conflict (source_ref) do nothing;
