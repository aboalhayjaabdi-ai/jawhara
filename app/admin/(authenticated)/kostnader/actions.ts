"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireFullAdmin, logAdminAction } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { daysBetween } from "@/lib/profit/calc";

export type CostActionResult = { ok: true } | { ok: false; error: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

function amount(v: unknown): number | null {
  const n =
    typeof v === "number"
      ? v
      : Number(
          String(v ?? "")
            .replace(/\s/g, "")
            .replace(",", "."),
        );
  return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}

async function guard() {
  const admin = await requireAdmin();
  const denied = requireFullAdmin(admin);
  return { admin, denied };
}

function done(paths: string[] = []): CostActionResult {
  revalidatePath("/admin");
  revalidatePath("/admin/kostnader");
  for (const p of paths) revalidatePath(p);
  return { ok: true };
}

/* ------------------------------------------------------------------ purchase prices */

/** A new price from a date. Older orders keep the price that applied before that date. */
export async function addPurchaseCost(input: { productId: string; variantId: string | null; unitCostSek: string | number; validFrom: string; note?: string }): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  const cost = amount(input.unitCostSek);
  if (!UUID_RE.test(input.productId)) return { ok: false, error: "Ogiltig produkt." };
  if (input.variantId && !UUID_RE.test(input.variantId)) return { ok: false, error: "Ogiltig variant." };
  if (cost === null) return { ok: false, error: "Ange ett inköpspris i kronor (0 eller mer)." };
  if (!DATE_RE.test(input.validFrom)) return { ok: false, error: "Ange ett giltigt datum." };

  const { error } = await supabaseService.from("purchase_costs").insert({
    product_id: input.productId,
    variant_id: input.variantId || null,
    unit_cost_sek: cost,
    valid_from: input.validFrom,
    status: "verified",
    source: "manual",
    note: input.note?.trim() || null,
    created_by: admin.adminId,
  });
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.purchase.add", "product", input.productId, { variantId: input.variantId, cost, validFrom: input.validFrom });
  return done();
}

/** The owner confirms the 1688-matched prices of a product: uncertain → verified. */
export async function confirmPurchaseCosts(productId: string): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  if (!UUID_RE.test(productId)) return { ok: false, error: "Ogiltig produkt." };
  const { error } = await supabaseService.from("purchase_costs").update({ status: "verified" }).eq("product_id", productId).eq("status", "uncertain");
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.purchase.confirm", "product", productId);
  return done();
}

export async function deletePurchaseCost(id: string): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  if (!UUID_RE.test(id)) return { ok: false, error: "Ogiltig rad." };
  const { data, error } = await supabaseService.from("purchase_costs").delete().eq("id", id).select("product_id, unit_cost_sek, valid_from").maybeSingle();
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.purchase.delete", "product", data?.product_id, { id, cost: data?.unit_cost_sek, validFrom: data?.valid_from });
  return done();
}

/* ------------------------------------------------------------------ ad costs */

/** The daily ad cost from a date (until the next rate). Days before it keep their own cost. */
export async function setAdRate(input: { dailySek: string | number; validFrom: string }): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  const daily = amount(input.dailySek);
  if (daily === null) return { ok: false, error: "Ange en daglig kostnad i kronor (0 eller mer)." };
  if (!DATE_RE.test(input.validFrom)) return { ok: false, error: "Ange ett giltigt datum." };
  const { error } = await supabaseService.from("ad_spend_rates").upsert({ valid_from: input.validFrom, daily_sek: daily, created_by: admin.adminId }, { onConflict: "valid_from" });
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.ads.rate", undefined, undefined, { daily, validFrom: input.validFrom });
  return done();
}

export async function deleteAdRate(id: string): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  if (!UUID_RE.test(id)) return { ok: false, error: "Ogiltig rad." };
  const { error } = await supabaseService.from("ad_spend_rates").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.ads.rate.delete", undefined, undefined, { id });
  return done();
}

/** A fixed ad cost for each day from–to (0 = ads were off). `amountSek` null removes the
 * fixed cost, so the days follow the daily rate again. */
