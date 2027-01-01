import { NextRequest, NextResponse } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { syncOrdersFromShopify } from "@/lib/shopify/sync-orders";
import { logIntegrationError } from "@/lib/monitoring/log-integration-error";
import { recoverShipmentIntents } from "@/lib/fulfillment/shipment-intents";
import { syncDiscountStatuses } from "@/lib/admin/discount-scheduler";
import { syncDiscountToShopify } from "@/lib/shopify/discount-sync";
import { pruneCheckoutAttribution } from "@/lib/marketing/checkout-attribution";
import { syncPricesToStore3 } from "@/lib/shopify/store3-price-sync";
import { syncBagDeliveryProfile } from "@/lib/shopify/store3-bag-profile";

/**
 * Reconciliation safety net, hit by three independent schedulers:
 *  - Vercel Cron, once daily (see vercel.json) -- the final backstop, authenticated with
 *    CRON_SECRET (Vercel attaches this automatically to its own cron requests).
 *  - A GitHub Actions workflow, nominally every 5 minutes (.github/workflows/sync-orders-recovery.yml)
 *    -- in practice GitHub's free-tier scheduler frequently skips sub-hourly ticks under load, so
 *    this runs far less often than configured. Kept as a secondary, free safety net. Authenticated
 *    with EXTERNAL_CRON_SECRET.
 *  - A Supabase pg_cron job, running every 5 minutes INSIDE the project's own Postgres instance via
 *    pg_net (see the one-off setup script) -- not subject to any external CI platform's scheduling
 *    throttling, so this is the reliable 5-minute path. Authenticated with SUPABASE_CRON_SECRET.
 * All three are independently rotatable/disposable.
 *
 * Shopify's own webhook delivery is explicitly "not always guaranteed" (their own docs' wording)
 * -- whichever of these re-pulls recent orders first, a missed webhook is caught quickly rather
 * than up to a day. Independent of the admin's manual "Sync from Shopify" button
 * (app/api/admin/orders/sync/route.ts, same underlying function with recoverySource omitted).
 * Passing a source here also recovers a genuinely missed Meta Purchase report or cancellation
 * email, tagged so purchase_tracking_log shows which path actually caught it -- see
 * syncOrdersFromShopify's own comment for why this can never duplicate one the webhook already
 * sent.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  // An unset secret must never match: `Bearer ${undefined}` is the literal "Bearer undefined".
  const matches = (secret: string | undefined) => !!secret && authHeader === `Bearer ${secret}`;
  const source = matches(process.env.CRON_SECRET)
    ? "cron_sync"
    : matches(process.env.EXTERNAL_CRON_SECRET)
      ? "github_actions"
      : matches(process.env.SUPABASE_CRON_SECRET)
        ? "pg_cron"
        : null;
  if (!source) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await syncOrdersFromShopify(source);

  await supabaseService.from("cron_sync_runs").insert({
    source,
    pulled_count: result.pulledCount,
    imported_count: result.importedCount,
    error_count: result.errors.length,
  });
  if (result.errors.length) {
    // A store that stays down fails every five minutes: log the same error once per six hours
    // (cron_sync_runs.error_count still shows every failed run).
    const message = result.errors.join("; ");
    const { count } = await supabaseService
      .from("integration_errors")
      .select("id", { count: "exact", head: true })
      .eq("source", "cron_sync")
      .eq("message", message)
      .gte("created_at", new Date(Date.now() - 6 * 3_600_000).toISOString());
    if (!count) await logIntegrationError("cron_sync", message, { source, pulledCount: result.pulledCount });
  }

  // Shipments that Shopify accepted but whose remaining steps (Supabase rows, 17TRACK, shipping
  // email) did not finish -- finished here, right after Shopify's shipments were brought in.
  // Never throws, never repeats a step that is already done.
  const shipments = await recoverShipmentIntents();

  // Discount scheduling: flips scheduled -> active and active/scheduled -> expired by their dates
  // and pushes exactly those changes to Shopify -- the same sweep Admin -> Rabatter runs on page
  // load, here so it no longer depends on someone opening that page (an ended code kept showing as
  // active). Never fails the order sync.
  let discounts: { activated: number; expired: number } | { error: string };
  try {
    const { activated, expired, changedIds } = await syncDiscountStatuses();
    await Promise.all(changedIds.map((id) => syncDiscountToShopify(id)));
    discounts = { activated, expired };
  } catch (err) {
    discounts = { error: (err as Error).message };
    await logIntegrationError("cron_sync", `discount schedule: ${(err as Error).message}`, { source });
  }

  // Data minimisation: a checkout's Meta matching data (fbp/fbc/visitor id/user agent) is only
  // needed until its Purchase is reported; older rows are deleted.
  const attributionPruned = await pruneCheckoutAttribution();

  // Prices changed on the site (admin, scripts) that the checkout store does not have yet: only
  // price and compare-at price are sent (lib/shopify/store3-price-sync.ts). Never fails the sync.
  const prices = await syncPricesToStore3({ limit: 50 });
  if (prices.failed.length) await logIntegrationError("cron_sync", `store3 price sync: ${prices.failed[0].error}`, { failed: prices.failed.length, source });

  // Bags in store3 that weigh less than the longer delivery rate's 2 kg get 5 kg
  // (lib/shopify/store3-bag-profile.ts). Once an hour (the first run after the full hour),
  // not every five minutes: it reads every bag from Shopify. Never fails the sync.
  let bagProfile: { fixed: number; remaining: number; error?: string } | undefined;
  if (new Date().getUTCMinutes() < 5) {
    const r = await syncBagDeliveryProfile({ apply: true });
    bagProfile = { fixed: r.fixed, remaining: r.remaining, ...(r.error ? { error: r.error } : {}) };
    if (r.error) await logIntegrationError("cron_sync", `store3 bag weight: ${r.error}`, { source });
  }

  return NextResponse.json({ ...result, shipments, discounts, attributionPruned, prices: { pending: prices.pending, synced: prices.synced, failed: prices.failed.length }, bagProfile });
}
