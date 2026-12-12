import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Cleans up the collections ("Produktserier") in the THIRD Shopify store (store3).
//
// store3 only needs collections for discount scoping ("3 för 2" counts the jewelry collections).
// Every other collection (bags, "LV väskor", campaigns, ...) is unused there and only shows the
// site's own names in Shopify admin, so this:
//   1. keeps the collections that a non-expired discount scopes to (read from Supabase) plus every
//      collection a live store3 discount actually uses (read from Shopify, so nothing a discount
//      depends on is ever deleted),
//   2. stores each kept collection's store3 id in collections.store3_shopify_collection_id
//      (migration 0075; lib/shopify/discount-sync.ts finds store3 collections by that id),
//   3. renames each kept collection to a random 8-character title and handle (no URL redirect),
//   4. deletes every other collection in store3.
// Never touches products, discounts or the site's own collections; writes only to store3 and to
// that one Supabase column (+ audit_log). Dry run unless write is true. Idempotent.
//
// No "@/" imports: used both by scripts/store3-shopify/scrub-collections.ts (tsx) and by the app.
// `gql` must be a store3 Admin API client.

export type Gql = <T = any>(query: string, variables?: Record<string, unknown>) => Promise<T>;

type ShopColl = { id: string; handle: string; title: string; productsCount: { count: number } | null };
type Line = { title: string; handle: string; products: number | null };

export type ScrubReport = {
  write: boolean;
  totalBefore: number;
  keep: number;
  rename: Line[];
  alreadyRenamed: number;
  delete: Line[];
  notFound: string[];
  liveDiscountGids: number;
  urlRedirects: { count: number | null; samples: string[]; error?: string };
  stopped?: string;
  applied?: { idsStored: number; renamed: { from: string; fromTitle: string; to: string }[]; deleted: number; totalAfter: number; randomAfter: number };
};

