# E-postsystemet (admin → E-post)

Status: **under utveckling, inte godkänt för produktion.** Testläget är på som standard
(`email_settings.test_mode`, standard `true`). Det får inte stängas av, och helautomatisk
AI-kundservice får inte aktiveras, förrän ägaren har granskat och godkänt systemet.

Den här filen är också **överlämningen** till nästa Claude-session. Läs avsnittet
"Kvar att göra" först.

## Översikt

| Del | Var |
|---|---|
| Databas | `supabase/migrations/0063`–`0066` (applicerade på projekt `jghzjdirxdxtshywezxz`), `0070` (Claude via Gmail, ska köras av ägaren; 0067–0069 är vinstberäkningen) |
| Inställningar, mallkatalog, design, variabler, kö, worker | `lib/email/system/*` |
| Automationer (order, leverans, returer, varukorg, marknadsföring) | `lib/email/automations/*`, register i `lib/email/system/registry.ts` |
| Inkommande mejl och trådar | `lib/email/inbox/*`, `app/api/webhooks/resend`, `app/api/email/inbound`, kontaktformuläret (`app/api/contact`) |
| Claude-kundservice (Claude Pro via Gmail) | `lib/email/claude/*`, `app/api/mcp`, admin → E-post → Claude. Se [claude-kundservice.md](claude-kundservice.md) |
| Gamla AI-flödet (API, används inte) | `lib/email/ai/*`; facts.ts, prompt.ts, thread.ts och rules.ts används även av Claude-flödet |
| Returer och reklamationer | `lib/email/cases.ts` (tabell `support_cases`) |
| Adminsidor | `app/admin/(authenticated)/email/*`, komponenter i `components/admin/email/*` |
| Adminfrågor och statistik | `lib/email/admin/*` (RPC:erna `email_overview_stats`, `email_automation_stats`, `email_search_conversations`) |
| Ordersidan | `components/admin/email/order-email-card.tsx` (dold för `fulfillment_staff`) |
| Cron | `app/api/cron/email-worker` (kön, väntande varukorgar, spårningspollning) |
| Avregistrering utan inloggning | `app/api/email/unsubscribe`, signerade länkar i `lib/email/system/links.ts` |
| Klickspårade och återställningslänkar | `app/r/[token]` |

Principer:
- Alla utskick går genom kön (`email_jobs`) och `deliverEmail`. Villkoren kontrolleras igen
  före utskick, och idempotensnyckeln förhindrar dubbletter.
- Spärrar (`email_suppressions`), global paus och testläge kontrolleras i workern.
- Ordermejl använder aldrig AI.
- Mallarna har utkast och publicerad version. Riktiga utskick använder alltid den publicerade
  versionen. `renderTemplate` vägrar skicka om något är oersatt, `null` eller en trasig länk.
- Shopify skickar i dag orderbekräftelsen och mejlen om övergivna kassor. Jawharas versioner av
  dessa automationer kan bara slås på efter att admin bekräftat att Shopifys mall är avstängd
  (`config.shopifyDisabledConfirmed`). Annars får kunden dubbla mejl.
- Recensionsförfrågan använder det befintliga systemet (`lib/reviews`). Brytaren synkas med
  `store_settings.review_request_emails_enabled`.

## Gjort

- Schema, kö, worker, loggning, återförsök, idempotens, spärrar, testläge, global paus och
  notifikationer.
- 41 mallar i ett gemensamt designsystem utan emojis och gradienter, med textversion. Mallredigeraren
  har variabler, förhandsvisning för mobil och dator, testmejl (bara till godkända testadresser) och
  återställning till original.
- Alla automationer enligt specifikationen. Standardlägen: transaktionella mejl har märket
  "Aktiveras efter verifiering", och marknadsföring är av.
- Inkorg med trådar, sökning, filter, massåtgärder, anteckningar, koppling till order och säkra
  bilagor (signerade URL:er, farliga typer spärras).
- AI-utkast med tre lägen (globalt och per kategori). Standardläget är "Godkännande krävs".
  Godkännandereglerna kan ändras i admin. Systemet har kostnadsloggning (uppskattad och faktisk),
  dags- och månadsbudget, paus, skydd mot prompt injection, maskning av personuppgifter och kontroll
  av påhittade ordernummer och länkar. Kunskapsbasen redigeras i admin.
