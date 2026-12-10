import { supabaseService } from "@/lib/supabase/service-client";
import { paginateAll } from "./client";
import { orderStores } from "./stores";
import { upsertShopifyOrder, ORDER_FIELDS_FRAGMENT, type ShopifyOrderNode } from "./order-sync-shared";
import { reportNewlyPaidPurchase, maybeSendCancellationEmail } from "./sync-side-effects";
import type { RecoverySource } from "@/lib/marketing/capi-purchase";

// How far back a recovered order's own processed/created date may be for this sweep to still
// treat it as "newly" paid/cancelled and act on it (report to Meta, send the cancellation email).
// Bounds the blast radius of a reconciliation run to genuinely-missed recent events, never to
// old orders the initial historical backfill already accounted for.
const RECOVERY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

if (typeof window !== "undefined") {
  throw new Error("lib/shopify/sync-orders.ts must never be imported into client code");
}

export interface SyncOrdersResult {
  pulledCount: number;
  importedCount: number;
  errors: string[];
}

const QUERY = `
  query($first: Int!, $after: String) {
    orders(first: $first, after: $after, sortKey: CREATED_AT) {
      edges {
        cursor
        node { ${ORDER_FIELDS_FRAGMENT} }
      }
      pageInfo { hasNextPage }
    }
  }
`;

/**
 * Next.js-native equivalent of scripts/shopify/import-missing-orders.ts, callable from the admin
 * "Sync from Shopify" button (app/api/admin/orders/sync/route.ts). Same idempotent shopify_id-
 * keyed upsert pipeline as app/api/webhooks/shopify/route.ts's real-time path (both now go
 * through upsertShopifyOrder) -- this one is the periodic/manual catch-all sweep, the webhook is
 * what keeps things current in real time. Runs on this app's own, restricted (read_orders-only)
 * Shopify token in production -- it only ever sees orders from the last ~60 days (see
 * docs/order-reconciliation-report.md §4), so it catches new orders going forward; it does not
 * redo the one-time historical backfill that import-mcp-backfill-orders.ts already did once.
 *
 * `recoverySource`: only the reconciliation callers (app/api/cron/sync-orders/route.ts, and the
 * ~5-minute GitHub Actions sweep hitting the same route) pass this. When set, any order found
 * newly paid/cancelled AND processed within the last RECOVERY_WINDOW_MS also gets the same Meta
 * Purchase report / cancellation email the real-time webhook would have sent, tagged with this
 * source so purchase_tracking_log shows which path actually caught it -- safe to call repeatedly:
 * both go through the same atomic-claim columns the webhook path uses, so an order the webhook
 * already handled is a no-op here, and one it missed gets handled exactly once. The admin's manual
 * "Sync from Shopify" button keeps its original data-only behavior (omitted/undefined), unchanged.
 */
export async function syncOrdersFromShopify(recoverySource?: RecoverySource): Promise<SyncOrdersResult> {
  // Every store that holds orders (lib/shopify/stores.ts: just legacy until the switch; after it,
  // the new store plus legacy for orders placed before the switch).
  const orders: { o: ShopifyOrderNode; store: (ReturnType<typeof orderStores>)[number] }[] = [];
  const errors: string[] = [];
  for (const store of orderStores()) {
    try {
      await paginateAll(QUERY, (d: any) => d.orders, async (nodes) => void orders.push(...(nodes as ShopifyOrderNode[]).map((o) => ({ o, store }))), 50, store);
    } catch (err) {
      // Only reachable with two stores: one store's outage must not stop the other's sync. With a
      // single store this rethrows, exactly as before.
      if (orderStores().length === 1) throw err;
      errors.push(`${store} store: ${(err as Error).message}`);
    }
  }

  // The 5-minute sweeps (pg_cron, GitHub Actions) only redo orders that changed in Shopify since
  // they were last saved -- re-saving all ~60 days of orders every 5 minutes was ~18,000 order
  // upserts a day (many database requests each) for nothing. The daily Vercel cron and the admin's
  // "Sync from Shopify" button still redo every order, as a full safety net.
  const skipUnchanged = recoverySource === "pg_cron" || recoverySource === "github_actions";
  const savedUpdatedAt = new Map<string, number>();
  if (skipUnchanged && orders.length) {
    const sids = orders.map(({ o }) => o.id.split("/").pop()!);
    for (let i = 0; i < sids.length; i += 200) {
      const { data, error } = await supabaseService
        .from("orders")
        .select("shopify_id, shopify_updated_at")
        .in("shopify_id", sids.slice(i, i + 200));
      if (error) break; // can't tell what changed: fall back to redoing every order
      for (const r of data ?? []) if (r.shopify_updated_at) savedUpdatedAt.set(r.shopify_id, new Date(r.shopify_updated_at).getTime());
    }
  }

  // Orders the 5-minute sweeps skip as unchanged still get their store recorded (once), so
  // storeForNode never has to ask the other stores about them.
  const idsByStore = new Map<string, string[]>();
  for (const { o, store } of orders) idsByStore.set(store, [...(idsByStore.get(store) ?? []), o.id.split("/").pop()!]);
  for (const [store, ids] of idsByStore) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await supabaseService.from("orders").update({ shopify_store: store }).in("shopify_id", ids.slice(i, i + 200)).is("shopify_store", null);
      if (error) errors.push(`${store} store: could not record order store: ${error.message}`);
    }
  }

  let importedCount = 0;

  for (const { o, store } of orders) {
    const saved = savedUpdatedAt.get(o.id.split("/").pop()!);
    if (saved !== undefined && o.updatedAt && new Date(o.updatedAt).getTime() <= saved) continue;
    try {
      const result = await upsertShopifyOrder(o, store);
      importedCount += 1;

      if (recoverySource) {
        const referenceDate = o.processedAt ?? o.createdAt;
        const isRecent = referenceDate && Date.now() - new Date(referenceDate).getTime() < RECOVERY_WINDOW_MS;
        if (isRecent) {
          if (result.isNewlyPaid) await reportNewlyPaidPurchase(result.orderId, recoverySource);
          if (result.isNewlyCancelled) await maybeSendCancellationEmail(result.orderId);
        }
      }
    } catch (err) {
      errors.push(`${o.name}: ${(err as Error).message}`);
    }
  }

  return { pulledCount: orders.length, importedCount, errors };
}
