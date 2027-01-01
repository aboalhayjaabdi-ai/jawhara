// Copies the catalog the checkout needs into the THIRD Shopify store (store3), from a read-only dump
// of the second store (scripts/new-shopify/dump-old-store.ts run with SHOPIFY_ACTIVE_STORE=new).
//
// Deliberately MINIMAL: only what Shopify's cart and checkout need to sell the right thing at the
// right price -- handle, title, status, options, variants (price, compare-at price, SKU, taxable,
// inventory policy/tracking, requires shipping, weight, quantity) and, for discount scoping only,
// collections with their members. Nothing else is copied: no descriptions, SEO, vendor, product
// type, tags, category, template suffix, barcodes or images, so the store holds no site texts and
// nothing that names the site. Collections are not published to any channel.
//
// Products that are published on any channel in the source store are published to the channel(s)
// named with --publications (default "Online Store"); all others stay unpublished.
//
// Idempotent (productSet upserts by handle; collections matched by handle). Writes ONLY to
// STORE3_SHOPIFY_STORE_DOMAIN (./client.ts).
//
// Usage: npx tsx scripts/store3-shopify/import-catalog.ts <source-dump.json> [--publications=Online Store,Headless] [--handles=a,b] [--skip-collections]
import { readFileSync } from "node:fs";
import { store3GraphQL as gql } from "./client.ts";

// store3's products (2026-12-11) and collections (scrub-collections.ts) have since been given random
// handles, and this script matches by handle: a rerun would recreate every product and collection
// under the site's own handles, as duplicates. Refuse unless explicitly overridden.
if (!process.argv.includes("--allow-site-handles")) {
  throw new Error(
    "store3's products and collections have random handles now; this script would recreate them under the site's handles. Not run. (Override: --allow-site-handles)"
  );
}

const dumpPath = process.argv[2];
if (!dumpPath) throw new Error("usage: import-catalog.ts <source-dump.json> [--publications=..] [--handles=a,b] [--skip-collections]");
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const onlyHandles = arg("handles")?.split(",");
const pubNames = (arg("publications") ?? "Online Store").split(",").map((s) => s.trim()).filter(Boolean);
const skipCollections = process.argv.includes("--skip-collections");

const src = JSON.parse(readFileSync(dumpPath, "utf8")) as { products: any[]; collections: any[] };

const meta = await gql(`{ publications(first:50){ nodes { id name } } locations(first:10){ nodes { id isActive fulfillsOnlineOrders } } }`);
const allPubs: { id: string; name: string }[] = meta.publications.nodes;
const targetPubs = pubNames.map((n) => {
  const p = allPubs.find((x) => x.name === n) ?? allPubs.find((x) => x.name.toLowerCase().includes(n.toLowerCase()));
  if (!p) throw new Error(`store3 has no publication "${n}" (has: ${allPubs.map((x) => x.name).join(", ")})`);
  return p.id;
});
const location = meta.locations.nodes.find((l: any) => l.isActive && l.fulfillsOnlineOrders) ?? meta.locations.nodes[0];
const locationId: string = location.id;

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

/** Publishes `id` to exactly `wanted` among ALL of store3's publications (removes any other). */
async function syncPublications(id: string, wanted: string[]) {
  const cur = await gql(`query($id:ID!){ node(id:$id){ ... on Publishable { resourcePublicationsV2(first:50){ nodes { publication { id } isPublished } } } } }`, { id });
  const published = new Set<string>(cur.node.resourcePublicationsV2.nodes.filter((n: any) => n.isPublished).map((n: any) => n.publication.id));
  const toAdd = wanted.filter((p) => !published.has(p));
  const toRemove = [...published].filter((p) => !wanted.includes(p));
  if (toAdd.length) {
    const r = await gql(`mutation($id:ID!,$input:[PublicationInput!]!){ publishablePublish(id:$id,input:$input){ userErrors { field message } } }`, { id, input: toAdd.map((publicationId) => ({ publicationId })) });
    if (r.publishablePublish.userErrors.length) throw new Error(`publish ${id}: ${JSON.stringify(r.publishablePublish.userErrors)}`);
  }
  if (toRemove.length) {
    const r = await gql(`mutation($id:ID!,$input:[PublicationInput!]!){ publishableUnpublish(id:$id,input:$input){ userErrors { field message } } }`, { id, input: toRemove.map((publicationId) => ({ publicationId })) });
    if (r.publishableUnpublish.userErrors.length) throw new Error(`unpublish ${id}: ${JSON.stringify(r.publishableUnpublish.userErrors)}`);
  }
}

const isPublishedInSource = (p: any) => p.resourcePublicationsV2.nodes.some((n: any) => n.isPublished);

const products = onlyHandles ? src.products.filter((p) => onlyHandles.includes(p.handle)) : src.products;
console.log(`Products to upsert: ${products.length} -> publications [${pubNames.join(", ")}], location ${locationId}`);

