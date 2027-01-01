/** Reads the real data for the profit calculation (lib/profit/calc.ts) from Supabase. */
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { stockholmDate } from "@/lib/stockholm-time";
import { buildCostIndex, buildReport, freightByOrder, orderProfit, type AdSchedule, type CostRow, type FeeRate, type OrderInput, type OrderProfit, type ProfitReport } from "./calc";

type Client = Awaited<ReturnType<typeof createAuthServerClient>>;

/** Paid orders: what the fraktberäkning and the revenue figures count. Fully refunded orders stay
 * in (their revenue becomes 0, their purchase and freight costs remain). */
export const PAID_STATUSES = ["PAID", "PARTIALLY_REFUNDED", "REFUNDED", "paid", "partially_refunded", "refunded"];

const ORDER_SELECT =
  "id, order_number, created_at, total_price, financial_status, cancelled_at, hidden_at, is_test_order, " +
  "order_items(id, title, quantity, product_id, variant_id), refunds(amount), fulfillments(tracking_number), " +
  "order_cost_overrides(purchase_cost_sek, freight_cost_sek, note), payments(gateway, kind, status)";

const PAGE = 500;
const CHUNK = 150;

function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

/** The gateway of the order's successful sale (Shopify Payments or e.g. Stripe). */
function saleGateway(payments: any[] | null | undefined): string | null {
  const sale = (payments ?? []).find((p) => String(p.kind).toUpperCase() === "SALE" && ["SUCCESS", "SUCCEEDED"].includes(String(p.status).toUpperCase()));
  return sale?.gateway ?? null;
}

function toInput(o: any): OrderInput {
  const ov = one<any>(o.order_cost_overrides);
  return {
    id: o.id,
    orderNumber: o.order_number,
    day: stockholmDate(new Date(o.created_at)),
    totalPrice: Number(o.total_price ?? 0),
    refunded: ((o.refunds ?? []) as any[]).reduce((s, r) => s + Number(r.amount ?? 0), 0),
    items: ((o.order_items ?? []) as any[]).map((i) => ({
      id: i.id,
      title: i.title ?? "",
      quantity: Number(i.quantity ?? 0),
      productId: i.product_id,
      variantId: i.variant_id,
    })),
    trackingNumbers: ((o.fulfillments ?? []) as any[]).map((f) => f.tracking_number).filter(Boolean),
    gateway: saleGateway(o.payments),
    override: ov
      ? {
          purchaseCostSek: ov.purchase_cost_sek == null ? null : Number(ov.purchase_cost_sek),
          freightCostSek: ov.freight_cost_sek == null ? null : Number(ov.freight_cost_sek),
          note: ov.note ?? null,
        }
      : null,
  };
}

function paidOrders(supabase: Client) {
  return supabase.from("orders").select(ORDER_SELECT).in("financial_status", PAID_STATUSES).is("cancelled_at", null).is("hidden_at", null).not("is_test_order", "is", true);
}

