# Jawhara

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

## Spårningsnummer per produkt

Admin → Ordrar → Spårningsnummer och fraktkopplingen för Claude (`/api/mcp/frakt`) beskrivs i [docs/sparningsnummer.md](docs/sparningsnummer.md). När ägaren skriver spårningsnummer till dig: följ arbetsgången där (hämta, para ihop, visa sammanställning, spara först efter ja).

## Vinstberäkning

Startsidans vinst, admin → Kostnader och vinstkortet på ordersidan beskrivs i [docs/vinstberakning.md](docs/vinstberakning.md). Läs den innan du ändrar något under `lib/profit/`.

## E-postsystemet

Allt om e-post (admin → E-post, automationer, mallar, inkorg, AI-kundservice) står i [docs/email-system.md](docs/email-system.md). Läs den innan du ändrar något under `lib/email/` eller `app/admin/(authenticated)/email/`. Där finns också listan över vad som återstår.
- Testläget ska vara på tills ägaren har godkänt systemet. Aktivera aldrig riktiga automatiska kundutskick eller helautomatisk AI på egen hand.
- Testmejl skickas bara till adresserna i inställningarna, aldrig till riktiga kunder.
