-- 0073: Inköpspriser som ägaren angav 2026-12-11 (inga motsvarande köp i 1688-filen):
--   Love örhänge 28 CNY, Amor ring 11 CNY, Daria giftset 218 CNY, RH skal 10 CNY. Omräknat med projektets kurs 1 RMB = 1,54 kr, inget påslag.
-- Gäller alla ordrar (ett inlagt pris gäller även ordrar före sitt datum när inget tidigare finns).
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, null, x.cost, '2026-12-11', 'verified', 'manual', x.note, x.ref
from (values
  ('d5ceabc5', 43.12, 'Ägaren: 28 CNY × 1,54', 'owner:love-orhange/28cny'),
  ('89f74faf', 16.94, 'Ägaren: 11 CNY × 1,54', 'owner:amor-ring/11cny'),
  ('53266098', 335.72, 'Ägaren: 218 CNY × 1,54', 'owner:daria-giftset/218cny'),
  ('25b0bc6b', 15.40, 'Ägaren: 10 CNY × 1,54', 'owner:rh-skal/10cny')
) as x (prefix, cost, note, ref)
join products p on left(p.id::text, 8) = x.prefix
on conflict (source_ref) do nothing;
