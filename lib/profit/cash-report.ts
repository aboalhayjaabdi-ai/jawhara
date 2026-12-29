/** Reads what the Vinstuttag page (lib/profit/cash.ts) needs from Supabase. Server only. */
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { requireAdmin } from "@/lib/admin/auth";
import { addDays, stockholmDate, stockholmDayStart } from "@/lib/stockholm-time";
import { buildCostIndex, freightByOrder, orderProfit } from "./calc";
import { loadCostRows, loadFeeRates, loadPackageContext, loadPaidOrders, loadProductTitles } from "./report";
import { cashPlan, DEFAULT_SETTINGS, type CashOrder, type CashPlan, type CashSettings } from "./cash";
import { isRestrictedRole } from "@/lib/admin/permissions";

if (typeof window !== "undefined") {
  throw new Error("lib/profit/cash-report.ts must never be imported into client code");
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const CASH_SETTING_KEYS = ["balance", "purchased_through", "freight_paid_through", "buffer_sek", "payout_business_days", "invoice_days_after_shipping"] as const;

function dateOrNull(v: unknown): string | null {
  return typeof v === "string" && DATE_RE.test(v) ? v : null;
}

function numberOr(v: unknown, fallback: number): number {
  const n = Number(v);
  return v != null && Number.isFinite(n) ? n : fallback;
}

/** cash_plan_settings has no RLS policy (migration 0097): only the service role reads it, so
 * every caller must have checked for a full admin first. */
async function loadCashSettings(): Promise<CashSettings> {
  const { data, error } = await supabaseService.from("cash_plan_settings").select("key, value").in("key", [...CASH_SETTING_KEYS]);
  if (error) throw new Error(`Kunde inte läsa inställningarna för vinstuttag: ${error.message}`);
  const byKey = new Map((data ?? []).map((r: any) => [r.key, r.value]));
  const balance = byKey.get("balance") as { sek?: unknown; date?: unknown } | undefined;
  return {
    balanceSek: balance && balance.sek != null && Number.isFinite(Number(balance.sek)) ? Number(balance.sek) : null,
    balanceDate: dateOrNull(balance?.date),
    purchasedThrough: dateOrNull(byKey.get("purchased_through")),
    freightPaidThrough: dateOrNull(byKey.get("freight_paid_through")),
    bufferSek: numberOr(byKey.get("buffer_sek"), DEFAULT_SETTINGS.bufferSek),
    payoutBusinessDays: numberOr(byKey.get("payout_business_days"), DEFAULT_SETTINGS.payoutBusinessDays),
    invoiceDaysAfterShipping: numberOr(byKey.get("invoice_days_after_shipping"), DEFAULT_SETTINGS.invoiceDaysAfterShipping),
  };
}

export type CashReport = CashPlan & { settings: CashSettings; today: string; fallbackUnitSek: number; firstDay: string };

export async function getCashReport(): Promise<CashReport> {
  const admin = await requireAdmin();
  if (isRestrictedRole(admin.role)) throw new Error("Inte tillåtet för den här rollen.");
  const supabase = await createAuthServerClient();
  const today = stockholmDate();
  const settings = await loadCashSettings();

  // Far enough back for the unpaid freight, the unpurchased orders and the payouts still to come.
  const firstDay = [addDays(today, -30), ...[settings.freightPaidThrough, settings.purchasedThrough].filter((d): d is string => !!d).map((d) => addDays(d, 1))].sort()[0];

  const [orders, costRows, titles, fees] = await Promise.all([
    loadPaidOrders(supabase, stockholmDayStart(firstDay), stockholmDayStart(addDays(today, 1))),
    loadCostRows(supabase),
    loadProductTitles(supabase),
    loadFeeRates(supabase),
  ]);
  const index = buildCostIndex(costRows, titles);
  const context = await loadPackageContext(supabase, orders);
  const freight = freightByOrder(orders, context);

  // The day each order was first shipped (a shipment that is not cancelled), Stockholm time.
  const shippedOn = new Map<string, string>();
  const ids = orders.map((o) => o.id);
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase.from("fulfillments").select("order_id, status, shipped_at, created_at").in("order_id", ids.slice(i, i + 150));
    if (error) throw new Error(`Kunde inte läsa leveranser: ${error.message}`);
    for (const f of data ?? []) {
      if (String(f.status ?? "").toUpperCase() === "CANCELLED") continue;
      const day = stockholmDate(new Date(f.shipped_at ?? f.created_at));
      const cur = shippedOn.get(f.order_id);
      if (!cur || day < cur) shippedOn.set(f.order_id, day);
    }
  }

  const cashOrders: CashOrder[] = orders.map((o) => {
    const p = orderProfit(o, index, freight.get(o.id) ?? 0, 0, fees);
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      day: o.day,
      payout: p.revenue - p.fees - p.currencyFee,
      purchase: p.purchase,
      purchaseMissingUnits: p.purchaseMissingUnits,
      freight: p.freight,
      shippedOn: shippedOn.get(o.id) ?? null,
    };
  });

  const fallbackUnitSek = costRows.reduce((m, r) => Math.max(m, r.unitCostSek), 0);
  return { ...cashPlan(cashOrders, settings, today, fallbackUnitSek), settings, today, fallbackUnitSek, firstDay };
}