- Adminsidorna: Översikt, Inkorg, Godkännande, Automatiseringar, Mallar, Varukorgar, Historik
  (med `?order=`-filter) och Inställningar (inklusive en skrivskyddad DNS-kontroll).
- E-postkort på ordersidan: historik, kundens trådar, skicka mall eller meddelande, skicka igen
  (originalet ligger kvar) och returer/reklamationer.
- "E-post" i adminmenyn med räknare för olästa. De gamla sidorna `/admin/email-templates`
  omdirigerar hit. Den gamla redigeraren är borttagen.
- Nya standardtexter ligger som **utkast** på de fem befintliga mallraderna i `email_templates`.
  De publicerade versionerna är orörda.
- Etiketter i granskningsloggen för alla nya e-poståtgärder (`lib/admin/audit-labels.ts`).
- `npx tsc --noEmit -p .` går rent.

### Leveransstatistik och mejltider (2026-12-12, migrationerna 0075 och 0076 körda)

- `lib/email/system/delivery-stats.ts` räknar på alla ordrar: beställning till skickat, skickat till
  första skanning, tid mellan spårningshändelser, längsta uppehåll per paket, skickat till levererat och
  beställning till full leverans. Den visar snitt, median och tiden som 9 av 10 håller sig inom, per
  kategori (Väskor, Smycken, Övrigt), transportör och produkt (minst 10 levererade ordrar). Exkluderade
  ordrar redovisas med skäl. E-postworkern räknar om en gång per dygn (tabellen `delivery_stats`).
  Resultatet visas i admin → E-post → Inställningar → Leveransstatistik.
- Spårningssidan visar "Beräknad leverans" per paket (`lib/tracking/delivery-estimate.ts`, 2026-12-26).
  Varje paket placeras på det längsta steget det har nått (upphämtat, lämnat Kina, framme i Europa,
  tullklarerat, hos svensk transportör, ute för leverans). Intervallet är 10–90 % av återstående tid för
  levererade paket med samma transportör (4PX, ZS, YT) som fortfarande var på väg efter lika lång väntan.
  I ett test på 307 levererade paket låg den riktiga leveransdagen inom intervallet i 89 % av fallen,
  med ett snitt på 6 dagar. Finns inte tillräckligt många jämförbara paket visas ingen beräkning.
  Underlaget räknas om dagligen tillsammans med statistiken (`estimateModel`).
- `deliveryTiming(kategori)` styr tiderna. Ägarens fasta fördröjning på en automation går alltid före.
  - Beställningen behandlas: median beställning till skickat. Ägaren har satt 3 dagar.
  - Tar längre tid: 9 av 10 till skickat.
  - Påminnelse om spårning: halva mediantiden för transporten.
  - Försenad leverans eller spårningen står still: 9 av 10 paket. Spårningen läses om först, och
    kunden får ett mejl per paket.
  - Har du fått ditt paket?: 9 av 10 till leverans. Hoppas över om spårningen visar levererat och
    levererat-mejlet går ut, eller om ett försenad-mejl redan skickats.
  - Påminnelse om uthämtning: median tid till uthämtning.
- Recensionsförfrågan: 30 dagar efter köpet, men aldrig innan alla paket är levererade enligt
  spårningen. Kontrolleras dagligen, och efter 90 dagar utan bekräftad leverans skickas den inte.
- Kunskapsbasen fylldes med 15 poster (0076). Underlaget var köpvillkoren, frakt- och retursidan,
  vanliga frågor, produktinformationen, statistiken och ägarens tidigare Gmail-svar. Där gamla svar
  krockar med villkoren eller konsumentköplagen gäller villkoren och lagen. Posterna redigeras i admin.

### Slutlig kvalitetssäkring (2026-12-12, migration 0077 ska köras)

- Inga dubbla mejl om samma sak:
  - Påminnelsen om spårning skickas inte om kunden redan har fått mejlet om försenad leverans.
  - Recensionsförfrågan väntar 21 dagar efter "Har du fått ditt paket?", som redan har
    recensionslänkar.
