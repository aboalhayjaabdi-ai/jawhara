-- 0072: Inköpspris för "Presentask smycken" (tidigare "Presentask"), 2026-12-11.
-- Asken ligger i docs/inkopsberakning.md under "Förpackning/drift", som inte är med i avsnitt 12.
-- Butikens beskrivning: "Presentask i kartong, Mått: 7.5 x 7.5 x 3.5" = 1688-askens storlek 7.5*7.5*3.5cm
-- (高档黑色系首饰盒天地盖…, offer 933825974205):
--   2026-11-26 order 5127449727188027537: 2 st, 11.95 kr landat → 5.98 kr/st
--   2026-12-06 order 5127636494443081911: 2 st, 12.16 kr landat → 6.08 kr/st (senaste köpet)
-- Ägaren 2026-12-11: "presentask finns i 1688".
insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, null, x.cost, x.day::date, 'verified', '1688', x.note, x.ref
from (values
  (5.98, '2026-11-26', '1688: 2 st, order 5127449727188027537 (ask 7.5×7.5×3.5 cm)', '1688:presentask/2026-11-26'),
  (6.08, '2026-12-06', '1688: 2 st, order 5127636494443081911 (ask 7.5×7.5×3.5 cm)', '1688:presentask/2026-12-06')
) as x (cost, day, note, ref)
join products p on left(p.id::text, 8) = '00700564'
on conflict (source_ref) do nothing;
