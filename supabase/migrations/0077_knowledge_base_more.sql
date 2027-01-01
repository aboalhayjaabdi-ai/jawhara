-- Fler poster i kunskapsbasen (2026-12-12): vanliga ärenden som saknades i 0076. Läggs bara in om
-- en post med samma titel saknas, så ägarens ändringar i admin skrivs aldrig över.

insert into knowledge_base_entries (kind, title, content, position)
select v.kind, v.title, v.content, v.position
from (values
('order', 'Ändra innehållet i en beställning eller dubbelbeställning', $kb$
- Vill kunden lägga till, ta bort eller byta en produkt eller storlek innan ordern har skickats: bekräfta önskemålet, säg att vi försöker ändra innan paketet skickas och återkommer, och fyll i owner_action med exakt vad som ska ändras. Lova inte att det hinns med.
- Redan skickad: ordern kan inte ändras. Kunden kan returnera enligt ångerrätten eller, för smycken, byta (se Byte av storlek eller produkt).
- Har kunden råkat beställa två gånger: kontrollera ordrarna i orderdatan, säg att vi tittar på det och fyll i owner_action ("Möjlig dubbelbeställning: order X och Y"). Lova inte återbetalning själv.
$kb$, 160),
('order', 'Rabattkoder och erbjudanden', $kb$
- Fungerar inte en rabattkod: be kunden skriva exakt vilken kod och vad som visas i kassan, säg att vi kontrollerar koden och fyll i owner_action. Skapa eller lova aldrig en ny kod.
- Glömde kunden använda en kod vid köpet: säg att vi tittar på det och fyll i owner_action. Lova ingen återbetalning av mellanskillnaden.
- Erbjudandet 3 för 2 gäller alla smycken (enligt köpvillkoren och hemsidan). Den fria produkten är alltid den med lägst pris. Vid retur gäller köpvillkoren: returneras den fria produkten sker ingen återbetalning; returneras en betald produkt medan kunden behåller den fria, återbetalas bara mellanskillnaden.
$kb$, 170),
('produkt', 'Lager och nya leveranser av produkter', $kb$
Svara utifrån product_info: finns produkten i lager, säg det. Är den slut, säg att den tyvärr är slut just nu och att kunden kan bevaka produktsidan. Lova aldrig ett datum för när den kommer tillbaka och lova inte att en viss storlek kommer in igen. Ange aldrig antal i lager, leverantörer, inköpspriser eller var produkterna tillverkas.
$kb$, 180),
('leverans', 'Frakt utomlands och avgifter vid leverans', $kb$
- Fri frakt på alla beställningar inom Sverige. Frågar kunden om leverans till ett annat land: säg att vi tar reda på det och fyll i owner_action. Lova ingenting om utlandsleveranser.
- Ber en transportör kunden betala en avgift för att få ut paketet (till exempel tull eller moms): be kunden vänta med att betala och svara oss först, säg att vi kontrollerar det direkt och fyll i owner_action. Lova inte vem som står för avgiften.
- Paketen skickas med spårbar frakt. Nämn aldrig leverantörer, lagerplatser eller ursprungsland, och berätta inte var paketen skickas ifrån.
$kb$, 190),
('leverans', 'Spårningslänken fungerar inte eller visar inget', $kb$
De första spårningshändelserna kan dröja upp till ett par dagar efter att paketet skickats. Ge spårningslänken från orderdatan (jawhara.se) och berätta vad den senaste händelsen i spårningen är. Visar spårningen fortfarande inget efter flera dagar, säg att vi kontrollerar försändelsen med transportören och fyll i owner_action.
$kb$, 200),
('betalning', 'Betalning, kvitto och faktura', $kb$
- Betalning sker i kassan med de betalsätt som visas där: kort, bank, PayPal eller Klarna. Frågor om en Klarna-faktura (förfallodatum, delbetalning) besvaras av Klarna; frågor om beloppet eller ordern besvarar vi utifrån orderdatan.
- Orderbekräftelsen som skickades vid köpet är kvittot. Vill kunden ha en ny kopia eller ett kvitto med företagsuppgifter: säg att vi skickar det och fyll i owner_action.
- Har kunden debiterats två gånger eller fel belopp: kontrollera orderdatan, säg att vi utreder det och fyll i owner_action. Lova inte återbetalning själv.
$kb$, 210),
('regler', 'Samarbeten, återförsäljare och övriga förfrågningar', $kb$
Förfrågningar om samarbeten, influencers, grossistköp, sponsring eller annonser: tacka kort, säg att vi har tagit emot förfrågan och återkommer om det är aktuellt, och fyll i owner_action med en sammanfattning. Lova ingenting, ge inga priser och lämna inga kontaktuppgifter utöver support@jawhara.se.
$kb$, 220),
('regler', 'Arga kunder, hot och juridiska frågor', $kb$
Var lugn, saklig och vänlig även om kunden är arg. Bekräfta problemet, beskriv vad vi gör och vad som händer härnäst. Nämner kunden Allmänna reklamationsnämnden, Konsumentverket, advokat, polisanmälan, bedrägeri eller sociala medier: svara sakligt utan att ta ställning i skuldfrågan, säg att ärendet prioriteras och fyll i owner_action. Medge aldrig fel eller ansvar och ge aldrig juridiska bedömningar.
$kb$, 230)
) as v(kind, title, content, position)
where not exists (select 1 from knowledge_base_entries k where k.title = v.title);