const RANDOM_RE = /^[a-z0-9]{8}$/;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function randomName(taken: Set<string>): string {
  for (;;) {
    const s = [...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
    // At least one letter and one digit, like the product handles.
    if (!/[a-z]/.test(s) || !/[0-9]/.test(s) || taken.has(s)) continue;
    taken.add(s);
    return s;
  }
}

const isRenamed = (c: ShopColl) => RANDOM_RE.test(c.handle) && c.title === c.handle;
const line = (c: ShopColl): Line => ({ title: c.title, handle: c.handle, products: c.productsCount?.count ?? null });

async function allCollections(gql: Gql): Promise<ShopColl[]> {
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

const COLLS = `... on DiscountCollections { collections(first:250){ nodes { id } } }`;
const DISCOUNT_COLLECTIONS_QUERY = `query($id:ID!){ discountNode(id:$id){ discount {
  ... on DiscountAutomaticBxgy { customerBuys { items { ${COLLS} } } customerGets { items { ${COLLS} } } }
  ... on DiscountCodeBxgy { customerBuys { items { ${COLLS} } } customerGets { items { ${COLLS} } } }
  ... on DiscountAutomaticBasic { customerGets { items { ${COLLS} } } }
  ... on DiscountCodeBasic { customerGets { items { ${COLLS} } } }
} } }`;

export async function scrubStore3Collections(gql: Gql, db: SupabaseClient, write: boolean): Promise<ScrubReport> {
  // 1a. Collections that a non-expired discount scopes to, according to Supabase.
  const { data: discounts, error: dErr } = await db
    .from("discounts")
    .select("buy_item_type, buy_item_ids, get_item_type, get_item_ids, store3_shopify_discount_id")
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
    const r: any = await gql(DISCOUNT_COLLECTIONS_QUERY, { id: d.store3_shopify_discount_id });
    const disc = r.discountNode?.discount;
    for (const side of [disc?.customerBuys, disc?.customerGets]) {
      for (const n of side?.items?.collections?.nodes ?? []) liveGids.add(n.id);
    }
  }

  // 2. Match the needed site collections to store3 collections (stored id first, then handle).
  const shopColls = await allCollections(gql);
  const byId = new Map(shopColls.map((c) => [c.id, c]));
  const byHandle = new Map(shopColls.map((c) => [c.handle, c]));
  const idWrites: { id: string; handle: string; gid: string }[] = [];
  const notFound: string[] = [];
  const keep = new Set<string>(liveGids);
  for (const sc of siteColls ?? []) {
    const match = (sc.store3_shopify_collection_id && byId.get(sc.store3_shopify_collection_id)) || byHandle.get(sc.handle);
    if (!match) { notFound.push(`${sc.title} [${sc.handle}]`); continue; }
    keep.add(match.id);
    if (sc.store3_shopify_collection_id !== match.id) idWrites.push({ id: sc.id, handle: sc.handle, gid: match.id });
  }
  for (const g of liveGids) if (!byId.has(g)) notFound.push(`live discount collection ${g}`);

  const toRename = shopColls.filter((c) => keep.has(c.id) && !isRenamed(c));
  const toDelete = shopColls.filter((c) => !keep.has(c.id));

  // Old product/collection addresses kept as URL redirects would still show the site's handles.
  const urlRedirects: ScrubReport["urlRedirects"] = { count: 0, samples: [] };
  try {
    let after: string | null = null;
    for (;;) {
      const r: any = await gql(`query($after:String){ urlRedirects(first:250, after:$after){ nodes { path target } pageInfo { hasNextPage endCursor } } }`, { after });
      for (const n of r.urlRedirects.nodes) {
        if (n.path.startsWith("/products/") || n.path.startsWith("/collections/")) {
          urlRedirects.count!++;
          if (urlRedirects.samples.length < 5) urlRedirects.samples.push(`${n.path} -> ${n.target}`);
        }
      }
      if (!r.urlRedirects.pageInfo.hasNextPage) break;
      after = r.urlRedirects.pageInfo.endCursor;
    }
  } catch (e: any) {
    urlRedirects.count = null;
    urlRedirects.error = String(e?.message ?? e).slice(0, 300);
  }

  const report: ScrubReport = {
    write,
    totalBefore: shopColls.length,
    keep: keep.size,
    rename: toRename.map(line),
    alreadyRenamed: keep.size - toRename.length,
    delete: toDelete.map(line),
    notFound,
    liveDiscountGids: liveGids.size,
    urlRedirects,
  };
  if (notFound.length) {
    report.stopped = "A collection a discount needs is missing in store3. Nothing was changed.";
    return report;
  }
  if (keep.size === 0) {
    report.stopped = "No collection is needed by any discount, which is unexpected. Nothing was changed.";
    return report;
  }
  if (!write) return report;

  // 3. Store the ids first, so the discount sync finds the collections once their handles change.
  for (const w of idWrites) {
    const { error } = await db.from("collections").update({ store3_shopify_collection_id: w.gid }).eq("id", w.id);
    if (error) throw new Error(`collections ${w.handle}: ${error.message}`);
  }

  const taken = new Set(shopColls.map((c) => c.handle));
  const renamed: { from: string; fromTitle: string; to: string; gid: string }[] = [];
  const deleted: { handle: string; title: string; gid: string }[] = [];
  try {
    for (const c of toRename) {
      const name = randomName(taken);
      const r: any = await gql(
        `mutation($input:CollectionInput!){ collectionUpdate(input:$input){ collection { handle title } userErrors { field message } } }`,
        { input: { id: c.id, title: name, handle: name, redirectNewHandle: false } }
      );
      if (r.collectionUpdate.userErrors.length) throw new Error(`rename ${c.handle}: ${JSON.stringify(r.collectionUpdate.userErrors)}`);
      renamed.push({ from: c.handle, fromTitle: c.title, to: r.collectionUpdate.collection.handle, gid: c.id });
    }
    for (const c of toDelete) {
      const r: any = await gql(
        `mutation($input:CollectionDeleteInput!){ collectionDelete(input:$input){ deletedCollectionId userErrors { field message } } }`,
        { input: { id: c.id } }
      );
      if (r.collectionDelete.userErrors.length) throw new Error(`delete ${c.handle}: ${JSON.stringify(r.collectionDelete.userErrors)}`);
      deleted.push({ handle: c.handle, title: c.title, gid: c.id });
    }
  } finally {
    await db.from("audit_log").insert({
      action: "shopify.store3_collections",
      entity_type: "collection",
      detail: { via: "scrub-collections", renamed, deleted, idsStored: idWrites.length },
    });
  }

  const after = await allCollections(gql);
  report.applied = {
    idsStored: idWrites.length,
    renamed: renamed.map(({ from, fromTitle, to }) => ({ from, fromTitle, to })),
    deleted: deleted.length,
    totalAfter: after.length,
    randomAfter: after.filter(isRenamed).length,
  };
  return report;
}
