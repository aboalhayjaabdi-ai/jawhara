/**
 * Builds a purchase-cost seed migration from docs/inkopsberakning.md.
 *
 *   npx tsx scripts/profit/build-purchase-cost-seed.ts supabase/migrations/00NN_name.sql
 *
 * Write a NEW migration each time the document changes (never edit one already applied). The
 * insert is idempotent on source_ref, so only new price points are added.
 *
 * Source: section 12 ("Alla orderrader") -- one row per 1688 order line, with its own date,
 * quantity, landed cost in SEK (goods after discounts and refunds + its share of the order's
 * domestic Chinese freight, at the Riksbank rate of the payment day) and the store product
 * (and variant) it was matched to.
 *
 * Only lines that are
 *   - matched to a store product ("verifierad" -> status 'verified', "osäker" -> 'uncertain'),
 *   - in the store's categories (Smycke, Väska, Plånbok/korthållare),
 *   - not refunded to zero
 * become prices. "ej matchad" and "ej i butiken" lines are never guessed: those products get no
 * price here and show up in the admin as "saknar inköpspris". Uncertain prices stay uncertain until
 * the owner confirms them in admin → Kostnader.
 *
 * Each purchase becomes one price point valid from its own date (several lines of the same
 * product/variant on one day are quantity-weighted), so an order always uses the price of the
 * purchase that applied at the time -- never the latest or an average over all time.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parsePurchaseLines, buildPricePoints } from "../../lib/profit/purchase-doc";

const outFile = process.argv[2];
if (!outFile) throw new Error("Ange filnamn, t.ex. supabase/migrations/0069_purchase_costs_seed_2.sql");
const name = outFile.split("/").pop()!.replace(/\.sql$/, "");
const doc = readFileSync("docs/inkopsberakning.md", "utf8");
const lines = parsePurchaseLines(doc);
const points = buildPricePoints(lines);

const sqlStr = (s: string | null) => (s == null ? "null" : `'${s.replace(/'/g, "''")}'`);
const values = points
  .map((p) => `  (${sqlStr(p.product)}, ${sqlStr(p.variant)}, ${p.unitCostSek.toFixed(2)}, '${p.date}', '${p.status}', ${sqlStr(p.note)}, ${sqlStr(p.ref)})`)
  .join(",\n");

const sql = `-- ${name}: Startdata för inköpspriser, genererad av scripts/profit/build-purchase-cost-seed.ts från
-- docs/inkopsberakning.md (avsnitt 12). Kör inte för hand -- generera om skriptet i stället.
--
-- ${points.length} prispunkter från ${lines.length} matchade 1688-rader. Butiksprodukt och -variant anges i
-- dokumentet med de 8 första tecknen i UUID:t; här kopplas de till riktiga id:n. En rad tas bara med
-- om prefixet pekar ut exakt en produkt. Hittas inte varianten gäller priset hela produkten.
-- Status: 'verified' för rader ägaren har godkänt (verifierad), annars 'uncertain' (osäker).
-- Idempotent: source_ref är unikt, så en omkörning lägger inte till dubbletter.

insert into purchase_costs (product_id, variant_id, unit_cost_sek, valid_from, status, source, note, source_ref)
select p.id, v.id, s.cost, s.valid_from::date, s.status, '1688', s.note, s.ref
from (values
${values}
) as s (prod, var, cost, valid_from, status, note, ref)
join products p on left(p.id::text, 8) = s.prod
left join product_variants v on s.var is not null and v.product_id = p.id and left(v.id::text, 8) = s.var
where (select count(*) from products p2 where left(p2.id::text, 8) = s.prod) = 1
on conflict (source_ref) do nothing;
`;

writeFileSync(outFile, sql);
const products = new Set(points.map((p) => p.product));
console.log(`${lines.length} matched 1688 lines -> ${points.length} price points for ${products.size} store products`);
