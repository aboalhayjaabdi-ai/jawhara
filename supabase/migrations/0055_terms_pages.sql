-- Terms pages reorganised into four real pages (review item 17). Before this, the page at
-- /pages/anvandarvillkor was titled and written as the Integritetspolicy (no Användarvillkor
-- existed), and Köpvillkor lived under Shopify's old refund-policy handle "aterbetalningspolicy".
--
--   integritetspolicy  <- the existing privacy text, unchanged (row renamed, same id)
--   kopvillkor         <- the existing Köpvillkor text, unchanged (row renamed, same id);
--                         next.config.mjs redirects /pages/aterbetalningspolicy here
--   frakt-och-retur    <- new page: the shipping/returns sections copied word for word from the
--                         Köpvillkor, plus the free-shipping rule (shipping_rates: 0 kr, SE)
--   anvandarvillkor    <- new page: real terms of use for the website
--
-- Footer "Villkor" menu gets all four; the footer "Startsida" link (to the old Shopify
-- placeholder page /pages/startsida) now goes to the homepage.


update public.content_pages set handle = 'integritetspolicy', title = 'Integritetspolicy', updated_at = now()
  where handle = 'anvandarvillkor' and title = 'Integritetspolicy';

update public.content_pages set handle = 'kopvillkor', title = 'Köpvillkor', updated_at = now()
  where handle = 'aterbetalningspolicy';

