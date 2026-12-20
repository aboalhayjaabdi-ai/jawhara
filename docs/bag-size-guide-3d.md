# 3D-storleksguide för väskor

Produktsidan visar knappen **”Se väskans storlek i 3D”** på varje väska vars verkliga mått går att
läsa entydigt ur produktdatan. Knappen öppnar en modal där väskan visas i skala 1:1 (1 cm = 1 cm)
bredvid en neutral kvinnlig mannequin (standard 170 cm, justerbar 150–190 cm). Väskans storlek
ändras aldrig när längden ändras.

## Var måtten kommer ifrån

1. **Taggen `3d-matt:<bredd>x<höjd>x<djup>`** (cm, t.ex. `3d-matt:29x21x14` eller `3d-matt:25,5x20x6,5`).
   Används först. Sätts i admin under Produkter → produkt → Taggar.
2. **Beskrivningens ”Mått:”-rad**, men bara när den anger alla tre som *Bredd*, *Höjd* och *Djup*,
   t.ex. `Mått: Bredd: 25,5 cm × Höjd: 20 cm × Djup: 6,5 cm`.

Rader som använder ”Längd” läses inte automatiskt, eftersom katalogen använder ordet för olika
axlar på olika produkter (”Längd 29 cm, Bredd 14 cm, Höjd 21 cm”, där Bredd egentligen är djupet,
jämfört med ”Längd 18 cm, Bredd 25 cm”, där Längd är höjden). Mått som saknas fylls aldrig i med
gissningar. Utan entydiga mått visas ingen knapp.

## Väskform (valfritt)

Formen styr bara vilken generell modell som ritas och hur den bärs, aldrig storleken. Den läses ur
beskrivningen (”shoppingväska” → tote, ”axelväska” → axelväska, ”kameraväska” → crossbody osv.)
och kan styras med taggen **`3d-typ:`** + `tote`, `handvaska`, `axelvaska`, `crossbody` eller
`kuvertvaska`.

En platt väska (djup högst 4 cm) visas bara som kuvertväska i handen om inget annat sägs. Har den
handtag, kedja eller rem (i texten eller raden "Axelrem:") bärs den på axeln, som en pochette under
armen; korsvis bara med en riktig rem. Plånboksväskor på kedja räknas som axelväskor. En väska utan
typord men med handtag (”handtag och kedja”) är en handväska som också kan bäras på axeln.

## Täckning 2026-12-19

206 av 260 aktiva väskprodukter får 3D-guiden automatiskt (91 axelväskor, 59 handväskor, 35 toter,
19 crossbody, 2 kuvertväskor). Dessa saknar entydiga mått och behöver en `3d-matt:`-tagg för att
få knappen:

| Mått i beskrivningen | Produkter |
| --- | --- |
| Längd 29 cm, Bredd 14 cm, Höjd 21 cm, Handtag 13 cm | Joélle väska (10 st) |
| Längd 22 cm, Bredd 7 cm, Djup 14 cm | Noélle Väska Mini (5 st) |
| Längd 22 cm, Bredd 12 cm, Djup 9 cm | H sminkväska (6 st) |
| Bredd: 18 cm × Längd: 15 cm | H väska liten (4 st) |
| Längd 18 cm, Bredd 25 cm | Cami, Charlie, Clio, Cyra Väska (4 st) |
| Längd 18 cm, Bredd 21 cm | Lady Väska (4 st) |
| Längd 15 cm, Bredd 24 cm | Lilly Väska (3 st) |
| Bredd: 19 cm × Höjd: 17 cm (djup saknas) | Kerstin väska |
| Bredd + Längd / bara Bredd | gift sets: Camille, Carmen, Cass, Daria, Davina, Dela, Denna, Dora, Lacey, Lenni, Loa, Liora, Lola, Lorna, Luella |
| Inga mått | Lea väska, Luz gift set |

## Teknik

- `lib/bag-size/spec.ts` tolkar mått och form (körs på servern, ingen 3D-kod).
- `lib/bag-size/anthropometry.ts` innehåller kroppsproportionerna (ANSUR II, kvinnor, som andel av
  längden), kroppsytefrågor och armlösaren. Där finns också modellens grå,
  knälånga klänning med rund, hög halsringning och korta ärmar som täcker axlarna: den räknas fram ur kroppen och ingår i kroppsytan, så väskor, armar och
  remmar läggs utanpå tyget.
- Axelremmen hänger som en riktig belastad rem: två raka, spända remdelar upp till axeln och en
  båge över axelns ovansida. Remmen över kroppen går som en spänd diagonal över bröst och rygg och
  i en jämn båge runt höften.