- Claude-kundservicen:
  - Söker i inkorgen 14 dagar bakåt. Kundmejl som har varit obesvarade i mer än 14 dagar lämnas utan
    svar (ägarens regel 2026-12-13). prepare_thread hoppar över dem även om de dyker upp.
  - Hinner en körning inte allt, tas resten vid nästa körning.
  - Utkast som bara skapades för att testläget var på besvaras på nytt när testläget stängs av. Det
    gamla Gmail-utkastet tas då bort.
- Färska uppgifter: innan Claude svarar läses ordern om direkt från Shopify, så betalning,
  återbetalningar, avbokning och leveranser stämmer även om en webhook har missats. Spårningen kontrolleras
  också, högst 30 minuter gammal.
- Övergivna varukorgar visar produktbilder: Shopify skickar inga bilder, så de hämtas via varianten.
- Kunskapsbasen fick åtta nya poster (0077): ändra en order, rabattkoder och 3 för 2, lager, utlandsfrakt och avgifter vid leverans,
  spårning som inte fungerar, betalning och kvitto, samarbeten, samt arga kunder och juridiska frågor.

### Ägarens kundtjänstregler (2026-12-13, migration 0078)

- När kunden vill returnera erbjuder Claude 30 %, sedan 40 % och sedan 50 % återbetalning mot att
  kunden behåller produkterna. Aldrig mer, och inget steg hoppas över. Efter nej till 50 % får kunden
  returanvisning och ärendet flaggas. Accepterar kunden flaggas återbetalningen till ägaren.
- Inga länkar till hemsidan utom när länken är svaret (spårning), inga standardfraser.
- Samma kund med flera öppna Gmail-trådar får ett enda svar, i den nyaste tråden (triage ger de äldre
  action merge, prepare_thread med mirror_only registrerar dem). Svaret ser alla kundens trådar.
- Väljer kunden retur trots trappan: kunden får veta att returinstruktioner med QR-kod kommer via mejl
  och ska invänta dem. Ägaren flaggas för att skicka QR-koden (migration 0079).
- Mejl från kontakt@jawhara.se är kontaktformuläret, alltså en kund. Kopplingen slår upp kunden i
  contact_submissions (tid och adress). Har kunden redan fått svar i en annan tråd efter mejlet
  besvaras det inte igen.
- Varje kundmejl besvaras en gång. Skriver kunden igen besvaras det nya mejlet, men efter 5 svar
  till samma kund på 14 dagar (alla trådar, ai.maxAutoRepliesPerCustomer) svarar Claude inte mer.
  Ägaren får en notis bara om mejlet behöver kollas (owner_check, skip_thread med needs_owner). Kunder i ai.noReplyCustomers besvaras aldrig av Claude. Har ägaren själv svarat kunden de senaste 14 dagarna blir svaret ett utkast
  (owner_handling); Claude söker i Gmail efter kundens andra trådar och följer ägarens beslut.

### Ägarens besked 2026-12-18 (migration 0082)

- Claude kör måndag–fredag varje timme 07–18 och lördag–söndag varje timme 10–15, svensk tid. Röda dagar
  följer veckodagen. Schemat ligger i två schemalagda uppgifter i Claude; `lib/email/claude/schedule.ts`
  är bara till för att admin inte ska varna för nätterna.
- Claude svarar bara på det mejlet handlar om. Tar ett retursvar upp spårning eller leverans utan att
  kunden har frågat, måste det skrivas om (`offTopicDelivery`).
- Avbokning inom 24 timmar från köpet, räknat från när kunden skrev. Därefter hänvisas kunden till retur.
- Avstängda mejl: beställningen behandlas, påminnelse om spårning, spårningsuppdatering, ute för
  leverans, "Har du fått ditt paket?", returen behandlas, återbetalning godkänd, ärende avslutat.
  Kvar i ett normalt köp: orderbekräftelse (Shopify), skickad, levererad och recension. Vid behov:
  försenad, finns att hämta och påminnelse, misslyckad leverans, retur och återbetalning.

