import { ProxyAgent, setGlobalDispatcher } from "undici";
import { supabaseService } from "@/lib/supabase/service-client";
import { activeStore, orderStores, storeConfig, storeEnvName, type StoreKey } from "./stores";

if (typeof window !== "undefined") {
  throw new Error("lib/shopify/client.ts must never be imported into client code");
}

// Next.js-native port of scripts/shopify/client.ts's token-mint + GraphQL helpers, for the admin
// "Sync from Shopify" button (lib/shopify/sync-orders.ts) -- a separate file rather than a shared
// import because tsconfig.json excludes scripts/**/* and that directory's relative .ts-extension
// imports are a different module-resolution convention than this file's @/-aliased one. Reads
// process.env directly (Next.js already loads .env.local/Vercel env; no dotenv.config() needed).
//
// Same restricted read_orders scope as the CLI version -- see docs/order-reconciliation-report.md.
// This button catches new orders going forward; it does not see anything older than ~60 days
// until read_all_orders is granted to this app (per that report's §4).
//
// Every call goes to the ACTIVE store (lib/shopify/stores.ts) unless a store is passed explicitly.
// With SHOPIFY_ACTIVE_STORE unset that is the legacy store, i.e. exactly the old behaviour.
const proxyUrl = process.env.HTTPS_PROXY ?? process.env.https_proxy;
if (proxyUrl) setGlobalDispatcher(new ProxyAgent(proxyUrl));

const API_VERSION = "2026-10";

const cachedTokens = new Map<StoreKey, { value: string; expiresAt: number }>();

async function getAccessToken(store: StoreKey): Promise<string> {
  const cached = cachedTokens.get(store);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;

  const { domain, clientId, clientSecret } = storeConfig(store);
  if (!domain || !clientId || !clientSecret) {
    throw new Error(`Missing ${storeEnvName(store, "STORE_DOMAIN")}/${storeEnvName(store, "CLIENT_ID")}/${storeEnvName(store, "CLIENT_SECRET")}.`);
  }

  const res = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    // Shopify answers a locked or closed store with a whole HTML page: keep only its readable text.
    const body = (await res.text()).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    throw new Error(`Failed to mint Shopify access token: ${res.status} ${body.slice(0, 200)}`);
  }

  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedTokens.set(store, { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 });
  return json.access_token;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

export async function shopifyGraphQL<T>(query: string, variables?: Record<string, unknown>, store: StoreKey = activeStore()): Promise<T> {
  const domain = storeConfig(store).domain!;
  const token = await getAccessToken(store);

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`https://${domain}/admin/api/${API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
    });
    const json = (await res.json()) as GraphQLResponse<T>;

    const throttled = json.errors?.some((e) => e.message.toLowerCase().includes("throttled"));
    if (throttled && attempt === 0) {
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    if (json.errors?.length) throw new Error(`Shopify GraphQL error: ${JSON.stringify(json.errors)}`);
    if (!json.data) throw new Error(`Shopify GraphQL returned no data: ${JSON.stringify(json)}`);
    return json.data;
  }
  throw new Error("Shopify GraphQL request failed after retry");
}

interface Connection<T> {
  edges: Array<{ cursor: string; node: T }>;
  pageInfo: { hasNextPage: boolean };
}

export async function paginateAll<T>(
  query: string,
  getConnection: (data: unknown) => Connection<T>,
  onPage: (nodes: T[]) => void | Promise<void>,
  pageSize = 50,
  store: StoreKey = activeStore()
): Promise<number> {
  let after: string | null = null;
  let total = 0;
  for (;;) {
    const data = await shopifyGraphQL<unknown>(query, { first: pageSize, after }, store);
    const conn = getConnection(data);
    total += conn.edges.length;
    await onPage(conn.edges.map((e) => e.node));
    if (!conn.pageInfo.hasNextPage || conn.edges.length === 0) break;
    after = conn.edges[conn.edges.length - 1].cursor;
  }
  return total;
}

/**
 * Which order store owns this Shopify object (an Order or Fulfillment GID). Shopify ids are
 * global, so an id resolves only in the store it belongs to. With a single order store (always the
 * case while legacy is active) this returns it straight away without any API call, so callers
 * behave exactly as before the two-store change. Returns null if no configured store knows the id.
 */
export async function storeForNode(gid: string): Promise<StoreKey | null> {
  const candidates = orderStores();
  if (candidates.length === 1) return candidates[0];
  // The order's own store, recorded when it was synced (orders.shopify_store). Only an order not
  // yet recorded falls through to asking each store, which hands its id to the other stores' APIs.
  const known = await recordedStoreForNode(gid);
  if (known && candidates.includes(known)) return known;
  for (const store of candidates) {
    try {
      const data = await shopifyGraphQL<{ node: { id: string } | null }>(`query($id: ID!) { node(id: $id) { id } }`, { id: gid }, store);
      if (data.node) return store;
    } catch (err) {
      console.error(`storeForNode: lookup in ${store} store failed for ${gid}:`, (err as Error).message);
    }
  }
  return null;
}

/** orders.shopify_store for an Order or Fulfillment GID, or null if not recorded (never throws). */
async function recordedStoreForNode(gid: string): Promise<StoreKey | null> {
  const m = /^gid:\/\/shopify\/(Order|Fulfillment)\/(\d+)/.exec(gid);
  if (!m) return null;
  try {
    if (m[1] === "Order") {
      const { data } = await supabaseService.from("orders").select("shopify_store").eq("shopify_id", m[2]).maybeSingle();
      return asStoreKey(data?.shopify_store);
    }
    const { data } = await supabaseService.from("fulfillments").select("orders(shopify_store)").eq("shopify_id", m[2]).maybeSingle();
    const order = (data as { orders: { shopify_store: string | null } | { shopify_store: string | null }[] | null } | null)?.orders;
    return asStoreKey(Array.isArray(order) ? order[0]?.shopify_store : order?.shopify_store);
  } catch {
    return null;
  }
}

function asStoreKey(v: string | null | undefined): StoreKey | null {
  return v === "legacy" || v === "new" || v === "store3" ? v : null;
}
