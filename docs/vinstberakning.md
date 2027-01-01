# Vinstberäkning (admin → Startsida, Kostnader, ordersidan)

**Vinst = Omsättning − Inköpskostnader − Fraktkostnader − Annonskostnader − Shopify-avgifter − Valutaavgift**

Allt räknas automatiskt från databasen varje gång sidan laddas. Koden finns i `lib/profit/` (`calc.ts` = reglerna, `report.ts` = läser data). Tester: `npm run test:profit`.

## Vilka ordrar räknas

Betalda ordrar (`financial_status` PAID, PARTIALLY_REFUNDED eller REFUNDED), ej annullerade, ej dolda, ej testordrar. Datum = orderns dag i svensk tid.

## Omsättning

`orders.total_price` minus genomförda återbetalningar (`refunds.amount`) för ordern. Återbetalningen räknas på orderns datum, så period och order alltid stämmer överens. Inköps- och fraktkostnaden ligger kvar även om ordern återbetalas. Omsättningen är vad kunden betalade, inklusive kundens frakt och eventuell moms.

## Inköpskostnad

- Tabell `purchase_costs`: pris per produkt (eller en variant), giltigt från ett datum.
- Startdata (migreringar `0068` och `0069`) är genererad från `docs/inkopsberakning.md` avsnitt 12 med `npx tsx scripts/profit/build-purchase-cost-seed.ts supabase/migrations/00NN_namn.sql` (skriv en ny migrering när dokumentet ändras; bara nya prispunkter läggs till). 919 matchade 1688-rader → 880 prispunkter för 206 produkter. Priset är landat SEK per styck (varor efter rabatt och återbetalning + inrikes frakt i Kina, Riksbankens kurs på betaldagen). Rader som ägaren godkänt (*verifierad*, 274 st) får status *bekräftad*, övriga (*osäker*, 645 st) är osäkra tills ägaren bekräftar dem. *Ej matchad* och *ej i butiken* gissas aldrig.
- **Senaste köpet gäller** (ägarens regel 2026-12-11): har en produkt köpts flera gånger till olika priser används priset från det senaste 1688-köpet av produkten, oavsett storlek eller färgvariant, för alla ordrar. Samma dag: den egna variantens köp, annars högsta priset.
- Ett pris som läggs in i admin gäller från sitt datum, och bara om det är nyare än senaste köpet. Äldre ordrar behåller sitt pris. Finns bara inlagda priser gäller det senaste med datum ≤ orderns datum (före det första: det första).
- Ordning: produktens egna priser → **samma modell**: en annan produkt med exakt samma namn (t.ex. alla färger av "H armband"; "H armband smal" är en annan modell). Ägarens regel 2026-12-10: samma modell kostar lika oavsett färg och storlek. Under Kostnader visas sådana produkter som "Samma modell".
- `0071` lägger till bildmatchade priser mellan olika namn (Spik armband = Spik armband diamant, Yana = Yvonne, Camille = Carmen, Hoop örhänge, Kira, Vera). De är markerade osäkra tills ägaren bekräftar.
- `0072` lägger till Presentask smycken (tidigare "Presentask"): asken 7,5×7,5×3,5 cm under "Förpackning/drift" i 1688-filen, 6,08 kr/st (senaste köpet 2026-12-06).
- Saknas pris räknas raden **inte** som 0 kr: startsidan visar en varning med antal produkter och ordrar, och ordersidan visar "Pris saknas".
- Ändra pris i admin → Kostnader → Inköpspriser. Ett nytt pris blir en ny rad från valt datum; äldre ordrar behåller sitt pris. Listan visar priset som gäller i dag.

## Fraktkostnad

Exakt `docs/fraktberakning.md`: 146 RMB första väskan, 70 per extra väska, 82 plånbok utan väska, 58 bara smycken, smycken/plånbok med väska gratis, gift set = väska, +5 %, 1 RMB = 1,54 kr. Typ avgörs av produktnamnet ("väska", "plånbok"/"korthållare", annars smycke). Ordrar som delar spårningsnummer räknas som ett paket och kostnaden delas mellan dem. Ingen dubbelräkning: inköpspriset innehåller bara frakten inom Kina, inte frakten till Sverige.

## Annonskostnad

- `ad_spend_rates`: kostnad per dag från ett datum tills nästa. Dagar före första datumet = 0 kr.
- `ad_spend_days`: egen kostnad för specifika dagar (0 = avstängt), går före dagskostnaden.
- Varje dag i perioden räknas, även dagar utan ordrar.
- Ordersidans vinstkort räknar **inte** med annonskostnad (ägarens önskan 2026-12-12): vinst = ordervärde − inköp − frakt. Annonserna räknas bara på startsidan och under Kostnader.
- ROAS = omsättning / annonskostnad.

## Shopify-avgifter

- `payment_fee_rates` (migrering `0081`): procent av ordersumman + fast belopp per order, från ett datum tills nästa. Ändras i admin → Kostnader → Shopify-avgift.
- Gäller betalda ordrar vars köp gick via Shopify Payments (`payments.gateway`); t.ex. Stripe-ordrar får ingen avgift. Underlaget är `orders.total_price` (det kunden debiterades), och avgiften ligger kvar om ordern återbetalas.
- Före första datumet = 0 kr. Startsidan visar en blå ruta tills en avgift är angiven. Ordersidan visar avgiften som egen rad.

## Valutaavgift

- `payment_fee_rates.currency_percent` (migrering `0087`, ägaren 2026-12-22): 2 % av `orders.total_price` på varje betald order, oavsett betalsätt. Samma daterade rader som Shopify-avgiften; ändras i samma formulär.
- Ligger kvar om ordern återbetalas. Egen rad på startsidan ("Valutaavgift") och på ordersidan.

## Korrigering per order

`order_cost_overrides`: på ordersidan → Vinst → Korrigera kan inköps- och/eller fraktkostnad sättas manuellt. Tomt fält = automatisk beräkning.

## Driftsättning

Migreringarna `0067_profit_costs.sql` (tabeller) och `0068_purchase_costs_seed.sql` (startpriser) är körda mot projekt `jghzjdirxdxtshywezxz` (2026-12-10), inklusive `0069`: 880 priser för 206 produkter. Kontroll mot riktiga ordrar: frakten 4–7 dec blev 2 774,77 kr för 12 ordrar, exakt som exemplet i fraktberakning.md. Efter samma-modell-regeln och `0071` saknar 1 av 1 341 sålda enheter inköpspris (efter `0072` och `0073`, där ägaren angav Love örhänge 28, Amor ring 11, Daria giftset 218 och RH skal 10 CNY): en egen orderrad "#SE10173" på #SE11733 (398 kr) utan produkt (inga motsvarande 1688-inköp hittades). Med regeln om senaste köpet (2026-12-11) blev inköpskostnaden för alla ordrar 77 238 kr (tidigare 72 058 kr med pris efter datum). Kvar för ägaren: ange i admin → Kostnader från vilket datum 500 kr/dag gäller.
