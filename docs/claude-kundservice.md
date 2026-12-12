# Claude-kundservice via Gmail (Claude Pro)

Claude läser och besvarar kundmejl i ägarens Gmail med ägarens eget Claude-abonnemang (Pro).
Systemet har ingen Anthropic API-nyckel och ingen kostnad per anrop. Hemsidan anropar aldrig
Claude, utan det är Claude som anropar hemsidan.

Ägaren har bestämt att helautomatiskt läge är standard. **Testläget gäller ändå** tills ägaren
stänger av det. Då skickar Claude svar bara till testadresserna, och alla andra får ett utkast i
Gmail-tråden (se CLAUDE.md).

## Hur det hänger ihop

```
Kund ──mejl──▶ Gmail (support@jawhara.se, Google Workspace)
                  ▲   │
     svar i tråden│   │ läser trådar (Gmail-kopplingen i Claude)
                  │   ▼
        Claude Pro, schemalagd uppgift i molnet (varje timme)
                      │  verktyg: start_run, triage_threads, prepare_thread, submit_reply,
                      │  confirm_reply, order_details, product_info, skip_thread, finish_run
                      ▼
        https://www.jawhara.se/api/mcp  (Jawhara-kopplingen, Bearer CLAUDE_MCP_SECRET)
                      │
                      ▼
        Supabase: email_conversations / email_messages (adminens inkorg),
                  ai_reply_drafts (channel = 'gmail'), claude_runs, claude_thread_claims
```

- **Automatiska mejl** går som förut genom kön, workern och Resend: orderbekräftelser,
  leveransmejl, spårning, returer, återbetalningar, övergivna varukorgar och recensioner. Claude
  rör dem inte och använder inte abonnemanget för dem. De har `Reply-To: support@jawhara.se`, så
  kundernas svar hamnar i Gmail, där Claude hanterar dem.
- **Beslut:** `lib/email/claude/policy.ts` (ren och testad) avgör om ett svar skickas, blir ett
  utkast, ska skrivas om eller hoppas över:
  - Väntaregler i inställningarna håller inne svaret. Alla är avstängda som standard.
  - Testläget gör alla svar till utkast, utom svar till testadresserna.
  - Gränsen för antal automatiska svar per tråd (8) gör svaret till ett utkast.
  - En länk eller ett ordernummer som inte går att verifiera ger "skriv om", och efter två försök blir svaret ett utkast.
- **Ingenting räknas som besvarat** förrän Claude har bekräftat Gmail-id:t för det skickade
  svaret (`confirm_reply`).
- **Gmail är facit:** en tråd vars senaste meddelande är vårt räknas som besvarad. Om ägaren
  själv svarar i Gmail ser nästa körning det, registrerar svaret i admin och svarar inte igen.
- **Lås:** en körning åt gången (`claude_runs`, heartbeat). Varje tråd får dessutom ett lån på
  30 minuter (`claude_claim_thread`). En körning som aldrig avslutades markeras "avbruten" av
  nästa körning, och då lämnas dess ärenden tillbaka.
- **Behörigheter:** kopplingen ger bara det kundservicen behöver:
  - en kunds verifierade orderfakta, och bara när avsändaren äger ordern;
  - produkter, med pris, varianter och lagerstatus men utan leverantör och SKU;
  - kunskapsbasen och butikens villkor.

  Ingen allmän databasåtkomst, inga adresser eller telefonnummer, inga inköpspriser och inga interna anteckningar.
- **Instruktioner:** arbetsinstruktionerna (`lib/email/claude/instructions.ts`) och kunskapsbasen
  (admin → E-post → Inställningar) hämtas vid varje körning. Uppgiften i Claude behöver aldrig
  ändras.

## Vad Claude Pro faktiskt tillåter (verifierat 2026-12-10)

Källor: code.claude.com/docs/en/routines, support.claude.com (Cowork scheduled tasks, Google
Workspace connectors, custom connectors, usage credits).

- Schemalagda uppgifter finns på Pro och körs i molnet, även när datorn är avstängd. Det gäller
  så länge ingen lokal mapp eller "Require this computer" är vald.
- **Kortaste intervallet är en gång i timmen.** Tätare scheman avvisas. Svarstiden blir därför
  upp till ungefär en timme.
- Körningarna drar från abonnemangets användning, en 5-timmarsgräns och en veckogräns, och
  delas med ägarens övriga användning av Claude.
  - **Utan usage credits** avvisas körningar när gränsen är nådd, tills den återställs. Det
    kostar aldrig något extra.
  - Slå **inte** på usage credits (claude.ai/settings/usage) om det aldrig ska kosta extra.
  - Ett ärende som inte hinns med ligger kvar i Gmail och tas vid nästa körning.
- Gmail-kopplingen kan söka, läsa trådar och bilagor (upp till cirka 12 MB), svara, skapa utkast
  och skicka.
  - I schemalagda körningar kan skrivåtgärder vänta på godkännande, om de inte är tillåtna för
    schemalagda körningar. Se steg 4 nedan.
  - Dokumentationen säger inte uttryckligen att ett svar via kopplingen hamnar i samma tråd och
    under Skickat. Det verifieras i testet nedan.
- Egna kopplingar (remote MCP) finns på Pro, med API-nyckel som `Authorization: Bearer`.
  Servern måste vara publik via HTTPS på port 443, vilket den är när koden är deployad.

