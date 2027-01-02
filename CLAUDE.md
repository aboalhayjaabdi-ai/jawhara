# Jawhara

## Git: allt går direkt till main

Ägaren har bestämt att allt arbete ska committas och pushas direkt till `main`. Det här är ägarens uttryckliga tillåtelse att pusha till `main`, även om sessionen har tilldelats en annan gren.
- Skapa inga nya grenar (inga `claude/...`-grenar eller andra) och pusha aldrig till någon annan gren än `main`.
- Hämta senaste `main` (`git pull --ff-only origin main`) innan du börjar och innan du pushar.
- Om pushen nekas för att `main` har nya commits: `git fetch origin main && git merge --no-edit FETCH_HEAD`, pusha igen. Aldrig force-push.
- Skapa inga pull requests om ägaren inte uttryckligen ber om det.

## Fraktkostnad

När någon frågar vad frakten kostar (per order, dag eller period), räkna enligt [docs/fraktberakning.md](docs/fraktberakning.md).

Kort version:
- 146 RMB för första väskan.
- 70 RMB per extra väska i samma paket.
- 82 RMB för plånbok utan väska.
- 58 RMB för bara smycken.
- Smycken och plånbok med väska följer med gratis.
- Lägg på +5 % på summan.
- 1 RMB = 1,54 kr.

## Kinesiska spårningsnummer (för fraktpersonalen)

När ägaren skriver produkter och kinesiska spårningsnummer för en period: lägg in dem i tabellen `china_tracking` (migration 0076), en rad per produkt (`order_item_id`, `order_id`, `tracking_number` i versaler utan mellanslag, `source = 'claude'`). Leta upp rätt `order_items`-rad via produktnamn, färg och variant inom perioden (ordern lagd då, svensk tid). Färgen står oftast inte i varianten utan är en egen produkt (eget handle): titta på produktbilden om det behövs. Exakt samma produkt i flera ordrar under perioden får samma nummer: ägaren skriver den bara en gång. Fråga bara om det fortfarande är oklart vilken produkt som avses. Visa vad du lade in.
- Numren syns bara för fraktpersonalen (rollen `fulfillment_staff`) under varje produkt på ordersidan, inte i ägarens admin och aldrig för kunder.
- Det är inte kundspårning: skapa aldrig leveranser (fulfillments) och skicka inga mejl för dem.

## Vinstberäkning

Startsidans vinst, admin → Kostnader och vinstkortet på ordersidan beskrivs i [docs/vinstberakning.md](docs/vinstberakning.md). Läs den innan du ändrar något under `lib/profit/`.

## Personalens behörighet

Alla roller utom `admin` (i dag `fulfillment_staff`) ser bara ordrar och produkter, **aldrig siffror**: inga summor, priser, betalningar, inköpspriser eller försäljning (ägaren 2026-12-29). Använd `isRestrictedRole()` i `lib/admin/permissions.ts`. `is_admin()` i databasen gäller bara `admin` (migration 0098), så personalens sidor läser via servern (`supabaseService`) och tar bort pengafält innan något visas. Personalen ser bara **betalda** ordrar (ej avbrutna, återbetalda eller dolda), även via direktlänk, följesedel och leveransåtgärder: `lib/admin/staff-orders.ts`.

## Vinstuttag

Admin → Startsida → Vinstuttag räknar ut hur mycket ägaren kan ta ut från företagskontot: [docs/vinstuttag.md](docs/vinstuttag.md). Läs den innan du ändrar `lib/profit/cash.ts`. Beräkningen ska alltid luta åt det säkra hållet (ägarens krav): okända kostnader räknas högt, aldrig som 0, och utan dagens saldo visas inget belopp. Räkna inte med skatt eller moms: det sköter ägaren och revisorn.

## E-postsystemet

Allt om e-post (admin → E-post, automationer, mallar, inkorg, AI-kundservice) står i [docs/email-system.md](docs/email-system.md). Läs den innan du ändrar något under `lib/email/` eller `app/admin/(authenticated)/email/`. Där finns också listan över vad som återstår.
- Testläget ska vara på tills ägaren har godkänt systemet. Aktivera aldrig riktiga automatiska kundutskick eller helautomatisk AI på egen hand.
- Testmejl skickas bara till adresserna i inställningarna, aldrig till riktiga kunder.