const failures: { handle: string; error: string }[] = [];
let done = 0;
for (const p of products) {
  try {
    const options = [...p.options].sort((a: any, b: any) => a.position - b.position);
    const variants = [...p.variants.nodes].sort((a: any, b: any) => a.position - b.position);
    const input: Record<string, unknown> = {
      handle: p.handle,
      title: p.title,
      status: p.status,
      // Explicitly empty, so a re-run also clears anything set earlier.
      descriptionHtml: "",
      vendor: "",
      productType: "",
      tags: [],
      seo: { title: null, description: null },
      productOptions: options.map((o: any, i: number) => ({ name: o.name, position: i + 1, values: o.values.map((name: string) => ({ name })) })),
      variants: variants.map((v: any, i: number) => ({
        position: i + 1,
        optionValues: v.selectedOptions.map((so: any) => ({ optionName: so.name, name: so.value })),
        price: v.price,
        compareAtPrice: v.compareAtPrice ?? null,
        sku: v.sku ?? null,
        taxable: v.taxable,
        inventoryPolicy: v.inventoryPolicy,
        inventoryItem: {
          tracked: v.inventoryItem.tracked,
          requiresShipping: v.inventoryItem.requiresShipping,
          measurement: { weight: v.inventoryItem.measurement.weight },
        },
        inventoryQuantities: [{ locationId, name: "available", quantity: v.inventoryQuantity ?? 0 }],
      })),
    };
    const r = await gql(
      `mutation($input:ProductSetInput!,$identifier:ProductSetIdentifiers!){
        productSet(input:$input, identifier:$identifier, synchronous:true){ product { id } userErrors { field message code } }
      }`,
      { input, identifier: { handle: p.handle } }
    );
    if (r.productSet.userErrors.length) throw new Error(JSON.stringify(r.productSet.userErrors));
    await syncPublications(r.productSet.product.id, isPublishedInSource(p) ? targetPubs : []);
    done++;
    if (done % 25 === 0) console.log(`  ...${done}/${products.length}`);
  } catch (e: any) {
    failures.push({ handle: p.handle, error: e.message.slice(0, 600) });
    console.error(`FAILED ${p.handle}: ${e.message.slice(0, 600)}`);
  }
}
console.log(`Products: ${done} ok, ${failures.length} failed.`);

if (!skipCollections && !onlyHandles) {
  const newProducts = await allNodes(`query($after:String){ products(first:250, after:$after){ nodes { id handle } pageInfo { hasNextPage endCursor } } }`, (d) => d.products);
  const newIdByHandle = new Map<string, string>(newProducts.map((p: any) => [p.handle, p.id]));
  const srcHandleById = new Map<string, string>(src.products.map((p: any) => [p.id, p.handle]));
  const existing = await allNodes(`query($after:String){ collections(first:250, after:$after){ nodes { id handle } pageInfo { hasNextPage endCursor } } }`, (d) => d.collections);
  const collIdByHandle = new Map<string, string>(existing.map((c: any) => [c.handle, c.id]));
  const membersOf = async (id: string) =>
    (await allNodes(`query($id:ID!,$after:String){ collection(id:$id){ products(first:250, after:$after, sortKey: COLLECTION_DEFAULT){ nodes { id } pageInfo { hasNextPage endCursor } } } }`, (d) => d.collection.products, { id })).map((n: any) => n.id);

  let cOk = 0;
  for (const c of src.collections) {
    try {
      const input: Record<string, unknown> = { handle: c.handle, title: c.title, sortOrder: c.sortOrder, descriptionHtml: "", seo: { title: null, description: null } };
      let id = collIdByHandle.get(c.handle);
      if (id) {
        const r = await gql(`mutation($input:CollectionInput!){ collectionUpdate(input:$input){ userErrors { field message } } }`, { input: { ...input, id } });
        if (r.collectionUpdate.userErrors.length) throw new Error(JSON.stringify(r.collectionUpdate.userErrors));
      } else {
        const r = await gql(`mutation($input:CollectionInput!){ collectionCreate(input:$input){ collection { id } userErrors { field message } } }`, { input });
        if (r.collectionCreate.userErrors.length) throw new Error(JSON.stringify(r.collectionCreate.userErrors));
        id = r.collectionCreate.collection.id as string;
        collIdByHandle.set(c.handle, id);
      }
      const wanted: string[] = c.productIds.map((sid: string) => newIdByHandle.get(srcHandleById.get(sid)!)).filter(Boolean);
      const current = await membersOf(id!);
      const extra = current.filter((x) => !wanted.includes(x));
      if (extra.length) {
        const r = await gql(`mutation($id:ID!,$p:[ID!]!){ collectionRemoveProducts(id:$id, productIds:$p){ userErrors { field message } } }`, { id, p: extra });
        if (r.collectionRemoveProducts.userErrors.length) throw new Error(JSON.stringify(r.collectionRemoveProducts.userErrors));
      }
      const missing = wanted.filter((x) => !current.includes(x));
      for (let i = 0; i < missing.length; i += 250) {
        const r = await gql(`mutation($id:ID!,$p:[ID!]!){ collectionAddProducts(id:$id, productIds:$p){ userErrors { field message } } }`, { id, p: missing.slice(i, i + 250) });
        if (r.collectionAddProducts.userErrors.length) throw new Error(JSON.stringify(r.collectionAddProducts.userErrors));
      }
      await syncPublications(id!, []);
      cOk++;
    } catch (e: any) {
      failures.push({ handle: `collection:${c.handle}`, error: e.message.slice(0, 600) });
      console.error(`FAILED collection ${c.handle}: ${e.message.slice(0, 600)}`);
    }
  }
  console.log(`Collections: ${cOk}/${src.collections.length} ok.`);
}

if (failures.length) {
  console.log(JSON.stringify(failures, null, 1));
  process.exitCode = 1;
}