- Retur av gamla ordrar, nummer som inte börjar på 9 (migration 0083): ingen trappa utan ett eget svar,
  eftersom åtkomsten till betalningssystemet är förlorad. Svaret ber bara kunden rapportera ett problem
  via Klarna och nämner inte att varan ska skickas tillbaka (migration 0084). Texten ligger i kunskapsbasen, "Retur av gammal
  order". Kunden får bara det mejlet. Ägaren flaggas när det har skickats och varje gång kunden skriver igen,
  och Claude svarar inte mer (migration 0085, `lib/email/ai/old-orders.ts`, `hasKlarnaReply`).

### Ägarens besked 2026-12-26 (migration 0093, körd)

- Kunden ombeds aldrig skriva från en annan e-postadress eller uppge vilken adress hen handlade med.
  Skriver kunden från en annan adress än orderns (ofta via kontaktformuläret eller med ett stavfel i
  kassan) letar `lib/email/inbox/order-match.ts` själv upp ordern: ordernummer i mejlet, e-postadress
  som kunden skriver i mejlet, telefonnummer från formuläret, en nästan likadan adress (stavfel) och
  hela namnet. Det räknas bara som en träff när alla träffar hör till en och samma kund; då används
  kundens senaste order (senaste 180 dagarna). Sättet sparas i `email_conversations.order_match`.
- Hittad order: AI:n svarar om ordern som vanligt men skriver aldrig ut e-postadress, leveransadress,
  telefonnummer eller betalningsuppgifter. Ingen träff: inga orderuppgifter, AI:n säger att vi tittar
  på beställningen och ägaren får en owner_action om att leta upp ordern.
- Tonen (migration 0094, körd): kundtjänsten arbetar för butiken. Svaren är positiva och lugnande,
  ljuger aldrig men lyfter aldrig fram det negativa. Skickad order: "skickad och på väg", spårningslänken,
  beräknad leverans från spårningssidan och "tack för ditt tålamod". Aldrig försenad, dröjer, tyvärr,
  passerad leveranstid eller spårning som står still, och ingen ursäkt för leveranstiden. Förseningen
  står i fakta bara som en INTERNT-rad och går till owner_action. `negativeTone` i
  `lib/email/claude/policy.ts` skickar tillbaka sådana svar för omskrivning (leverans- och orderärenden);
  efter två försök blir svaret ett utkast till ägaren i stället för att skickas.

### Rättad e-postadress på en order (2026-12-28, migration 0095, körd)

- Har kunden skrivit fel adress i kassan sätts den rätta i `orders.email_override` (i databasen, inget
  gränssnitt). Triggern `orders_apply_email_override` skriver den till `orders.email` vid varje insert
  och update, så ordersynken från Shopify inte kan skriva tillbaka den felstavade adressen. Alla mejl
  som läser `orders.email` går då till rätt adress. Shopify, webhooks och synken är oförändrade.
- Första användningen: order #9010399 (m-a-@hotmail.no blev m-a-z@hotmail.no).

## Kvar att göra (i den här ordningen)

Klart (2026-12-10):
- **Bygg:** `npm run build` går igenom. Felet var att admins klientkomponenter via
  `components/admin/email/labels.ts` drog in `lib/email/system/settings.ts` (service-klienten). Kategorierna
  ligger nu i `lib/email/system/ai-categories.ts`. Lokalt kräver bygget Supabase-variabler (även
  dummy-värden) eftersom befintliga API-rutter läser dem vid bygget.
- **Enhetstester:** `npm run test:email` (171 tester, cirka 1 s). `tests/email/env.ts` sätter
  dummy-värden och ersätter `fetch` så att inget test når nätverket. Testerna hittade och rättade:
  `guardReply` godkände `https://jawhara.se.evil.example` och missade fyrsiffriga ordernummer,
  `redactPersonalData` märkte IBAN som kortnummer och `stripQuoted` missade svenska
  Gmail-/Apple Mail-citat.
- **Visuell granskning av mallarna:** alla 41 mallar i 375 och 680 px, ljust och simulerat mörkt läge
  (full invertering som i Gmail-appen och Outlook). Ingen horisontell scroll och inga trasiga bilder.
