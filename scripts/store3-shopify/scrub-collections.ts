// Cleans up the collections ("Produktserier") in the THIRD Shopify store (store3).
//
// store3 only needs collections for discount scoping ("3 för 2" counts the jewelry collections).
// Every other collection (bags, "LV väskor", campaigns, ...) is unused there and only shows the
// site's own names in Shopify admin, so this script:
//   1. keeps the collections that a non-expired discount scopes to (read from Supabase) plus every
//      collection a live store3 discount actually uses (read from Shopify, so nothing a discount
//      depends on is ever deleted),
//   2. stores each kept collection's store3 id in collections.store3_shopify_collection_id
//      (migration 0075; lib/shopify/discount-sync.ts finds store3 collections by that id),
//   3. renames each kept collection to a random 8-character title and handle (no URL redirect),
//   4. deletes every other collection in store3.
// It never touches products, discounts or the site's own collections, and writes ONLY to
// STORE3_SHOPIFY_STORE_DOMAIN (./client.ts) and to that one Supabase column (+ audit_log).
//
// Dry run by default; --write applies. Idempotent: an already renamed collection keeps its name.
//
// Usage: npx tsx scripts/store3-shopify/scrub-collections.ts [--write]
import { randomBytes } from "node:crypto";
import { store3GraphQL as gql, STORE3_DOMAIN } from "./client.ts";
import { supabaseService as db } from "../../lib/supabase/service-client.ts";

const write = process.argv.includes("--write");

type ShopColl = { id: string; handle: string; title: string; productsCount: { count: number } | null };

async function allCollections(): Promise<ShopColl[]> {
  const out: ShopColl[] = [];
  let after: string | null = null;
  for (;;) {
    const d: any = await gql(
      `query($after:String){ collections(first:250, after:$after){ nodes { id handle title productsCount { count } } pageInfo { hasNextPage endCursor } } }`,
      { after }
    );
    out.push(...d.collections.nodes);
    if (!d.collections.pageInfo.hasNextPage) break;
    after = d.collections.pageInfo.endCursor;
  }
  return out;
}

const RANDOM_RE = /^[a-z0-9]{8}$/;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
function randomName(taken: Set<string>): string {
  for (;;) {
    const bytes = randomBytes(8);
    const s = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
    // At least one letter and one digit, like the product handles.
    if (!/[a-z]/.test(s) || !/[0-9]/.test(s) || taken.has(s)) continue;
    taken.add(s);
    return s;
  }
}
const isRenamed = (c: ShopColl) => RANDOM_RE.test(c.handle) && c.title === c.handle;

console.log(`store3: ${STORE3_DOMAIN}${write ? "" : "  (dry run, nothing is changed; add --write to apply)"}`);

// 1a. Collections that a non-expired discount scopes to, according to Supabase.
const { data: discounts, error: dErr } = await db
  .from("discounts")
  .select("title, status, buy_item_type, buy_item_ids, get_item_type, get_item_ids, store3_shopify_discount_id")
  .neq("status", "expired");
if (dErr) throw new Error(`discounts: ${dErr.message}`);
const neededLegacyIds = new Set<string>();
for (const d of discounts ?? []) {
  if (d.buy_item_type === "collection") for (const id of (d.buy_item_ids as string[] | null) ?? []) neededLegacyIds.add(id);
  if (d.get_item_type === "collection") for (const id of (d.get_item_ids as string[] | null) ?? []) neededLegacyIds.add(id);
}
const { data: siteColls, error: cErr } = await db
  .from("collections")
  .select("id, shopify_id, handle, title, store3_shopify_collection_id")
  .in("shopify_id", [...neededLegacyIds]);
if (cErr) throw new Error(`collections: ${cErr.message}`);

// 1b. Collections that live store3 discounts use, according to Shopify.
const liveGids = new Set<string>();
for (const d of discounts ?? []) {
  if (!d.store3_shopify_discount_id) continue;
  const r: any = await gql(
    `query($id:ID!){ discountNode(id:$id){ discount {
      ... on DiscountAutomaticBxgy { customerBuys { items { ... on DiscountCollections { collections(first:250){ nodes { id } } } } } customerGets { items { ... on DiscountCollections { collections(first:250){ nodes { id } } } } } }
      ... on DiscountCodeBxgy { customerBuys { items { ... on DiscountCollections { collections(first:250){ nodes { id } } } } } customerGets { items { ... on DiscountCollections { collections(first:250){ nodes { id } } } } } }
      ... on DiscountAutomaticBasic { customerGets { items { ... on DiscountCollections { collections(first:250){ nodes { id } } } } } }
      ... on DiscountCodeBasic { customerGets { items { ... on DiscountCollections { collections(first:250){ nodes { id } } } } } }
    } } }`,
    { id: d.store3_shopify_discount_id }
  );
  const disc = r.discountNode?.discount;
  for (const side of [disc?.customerBuys, disc?.customerGets]) {
    for (const n of side?.items?.collections?.nodes ?? []) liveGids.add(n.id);
  }
}

