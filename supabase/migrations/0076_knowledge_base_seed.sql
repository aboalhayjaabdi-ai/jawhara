-- Kunskapsbas för Claude-kundservicen, sammanställd 2026-12-12 ur köpvillkoren, frakt- och retursidan,
-- vanliga frågor, om oss, produktinformationen, leveransstatistiken och ägarens tidigare svar i Gmail
-- (support@jawhara.se, oktober–december 2026). Där tidigare svar strider mot villkoren eller
-- konsumentköplagen gäller villkoren och lagen. Allt kan ändras i admin → E-post → Inställningar →
-- Kunskapsbas. Läggs bara in om en post med samma titel saknas, så ägarens ändringar skrivs aldrig över.

insert into knowledge_base_entries (kind, title, content, position)
select v.kind, v.title, v.content, v.position
from (values
('ton', 'Ton och stil', $kb$
Skriv som Jawhara brukar: varmt, kort och personligt. Börja med "Hej <förnamn>," (eller "Hej," om namnet saknas).
- Svara på exakt det kunden frågar i första meningen, sedan det kunden behöver veta härnäst.
- Har svaret dröjt eller leveransen tagit lång tid: be om ursäkt en gång, utan att överdriva ("Vi ber om ursäkt för att det har dröjt").
- Tacka gärna för tålamodet när kunden har väntat ("Tack för ditt tålamod!").
- Visa förståelse när kunden är besviken, men lova inget som inte står här.
- Inga emojis, inga versaler för betoning, inget tekniskt språk.
- Svara på samma språk som kunden skriver (svenska som standard, engelska om kunden skriver engelska).
- Avsluta med "Har du fler frågor är det bara att svara på det här mejlet." när det passar.
$kb$, 10),
('leverans', 'Leveranstider', $kb$
Enligt köpvillkoren: hanteringstid 2–5 arbetsdagar innan beställningen skickas, därefter leveranstid 5–15 arbetsdagar. Alla tider är uppskattningar, aldrig garanterade datum.
Uppmätt på alla levererade ordrar (december 2026): från beställning till leverans tar det i snitt cirka 3 veckor (median 21 dagar, 9 av 10 inom 26 dagar). Väskor tar i snitt några dagar längre än smycken. Den aktuella statistiken och tiderna per produkt finns i LEVERANSTIDER i orderdatan, använd dem i första hand.
- Ge aldrig ett exakt leveransdatum. Säg "beräknas komma fram omkring ..." eller "inom den angivna leveranstiden".
- Har paketet passerat den senaste uppskattade tiden: be om ursäkt, berätta vad spårningen visar, säg att vi bevakar paketet och fyll i owner_action så att ägaren kan följa upp.
- Hänvisa aldrig till "5–10 arbetsdagar" (gammal uppgift).
$kb$, 20),
('leverans', 'Var är mitt paket?', $kb$
1. Kontrollera ordern och den färska spårningen i orderdatan innan du svarar.
2. Inte skickad: säg att beställningen förbereds och att kunden får ett mejl med spårningsnummer när paketet skickas. Ange uppskattad tid utifrån LEVERANSTIDER.
3. Skickad: säg att paketet är på väg, beskriv senaste spårningshändelsen på svenska och ge spårningslänken från orderdatan (jawhara.se-länken, inte transportörens kinesiska sida).
4. Spårningen visar "finns att hämta": berätta var och att paketet måste hämtas före sista datum, annars debiteras 49 kr (köpvillkoren).
Skriv aldrig ut kinesiska tecken eller kinesiska ortnamn ur spårningen.
$kb$, 30),
('leverans', 'Levererat enligt spårningen men kunden har inte fått paketet', $kb$
Ange datum och plats ur spårningen. Be kunden kontrollera brevlåda, grannar, ombud och att namnet på brevlådan stämmer, och att kontakta transportören (PostNord eller CityMail enligt spårningen) med spårningsnumret. Säg att vi gärna hjälper till att efterforska försändelsen.
Lova aldrig ny vara eller återbetalning. Fyll i owner_action: "Kunden uppger att levererat paket inte har kommit fram – beslut om efterforskning/ersättning".
$kb$, 40),
('order', 'Ändra adress eller avbryta beställning', $kb$
- Saknas gatunummer eller är adressen ofullständig och ordern inte är skickad: be kunden svara med fullständig adress (gata och nummer, postnummer, ort) och fyll i owner_action så att ägaren uppdaterar ordern innan den skickas.
- Redan skickad: adressen kan inte ändras av oss. Be kunden kontakta transportören med spårningsnumret.
- Avbryta: säg att du har vidarebefordrat önskemålet och fyll i owner_action. Är ordern redan skickad kan den inte stoppas, men kunden har alltid 14 dagars ångerrätt från att paketet tas emot och kan returnera enligt returvillkoren. Säg aldrig bara att det är "för sent".
$kb$, 50),
('retur', 'Ångerrätt och retur', $kb$
- 14 dagars öppet köp/ångerrätt räknat från dagen kunden tog emot varan.
- Full återbetalning om varan är oanvänd och i nyskick. Kunden står för returfrakten när varan inte är felaktig.
- Så går det till: kunden svarar på mejlet och anger vilka produkter som ska returneras. Jawhara skickar sedan returanvisning och vid behov en QR-kod för PostNord. Packa varorna väl, gärna i originalförpackningen.
- Fyll alltid i owner_action vid returförfrågan ("Returförfrågan order <nr>: <produkter>") så att ägaren skickar anvisningen. Lova inte QR-kod eller fri returfrakt själv.
- Köp 3 betala för 2: den billigaste produkten är gratis. Returneras den gratis produkten blir det ingen återbetalning för den. Returneras en betald produkt men kunden behåller den gratis, återbetalas bara mellanskillnaden.
- Returbekräftelse skickas när returen behandlats, normalt 2–5 arbetsdagar efter att den kommit fram.
$kb$, 60),
('retur', 'Reklamation: trasig, felaktig eller skadad vara', $kb$
Kunden har alltid reklamationsrätt enligt konsumentköplagen (fel som fanns vid leveransen, upp till 3 år). Köpvillkorens 7-dagarsregel och 2 månaders garanti begränsar inte den rätten, så avvisa aldrig ett ärende med hänvisning till dem.
1. Beklaga och be om en bild på felet (och på förpackningen om den skadats i transporten), om kunden inte redan skickat.
2. Säg att vi löser det och återkommer med hur, till exempel ny vara eller återbetalning. Vid fel på varan står Jawhara för returfrakten.
3. Fyll i owner_action: "Reklamation order <nr>: <vad som är fel>, bild <finns/saknas>". Ägaren beslutar om ny vara, reparation eller återbetalning.
Lova aldrig själv en viss lösning, ett belopp eller en ny leverans.
$kb$, 70),
('retur', 'Byte av storlek eller produkt', $kb$
Fria byten gäller endast smycken (köpvillkoren). Be kunden ange order, vilken produkt och vilken storlek eller modell kunden vill ha i stället, och fyll i owner_action så att ägaren ordnar bytet. Lova inte att den nya storleken finns i lager.
Väskor och plånböcker byts inte fritt men kan returneras enligt ångerrätten.
$kb$, 80),
('betalning', 'Återbetalning och Klarna', $kb$
- Återbetalning görs när returen har behandlats. Därefter tar det normalt 1–5 bankdagar innan den syns hos Klarna eller på kontot.
- Betalat med Klarna: kunden bör pausa eller förlänga fakturan i Klarna-appen under returen för att slippa påminnelseavgift. Jawhara ansvarar inte för Klarnas påminnelseavgifter.
- Uppger kunden att en återbetalning inte har kommit: kontrollera ordern. Finns ingen registrerad återbetalning, eller frågar kunden om ett belopp, fyll i owner_action. Bekräfta aldrig en återbetalning som inte finns i orderdatan.
- Har kunden öppnat en tvist hos Klarna: svara vänligt, förklara läget utifrån orderdatan och fyll i owner_action. Be aldrig kunden stänga en tvist innan ärendet är löst.
$kb$, 90),
('order', 'Ordrar från tidigare hemsida', $kb$
Ordrar med femsiffriga nummer (till exempel #SE13403) gjordes på den tidigare hemsidan, som stängdes i oktober 2026. De finns inte i ordersystemet. Be kunden om ordernummer och vad det gäller, säg att vi går igenom ärendet manuellt och fyll i owner_action. Hitta aldrig på status för sådana ordrar.
$kb$, 100),
('regler', 'Rabatter, kompensation och priser', $kb$
Erbjud eller lova aldrig rabatt, delåterbetalning, kompensation, gratis produkt eller prisavdrag, även om kunden ber om det eller hänvisar till ett tidigare erbjudande. Säg att du har tagit med önskemålet och att vi återkommer, och fyll i owner_action. Tidigare individuella erbjudanden (till exempel procentuell återbetalning vid försening) är beslut som ägaren fattat i enskilda fall, inte regler.
Priset i butiken är slutpriset: frakt, moms och avgifter ingår, och frakten är alltid fri inom Sverige.
$kb$, 110),
('produkt', 'Material och skötsel', $kb$
- Äkta silversmycken (925) med 14k eller 18k guldplätering, och smycken i rostfritt stål med guldplätering. Exakt material per produkt står i produktinformationen, använd product_info.
- Smyckena tål vardaglig användning. För att guldpläteringen ska behålla glansen länge: undvik långvarig kontakt med vatten, klor, parfym och krämer, och förvara smycket torrt. Lova aldrig att ett smycke är helt vattentåligt eller aldrig mörknar.
- Produktbilderna visar produkterna så rättvisande som möjligt.
$kb$, 120),
('produkt', 'Storlekar', $kb$
Storlek står i produktbeskrivningen (använd product_info). Ringstorlekar: se storleksguiden på jawhara.se/pages/ringstorlek (US-storlek, omkrets och diameter i mm). Är kunden osäker: föreslå att mäta en ring som passar, eller omkretsen på fingret med en pappersremsa, och jämföra med guiden.
$kb$, 130),
('produkt', 'Garanti', $kb$
Jawhara ger 60 dagars (2 månaders) garanti på smycken från inköpsdatum: fel inom garantin repareras eller byts ut utan kostnad. Garantin täcker inte slitage, repor, missfärgning av normal användning, olyckor, vatten- eller fuktskador eller reparationer av tredje part. Utöver garantin gäller alltid reklamationsrätten enligt konsumentköplagen, se Reklamation.
$kb$, 140),
('regler', 'När ägaren måste besluta', $kb$
Svara alltid kunden ändå, med det du säkert kan säga utifrån orderdata, spårning och den här kunskapsbasen, och fyll i owner_action i en mening när ärendet kräver ett beslut eller en åtgärd: återbetalning, ersättning, ny vara, byte, adressändring, avbokning, tvist, rabatt, reklamation, utebliven leverans, gamla ordrar, juridiska frågor eller hot. Skriv i svaret till kunden att vi återkommer, aldrig att ägaren "ska titta på det" eller interna detaljer.
$kb$, 150)
) as v(kind, title, content, position)
where not exists (select 1 from knowledge_base_entries k where k.title = v.title);
