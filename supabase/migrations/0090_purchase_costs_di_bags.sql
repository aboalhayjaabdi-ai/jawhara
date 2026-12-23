-- 0090: Inköpspriser för de nya Dior-väskorna (tillagda 2026-12-18) som ägaren angav 2026-12-22, i CNY exkl. frakt.
--   Omräknat med projektets kurs 1 RMB = 1,54 kr, inget påslag.
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, null, x.cost, '2026-12-18', 'verified', 'manual', x.note, x.ref
from (values
  ('evelina-vaska', 231.00, 'Ägaren: 150 CNY × 1,54', 'owner:evelina-vaska/150cny'),
  ('ester-vaska', 308.00, 'Ägaren: 200 CNY × 1,54', 'owner:ester-vaska/200cny'),
  ('emilia-vaska', 231.00, 'Ägaren: 150 CNY × 1,54', 'owner:emilia-vaska/150cny'),
  ('ellen-vaska', 292.60, 'Ägaren: 190 CNY × 1,54', 'owner:ellen-vaska/190cny'),
  ('elisabet-vaska', 385.00, 'Ägaren: 250 CNY × 1,54', 'owner:elisabet-vaska/250cny'),
  ('elise-vaska', 223.30, 'Ägaren: 145 CNY × 1,54', 'owner:elise-vaska/145cny'),
  ('edla-vaska', 154.00, 'Ägaren: 100 CNY × 1,54', 'owner:edla-vaska/100cny'),
  ('edda-vaska', 231.00, 'Ägaren: 150 CNY × 1,54', 'owner:edda-vaska/150cny'),
  ('doris-vaska', 246.40, 'Ägaren: 160 CNY × 1,54', 'owner:doris-vaska/160cny'),
  ('dagmar-vaska', 77.00, 'Ägaren: 50 CNY × 1,54', 'owner:dagmar-vaska/50cny'),
  ('cornelia-vaska', 308.00, 'Ägaren: 200 CNY × 1,54', 'owner:cornelia-vaska/200cny'),
  ('camilla-vaska', 539.00, 'Ägaren: 350 CNY × 1,54', 'owner:camilla-vaska/350cny'),
  ('bodil-vaska', 231.00, 'Ägaren: 150 CNY × 1,54', 'owner:bodil-vaska/150cny'),
  ('berit-vaska', 523.60, 'Ägaren: 340 CNY × 1,54', 'owner:berit-vaska/340cny'),
  ('annabelle-vaska', 184.80, 'Ägaren: 120 CNY × 1,54', 'owner:annabelle-vaska/120cny'),
  ('anita-vaska', 215.60, 'Ägaren: 140 CNY × 1,54', 'owner:anita-vaska/140cny'),
  ('anette-vaska', 477.40, 'Ägaren: 310 CNY × 1,54', 'owner:anette-vaska/310cny'),
  ('alvina-vaska', 215.60, 'Ägaren: 140 CNY × 1,54', 'owner:alvina-vaska/140cny'),
  ('alba-vaska', 231.00, 'Ägaren: 150 CNY × 1,54', 'owner:alba-vaska/150cny'),
  ('agneta-vaska', 261.80, 'Ägaren: 170 CNY × 1,54', 'owner:agneta-vaska/170cny'),
  ('ada-vaska', 277.20, 'Ägaren: 180 CNY × 1,54', 'owner:ada-vaska/180cny')
) as x (handle, cost, note, ref)
join products p on p.handle = x.handle and p.created_at >= '2026-12-18'
on conflict (source_ref) do nothing;