- **Befintliga utskick:** `send.ts`, `order-cancellation.ts`, `refund-notification.ts` och
  `shipping-confirmation.ts` skickar som förut. Testläget påverkar dem inte, och deras automationer
  är på som standard. Skillnader: Reply-To blir support@, en textversion följer med, adresser som
  studsat hårt spärras, och den nya designen saknar "Med vänliga hälsningar" och styckepriser i
  leverans- och återbetalningsmejlet.

Kvar:
1. **Adminsidorna på mobil:** de är granskade i koden (radbrytande meny, inga tabeller eller fasta
   bredder) men inte med skärmdumpar, eftersom det krävs inloggning och Supabase-nycklar. Gör det
   på en förhandsversion från Vercel eller lokalt med `.env.local`.
2. **Lint:** ESLint är inte konfigurerat (`next lint` frågar interaktivt). Lägg inte till någon
   konfiguration utan att fråga ägaren.
3. **Claude-kundservicen:** följ [claude-kundservice.md](claude-kundservice.md). Ta bort den gamla API-koden först när testet där är godkänt.
4. ~~Driftsättning~~ Klart 2026-12-11: `/api/cron/email-worker` körs var 5:e minut via `vercel.json` (inte pg_cron).

Klart (2026-12-11):
- **Ingen kinesiska i mejl:** transportörens spårningstexter översätts till svenska i
  `lib/tracking/swedish-text.ts` (handskrivna fraser, aldrig maskinöversättning; okänd text blir
  statusens svenska etikett, orter i Kina visas aldrig). Pollern sparar svensk text, äldre rader
  översätts när de läses. `deliverEmail` tar bort kvarvarande kinesiska tecken ur alla automatiska
  mejl och loggar det, och Claudes svar skickas tillbaka för omskrivning om de innehåller kinesiska.
- **Leveranstider per produkt:** tabellen `delivery_time_rules` (migration 0074), redigeras under
  E-post → Inställningar → Leveranstider per produkt. Produktens egen tid gäller före kollektionens,
  kollektionens före standard. Hanteringstid + leveranstid i arbetsdagar. Claude får tiden och
  beräknat leveransdatum per artikel i fakta och i `product_info` (`lib/email/system/delivery-times.ts`).
- **Färsk spårning:** Claude hämtar spårningen från 17TRACK för orderns paket innan den svarar, om
  senaste kontrollen är äldre än 30 minuter.
- **Recensionsförfrågan** skickas 30 dagar efter skickad order (`lib/reviews/schedule.ts`).

## Vad ägaren behöver göra (nycklar, DNS, inställningar)

- AI-kundservicen körs på ägarens Claude Pro via Gmail, utan API-nyckel. Se [claude-kundservice.md](claude-kundservice.md): `CLAUDE_MCP_SECRET` i Vercel, migration 0070, kopplingarna och den schemalagda uppgiften i Claude.
- I Resend: en webhook till `https://www.jawhara.se/api/webhooks/resend` (händelserna
  `email.received`, `email.delivered`, `email.delivery_delayed`, `email.bounced`,
  `email.complained`, `email.opened` och `email.clicked`). Lägg dess signeringsnyckel i
  `RESEND_WEBHOOK_SECRET`.
- `RESEND_RECEIVING_API_KEY` (en nyckel med läsrätt för mottagna mejl).
- Inkommande mejl: MX-post för en subdomän (till exempel `inbox.jawhara.se`) enligt Resend, och
  `INBOUND_EMAIL_DOMAIN`. Alternativt vidarebefordran från Gmail till den adressen. Valfritt:
  `INBOUND_EMAIL_SECRET` för `/api/email/inbound`. Ändra inte befintliga MX-poster på roten.
- Stäng av Shopifys mejl för övergivna kassor (och orderbekräftelsen, om Jawharas version ska
  användas). Bekräfta det sedan i automationen.
- Fyll i returadress och instruktioner i automationen `return_approved`.
- Granska och publicera mallutkasten. Stäng sedan av testläget.
- Valfritt senare: skärp DMARC från `p=none` efter att ha granskat rapporterna.
- Shopify-appen behöver åtkomst till skyddade kunddata före 2027-01-01 för
  `abandonedCheckoutUrl`.
