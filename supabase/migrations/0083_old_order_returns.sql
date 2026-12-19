-- Ägarens besked 2026-12-18: retur av gamla ordrar (nummer som inte börjar på 9). Ingen trappa,
-- eget svar, ingen notis till ägaren.

insert into knowledge_base_entries (kind, title, content, position)
select 'retur', 'Retur av gammal order', $kb$
Gäller när kunden vill returnera en order som är märkt GAMMAL ORDER i orderdatan. Posten går före "Erbjudande när kunden vill returnera" och "Ångerrätt och retur": erbjud aldrig 30, 40 eller 50 %, fråga inte varför och lämna owner_action tomt.
Svara med exakt den här texten. Byt bara ut namn och ordernummer, och översätt om kunden skriver på ett annat språk:

Hej <förnamn>,

Tack för ditt mejl. Vi har tagit emot din begäran om retur för order <nr>.

Vi har tyvärr förlorat åtkomsten till vårt betalningssystem för din order. Vi är helt utelåsta och kan inte återbetala manuellt. Vi ber verkligen om ursäkt för besväret.

För att få pengarna tillbaka gör du så här när du har skickat tillbaka varan:

1. Öppna Klarna-appen och välj ditt köp.
2. Välj att rapportera ett problem.
3. Ange att du har returnerat varan men inte fått återbetalning.

Vi ber återigen om ursäkt för krånglet. Svara gärna på det här mejlet om du har några frågor.

Regler:
- Har kunden redan fått texten i tråden: upprepa den inte, svara kort på det kunden frågar om.
- Frågar kunden hur varan ska skickas tillbaka: säg att returinstruktionerna kommer i ett separat mejl.
- Be aldrig kunden rapportera till Klarna att varan är returnerad innan den är skickad, och skriv aldrig att vi har tagit emot en retur som inte har kommit fram.
- Har vi tidigare erbjudit 30, 40 eller 50 % men kunden vill returnera: skicka texten ovan och nämn inte erbjudandet.
- Har kunden accepterat ett erbjudande om delåterbetalning, eller inte betalat med Klarna: lova ingen återbetalning och fyll i owner_action.
$kb$, 64
where not exists (select 1 from knowledge_base_entries where title = 'Retur av gammal order');

update knowledge_base_entries
set content = E'\nGäller inte ordrar märkta GAMMAL ORDER i orderdatan: följ då "Retur av gammal order".' || content
where title in ('Erbjudande när kunden vill returnera', 'Ångerrätt och retur') and content not like '%GAMMAL ORDER%';

select count(*) as poster from knowledge_base_entries where active and content like '%GAMMAL ORDER%';
