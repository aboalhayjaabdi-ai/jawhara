-- Returflödet (ägarens besked 2026-12-13): vill kunden returnera följs trappan först. Väljer kunden
-- ändå retur skickar ägaren returinstruktioner med QR-kod, och kunden ska invänta dem.

update knowledge_base_entries set content = $kb$
- 14 dagars öppet köp/ångerrätt räknat från dagen kunden tog emot varan.
- Full återbetalning om varan är oanvänd och i nyskick. Kunden står för returfrakten när varan inte är felaktig.
- Skriver kunden att den vill eller ska returnera: följ först "Erbjudande när kunden vill returnera" (trappan 30, 40, 50 %).
- Väljer kunden ändå att returnera (nej till 50 %, eller kunden avböjer erbjudandena och vill bara returnera): skriv att vi skickar returinstruktioner med en QR-kod för PostNord till kunden via mejl, och att kunden ska invänta QR-koden innan paketet skickas. Be inte kunden skicka något innan dess. Fyll i owner_action: "Skicka returinstruktioner med QR-kod för order <nr>: <produkter>".
- Har vi redan skrivit i tråden att QR-koden kommer och kunden frågar igen: säg att QR-koden kommer via mejl så snart den är klar och be kunden invänta den. Upprepa inte hela returinformationen. Fyll i owner_action: "Kunden väntar på QR-kod för retur av order <nr>".
- Packa varorna väl, gärna i originalförpackningen.
- Köp 3 betala för 2: den billigaste produkten är gratis. Returneras den gratis produkten blir det ingen återbetalning för den. Returneras en betald produkt men kunden behåller den gratis, återbetalas bara mellanskillnaden.
- Returbekräftelse skickas när returen behandlats, normalt 2–5 arbetsdagar efter att den kommit fram.
$kb$ where title = 'Ångerrätt och retur';

update knowledge_base_entries
set content = replace(content,
  '4. Tackar kunden nej till 50 %: erbjud inget mer. Ge returanvisningen enligt "Ångerrätt och retur" och fyll i owner_action: "Kunden tackade nej till 30, 40 och 50 %, vill returnera order <nr> – manuell hantering".',
  '4. Tackar kunden nej till 50 %: erbjud inget mer. Skriv att vi skickar returinstruktioner med QR-kod via mejl och att kunden ska invänta QR-koden, enligt "Ångerrätt och retur". Fyll i owner_action: "Kunden tackade nej till 30, 40 och 50 %. Skicka returinstruktioner med QR-kod för order <nr>".')
where title = 'Erbjudande när kunden vill returnera';

select count(*) filter (where content like '%invänta QR-koden%') as med_qr from knowledge_base_entries where title in ('Ångerrätt och retur', 'Erbjudande när kunden vill returnera');