export async function loadPaidOrders(supabase: Client, start: Date | null, end: Date): Promise<OrderInput[]> {
  const out: OrderInput[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = paidOrders(supabase).lt("created_at", end.toISOString());
    if (start) q = q.gte("created_at", start.toISOString());
    const { data, error } = await q
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Kunde inte läsa ordrar: ${error.message}`);
    out.push(...(data ?? []).map(toInput));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

/** Paid orders outside `orders` that share a package (tracking number) with one of them. */
export async function loadPackageContext(supabase: Client, orders: OrderInput[]): Promise<OrderInput[]> {
  const ids = new Set(orders.map((o) => o.id));
  const tracking = [...new Set(orders.flatMap((o) => o.trackingNumbers))];
  const otherIds = new Set<string>();
  for (let i = 0; i < tracking.length; i += CHUNK) {
    const { data } = await supabase
      .from("fulfillments")
      .select("order_id")
      .in("tracking_number", tracking.slice(i, i + CHUNK));
    for (const f of data ?? []) if (!ids.has(f.order_id)) otherIds.add(f.order_id);
  }
  const list = [...otherIds];
  const out: OrderInput[] = [];
  for (let i = 0; i < list.length; i += CHUNK) {
    const { data } = await paidOrders(supabase).in("id", list.slice(i, i + CHUNK));
    out.push(...(data ?? []).map(toInput));
  }
  return out;
}

/** Prices plus product names, ready for lookups (the same-model rule needs the names). */
export async function loadCostIndex(supabase: Client) {
  const [rows, titles] = await Promise.all([loadCostRows(supabase), loadProductTitles(supabase)]);
  return buildCostIndex(rows, titles);
}

export async function loadProductTitles(supabase: Client): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("products").select("id, title").order("id").range(from, from + 999);
    if (error) throw new Error(`Kunde inte läsa produkter: ${error.message}`);
    for (const p of data ?? []) out.set(p.id, p.title);
    if ((data ?? []).length < 1000) return out;
  }
}

export async function loadCostRows(supabase: Client): Promise<CostRow[]> {
  const out: CostRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("purchase_costs")
      .select("id, product_id, variant_id, unit_cost_sek, valid_from, status, source, created_at")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`Kunde inte läsa inköpspriser: ${error.message}`);
    out.push(
      ...(data ?? []).map((r: any) => ({
        id: r.id,
        productId: r.product_id,
        variantId: r.variant_id,
        unitCostSek: Number(r.unit_cost_sek),
        validFrom: r.valid_from,
        status: r.status,
        source: r.source,
        createdAt: r.created_at,
      })),
    );
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

export async function loadAdSchedule(supabase: Client): Promise<AdSchedule> {
  const [{ data: rates }, { data: days }] = await Promise.all([supabase.from("ad_spend_rates").select("valid_from, daily_sek"), supabase.from("ad_spend_days").select("day, amount_sek").limit(10000)]);
  return {
    rates: (rates ?? []).map((r: any) => ({ validFrom: r.valid_from, dailySek: Number(r.daily_sek) })),
    days: new Map((days ?? []).map((d: any) => [d.day, Number(d.amount_sek)])),
  };
}

export async function loadFeeRates(supabase: Client): Promise<FeeRate[]> {
  const { data, error } = await supabase.from("payment_fee_rates").select("valid_from, percent, fixed_sek, currency_percent");
  if (error) throw new Error(`Kunde inte läsa Shopify-avgifter: ${error.message}`);
  return (data ?? []).map((r: any) => ({ validFrom: r.valid_from, percent: Number(r.percent), fixedSek: Number(r.fixed_sek), currencyPercent: Number(r.currency_percent ?? 0) }));
}

export type ProfitRange = { start: Date | null; end: Date };

/** The report for [start, end) -- whole Stockholm days. start = null means "since the first order". */
export async function getProfitReport(range: ProfitRange): Promise<ProfitReport & { adsConfigured: boolean; feesConfigured: boolean }> {
  const supabase = await createAuthServerClient();
  const [orders, costIndex, ads, fees] = await Promise.all([loadPaidOrders(supabase, range.start, range.end), loadCostIndex(supabase), loadAdSchedule(supabase), loadFeeRates(supabase)]);
  const context = await loadPackageContext(supabase, orders);

  const today = stockholmDate();
  let endDay = stockholmDate(new Date(range.end.getTime() - 1));
  if (endDay > today) endDay = today; // never charge ad cost for days that have not happened
  let startDay = range.start ? stockholmDate(range.start) : (orders[0]?.day ?? today);
  if (!range.start) {
    const firstRate = ads.rates.map((r) => r.validFrom).sort()[0];
    if (firstRate && firstRate < startDay) startDay = firstRate;
  }
  if (startDay > endDay) startDay = endDay;

  const report = buildReport(orders, context, costIndex, ads, startDay, endDay, fees);
  return { ...report, adsConfigured: ads.rates.length > 0 || ads.days.size > 0, feesConfigured: fees.length > 0 };
}

export type OrderProfitResult = OrderProfit & {
  included: boolean; // a paid, active order -- counted on the dashboard
  overrideNote: string | null;
};

/** Profit for one order: revenue minus purchase and freight, as the dashboard computes them. Ad cost is left out on the order page. */
export async function getOrderProfit(orderId: string): Promise<OrderProfitResult | null> {
  const supabase = await createAuthServerClient();
  const { data } = await supabase.from("orders").select(ORDER_SELECT).eq("id", orderId).maybeSingle();
  if (!data) return null;
  const raw = data as any;
  const order = toInput(raw);
  const included = PAID_STATUSES.includes(raw.financial_status ?? "") && !raw.cancelled_at && !raw.hidden_at && raw.is_test_order !== true;

  const [costIndex, context, fees] = await Promise.all([loadCostIndex(supabase), loadPackageContext(supabase, [order]), loadFeeRates(supabase)]);

  const freight = freightByOrder([order], context).get(order.id) ?? 0;
  return { ...orderProfit(order, costIndex, freight, 0, fees), included, overrideNote: order.override?.note ?? null };
}