## Inställning (ägaren gör detta en gång)

1. **Vercel:** lägg till `CLAUDE_MCP_SECRET` (eller `CLAUDE_MCP_SECRET_NEW`, som används i produktionen), en lång slumpmässig sträng på minst 32 tecken,
   till exempel från en lösenordshanterare. Gör sedan en deploy.
2. **Supabase:** kör `supabase/migrations/0070_email_claude_gmail.sql` i SQL Editor. Migrationen
   lägger bara till saker och ändrar inget befintligt.
3. **Claude, kopplingar** (claude.ai → Inställningar → Connectors):
   - Slå på **Gmail** och logga in med kontot för `support@jawhara.se`, eller den adress kunderna
     skriver till.
     - Google Workspace: om inloggningen stoppas, markera Claude som betrodd app i
       admin.google.com (Security → API controls).
   - Lägg till en egen koppling ("Add custom connector"):
     - namn: Jawhara;
     - adress: `https://www.jawhara.se/api/mcp`;
     - inloggning: API key → Authorization: Bearer, med värdet från steg 1.
4. **Claude, schemalagd uppgift:**
   - Gå till Cowork → Scheduled → New task.
   - Välj **varje timme** och **ingen mapp**.
   - Klistra in texten från admin → E-post → Claude, eller `SCHEDULED_TASK_PROMPT` i
     `lib/email/claude/instructions.ts`.
   - Sätt uppgiftens godkännandeläge så att Gmail- och Jawhara-verktygen får köras i schemalagda
     körningar ("Allow for all scheduled runs"). Annars väntar körningen på ett klick.
   - Ta bort kopplingar som uppgiften inte behöver, även **Jawhara frakt** (`/api/mcp/frakt`,
     se `docs/sparningsnummer.md`).
   - Alternativ: en Claude Code-uppgift i molnet (claude.ai/code/routines eller `/schedule`), som
     startar i auto-läge. Där kan en klassificerare stoppa utskick, så Cowork-uppgiften är
     enklare för just mejl.
5. **Admin → E-post → Inställningar → Claude-kundservice:**
   - Fyll i Gmail-adressen och schemat ("Varje timme").
   - Skriv dina regler i kunskapsbasen, till exempel för returer, kompensation, återbetalningar
     och tonläge.
   - Kontrollera att `support@jawhara.se` och andra egna adresser inte finns bland testadresserna,
     om de inte ska vara det.

## Test från början till slut (med testläget på)

Använd en testadress som finns i testmottagarna, till exempel en egen privat adress.

1. Skicka ett mejl från testadressen till Gmail-adressen och nämn ett ordernummer som är
   registrerat på testadressen.
2. Vänta på nästa körning, eller klicka "Run now" i Claude. Körningen syns i admin → E-post → Claude.
3. Kontrollera i admin:
   - ärendet finns i inkorgen med mejlet;
   - ordern är kopplad och identiteten verifierad;
   - svaret är registrerat som "Besvarat automatiskt".
4. Kontrollera i Gmail:
   - svaret ligger i **samma tråd** och under **Skickat**;
   - det är skickat från rätt adress;
   - det har ingen signatur och inga emojis.
5. Kör igen ("Run now"). Tråden ska få "Redan besvarad" och inget nytt svar skickas.
6. Svara från testadressen med en följdfråga. Nästa körning ska svara i samma tråd och ta hänsyn
   till det tidigare.
7. Svara själv i Gmail på ett testmejl före körningen. Claude ska inte svara, och ditt svar ska
   synas i admin.
8. Skicka från en adress som **inte** är testadress. Det ska bli ett Gmail-utkast och
   "Väntar på dig" i admin, inget skickat mejl.
9. Pausa i admin → E-post → Claude. Nästa körning ska avsluta direkt ("Pausad"), medan
   orderbekräftelser och leveransmejl fortsätter.
10. Datorn avstängd: stäng av datorn och kontrollera efteråt att körningarna fortsatte i historiken.
11. Avbruten körning: avbryt en körning i Claude mitt i. Nästa körning ska markera den som
    "Avbröts", och ärendet ska besvaras då.
12. Användningsgräns: när gränsen nås syns det i Claudes historik som "usage limit". I admin syns
    det som en avbruten körning eller som att ingen ny körning har kommit. Inget ärende ska
    markeras som besvarat.

När allt är godkänt stänger ägaren av testläget. Först då skickas automatiska svar till riktiga kunder.

## Den gamla API-lösningen

Följande byggdes för Anthropic API, används inte och har ingen nyckel:
- `lib/email/ai/client.ts` (SDK, kostnad, budget);
- `lib/email/ai/cost.ts`;
- `generateDraft` och `rewriteDraft` i `lib/email/ai/pipeline.ts`;
- `handleInboundForAi` i `app/api/webhooks/resend` och `app/api/email/inbound`;
- tabellen `ai_usage_log`;
- `@anthropic-ai/sdk` i package.json.

Adminpanelen visar inte längre modell, budget eller kostnad, och "Skriv om med AI" och
"Skapa AI-utkast" är dolda.

Plan: **när testet ovan är godkänt** tas dessa filer och beroendet bort i en egen commit.
`approveDraft` och `rejectDraft` behålls, eftersom de används för godkännanden. Det gör även
`decide()`, som är testad. Historik, tabeller och kundservicefunktioner behålls.