export async function setAdDays(input: { from: string; to: string; amountSek: string | number | null }): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  if (!DATE_RE.test(input.from) || !DATE_RE.test(input.to)) return { ok: false, error: "Ange giltiga datum." };
  const [lo, hi] = input.from <= input.to ? [input.from, input.to] : [input.to, input.from];
  const days = daysBetween(lo, hi);
  if (days.length > 731) return { ok: false, error: "Välj högst två år åt gången." };

  if (input.amountSek === null) {
    const { error } = await supabaseService.from("ad_spend_days").delete().gte("day", lo).lte("day", hi);
    if (error) return { ok: false, error: error.message };
    await logAdminAction(admin.adminId, "costs.ads.days.clear", undefined, undefined, { from: lo, to: hi });
    return done();
  }

  const value = amount(input.amountSek);
  if (value === null) return { ok: false, error: "Ange en kostnad i kronor (0 eller mer)." };
  const now = new Date().toISOString();
  const { error } = await supabaseService.from("ad_spend_days").upsert(
    days.map((day) => ({ day, amount_sek: value, updated_at: now, updated_by: admin.adminId })),
    { onConflict: "day" },
  );
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.ads.days", undefined, undefined, { from: lo, to: hi, amount: value });
  return done();
}

/* ------------------------------------------------------------------ Shopify fees */

/** Shopify's fee from a date: percent of each Shopify Payments order + a fixed amount per order. */
export async function setFeeRate(input: { percent: string | number; fixedSek: string | number; currencyPercent?: string | number; validFrom: string }): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  const percent = amount(input.percent);
  const fixed = amount(input.fixedSek === "" ? 0 : input.fixedSek);
  if (percent === null || percent >= 100) return { ok: false, error: "Ange avgiften i procent (t.ex. 2,1)." };
  if (fixed === null) return { ok: false, error: "Ange det fasta beloppet i kronor (0 eller mer)." };
  const currency = amount(input.currencyPercent === undefined || input.currencyPercent === "" ? 0 : input.currencyPercent);
  if (currency === null || currency >= 100) return { ok: false, error: "Ange valutaavgiften i procent (t.ex. 2)." };
  if (!DATE_RE.test(input.validFrom)) return { ok: false, error: "Ange ett giltigt datum." };
  const { error } = await supabaseService
    .from("payment_fee_rates")
    .upsert({ valid_from: input.validFrom, percent, fixed_sek: fixed, currency_percent: currency, created_by: admin.adminId }, { onConflict: "valid_from" });
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.fees.rate", undefined, undefined, { percent, fixed, currency, validFrom: input.validFrom });
  return done();
}

export async function deleteFeeRate(id: string): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  if (!UUID_RE.test(id)) return { ok: false, error: "Ogiltig rad." };
  const { error } = await supabaseService.from("payment_fee_rates").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  await logAdminAction(admin.adminId, "costs.fees.rate.delete", undefined, undefined, { id });
  return done();
}

/* ------------------------------------------------------------------ one order */

/** Manual purchase and/or freight cost for one order. Empty = use the automatic calculation. */
export async function saveOrderCostOverride(input: { orderId: string; purchaseCostSek: string | null; freightCostSek: string | null; note?: string }): Promise<CostActionResult> {
  const { admin, denied } = await guard();
  if (denied) return denied;
  if (!UUID_RE.test(input.orderId)) return { ok: false, error: "Ogiltig order." };
  const parse = (v: string | null) => (v == null || v.trim() === "" ? null : amount(v));
  const purchase = parse(input.purchaseCostSek);
  const freight = parse(input.freightCostSek);
  if (input.purchaseCostSek?.trim() && purchase === null) return { ok: false, error: "Ogiltig inköpskostnad." };
  if (input.freightCostSek?.trim() && freight === null) return { ok: false, error: "Ogiltig fraktkostnad." };

  if (purchase === null && freight === null) {
    const { error } = await supabaseService.from("order_cost_overrides").delete().eq("order_id", input.orderId);
    if (error) return { ok: false, error: error.message };
  } else {
    const { error } = await supabaseService.from("order_cost_overrides").upsert(
      {
        order_id: input.orderId,
        purchase_cost_sek: purchase,
        freight_cost_sek: freight,
        note: input.note?.trim() || null,
        updated_at: new Date().toISOString(),
        updated_by: admin.adminId,
      },
      { onConflict: "order_id" },
    );
    if (error) return { ok: false, error: error.message };
  }
  await logAdminAction(admin.adminId, "costs.order.override", "order", input.orderId, { purchase, freight });
  return done([`/admin/orders/${input.orderId}`]);
}