// 2. Match the needed site collections to store3 collections (stored id first, then handle).
const shopColls = await allCollections();
const byId = new Map(shopColls.map((c) => [c.id, c]));
const byHandle = new Map(shopColls.map((c) => [c.handle, c]));
const idWrites: { id: string; handle: string; gid: string }[] = [];
const unmatched: string[] = [];
const keep = new Set<string>(liveGids);
for (const sc of siteColls ?? []) {
  const match = (sc.store3_shopify_collection_id && byId.get(sc.store3_shopify_collection_id)) || byHandle.get(sc.handle);
  if (!match) { unmatched.push(`${sc.title} [${sc.handle}]`); continue; }
  keep.add(match.id);
  if (sc.store3_shopify_collection_id !== match.id) idWrites.push({ id: sc.id, handle: sc.handle, gid: match.id });
}
const liveNotInSite = [...liveGids].filter((g) => !(siteColls ?? []).some((sc) => sc.store3_shopify_collection_id === g || byHandle.get(sc.handle)?.id === g));
const missingLive = [...liveGids].filter((g) => !byId.has(g));

const toRename = shopColls.filter((c) => keep.has(c.id) && !isRenamed(c));
const toDelete = shopColls.filter((c) => !keep.has(c.id));

console.log(`\nstore3 has ${shopColls.length} collections.`);
console.log(`Needed by discounts: ${keep.size} (Supabase: ${siteColls?.length ?? 0} site collections, live store3 discounts: ${liveGids.size}).`);
console.log(`\nKEEP and rename (${toRename.length}; ${keep.size - toRename.length} already renamed):`);
for (const c of toRename) console.log(`  ${c.title} [${c.handle}] (${c.productsCount?.count ?? "?"} products)`);
console.log(`\nDELETE (${toDelete.length}):`);
for (const c of toDelete) console.log(`  ${c.title} [${c.handle}] (${c.productsCount?.count ?? "?"} products)`);
if (unmatched.length) console.log(`\nNOT FOUND in store3 (needed by a discount): ${unmatched.join(", ")}`);
if (liveNotInSite.length) console.log(`\nUsed by a live store3 discount but not by the site's discount data (kept): ${liveNotInSite.length}`);

// Old product/collection addresses kept as URL redirects would still show the site's handles.
try {
  let after: string | null = null;
  let count = 0;
  const samples: string[] = [];
  for (;;) {
    const r: any = await gql(`query($after:String){ urlRedirects(first:250, after:$after){ nodes { path target } pageInfo { hasNextPage endCursor } } }`, { after });
    for (const n of r.urlRedirects.nodes) {
      if (n.path.startsWith("/products/") || n.path.startsWith("/collections/")) {
        count++;
        if (samples.length < 5) samples.push(`${n.path} -> ${n.target}`);
      }
    }
    if (!r.urlRedirects.pageInfo.hasNextPage) break;
    after = r.urlRedirects.pageInfo.endCursor;
  }
  console.log(`\nURL redirects for /products/ or /collections/: ${count}${samples.length ? ` (e.g. ${samples.join(", ")})` : ""}`);
} catch (e: any) {
  console.log(`\nURL redirects: could not be read (${e.message.slice(0, 200)})`);
}

if (unmatched.length || missingLive.length) {
  console.log("\nStopping: a collection a discount needs is missing in store3. Nothing was changed.");
  process.exit(1);
}
if (!write) process.exit(0);

// 3. Store the ids first, so the discount sync finds the collections once their handles change.
for (const w of idWrites) {
  const { error } = await db.from("collections").update({ store3_shopify_collection_id: w.gid }).eq("id", w.id);
  if (error) throw new Error(`collections ${w.handle}: ${error.message}`);
}
console.log(`\nStored ${idWrites.length} store3 collection ids in Supabase.`);

const taken = new Set(shopColls.map((c) => c.handle));
const renamed: { from: string; fromTitle: string; to: string; gid: string }[] = [];
for (const c of toRename) {
  const name = randomName(taken);
  const r: any = await gql(
    `mutation($input:CollectionInput!){ collectionUpdate(input:$input){ collection { handle title } userErrors { field message } } }`,
    { input: { id: c.id, title: name, handle: name, redirectNewHandle: false, descriptionHtml: "", seo: { title: null, description: null } } }
  );
  if (r.collectionUpdate.userErrors.length) throw new Error(`rename ${c.handle}: ${JSON.stringify(r.collectionUpdate.userErrors)}`);
  renamed.push({ from: c.handle, fromTitle: c.title, to: r.collectionUpdate.collection.handle, gid: c.id });
}
console.log(`Renamed ${renamed.length}.`);

const deleted: { handle: string; title: string; gid: string }[] = [];
for (const c of toDelete) {
  const r: any = await gql(`mutation($input:CollectionDeleteInput!){ collectionDelete(input:$input){ deletedCollectionId userErrors { field message } } }`, { input: { id: c.id } });
  if (r.collectionDelete.userErrors.length) throw new Error(`delete ${c.handle}: ${JSON.stringify(r.collectionDelete.userErrors)}`);
  deleted.push({ handle: c.handle, title: c.title, gid: c.id });
}
console.log(`Deleted ${deleted.length}.`);

await db.from("audit_log").insert({
  action: "shopify.store3_collections",
  entity_type: "collection",
  detail: { via: "scrub-collections", renamed, deleted, idsStored: idWrites.length },
});

const after = await allCollections();
console.log(`\nstore3 now has ${after.length} collections, ${after.filter(isRenamed).length} with random names.`);
