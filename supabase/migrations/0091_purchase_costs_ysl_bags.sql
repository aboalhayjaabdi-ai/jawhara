-- 0091: Inköpspriser för de nya YSL-väskorna (tillagda 2026-12-18) som ägaren angav 2026-12-22, i CNY exkl. frakt.
--   Omräknat med projektets kurs 1 RMB = 1,54 kr, inget påslag.
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, null, x.cost, '2026-12-18', 'verified', 'manual', x.note, x.ref
from (values
  ('olga-vaska', 338.80, 'Ägaren: 220 CNY × 1,54', 'owner:olga-vaska/220cny'),
  ('lotta-vaska', 46.20, 'Ägaren: 30 CNY × 1,54', 'owner:lotta-vaska/30cny'),
  ('ingela-vaska', 184.80, 'Ägaren: 120 CNY × 1,54', 'owner:ingela-vaska/120cny'),
  ('hanne-vaska', 169.40, 'Ägaren: 110 CNY × 1,54', 'owner:hanne-vaska/110cny'),
  ('gunilla-vaska', 261.80, 'Ägaren: 170 CNY × 1,54', 'owner:gunilla-vaska/170cny'),
  ('emmy-vaska', 215.60, 'Ägaren: 140 CNY × 1,54', 'owner:emmy-vaska/140cny'),
  ('elsie-vaska', 385.00, 'Ägaren: 250 CNY × 1,54', 'owner:elsie-vaska/250cny'),
  ('dorotea-vaska', 261.80, 'Ägaren: 170 CNY × 1,54', 'owner:dorotea-vaska/170cny'),
  ('carin-vaska', 292.60, 'Ägaren: 190 CNY × 1,54', 'owner:carin-vaska/190cny'),
  ('cajsa-vaska', 315.70, 'Ägaren: 205 CNY × 1,54', 'owner:cajsa-vaska/205cny'),
  ('birgitta-vaska', 292.60, 'Ägaren: 190 CNY × 1,54', 'owner:birgitta-vaska/190cny'),
  ('arja-vaska', 292.60, 'Ägaren: 190 CNY × 1,54', 'owner:arja-vaska/190cny'),
  ('aina-vaska', 200.20, 'Ägaren: 130 CNY × 1,54', 'owner:aina-vaska/130cny'),
  ('allegra-vaska', 723.80, 'Ägaren: 470 CNY × 1,54', 'owner:allegra-vaska/470cny'),
  ('adina-vaska', 200.20, 'Ägaren: 130 CNY × 1,54', 'owner:adina-vaska/130cny'),
  ('karla-vaska', 338.80, 'Ägaren: 220 CNY × 1,54', 'owner:karla-vaska/220cny')
) as x (handle, cost, note, ref)
join products p on p.handle = x.handle and p.created_at >= '2026-12-18'
on conflict (source_ref) do nothing;
