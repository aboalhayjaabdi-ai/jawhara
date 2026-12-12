# Spårningsnummer per produkt

Lägger in spårningsnummer för varje produkt i varje order under en period. Spårningsnumret
syns sedan tydligt under produkten, både på sidan Spårningsnummer och på ordersidan.

Det finns två sätt att göra det:

1. **Admin → Ordrar → Spårningsnummer** (`/admin/orders/sparning`). Både ägaren och
   fraktpersonalen (rollen "Fraktpersonal", med kinesiska texter) kan använda sidan.
2. **Skriva till Claude** via fraktkopplingen (`/api/mcp/frakt`). Claude lägger då in varje
   nummer under rätt produkt.

Båda sparar på samma sätt som "Lägg till leverans" på ordersidan och ERP-API:t.

## Sidan Spårningsnummer

- **Period:** från och till (svensk tid). Standard är de senaste 14 dagarna.
- **Visa:** "Saknar spårningsnummer" (standard) eller "Alla ordrar".
  - Perioden visar bara betalda ordrar som inte är avbrutna eller borttagna.
  - Visar högst 400 ordrar. Välj en kortare period om det är fler.
- **Varje order** visas med varje produkt (bild, namn, variant, antal). Under produkten syns:
  - spårningsnumret, i en grön ruta;
  - "Skickad utan spårningsnummer", om produkten är markerad som skickad men saknar nummer;
  - "Inget spårningsnummer", om produkten inte är skickad.
- **Ett fält per produkt.** Skriv numret där. Om produkten redan har ett nummer blir det du
  skriver en ändring.
- **Klistra in:** skriv eller klistra in en lista och tryck **Fyll i**. Fälten fylls i och
  markeras med gult, men inget sparas än. Exempel:

  ```
  #9010189 ZS29441138299                       hela ordern, ett paket
  9010179 väska ZS111111111, plånbok ZS222222222   per produkt, efter produktens ord
  #9010169 ZS111111111 ZS222222222              i produkternas ordning
  #SE112739                                     en order på egen rad gäller raderna under
  armband 4PX3003517246432CN
  ```

  - Ett nummer för en order gäller alla produkter i ordern som saknar nummer.
  - Ord (namn, färg) paras ihop med produktens namn och variant. å, ä och ö kan skrivas som a och o.
  - Varningar visas för en order som inte finns i listan, ett nummer utan ordernummer, fler
    nummer än produkter och produkter som inte fick något nummer.
- **Granska och spara:** en sammanställning visar per order vad som händer med varje produkt.
  Först när du trycker **Spara** sparas något.

## Vad som händer när ett nummer sparas

Logiken finns i `lib/fulfillment/item-tracking-plan.ts` (ren och testad) och
`lib/fulfillment/item-tracking.ts`.

- **Ny leverans:** produkter i samma order med samma nummer blir ett paket, det vill säga en
  leverans.
  - Leveransen skapas i Shopify först, sedan i Jawhara.
  - Spårningen startas (17TRACK) och kunden får fraktmejlet med numret.
  - Det är samma väg som ERP-API:t (`createShipment` i `lib/erp/shipments.ts`), men med källa
    `admin`.
- **Läggs på leveransen:** en produkt som redan är markerad som skickad utan nummer, till exempel
  med "Markera som fulfilled" i orderlistan, får numret på den leveransen. Kunden får fraktmejlet
  då.
- **Ändras:** ett nytt nummer på en produkt som redan har ett nummer rättar leveransens nummer,
  i Shopify först. Inget nytt mejl skickas.
- **Ett paket har ett nummer.** Om flera produkter skickades i samma leverans ändras numret bara
  när alla produkter i leveransen får samma nummer. Annars visas raden som "Kan inte sparas".
- **Testordrar** får inget fraktmejl och ingen 17TRACK-registrering, precis som i ERP-API:t.
- **Sparas aldrig:** avbrutna, borttagna och obetalda ordrar, återbetalda produkter, ogiltiga
  nummer (6–40 bokstäver och siffror), en produkt som ligger i flera leveranser och ett nummer som
  redan finns på en annan leverans i ordern. De två sista ändras på ordersidan.
- Planen räknas alltid om på servern när du sparar, från aktuella data.
- Ett steg som misslyckas stoppar inte de andra. Numret ligger kvar i fältet så att det kan rättas
  och sparas igen.
- Allt loggas i aktivitetsloggen:
  - från sidan: `orders.tracking_page.*`;
  - från Claude: `claude.create_fulfillment` och `claude.edit_fulfillment_tracking`.

## Skriva till Claude (fraktkopplingen)

Kopplingen har tre verktyg (`lib/fulfillment/tracking-mcp.ts`, `app/api/mcp/frakt/route.ts`):

- `orders_for_tracking`: ordrar för en period eller vissa ordernummer, med varje produkt och dess
  nummer;
- `preview_tracking`: vad som händer, utan att spara;
- `save_tracking`: sparar.

Claude visar alltid en sammanställning och sparar först när du har bekräftat.

**Inställning, en gång** (claude.ai → Inställningar → Connectors → Add custom connector):

- namn: Jawhara frakt;
- adress: `https://www.jawhara.se/api/mcp/frakt`;
- inloggning: API key → Authorization: Bearer, med **samma nyckel** som kundservicekopplingen
  (`CLAUDE_MCP_SECRET_NEW` i Vercel).

Använd kopplingen i en vanlig chatt. **Lägg inte till den i den schemalagda
kundserviceuppgiften.** Den uppgiften läser kundmejl, och den ska inte kunna lägga in
spårningsnummer. Därför är fraktkopplingen en egen adress med egna verktyg.

Exempel på vad du kan skriva till Claude:

> Lägg in spårning för ordrarna 1–7 december:
> #9010189 ZS29441138299
> 9010179 väskan ZS111111111, armbandet och halsbandet ZS222222222

Claude hämtar ordrarna, parar ihop numren med produkterna och frågar om något är oklart. Sedan
visar Claude sammanställningen, och efter ditt ja sparar Claude och visar varje produkt med sitt
nummer.

## Tester

`npm run test:fulfillment`: parsern, planeringsreglerna och kopplingens verktyg.
