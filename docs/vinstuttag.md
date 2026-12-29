# Vinstuttag (admin → Startsida → Vinstuttag)

Visar hur mycket ägaren kan ta ut från företagskontot utan att det saknas pengar till inköp eller frakt. **Skatt och moms räknas inte**: det sköter ägaren och revisorn (ägaren 2026-12-29). Ägarens rutin: köp in som vanligt varje vardag från företagskontot, och på fredagen skriver du in saldot och tar ut det sidan visar.

Kod: `lib/profit/cash.ts` (reglerna, utan databas), `lib/profit/cash-report.ts` (läser data), sidan `app/admin/(authenticated)/vinstuttag/`. Tester: `npm run test:profit` (`tests/profit/cash.test.ts`).

## Beräkningen

**Ta ut = Saldo − ej gjorda inköp − obetald frakt − buffert**, avrundat nedåt till hela hundratal, aldrig under 0.

- **Saldo:** skrivs in av ägaren. Bara ett saldo inskrivet **i dag** används; annars visas inget belopp.
- **Ej gjorda inköp:** inköpskostnaden (samma regler som vinstberäkningen) för alla betalda ordrar efter datumet "Inköpt till och med". En rad utan inköpspris räknas som det **dyraste priset** i prislistan, aldrig 0.
- **Obetald frakt:** fraktkostnaden enligt `docs/fraktberakning.md` för **alla** ordrar efter datumet "Senaste betalda fraktfakturan gällde ordrar till och med", skickade eller inte (ägaren 2026-12-29), plus **25 % marginal** (`FREIGHT_SAFETY`; fakturan visade 110–185 RMB för en väska, snitt 146). Ordrar som inte skickats räknas som egna paket.
- **Buffert:** standard 10 000 kr, för annonser som inte dragits än, returer och oväntade kostnader.
- Utan saldo för i dag eller något av de två datumen visas **inget belopp**: sidan gissar aldrig.
- Glömmer ägaren att flytta fram datumen räknas kostnaderna som obetalda, så beloppet blir lägre, aldrig högre.

## Utbetalningar på väg in

Bara information, räknas inte in i beloppet. Ordersumman minus Shopify- och valutaavgift, 10 bankdagar efter ordern (ändras på sidan). Lördag, söndag och måndag betalas ut samma dag (räknas som måndag). Svenska bankhelgdagar hoppas över (nyår, trettondagen, långfredag, annandag påsk, 1 maj, Kristi himmelsfärd, 6 juni, midsommarafton, julafton, juldagen, annandag jul, nyårsafton).

## Säkerhet

- Tabellen `cash_plan_settings` (migrering `0096`, `0097`) har RLS utan policy och inga rättigheter för `anon`/`authenticated`: ingen inloggning i webbläsaren kan läsa saldot, inte heller fraktpersonalen. Bara servern (service role) läser och skriver.
- Sidan och server-åtgärderna kräver full admin (`fulfillment_staff` skickas till ordrar, och middleware släpper inte in rollen). Ändringar loggas i audit-loggen, men saldots belopp loggas inte.
- Saldot ligger inte i `store_settings`, som är läsbar för alla.
