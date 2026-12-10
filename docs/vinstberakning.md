# Vinstberäkning (admin → Startsida, Kostnader, ordersidan)

**Vinst = Omsättning − Inköpskostnader − Fraktkostnader − Annonskostnader**

Allt räknas automatiskt från databasen varje gång sidan laddas. Koden finns i `lib/profit/` (`calc.ts` = reglerna, `report.ts` = läser data). Tester: `npm run test:profit`.

## Vilka ordrar räknas

Betalda ordrar (`financial_status` PAID, PARTIALLY_REFUNDED eller REFUNDED), ej annullerade, ej dolda, ej testordrar. Datum = orderns dag i svensk tid.

## Omsättning

`orders.total_price` minus genomförda återbetalningar (`refunds.amount`) för ordern. Återbetalningen räknas på orderns datum, så period och order alltid stämmer överens. Inköps- och fraktkostnaden ligger kvar även om ordern återbetalas. Omsättningen är vad kunden betalade, inklusive kundens frakt och eventuell moms.

## Inköpskostnad

- Tabell `purchase_costs`: pris per produkt (eller en variant), giltigt från ett datum.
- Startdata (migrering `0068`) är genererad från `docs/inkopsberakning.md` avsnitt 12 med `npx tsx scripts/profit/build-purchase-cost-seed.ts`: 645 matchade 1688-rader → 615 prispunkter för 110 produkter. Priset är landat SEK per styck (varor efter rabatt och återbetalning + inrikes frakt i Kina, Riksbankens kurs på betaldagen). Alla har status *osäker* tills ägaren bekräftar dem. *Ej matchade* 1688-rader gissas aldrig.
- En orderrad får priset med senaste datum som är ≤ orderns datum (variantens eget pris eller produktens). Är ordern äldre än första inköpet används första inköpet. Finns bara pris för en annan storlek av samma produkt används det, markerat osäkert.
- Saknas pris räknas raden **inte** som 0 kr: startsidan visar en varning med antal produkter och ordrar, och ordersidan visar "Pris saknas".
- Ändra pris i admin → Kostnader → Inköpspriser. Ett nytt pris blir en ny rad från valt datum; äldre ordrar behåller sitt pris.

## Fraktkostnad

Exakt `docs/fraktberakning.md`: 146 RMB första väskan, 70 per extra väska, 82 plånbok utan väska, 58 bara smycken, smycken/plånbok med väska gratis, gift set = väska, +5 %, 1 RMB = 1,54 kr. Typ avgörs av produktnamnet ("väska", "plånbok"/"korthållare", annars smycke). Ordrar som delar spårningsnummer räknas som ett paket och kostnaden delas mellan dem. Ingen dubbelräkning: inköpspriset innehåller bara frakten inom Kina, inte frakten till Sverige.

## Annonskostnad

- `ad_spend_rates`: kostnad per dag från ett datum tills nästa. Dagar före första datumet = 0 kr.
- `ad_spend_days`: egen kostnad för specifika dagar (0 = avstängt), går före dagskostnaden.
- Varje dag i perioden räknas, även dagar utan ordrar. På ordersidan delas dagens kostnad lika på dagens ordrar.
- ROAS = omsättning / annonskostnad.

## Korrigering per order

`order_cost_overrides`: på ordersidan → Vinst → Korrigera kan inköps- och/eller fraktkostnad sättas manuellt. Tomt fält = automatisk beräkning.

## Driftsättning

Migreringarna `0067_profit_costs.sql` (tabeller) och `0068_purchase_costs_seed.sql` (startpriser) är körda mot projekt `jghzjdirxdxtshywezxz` (2026-12-10): 615 priser för 110 produkter, alla 512 variantkopplingar hittades. Kontroll mot riktiga ordrar: frakten 4–7 dec blev 2 774,77 kr för 12 ordrar, exakt som exemplet i fraktberakning.md. 362 av 1 341 sålda enheter (246 ordrar) saknade då inköpspris. Kvar för ägaren: ange i admin → Kostnader från vilket datum 500 kr/dag gäller.
