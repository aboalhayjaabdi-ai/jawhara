import { supabaseService } from "@/lib/supabase/service-client";
import { activeStore, type StoreKey } from "@/lib/shopify/stores";

if (typeof window !== "undefined") {
  throw new Error("lib/marketing/checkout-attribution.ts must never be imported into client code");
}

// Where the Meta matching data for a checkout (lib/marketing/cart-tracking-attributes.ts: consent,
// fbp, fbc, visitor id, user agent) is kept.
//
// legacy/new stores: as cart attributes on the Shopify cart (the original design -- the checkout's
// custom web pixel in those stores reads them there).
// store3: never on the Shopify cart. Shopify gets no tracking data from this site at all; the
// values are stored in Supabase (checkout_attribution) against the Shopify cart token, and the
// server-side Conversions API Purchase reads them back via the order's cartToken
// (lib/marketing/capi-purchase.ts).
export function trackingGoesOnCart(store: StoreKey = activeStore()): boolean {
  return store !== "store3";
}

/** "gid://shopify/Cart/<token>?key=<key>" -> "<token>" (what Order.cartToken holds). */
export function cartTokenOf(cartGid: string): string | null {
  const m = /^gid:\/\/shopify\/Cart\/([^?/]+)/.exec(cartGid);
  return m ? m[1] : null;
}

/** Stores (or, without consent, removes) this cart's tracking data. Never throws: worst case the
 * Purchase is reported without the browser ids, as it would be without consent. */
export async function saveCheckoutAttribution(cartGid: string, attributes: Record<string, string>): Promise<void> {
  const token = cartTokenOf(cartGid);
  if (!token) return;
  try {
    if (Object.keys(attributes).length === 0) {
      await supabaseService.from("checkout_attribution").delete().eq("cart_token", token);
      return;
    }
    await supabaseService
      .from("checkout_attribution")
      .upsert({ cart_token: token, attributes, updated_at: new Date().toISOString() }, { onConflict: "cart_token" });
  } catch (err) {
    console.error("saveCheckoutAttribution failed:", (err as Error).message);
  }
}

export async function loadCheckoutAttribution(cartToken: string | null | undefined): Promise<Map<string, string>> {
  if (!cartToken) return new Map();
  const { data } = await supabaseService.from("checkout_attribution").select("attributes").eq("cart_token", cartToken).maybeSingle();
  const attrs = (data?.attributes ?? {}) as Record<string, unknown>;
  return new Map(Object.entries(attrs).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""));
}

/** How long a checkout's tracking data is kept. The Purchase that reads it is reported within the
 * order sync's 3-day recovery window (lib/shopify/sync-orders.ts); 30 days leaves ample margin for
 * a cart that is paid late, and nothing reads a row after its order has been reported. */
export const CHECKOUT_ATTRIBUTION_RETENTION_DAYS = 30;

/** Deletes tracking data for checkouts untouched for longer than the retention period. Never throws. */
export async function pruneCheckoutAttribution(): Promise<number | null> {
  const cutoff = new Date(Date.now() - CHECKOUT_ATTRIBUTION_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { data, error } = await supabaseService.from("checkout_attribution").delete().lt("updated_at", cutoff).select("cart_token");
    if (error) throw error;
    return data?.length ?? 0;
  } catch (err) {
    console.error("pruneCheckoutAttribution failed:", (err as Error).message);
    return null;
  }
}