- En axelväska hänger vid sidan under armen. En djup väska får glida en bit bakåt längs höften
  medan armen svänger fram framför den, men aldrig så långt att den hamnar bakom kroppen
  (verify kontrollerar att framkanten alltid ligger framför sidans mittlinje).
- Måttlinjerna är avstängda från början; kunden slår på dem med "Visa måttlinjer".
- **Väskan efter produktbilden.** När guiden öppnas läses produktens första bild (den valda färgens
  bild) i webbläsaren: bakgrunden tas bort, remmar, kedjor, handtag och hängen skalas bort, och kvar
  blir väskans kropp. Dess kontur blir väskans form (med riktiga sidor i väskans djup, mjuka kanter
  och lätt fylliga paneler) och själva bilden blir väskans yta, fram och bak. Sidorna får väskans
  egen grundfärg och remmarna färgen de har på bilden; kedjeremmar ("kedjerem", "guldfärgad kedja")
  ritas som en kedja i guld eller silver. Formen sträcks alltid till exakt B × H × D. Bilden används
  bara om dess proportioner stämmer med måtten (höjd/bredd inom ungefär ±30 %); annars, och tills
  bilden har laddats, visas den generella modellen. 2026-12-19 gick 192 av 205 väskbilder igenom;
  de som inte gör det är främst vita väskor mot vit bakgrund och bilder med en bred rem framför
  väskan. Koden: `photo-analysis.ts` (ren pixelanalys, testas i verify), `photo-bag.ts`
  (laddning och textur) och `photo-bag-model.ts` (geometrin).
- **Vita och ljusa väskor** fotograferade mot den ljusa bakgrunden går inte att skilja från bakgrunden
  i webbläsaren. För dem finns en frilagd kopia av produktbilden (transparent bakgrund) i
  `public/bag-3d/<handle>.webp`, som bara 3D-guiden använder: produktsidan visar fortfarande
  originalbilden. Listan står i `lib/bag-size/photo-cutouts.ts`, nycklad på originalbildens sökväg i
  bucketen `product-media`. Byts produktens första bild används kopian inte längre, och guiden läser
  den nya bilden som vanligt. Så lägger man till en: frilägg bilden (2026-12-20 med rembg,
  modellen isnet-general-use, och birefnet-general-lite för Dagny; inre partier som modellen
  missade fylldes i), beskär till väskan med lite marginal, spara som WebP med alfa i
  `public/bag-3d/` och lägg in raden i listan. `npm run verify:bag-size` kontrollerar att filerna
  finns. 2026-12-20 fick 18 vita och ljusa väskor en kopia. Tuva har en kopia men faller ändå
  tillbaka till den generella modellen, eftersom fotot inte stämmer med måtten.
- **Prada Re-Edition 2005** (Ann, Annelie, Asta, Berta, Britt, Elna, Kicki) är fotograferade bakom sin
  egen breda rem, kedja och lilla pung. Deras kopior i `public/bag-3d/` är bara väskans kropp:
  konturen är ritad för hand per bild, och det som skymmer läret är borttaget. Där läret syns
  används fotot, och där något skymde det fylls läret i med väskans egen färg, ljus och
  struktur. I listan är de markerade `bodyOnly` (konturen används som den är, så väskans spetsiga
  ändar finns kvar) och har remfärgen avläst från fotot.
- Väskorna får material efter raden "Material:" i beskrivningen: canvas, denim, linne, jacquard
  m.fl. ritas som vävt tyg (med läderkant, läderbotten och läderhandtag på totes), allt annat som
  narvat läder. Texturerna ritas i koden (inga bildfiler). Väskorna har mjukt fylliga sidor,
  kantband, sömmar och D-ringar; totes är öppna upptill med foder. Allt ryms inom exakt B × H × D.
- `components/product/bag-size-guide/` innehåller Three.js-scenen, mannequinen, de parametriska
  väskmodellerna (tote, handväska, axelväska, crossbody, kuvertväska) och modalen. Allt laddas som
  en separat chunk först när kunden öppnar guiden (eller håller över knappen). Produktsidans egen
  JS ökade med cirka 1,4 kB.
- `npm run verify:bag-size` kontrollerar numeriskt att varje väskkropp är exakt B × H × D, att
  mannequinen är exakt vald längd, att väskan aldrig skär kroppen i något bärsätt eller i någon
  längd, att remmar aldrig går genom kropp eller klänning och vilar på rätt axel, och att väskans
  storlek är identisk vid 150, 170 och 190 cm.
