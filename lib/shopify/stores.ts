if (typeof window !== "undefined") {
  throw new Error("lib/shopify/stores.ts must never be imported into client code");
}

// Multi-store support for Shopify switch-overs.
//
//   legacy: the first checkout store (SHOPIFY_* env vars, shopify_* id columns).
//   new:    the second checkout store (NEW_SHOPIFY_* env vars, new_shopify_* id columns).
//   store3: the third checkout store (STORE3_SHOPIFY_* env vars, store3_shopify_* id columns).
//
// SHOPIFY_ACTIVE_STORE picks which one the cart/checkout, discount sync and manual invoices use:
// exactly "new" or "store3", anything else means legacy. A store's id columns are only read while
// it is active (or for its own orders).
//
// Orders are different: an order belongs to the store it was placed in, for its whole life (fulfil,
// track, refund). Order sync and fulfillment therefore work against BOTH stores whenever both are
// configured, and find an order's store by asking which store knows its id (Shopify ids are global,
// so an id only ever resolves in the store that owns it).

export type StoreKey = "legacy" | "new" | "store3";

export const STORE_KEYS: readonly StoreKey[] = ["legacy", "new", "store3"];

/** Env var prefix per store, for config and error messages. */
const ENV_PREFIX: Record<StoreKey, string> = { legacy: "SHOPIFY", new: "NEW_SHOPIFY", store3: "STORE3_SHOPIFY" };

export type StoreConfig = {
  key: StoreKey;
  domain: string | undefined;
  clientId: string | undefined;
  clientSecret: string | undefined;
  storefrontDomain: string | undefined;
  storefrontToken: string | undefined;
  /** Headless channel private token (server-only). When set, the cart uses it instead of the public token. */
  storefrontPrivateToken: string | undefined;
};

export function activeStore(): StoreKey {
  const v = process.env.SHOPIFY_ACTIVE_STORE;
  return v === "new" || v === "store3" ? v : "legacy";
}

export function storeConfig(key: StoreKey): StoreConfig {
  const e = (name: string) => process.env[`${ENV_PREFIX[key]}_${name}`] || undefined;
  return {
    key,
    domain: e("STORE_DOMAIN"),
    clientId: e("CLIENT_ID"),
    clientSecret: e("CLIENT_SECRET"),
    storefrontDomain: e("STOREFRONT_DOMAIN") ?? e("STORE_DOMAIN"),
    storefrontToken: e("STOREFRONT_ACCESS_TOKEN"),
    storefrontPrivateToken: e("STOREFRONT_PRIVATE_TOKEN"),
  };
}

/** Names of a store's env vars, for error messages. */
export function storeEnvName(key: StoreKey, name: "STORE_DOMAIN" | "CLIENT_ID" | "CLIENT_SECRET" | "STOREFRONT_ACCESS_TOKEN" | "STOREFRONT_PRIVATE_TOKEN"): string {
  return `${ENV_PREFIX[key]}_${name}`;
}

/** Admin API credentials present (domain + client id + secret). */
export function isStoreConfigured(key: StoreKey): boolean {
  const c = storeConfig(key);
  return !!(c.domain && c.clientId && c.clientSecret);
}

/**
 * Stores that hold orders this site must keep in sync: the active store first, then every other
 * store whose credentials are configured -- so orders placed in a store before the checkout was
 * switched away from it can still be synced, fulfilled and tracked there.
 */
export function orderStores(): StoreKey[] {
  const active = activeStore();
  return [active, ...STORE_KEYS.filter((k) => k !== active && isStoreConfigured(k))];
}

/** Which configured store a webhook came from, by its X-Shopify-Shop-Domain header. */
export function storeForShopDomain(shopDomain: string | null): StoreKey | null {
  if (!shopDomain) return null;
  const d = shopDomain.toLowerCase();
  for (const key of STORE_KEYS) {
    if (storeConfig(key).domain?.toLowerCase() === d) return key;
  }
  return null;
}

/** Supabase columns holding each store's own Shopify ids for the shared catalog. */
export const ID_COLUMNS = {
  legacy: { product: "shopify_product_id", variant: "shopify_variant_id", discount: "shopify_discount_id" },
  new: { product: "new_shopify_product_id", variant: "new_shopify_variant_id", discount: "new_shopify_discount_id" },
  store3: { product: "store3_shopify_product_id", variant: "store3_shopify_variant_id", discount: "store3_shopify_discount_id" },
} as const satisfies Record<StoreKey, { product: string; variant: string; discount: string }>;
