# E-postsystemet (admin → E-post)

Status: **under utveckling, inte godkänt för produktion.** Testläget är på som standard
(`email_settings.test_mode`, standard `true`). Det får inte stängas av, och helautomatisk
AI-kundservice får inte aktiveras, förrän ägaren har granskat och godkänt systemet.

Den här filen är också **överlämningen** till nästa Claude-session. Läs avsnittet
"Kvar att göra" först.

## Översikt

| Del | Var |
|---|---|
| Databas | `supabase/migrations/0063`–`0066` (alla applicerade på projekt `jghzjdirxdxtshywezxz`) |
| Inställningar, mallkatalog, design, variabler, kö, worker | `lib/email/system/*` |
| Automationer (order, leverans, returer, varukorg, marknadsföring) | `lib/email/automations/*`, register i `lib/email/system/registry.ts` |
| Inkommande mejl och trådar | `lib/email/inbox/*`, `app/api/webhooks/resend`, `app/api/email/inbound`, kontaktformuläret (`app/api/contact`) |
| AI-kundservice | `lib/email/ai/*` (rules.ts är ren och avgör auto eller godkännande; modellen föreslår bara) |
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
- 42 mallar i ett gemensamt designsystem utan emojis och gradienter, med textversion. Mallredigeraren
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

## Kvar att göra (i den här ordningen)

1. **Bygg:** kör `npm run build` och rätta eventuella fel. Det har inte körts än.
2. **Enhetstester:** projektet har inget testramverk. Använd `node:test` via
   `npx tsx --test tests/email/*.test.ts` och sätt dummy-värden för
   `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:9` och `SUPABASE_SERVICE_ROLE_KEY=test`, eftersom
   service-klienten skapas vid import. Testa de rena funktionerna:
   - `renderTemplate` för alla `TEMPLATES` (inga `{{`, inget `undefined`/`null`, ingen `gradient`,
     inga emojis, `error === null`, och för marknadsföringsmallar en avregistreringslänk). Testa
     också rendering utan förnamn, så att inget "Hej ," blir kvar.
   - `fillVariables` och `assertCleanOutput`.
   - `sanitizeTemplateHtml` (script, `javascript:`-länkar).
   - `decide` i `lib/email/ai/rules.ts` (testläge ger aldrig auto, läget "manual", varje regel,
     `auto_limit`).
   - `redactPersonalData`, `cleanReply` och `guardReply` i `lib/email/ai/prompt.ts`.
   - `stripQuoted` och `senderAuthenticated` i `lib/email/inbox/ingest.ts`.
   - `classifyTracking` i `lib/email/automations/tracking-poll.ts`.
   - `verifySvixSignature` i `lib/email/inbox/resend-inbound.ts`.
   - `createToken` och `verifyToken` i `lib/email/system/links.ts` (fel syfte, utgången token).
   - `resolveRange` i `lib/email/admin/range.ts` (svensk tid, sommartid).

   Lägg till skriptet `"test:email"` i package.json.
3. **Lint:** ESLint är inte konfigurerat (`next lint` frågar interaktivt). Lägg inte till någon
   konfiguration utan att fråga ägaren.
4. **Visuell granskning:** Playwright-skärmdumpar av renderade mallar (375 px och 680 px, ljust och
   mörkt läge) och av adminsidorna på mobil (ingen horisontell scroll).
5. **Driftsättning, efter godkännande:** skapa pg_cron-jobbet `email-worker-5min`, som anropar
   `https://www.jawhara.se/api/cron/email-worker` var 5:e minut med vault-hemligheten
   `shopify_cron_secret` (samma mönster som de befintliga cron-jobben).
6. Kontrollera att `lib/email/send.ts`, `order-cancellation.ts`, `refund-notification.ts` och
   `shipping-confirmation.ts` beter sig som förut för riktiga ordrar. De är omskrivna för att logga
   via det nya systemet.

## Vad ägaren behöver göra (nycklar, DNS, inställningar)

- `ANTHROPIC_API_KEY` i Vercel. Utan den är AI-utkasten avstängda.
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
