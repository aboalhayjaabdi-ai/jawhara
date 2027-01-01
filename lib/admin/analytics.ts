import { applyToFulfillFilter } from "./orders-filters";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { addDays, stockholmDate, stockholmDayStart } from "@/lib/stockholm-time";

export type DashboardRange = "today" | "yesterday" | "7d" | "30d" | "month" | "lastmonth" | "all" | "custom";

export type DashboardMetrics = {
  range: { start: string; end: string };
  grossSales: number;
  discounts: number;
  returns: number;
  netSales: number;
  shipping: number;
  tax: number;
  totalSales: number;
  ordersCount: number;
  aov: number;
  productsSold: number;
  returningCustomers: number;
  newCustomers: number;
  previous: {
    totalSales: number;
    ordersCount: number;
  };
  trend: { date: string; total: number }[];
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Resolves a DashboardRange (+ optional custom from/to) into [start, end) boundaries of
 * Stockholm calendar days, so "Idag"/"Igår" match the Swedish day (not UTC midnight). */
export function resolveRange(range: DashboardRange, from?: string, to?: string): { start: Date; end: Date } {
  const today = stockholmDate();
  const tomorrowStart = stockholmDayStart(addDays(today, 1));

  switch (range) {
    case "today":
      return { start: stockholmDayStart(today), end: tomorrowStart };
    case "yesterday":
      return { start: stockholmDayStart(addDays(today, -1)), end: stockholmDayStart(today) };
    case "7d":
      return { start: stockholmDayStart(addDays(today, -6)), end: tomorrowStart };
    case "30d":
      return { start: stockholmDayStart(addDays(today, -29)), end: tomorrowStart };
    case "month":
      return { start: stockholmDayStart(`${today.slice(0, 8)}01`), end: tomorrowStart };
    case "lastmonth": {
      const firstOfMonth = `${today.slice(0, 8)}01`;
      const lastMonthDay = addDays(firstOfMonth, -1);
      return { start: stockholmDayStart(`${lastMonthDay.slice(0, 8)}01`), end: stockholmDayStart(firstOfMonth) };
    }
    case "all":
      // "Totalt": everything since before the store opened.
      return { start: stockholmDayStart("2020-01-01"), end: tomorrowStart };
    case "custom": {
      const fromDate = from && DATE_RE.test(from) ? from : addDays(today, -29);
      const toDate = to && DATE_RE.test(to) ? to : today;
      const [lo, hi] = fromDate <= toDate ? [fromDate, toDate] : [toDate, fromDate];
      return { start: stockholmDayStart(lo), end: stockholmDayStart(addDays(hi, 1)) };
    }
  }
}

/**
 * Real-data-only dashboard metrics, following Shopify's own documented formula:
 * Net sales = Gross sales − Discounts − Returns; Total sales = Net sales + Shipping + Taxes.
 * Cancelled orders are excluded throughout. Returns are attributed to the refund's own
 * created_at (a reasonable simplification, not the order's date) -- flagged here, not hidden.
 * Sessions/conversion rate are deliberately absent: no tracking exists yet to compute them from.
 */
export async function getDashboardMetrics(range: DashboardRange, from?: string, to?: string): Promise<DashboardMetrics> {
  const supabase = await createAuthServerClient();
  const { start, end } = resolveRange(range, from, to);
  const periodMs = end.getTime() - start.getTime();
  const prevStart = new Date(start.getTime() - periodMs);
  const prevEnd = start;

  const [{ data: orders }, { data: prevOrders }, { data: priorCustomers }] = await Promise.all([
    supabase
      .from("orders")
      .select("id, customer_id, total_price, total_discounts, total_shipping, total_tax, created_at, cancelled_at")
      .is("hidden_at", null)
      .not("is_test_order", "is", true)
      .gte("created_at", start.toISOString())
      .lt("created_at", end.toISOString()),
    supabase
      .from("orders")
      .select("total_price, cancelled_at")
      .is("hidden_at", null)
      .not("is_test_order", "is", true)
      .gte("created_at", prevStart.toISOString())
      .lt("created_at", prevEnd.toISOString()),
    supabase.from("orders").select("customer_id").is("hidden_at", null).lt("created_at", start.toISOString()).not("customer_id", "is", null),
  ]);

  const activeOrders = (orders ?? []).filter((o) => !o.cancelled_at);
  const orderIds = activeOrders.map((o) => o.id);

  const [{ data: items }, { data: refunds }] = await Promise.all([
    orderIds.length
      ? supabase.from("order_items").select("order_id, quantity, unit_price, discounted_unit_price").in("order_id", orderIds)
      : Promise.resolve({ data: [] as any[] }),
    supabase.from("refunds").select("amount, created_at").gte("created_at", start.toISOString()).lt("created_at", end.toISOString()),
  ]);

  const grossSales = (items ?? []).reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
  const discounts = activeOrders.reduce((sum, o) => sum + (o.total_discounts ?? 0), 0);
  const returns = (refunds ?? []).reduce((sum, r) => sum + r.amount, 0);
  const netSales = grossSales - discounts - returns;
  const shipping = activeOrders.reduce((sum, o) => sum + (o.total_shipping ?? 0), 0);
  const tax = activeOrders.reduce((sum, o) => sum + (o.total_tax ?? 0), 0);
  const totalSales = netSales + shipping + tax;
  const ordersCount = activeOrders.length;
  const aov = ordersCount > 0 ? totalSales / ordersCount : 0;
  const productsSold = (items ?? []).reduce((sum, i) => sum + i.quantity, 0);

  const priorCustomerIds = new Set((priorCustomers ?? []).map((c) => c.customer_id));
  const periodCustomerIds = new Set(activeOrders.map((o) => o.customer_id).filter(Boolean));
  let returningCustomers = 0;
  let newCustomers = 0;
  for (const id of periodCustomerIds) {
    if (priorCustomerIds.has(id)) returningCustomers++;
    else newCustomers++;
  }

  const prevActiveOrders = (prevOrders ?? []).filter((o) => !o.cancelled_at);
  const prevTotalSales = prevActiveOrders.reduce((sum, o) => sum + (o.total_price ?? 0), 0);

  // Daily buckets (weekly if the range spans more than ~45 days, so the chart stays readable).
  const spanDays = periodMs / 86400_000;
  const bucketDays = spanDays > 45 ? 7 : 1;
  const buckets = new Map<string, number>();
  for (const o of activeOrders) {
    // Stockholm calendar day of the order (weeks start on Sunday, as before).
    let key = stockholmDate(new Date(o.created_at));
    if (bucketDays === 7) key = addDays(key, -new Date(`${key}T12:00:00Z`).getUTCDay());
    buckets.set(key, (buckets.get(key) ?? 0) + (o.total_price ?? 0));
  }
  const trend = Array.from(buckets.entries())
    .map(([date, total]) => ({ date, total }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    range: { start: start.toISOString(), end: end.toISOString() },
    grossSales,
    discounts,
    returns,
    netSales,
    shipping,
    tax,
    totalSales,
    ordersCount,
    aov,
    productsSold,
    returningCustomers,
    newCustomers,
    previous: { totalSales: prevTotalSales, ordersCount: prevActiveOrders.length },
    trend,
  };
}

export type DashboardTasks = {
  unfulfilledCount: number;
  lowStock: LowStockVariant[];
  lowStockCount: number;
};

export type LowStockVariant = {
  variantId: string;
  productId: string;
  productHandle: string;
  title: string;
  option: string | null;
  quantity: number;
};

/**
 * Tracked, active-product variants at or below `threshold`, lowest first. Extracted out of
 * getDashboardTasks (which calls this with the dashboard's fixed threshold/limit) so the
 * dashboard widget and the full paginated products/inventory page can never silently disagree on
 * what counts as "low stock" -- one query, two callers.
 */
export async function getLowStockVariants(threshold: number, limit: number, offset = 0): Promise<{ rows: LowStockVariant[]; count: number }> {
  const supabase = await createAuthServerClient();
  const { data, count } = await supabase
    .from("product_variants")
    .select("id, product_id, title, option1, option2, option3, inventory_quantity, products!inner(handle, title, status)", { count: "exact" })
    .eq("inventory_tracked", true)
    .eq("products.status", "active")
    .lte("inventory_quantity", threshold)
    .order("inventory_quantity", { ascending: true })
    .order("id", { ascending: true }) // stable paging among equal quantities
    .range(offset, offset + limit - 1);

  const rows = ((data ?? []) as any[]).map((v) => ({
    variantId: v.id,
    productId: v.product_id,
    productHandle: v.products.handle,
    title: v.products.title,
    // Shopify's placeholder option for single-variant products carries no information.
    option: [v.option1, v.option2, v.option3].filter((o) => o && o !== "Default Title").join(" / ") || null,
    quantity: v.inventory_quantity,
  }));

  return { rows, count: count ?? 0 };
}

/**
 * Real, computable "things to do today" -- deliberately excludes refund requests, pending
 * reviews, and store notifications, since none of those have a real pending/queued concept in
 * the schema today (refunds only records completed refunds; reviews has no moderation column).
 */
export async function getDashboardTasks(): Promise<DashboardTasks> {
  const supabase = await createAuthServerClient();
  const LOW_STOCK_THRESHOLD = 5;

  const [{ count: unfulfilledCount }, { rows: lowStock, count: lowStockCount }] = await Promise.all([
    // Previously matched lowercase "unfulfilled"/"partial", values the data never holds (it is
    // stored uppercase), so the tile only ever counted Stripe orders with a null status.
    applyToFulfillFilter(supabase.from("orders").select("id", { count: "exact", head: true })),
    getLowStockVariants(LOW_STOCK_THRESHOLD, 6, 0),
  ]);

  return { unfulfilledCount: unfulfilledCount ?? 0, lowStock, lowStockCount };
}
