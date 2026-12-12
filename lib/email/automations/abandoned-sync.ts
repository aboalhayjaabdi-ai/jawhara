import crypto from "crypto";
import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";
import { orderStores, type StoreKey } from "@/lib/shopify/stores";
import { enqueueEmail } from "@/lib/email/system/outbox";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { getEmailSettings } from "@/lib/email/system/settings";
import { notify } from "@/lib/email/system/notifications";
import { normalizeEmail } from "@/lib/email/system/format";
import type { CartLine } from "./cart";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/abandoned-sync.ts must never be imported into client code");
}

// Shopify Admin API: the store's abandoned checkouts. The cart itself lives in Shopify (Storefront
// cart + checkout); abandonedCheckoutUrl restores exactly that cart, so it is the recovery link.
const QUERY = `query($after: String) {
  abandonedCheckouts(first: 50, reverse: true, sortKey: CREATED_AT, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id createdAt updatedAt completedAt abandonedCheckoutUrl
      customer { id firstName lastName defaultEmailAddress { emailAddress marketingState } }
      totalPriceSet { shopMoney { amount currencyCode } }
      lineItems(first: 20) { nodes { title variantTitle quantity originalUnitPriceSet { shopMoney { amount } } variant { id } image { url } } }
    }
  }
}`;

type Node = {
  id: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  abandonedCheckoutUrl: string | null;
  customer: { id: string; firstName: string | null; lastName: string | null; defaultEmailAddress: { emailAddress: string | null; marketingState: string | null } | null } | null;
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } } | null;
  lineItems: { nodes: Array<{ title: string; variantTitle: string | null; quantity: number; originalUnitPriceSet: { shopMoney: { amount: string } } | null; variant: { id: string } | null; image: { url: string } | null }> };
};

const numericId = (gid: string | null | undefined) => (gid ? gid.split("/").pop() ?? null : null);

export type CartSyncRun = { stores: number; seen: number; inserted: number; scheduled: number; recovered: number; errors: string[] };

/**
 * Pulls recent abandoned checkouts from every order store and schedules the first reminder.
 * Also detects completed checkouts and purchases made since, attributing recovered revenue to a
 * reminder only when the customer clicked that reminder's link (no double counting).
 */
export async function syncAbandonedCheckouts(opts: { lookbackHours?: number } = {}): Promise<CartSyncRun> {
  const run: CartSyncRun = { stores: 0, seen: 0, inserted: 0, scheduled: 0, recovered: 0, errors: [] };
  const settings = await getEmailSettings();
  const first = await getAutomationState("abandoned_cart_1");
  const since = Date.now() - (opts.lookbackHours ?? 72) * 3_600_000;

  for (const store of orderStores()) {
    run.stores += 1;
    let after: string | null = null;
    try {
      for (let page = 0; page < 4; page++) {
        const data: { abandonedCheckouts: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } } = await shopifyGraphQL(QUERY, { after }, store as StoreKey);
        const nodes = data.abandonedCheckouts.nodes;
        let reachedOld = false;
        for (const n of nodes) {
          if (new Date(n.createdAt).getTime() < since) {
            reachedOld = true;
            continue;
          }
          run.seen += 1;
          await upsertCheckout(store, n, first?.enabled ? first.delayMinutes ?? settings.abandonedCart.firstDelayMinutes : null, run);
        }
        if (reachedOld || !data.abandonedCheckouts.pageInfo.hasNextPage) break;
        after = data.abandonedCheckouts.pageInfo.endCursor;
      }
    } catch (err) {
      run.errors.push(`${store}: ${(err as Error).message}`);
    }
  }
  await markRecovered(run, settings.abandonedCart.attributionDays);
  return run;
}

