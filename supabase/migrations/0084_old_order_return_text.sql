-- Ägarens besked 2026-12-18: svaret vid retur av gamla ordrar säger bara att kunden rapporterar
-- problemet via Klarna. Inget om att skicka tillbaka varan: ägaren kontaktar kunden om det själv.
-- Gränsen per kund höjs till 5 svar.

update knowledge_base_entries
set content = $kb$
Gäller när kunden vill returnera en order som är märkt GAMMAL ORDER i orderdatan. Posten går före "Erbjudande när kunden vill returnera" och "Ångerrätt och retur": erbjud aldrig 30, 40 eller 50 %, fråga inte varför och lämna owner_action tomt.
Svara med den här texten. Byt ut namn och ordernummer, och översätt om kunden skriver på ett annat språk. Har vi redan svarat kunden i tråden anpassar du bara första stycket, så att det passar det kunden senast skrev:

Hej <förnamn>,

Tack för ditt mejl. Vi har tagit emot din begäran om retur för order <nr>.

Vi har tyvärr förlorat åtkomsten till vårt betalningssystem för din order. Vi är helt utelåsta och kan inte återbetala manuellt. Vi ber verkligen om ursäkt för besväret.

För att få pengarna tillbaka behöver du rapportera ett problem via Klarna:

1. Öppna Klarna-appen och välj ditt köp.
2. Välj att rapportera ett problem.

Vi ber återigen om ursäkt för krånglet. Svara gärna på det här mejlet om du har några frågor.

Regler:
- Skriv aldrig att kunden ska returnera eller skicka tillbaka varan, och nämn inte returinstruktioner, returfrakt eller QR-kod. Ägaren kontaktar kunden om det själv.
- Har kunden redan fått texten i tråden: upprepa den inte, svara kort på det kunden frågar om.
- Frågar kunden hur varan ska skickas tillbaka: säg att vi återkommer om det i ett separat mejl.
- Frågar kunden vad den ska välja i Klarna: det som stämmer för kunden. Skriv aldrig att vi har tagit emot en retur som inte har kommit fram.
- Har vi tidigare erbjudit 30, 40 eller 50 % men kunden vill returnera: skicka texten och skriv att erbjudandet inte längre gäller.
- Har kunden accepterat ett erbjudande om delåterbetalning, eller inte betalat med Klarna: lova ingen återbetalning och fyll i owner_action.
$kb$
where title = 'Retur av gammal order';

update email_settings
set ai = jsonb_set(coalesce(ai, '{}'::jsonb), '{maxAutoRepliesPerCustomer}', '5')
where id = 1;
