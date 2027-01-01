-- 0092: Inköpspriser för de nya Prada-väskorna (tillagda 2026-12-18) som ägaren angav 2026-12-22, i CNY exkl. frakt.
--   Omräknat med projektets kurs 1 RMB = 1,54 kr, inget påslag.
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, null, x.cost, '2026-12-18', 'verified', 'manual', x.note, x.ref
from (values
  ('kicki-vaska', 770.00, 'Ägaren: 500 CNY × 1,54', 'owner:kicki-vaska/500cny'),
  ('idun-vaska', 1339.80, 'Ägaren: 870 CNY × 1,54', 'owner:idun-vaska/870cny'),
  ('gudrun-vaska', 1093.40, 'Ägaren: 710 CNY × 1,54', 'owner:gudrun-vaska/710cny'),
  ('elna-vaska', 292.60, 'Ägaren: 190 CNY × 1,54', 'owner:elna-vaska/190cny'),
  ('edit-vaska', 231.00, 'Ägaren: 150 CNY × 1,54', 'owner:edit-vaska/150cny'),
  ('cilla-vaska', 1170.40, 'Ägaren: 760 CNY × 1,54', 'owner:cilla-vaska/760cny'),
  ('britt-vaska', 361.90, 'Ägaren: 235 CNY × 1,54', 'owner:britt-vaska/235cny'),
  ('berta-vaska', 1108.80, 'Ägaren: 720 CNY × 1,54', 'owner:berta-vaska/720cny'),
  ('asta-vaska', 1108.80, 'Ägaren: 720 CNY × 1,54', 'owner:asta-vaska/720cny'),
  ('annelie-vaska', 246.40, 'Ägaren: 160 CNY × 1,54', 'owner:annelie-vaska/160cny'),
  ('ann-vaska', 246.40, 'Ägaren: 160 CNY × 1,54', 'owner:ann-vaska/160cny')
) as x (handle, cost, note, ref)
join products p on p.handle = x.handle and p.created_at >= '2026-12-18'
on conflict (source_ref) do nothing;