async function upsertCheckout(store: string, n: Node, firstDelay: number | null, run: CartSyncRun) {
  const checkoutId = numericId(n.id)!;
  const email = n.customer?.defaultEmailAddress?.emailAddress ? normalizeEmail(n.customer.defaultEmailAddress.emailAddress) : null;
  const lines: CartLine[] = n.lineItems.nodes.map((l) => ({
    title: l.title,
    variantTitle: l.variantTitle && l.variantTitle !== "Default Title" ? l.variantTitle : null,
    quantity: l.quantity,
    price: Number(l.originalUnitPriceSet?.shopMoney.amount ?? 0),
    imageUrl: l.image?.url ?? null,
    shopifyVariantId: numericId(l.variant?.id),
  }));
  const { data: existing } = await supabaseService.from("abandoned_checkouts").select("id, status").eq("shopify_checkout_id", checkoutId).maybeSingle();
  const name = [n.customer?.firstName, n.customer?.lastName].filter(Boolean).join(" ") || null;
  let customerId: string | null = null;
  if (email) {
    const { data: c } = await supabaseService.from("customers").select("id").ilike("email", email).limit(1);
    customerId = (c ?? [])[0]?.id ?? null;
  }
  const base = {
    shopify_store: store,
    email,
    customer_name: name,
    customer_id: customerId,
    marketing_state: n.customer?.defaultEmailAddress?.marketingState ?? null,
    recovery_url: n.abandonedCheckoutUrl,
    line_items: lines,
    total: Number(n.totalPriceSet?.shopMoney.amount ?? 0),
    currency: n.totalPriceSet?.shopMoney.currencyCode ?? "SEK",
    abandoned_at: n.createdAt,
    shopify_completed_at: n.completedAt,
    updated_at: new Date().toISOString(),
  };
  if (existing) {
    await supabaseService.from("abandoned_checkouts").update(base).eq("id", existing.id);
    if (n.completedAt && ["tracking", "scheduled", "reminded_1", "reminded_2"].includes(existing.status)) {
      await stopFlow(existing.id, "Köpet slutfördes");
    }
    return;
  }
  const status = n.completedAt ? "recovered" : !email ? "ineligible" : "tracking";
  const { data: inserted } = await supabaseService
    .from("abandoned_checkouts")
    .insert({ ...base, shopify_checkout_id: checkoutId, recovery_token: crypto.randomBytes(16).toString("hex"), status, stop_reason: !email ? "Ingen e-postadress" : null })
    .select("id")
    .single();
  run.inserted += 1;
  if (!inserted || status !== "tracking" || firstDelay === null || !email || lines.length === 0) return;
  // One cart flow per customer at a time: a newer cart replaces an older one still in progress.
  const { data: others } = await supabaseService
    .from("abandoned_checkouts")
    .select("id")
    .ilike("email", email)
    .neq("id", inserted.id)
    .in("status", ["tracking", "scheduled", "reminded_1"]);
  for (const o of others ?? []) await stopFlow(o.id, "Ersatt av en nyare varukorg");

  const due = new Date(new Date(n.createdAt).getTime() + firstDelay * 60_000);
  const res = await enqueueEmail({ automationKey: "abandoned_cart_1", idempotencyKey: `abandoned_cart_1:${inserted.id}`, to: email, payload: { checkoutId: inserted.id }, sendAfter: due });
  if (res.created) {
    run.scheduled += 1;
    await supabaseService.from("abandoned_checkouts").update({ status: "scheduled" }).eq("id", inserted.id);
  }
}

export async function stopFlow(checkoutId: string, reason: string, status: "stopped" | "recovered" = "stopped") {
  await supabaseService.from("abandoned_checkouts").update({ status, stop_reason: reason, updated_at: new Date().toISOString() }).eq("id", checkoutId);
  await supabaseService
    .from("email_jobs")
    .update({ status: "cancelled", skip_reason: reason, updated_at: new Date().toISOString() })
    .eq("status", "pending")
    .in("idempotency_key", [`abandoned_cart_1:${checkoutId}`, `abandoned_cart_2:${checkoutId}`]);
}

/**
 * Carts in a reminder flow whose customer has since placed an order. Revenue is attributed to a
 * reminder only if its link was clicked before the purchase and within the attribution window;
 * otherwise the cart is marked recovered without attributed revenue.
 */
async function markRecovered(run: CartSyncRun, attributionDays: number) {
  const { data: open } = await supabaseService
    .from("abandoned_checkouts")
    .select("id, email, abandoned_at, last_clicked_at, reminder1_sent_at, reminder2_sent_at, status, shopify_completed_at")
    .in("status", ["tracking", "scheduled", "reminded_1", "reminded_2"])
    .not("email", "is", null)
    .gte("abandoned_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .limit(500);
  for (const c of (open ?? []) as any[]) {
    const { data: orders } = await supabaseService
      .from("orders")
      .select("id, total_price, created_at")
      .ilike("email", c.email)
      .gte("created_at", c.abandoned_at)
      .is("cancelled_at", null)
      .order("created_at")
      .limit(1);
    const order = (orders ?? [])[0] as any;
    if (!order && !c.shopify_completed_at) continue;
    const clicked = c.last_clicked_at && order && new Date(c.last_clicked_at) <= new Date(order.created_at) && new Date(order.created_at).getTime() - new Date(c.last_clicked_at).getTime() <= attributionDays * 86_400_000;
    const attributed = clicked ? (c.reminder2_sent_at && new Date(c.reminder2_sent_at) <= new Date(c.last_clicked_at) ? 2 : 1) : null;
    await supabaseService
      .from("abandoned_checkouts")
      .update({
        status: "recovered",
        stop_reason: "Kunden handlade",
        recovered_order_id: order?.id ?? null,
        recovered_revenue: attributed ? Number(order.total_price ?? 0) : null,
        recovered_at: order?.created_at ?? new Date().toISOString(),
        attributed_reminder: attributed,
        updated_at: new Date().toISOString(),
      })
      .eq("id", c.id);
    await supabaseService
      .from("email_jobs")
      .update({ status: "cancelled", skip_reason: "Kunden har handlat", updated_at: new Date().toISOString() })
      .eq("status", "pending")
      .in("idempotency_key", [`abandoned_cart_1:${c.id}`, `abandoned_cart_2:${c.id}`]);
    run.recovered += 1;
    if (attributed) await notify({ kind: "cart_recovered", title: "Övergiven varukorg återvunnen", body: `Köp efter påminnelse ${attributed}.`, link: "/admin/email/varukorgar", dedupeKey: `cart_recovered:${c.id}` });
  }
}
