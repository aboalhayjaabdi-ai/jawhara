# Klarna-kontroll

Admin → Ordrar → Klarna-kontroll visar och styr betalsystemet, som granskar Klarna-betalningar.
Betalsystemet är **fristående**: eget Vercel-projekt, eget Supabase-projekt, egen Shopify-app och egen
Resend-nyckel. Koden ligger inte i det här repot.

```
Supabase Cron (var 60:e s) ─▶ betalsystemets /api/cron ─▶ Shopify Admin API
Admin → Klarna-kontroll (server) ─signerat anrop─▶ betalsystemets /api/admin ─▶ egen databas
```

- Bara `/admin/klarna-kontroll` använder `lib/betalkontroll/`. Importera den aldrig från publika sidor.
- Hemsidan har aldrig betalsystemets Shopify-nycklar eller databasnyckel, och webbläsaren pratar aldrig
  direkt med betalsystemet.
- Inga webhooks.
- Miljövariabler i hemsidans Vercel-projekt: `BETALKONTROLL_URL` (https-adressen) och
  `BETALKONTROLL_API_KEY` (samma värde som `ADMIN_API_KEY` i betalsystemet). Saknas de visar sidan bara att
  systemet inte är anslutet. Resten av admin påverkas inte.
- Rollen `fulfillment_staff` kommer inte åt sidan. Bara rollen `admin` kan slå på och av automatiken.
- Slå aldrig på automatiken åt ägaren.
- Betalsystemet avbryter ordrar med Shopifys orsak `DECLINED` och mejlar kunden själv. Därför skickar hemsidan inget
  avbokningsmejl för den orsaken (`lib/betalkontroll/cancel-reason.ts`). Välj inte den orsaken själv i Shopify om kunden ska få
  det vanliga avbokningsmejlet.
