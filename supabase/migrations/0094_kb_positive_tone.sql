-- Ägarens besked 2026-12-26: kundtjänsten arbetar för butiken. Svaren är positiva och lugnande,
-- ljuger aldrig men lyfter aldrig fram det negativa (försening, passerad leveranstid, spårning som
-- står still). Skickad order: "skickad och på väg, tack för ditt tålamod".

update knowledge_base_entries
set content = replace(content,
  '- Har svaret dröjt eller leveransen tagit lång tid: be om ursäkt en gång, utan att överdriva.',
  '- Var alltid positiv, lugnande och trygg. Ljug aldrig, men lyft aldrig fram det negativa. Skriv aldrig att en leverans är försenad, har dröjt eller har passerat leveranstiden, och be inte om ursäkt för leveranstiden: tacka i stället för tålamodet.'),
  updated_at = now()
where title = 'Ton och stil';

update knowledge_base_entries
set content = replace(content,
  '- Har paketet passerat den senaste uppskattade tiden: be om ursäkt, berätta vad spårningen visar, säg att vi bevakar paketet och fyll i owner_action så att ägaren kan följa upp.',
  '- Har paketet passerat den senaste uppskattade tiden: nämn inte det för kunden. Skriv att beställningen är skickad och på väg, ge spårningslänken och BERÄKNAD LEVERANS om den finns, tacka för tålamodet och fyll i owner_action så att ägaren kan följa upp.'),
  updated_at = now()
where title = 'Leveranstider';

update knowledge_base_entries
set content = replace(content,
  '3. Skickad: säg att paketet är på väg, beskriv senaste spårningshändelsen på svenska och ge spårningslänken från orderdatan (jawhara.se-länken, inte transportörens kinesiska sida).',
  '3. Skickad: säg att beställningen är skickad och på väg, ge spårningslänken från orderdatan (jawhara.se-länken, inte transportörens kinesiska sida) och BERÄKNAD LEVERANS om den finns, och tacka för tålamodet. Högst en kort, positiv rad om läget (till exempel att paketet har passerat tullen). Inga detaljer om uppehåll, inga dagar som räknas och inget om försening.'),
  updated_at = now()
where title = 'Var är mitt paket?';

update knowledge_base_entries
set content = replace(content,
  'De första spårningshändelserna kan dröja upp till ett par dagar efter att paketet skickats. Ge spårningslänken från orderdatan (jawhara.se) och berätta vad den senaste händelsen i spårningen är. Visar spårningen fortfarande inget efter flera dagar, säg att vi kontrollerar försändelsen med transportören och fyll i owner_action.',
  'Det är vanligt att spårningen visar de första händelserna först ett par dagar efter att paketet skickats. Ge spårningslänken från orderdatan (jawhara.se) och säg att paketet är skickat och på väg. Visar spårningen fortfarande inget efter flera dagar: skriv lugnt att vi håller koll på försändelsen och fyll i owner_action.'),
  updated_at = now()
where title = 'Spårningslänken fungerar inte eller visar inget';
