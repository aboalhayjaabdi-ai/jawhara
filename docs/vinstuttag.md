# Vinstuttag (admin → Startsida → Vinstuttag)

Visar hur mycket ägaren kan ta ut från företagskontot utan att det saknas pengar till inköp eller frakt. **Skatt och moms räknas inte**: det sköter ägaren och revisorn (ägaren 2026-12-29). Ägarens rutin: köp in som vanligt varje vardag från företagskontot, och på fredagen skriver du in saldot och tar ut det sidan visar.

Kod: `lib/profit/cash.ts` (reglerna, utan databas), `lib/profit/cash-report.ts` (läser data), sidan `app/admin/(authenticated)/vinstuttag/`. Tester: `npm run test:profit` (`tests/profit/cash.test.ts`).

## Beräkningen

**Ta ut = Saldo − ej gjorda inköp − obetald frakt − buffert**, avrundat nedåt till hela hundratal, aldrig under 0.

- **Saldo:** skrivs in av ägaren. Bara ett saldo inskrivet **i dag** används; annars visas inget belopp.
- **Ej gjorda inköp:** inköpskostnaden (samma regler som vinstberäkningen) för alla betalda ordrar efter datumet "Inköpt till och med". En rad utan inköpspris räknas som det **dyraste priset** i prislistan, aldrig 0.
- **Frakt att betala:** fraktkostnaden enligt `docs/fraktberakning.md` för ordrar efter datumet "Senaste betalda fraktfakturan gällde ordrar till och med" vars fraktfaktura har kommit: skickade för minst 7 dagar sedan (inställning "Fraktfakturan kommer (dagar efter skick)", ägaren 2026-12-29). Nyligen skickade ordrar visas som "räknas en kommande fredag" och dras först när deras faktura har kommit; **exakt samma fraktpris som vinstberäkningen** i admin (inklusive korrigeringar per order), ingen extra marginal (ägaren 2026-12-29). Ordrar som inte skickats räknas när de skickas (ägaren 2026-12-29). Datumet är sista dagen där **alla** ordrar finns på fakturan (fakturan 3 950,14 RMB gick till 13 dec men saknade sju ordrar från 10–13 dec, så datumet är 9 dec).
- **Buffert:** standard 10 000 kr, för annonser som inte dragits än, returer och oväntade kostnader.
- Utan saldo för i dag eller något av de två datumen visas **inget belopp**: sidan gissar aldrig.
- Glömmer ägaren att flytta fram datumen räknas kostnaderna som obetalda, så beloppet blir lägre, aldrig högre.

## Utbetalningar på väg in

Bara information, räknas inte in i beloppet. Ordersumman minus Shopify- och valutaavgift, 8 vardagar (måndag–fredag) efter ordern; helgdagar räknas som vanliga dagar (ändras på sidan). Lördag, söndag och måndag kommer samma dag (räknas som måndag). Ägarens datum 2026-12-29: ordrar 26–28 dec → 7 jan, 29 dec → 8 jan, 30 dec → 11 jan.

## Säkerhet

- Tabellen `cash_plan_settings` (migrering `0096`, `0097`) har RLS utan policy och inga rättigheter för `anon`/`authenticated`: ingen inloggning i webbläsaren kan läsa saldot, inte heller fraktpersonalen. Bara servern (service role) läser och skriver.
- Sidan och server-åtgärderna kräver full admin (`fulfillment_staff` skickas till ordrar, och middleware släpper inte in rollen). Ändringar loggas i audit-loggen, men saldots belopp loggas inte.
- Saldot ligger inte i `store_settings`, som är läsbar för alla.
