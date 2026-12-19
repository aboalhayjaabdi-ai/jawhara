// READ-ONLY on Shopify. Checks the third store's catalog against the source dump (second store) and
// against Supabase (the site's own prices), and writes the source -> store3 id mapping.
//
// Checks per product: present, title, status, options, variants matched by selected options, and
// per variant: price, compare-at price, SKU, taxable, inventory policy/tracking, requires shipping,
// weight. Also that store3 holds no description/vendor text/tags/SEO and that no text field
// contains "jawhara". Then that every Supabase variant linked to the second store has the same
// price in store3 as on the site (the "Till kassan" price check needs that).
//
// Usage: npx tsx scripts/store3-shopify/verify-and-map.ts <source-dump.json> <mapping-out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { store3GraphQL as gql } from "./client.ts";
import { supabaseService as db } from "../../lib/supabase/service-client.ts";

const [dumpPath, mapPath] = process.argv.slice(2);
if (!dumpPath || !mapPath) throw new Error("usage: verify-and-map.ts <source-dump.json> <mapping-out.json>");
const src = JSON.parse(readFileSync(dumpPath, "utf8")) as { products: any[]; collections: any[] };

async function allNodes(query: string, pick: (d: any) => any, vars: Record<string, unknown> = {}) {
  const nodes: any[] = [];
  let after: string | null = null;
  for (;;) {
    const d = await gql(query, { ...vars, after });
    const c = pick(d);
    nodes.push(...c.nodes);
    if (!c.pageInfo.hasNextPage) break;
    after = c.pageInfo.endCursor;
  }
  return nodes;
}

const dst = await allNodes(`query($after:String){ products(first:50, after:$after){ nodes {
  id handle title status vendor productType tags descriptionHtml seo { title description } options { name position values }
  variants(first:250){ nodes { id title sku barcode price compareAtPrice taxable inventoryPolicy selectedOptions { name value }
    inventoryItem { tracked requiresShipping measurement { weight { value unit } } } } }
} pageInfo { hasNextPage endCursor } } }`, (d) => d.products);
const byHandle = new Map<string, any>(dst.map((p: any) => [p.handle, p]));

const issues: string[] = [];
const eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const optKey = (so: any[]) => JSON.stringify(so.map((x) => [x.name, x.value]));
const mapping = { generatedAt: new Date().toISOString(), products: {} as Record<string, string>, variants: {} as Record<string, string>, collections: {} as Record<string, string> };

for (const s of src.products) {
  const d = byHandle.get(s.handle);
  if (!d) { issues.push(`missing product ${s.handle}`); continue; }
  mapping.products[s.id] = d.id;
  if (s.title !== d.title) issues.push(`${s.handle}: title`);
  if (s.status !== d.status) issues.push(`${s.handle}: status ${s.status} vs ${d.status}`);
  const opt = (x: any[]) => [...x].sort((a, b) => a.position - b.position).map((y) => [y.name, y.values]);
  if (!eq(opt(s.options), opt(d.options))) issues.push(`${s.handle}: options`);
  if (d.descriptionHtml || d.productType || d.tags.length || d.seo?.title || d.seo?.description) issues.push(`${s.handle}: has description/type/tags/seo`);
  const dv = new Map<string, any>(d.variants.nodes.map((v: any) => [optKey(v.selectedOptions), v]));
  if (dv.size !== s.variants.nodes.length) issues.push(`${s.handle}: ${s.variants.nodes.length} vs ${dv.size} variants`);
  for (const v of s.variants.nodes) {
    const w = dv.get(optKey(v.selectedOptions));
    if (!w) { issues.push(`${s.handle}/${v.title}: missing variant`); continue; }
    mapping.variants[v.id] = w.id;
    for (const f of ["price", "compareAtPrice", "sku", "taxable", "inventoryPolicy"]) if (!eq(v[f], w[f])) issues.push(`${s.handle}/${v.title}: ${f} ${v[f]} vs ${w[f]}`);
    if (!eq(v.inventoryItem, w.inventoryItem)) issues.push(`${s.handle}/${v.title}: inventoryItem`);
    if (w.barcode) issues.push(`${s.handle}/${v.title}: has barcode`);
  }
}
for (const d of dst) if (!src.products.some((s) => s.handle === d.handle)) issues.push(`extra product in store3: ${d.handle}`);
const textHits = dst.filter((p: any) => /jawhara/i.test(JSON.stringify(p))).map((p: any) => p.handle);
if (textHits.length) issues.push(`"jawhara" in store3 products: ${textHits.join(", ")}`);

const colls = await allNodes(`query($after:String){ collections(first:250, after:$after){ nodes { id handle title descriptionHtml } pageInfo { hasNextPage endCursor } } }`, (d) => d.collections);
const cByHandle = new Map<string, any>(colls.map((c: any) => [c.handle, c]));
for (const c of src.collections) {
  const d = cByHandle.get(c.handle);
  if (!d) { issues.push(`missing collection ${c.handle}`); continue; }
  mapping.collections[c.id] = d.id;
  if (d.descriptionHtml) issues.push(`collection ${c.handle}: has description`);
}

// Site prices (Supabase) vs store3 prices, for every variant linked to the second store.
const rows: any[] = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from("product_variants").select("id, price, compare_at_price, new_shopify_variant_id, products!inner(handle, status)").not("new_shopify_variant_id", "is", null).range(from, from + 999);
  if (error) throw new Error(error.message);
  rows.push(...data!);
  if (data!.length < 1000) break;
}
const dstVariantById = new Map<string, any>(dst.flatMap((p: any) => p.variants.nodes.map((v: any) => [v.id, v])));
let priceChecked = 0;
for (const r of rows) {
  const target = mapping.variants[r.new_shopify_variant_id];
  if (!target) { issues.push(`site variant ${r.id} (${r.products.handle}) has no store3 variant`); continue; }
  const v = dstVariantById.get(target);
  priceChecked++;
  if (Number(v.price) !== Number(r.price)) issues.push(`price differs site vs store3: ${r.products.handle} [${r.products.status}] ${r.price} vs ${v.price}`);
}

writeFileSync(mapPath, JSON.stringify(mapping, null, 1));
console.log(`Checked ${src.products.length} products, ${Object.keys(mapping.variants).length} variants, ${Object.keys(mapping.collections).length} collections; ${priceChecked} site prices compared.`);
console.log(`Unique store3 ids: ${new Set(Object.values(mapping.products)).size} products, ${new Set(Object.values(mapping.variants)).size} variants. Mapping -> ${mapPath}`);
console.log(issues.length ? `${issues.length} issue(s):\n  ${issues.slice(0, 80).join("\n  ")}` : "No differences.");
if (issues.length) process.exitCode = 1;