insert into public.content_pages (handle, type, title, body_html) values
  ('anvandarvillkor', 'html', 'Användarvillkor', $anv$<p>Dessa användarvillkor gäller för din användning av webbplatsen <a href="/">www.jawhara.se</a> (webbplatsen). Genom att besöka och använda webbplatsen godkänner du villkoren nedan.</p>
<p>Köp som görs på webbplatsen regleras av våra <a href="/pages/kopvillkor">köpvillkor</a>. Hur vi behandlar dina personuppgifter beskrivs i vår <a href="/pages/integritetspolicy">integritetspolicy</a>. Information om leverans och returer finns på sidan <a href="/pages/frakt-och-retur">Frakt och retur</a>.</p>
<h4>ANVÄNDNING AV WEBBPLATSEN</h4>
<p>Webbplatsen är avsedd för privat bruk. Du får inte använda webbplatsen på ett sätt som strider mot lag eller som kan skada, överbelasta eller störa webbplatsen eller andra användare.</p>
<p>Det är inte tillåtet att försöka få obehörig åtkomst till webbplatsen, dess system eller andra användares uppgifter, eller att automatiskt samla in innehåll från webbplatsen (till exempel med robotar eller skrapningsverktyg) utan vårt skriftliga godkännande.</p>
<h4>UPPGIFTER SOM DU LÄMNAR</h4>
<p>Du ansvarar för att de uppgifter du lämnar till oss, till exempel namn, adress, telefonnummer och e-postadress, är korrekta och fullständiga. Felaktiga uppgifter kan medföra att vi inte kan leverera din beställning eller kontakta dig.</p>
<h4>PRODUKTINFORMATION OCH PRISER</h4>
<p>Vi strävar efter att all information på webbplatsen ska vara korrekt och aktuell. Färger och detaljer på bilder kan dock upplevas olika beroende på skärm och inställningar. JAWHARA reserverar sig för eventuella bild- och skrivfel, se även avsnittet Förbehåll i våra <a href="/pages/kopvillkor">köpvillkor</a>.</p>
<h4>IMMATERIELLA RÄTTIGHETER</h4>
<p>Allt innehåll på webbplatsen, såsom texter, bilder, logotyper och design, tillhör JAWHARA eller våra licensgivare och skyddas av upphovsrätt och annan immaterialrättslig lagstiftning. Innehållet får inte kopieras, publiceras eller användas i kommersiellt syfte utan vårt skriftliga godkännande.</p>
<h4>RECENSIONER OCH ANNAT INNEHÅLL DU SKICKAR IN</h4>
<p>När du skickar in en recension, bild eller annat innehåll till oss ansvarar du för att innehållet är sant, att du har rätt att dela det och att det inte är kränkande, olagligt eller vilseledande.</p>
<p>Genom att skicka in innehåll ger du JAWHARA rätt att utan ersättning publicera det på webbplatsen och i våra kanaler. Vi förbehåller oss rätten att granska, avstå från att publicera eller ta bort innehåll som strider mot dessa villkor.</p>
<h4>LÄNKAR TILL ANDRA WEBBPLATSER</h4>
<p>Webbplatsen kan innehålla länkar till webbplatser som drivs av andra, till exempel sociala medier och betal- eller fraktleverantörer. Vi ansvarar inte för innehållet på eller behandlingen av personuppgifter hos sådana webbplatser.</p>
<h4>TILLGÄNGLIGHET OCH ANSVAR</h4>
<p>Vi arbetar för att webbplatsen ska vara tillgänglig och fungera felfritt, men kan inte garantera att den alltid är tillgänglig eller fri från fel. Webbplatsen kan tillfälligt vara otillgänglig, till exempel vid underhåll.</p>
<p>JAWHARA ansvarar inte för indirekta skador som uppstår till följd av användningen av webbplatsen, i den utsträckning som tillämplig lag tillåter. Detta påverkar inte dina rättigheter som konsument enligt tvingande lag.</p>
<h4>COOKIES</h4>
<p>Webbplatsen använder cookies. Nödvändiga cookies krävs för att webbplatsen och varukorgen ska fungera. Övriga cookies, till exempel för statistik och marknadsföring, används endast om du har godkänt dem. Läs mer i vår <a href="/pages/integritetspolicy">integritetspolicy</a>.</p>
<h4>ÄNDRINGAR AV VILLKOREN</h4>
<p>Vi kan komma att uppdatera dessa användarvillkor. Den senaste versionen finns alltid publicerad på denna sida och gäller från det att den publicerats.</p>
<h4>TILLÄMPLIG LAG OCH TVISTER</h4>
<p>Svensk lag gäller för dessa villkor. Om du är missnöjd är du alltid välkommen att kontakta oss först, så försöker vi hitta en lösning. Som konsument kan du även vända dig till Allmänna reklamationsnämnden (ARN), <a href="https://www.arn.se" target="_blank" rel="noopener">www.arn.se</a>.</p>
<h4>KONTAKT</h4>
<p>Har du frågor om dessa användarvillkor är du välkommen att kontakta oss på <a href="mailto:support@jawhara.se">support@jawhara.se</a>.</p>
<p><em>Senast uppdaterad: 6 december 2026</em></p>
$anv$),
  ('frakt-och-retur', 'html', 'Frakt och retur', $frakt$<p>Här har vi samlat allt om frakt, leverans, byten och returer. Informationen är hämtad ur våra <a href="/pages/kopvillkor">köpvillkor</a>, som gäller för alla köp på jawhara.se.</p>
<h4>FRAKTKOSTNAD</h4>
<p>Fri frakt på alla beställningar inom Sverige.</p>
<h4>FRAKT OCH LEVERANS</h4>
<h5>LEVERANSTID</h5>
<p>Jawhara behandlar beställningen så snart som möjligt efter lagd order. Hanteringstiden innan beställningen skickas är 2–5 arbetsdagar. Leveranstiden därefter är 5–15 arbetsdagar.</p>
<p>Samtliga leveranstider som anges, till exempel på webbplatsen, i kassan, i orderbekräftelsen eller i andra meddelanden från oss, är enbart uppskattningar och inte garanterade leveransdatum. Beroende på leveransalternativ kan det ta olika lång tid att erhålla beställningen. JAWHARA kan inte garantera exakt leveranstid eftersom eventuella förseningar hos speditörer är en faktor vi inte kan påverka. Läs mer under Force Majeure.</p>
<h4>FÖRSÄNDELSE OCH ANSVAR</h4>
<p>Om de beställda varorna mot förmodan inte kommer fram, vänligen kontakta oss via e-post på <a href="mailto:support@jawhara.se">support@jawhara.se</a>, så försöker vi hjälpa dig att söka försändelsen.</p>
<p>Reklamation av skadat emballage, felaktig vara eller utebliven leverans måste anmälas till JAWHARA inom 7 dagar efter att varorna mottagits.</p>
<p>Det är alltid kundens ansvar att adress och användardata är uppdaterade och korrekta. Var noggrann med att både för- och efternamn, adress med gata samt lägenhets- eller husnummer stämmer överens med vad som står angivet på din brevlåda eller ditt brevinkast.</p>
<p>JAWHARA ansvarar inte för leveranser där uppgifterna visar sig vara felaktiga. Vid händelse av detta kan vi komma att kontakta dig för eventuell ersättning gällande ytterligare fraktkostnad.</p>
<h4>OUPPHÄMTADE FÖRSÄNDELSER</h4>
<p>Om beställning skett till ombud är du ansvarig för att hämta ut paketet hos angivet ombud. När försändelsen når angivet utlämningsställe skickas en avisering via sms, app eller post.</p>
<p>Om du inte hämtar ut försändelsen innan angivet sista datum blir du debiterad för omkostnader gällande returfrakt till oss samt administrativa kostnader som detta medför.</p>
<p>Debiteringen för ej uthämtad försändelse är 49 kr. Beloppet dras från återbetalningen på ordern.</p>
<h4>BYTEN OCH RETURER</h4>
<h5>ÖPPET KÖP</h5>
<p>JAWHARA erbjuder 14 dagars öppet köp.</p>
<p>Full återbetalning gäller under förutsättning att produkten är oanvänd och i nyskick. Om produkten är använd eller har hanterats i större omfattning än vad som varit nödvändigt för att fastställa dess egenskaper eller funktion, förbehåller sig JAWHARA rätten att besluta om värdeminskningsavdrag för produkten.</p>
<p>Om du valt Klarna eller annan extern part som betalmetod är det ditt ansvar att informera dem i samband med att du gör en retur. JAWHARA ansvarar inte för eventuella påminnelseavgifter kopplade till externa betalparter.</p>
<h4>VILLKOR FÖR KÖP 3 BETALA FÖR 2</h4>
<p>Vid retur av köp gjorda med erbjudandet "Köp 3 produkter, betala för 2" gäller följande:</p>
<p>Den fria produkten är alltid den med lägst pris. Vid retur av den fria produkten sker ingen återbetalning, eftersom vi aldrig har debiterat för denna produkt.</p>
<p>Om du istället returnerar en produkt du har betalat för men väljer att behålla den fria produkten, debiterar vi dig för den fria produkten. Detta innebär att vi endast återbetalar mellanskillnaden mellan den fria produkten och den produkt du returnerat till oss.</p>
<h4>HUR EN RETUR ELLER ETT BYTE GÅR TILL</h4>
<h5>RETUR</h5>
<p>Vänligen maila oss för returanvisningar.</p>
<p>Packa produkterna varsamt och returnera dem i en försändelse som håller för postgången.</p>
<p>Observera att kunden står för returfrakten.</p>
<h5>BYTE</h5>
<p>Om du istället önskar byta din produkt är du varmt välkommen att kontakta oss, så ordnar vi bytet åt dig. Observera att fria byten endast gäller smycken.<br><br>Maila oss på: </p>
<p><a href="mailto:support@jawhara.se">support@jawhara.se</a>. </p>
<h4>REKLAMATION</h4>
<p>För att starta ett reklamationsärende, vänligen kontakta vår kundsupport på <a href="mailto:support@jawhara.se">support@jawhara.se</a> för vidare instruktioner.</p>
<h4>RETURFRAKT</h4>
<p>Kunden står för returfrakten.</p>
<h4>RETURBEKRÄFTELSE</h4>
<p>Du kommer att få en returbekräftelse via mail så snart vi har behandlat din retur.</p>
<p>Vår behandlingstid är normalt 2–5 arbetsdagar efter att vi har fått tillbaka försändelsen. I högsäsong kan förseningar förekomma.</p>
<h4>ÅTERBETALNING AV RETURNERADE VAROR</h4>
<p>Beroende på betalmetod hanteras återbetalning olika, men så snart returen behandlats kommer återbetalning att ske om du redan har betalat för varorna.</p>
<p>Om du har använt Klarna som betalmetod behöver du kontakta Klarna och förlänga datumet eller frysa fakturan för att inte riskera påminnelseavgift. JAWHARA ansvarar inte för eventuella påminnelseavgifter.</p>
<p>Om du har betalat med kort, bank eller PayPal kommer du att få en återbetalning på returbeloppet så snart din retur är behandlad.</p>
<p>Har du fler frågor eller funderingar kring din retur är du välkommen att kontakta oss på <a href="mailto:support@jawhara.se">support@jawhara.se</a>.</p>
<h4>FRÅGOR</h4>
<p>Har du frågor om din leverans eller retur är du välkommen att kontakta oss på <a href="mailto:support@jawhara.se">support@jawhara.se</a>. Du kan också <a href="/sparra-mitt-paket">spåra din beställning här</a>.</p>
$frakt$)
on conflict (handle) do nothing;

-- Footer: "Villkor" column
update public.storefront_menu_items set href = '/pages/kopvillkor', position = 0
  where menu_id = (select id from public.storefront_menus where handle = 'terms') and href = '/pages/aterbetalningspolicy';
update public.storefront_menu_items set position = 3
  where menu_id = (select id from public.storefront_menus where handle = 'terms') and href = '/pages/anvandarvillkor';
insert into public.storefront_menu_items (menu_id, title, href, position)
select m.id, v.title, v.href, v.position
from public.storefront_menus m
cross join (values ('Frakt och retur', '/pages/frakt-och-retur', 1), ('Integritetspolicy', '/pages/integritetspolicy', 2)) as v(title, href, position)
where m.handle = 'terms'
  and not exists (select 1 from public.storefront_menu_items i where i.menu_id = m.id and i.href = v.href);

-- Footer: "Startsida" goes to the real homepage
update public.storefront_menu_items set href = '/'
  where menu_id = (select id from public.storefront_menus where handle = 'footer') and href = '/pages/startsida';

