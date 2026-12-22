/**
 * Profit = Revenue − Purchase costs − Freight − Ad costs. Pure functions (no database), so the
 * dashboard, the order page and the tests all use the very same rules. docs/vinstberakning.md
 * explains them in Swedish.
 */
import { addContents, contentsOf, packageSek, type PackageContents } from "./freight";

export type CostStatus = "verified" | "uncertain";

export type CostRow = {
  id: string;
  productId: string;
  variantId: string | null;
  unitCostSek: number;
  validFrom: string; // YYYY-MM-DD
  status: CostStatus;
  /** "1688" = a purchase (from docs/inkopsberakning.md), "manual" = entered in admin. */
  source: "1688" | "manual";
  createdAt: string;
};

export type OrderItemInput = {
  id: string;
  title: string;
  quantity: number;
  productId: string | null;
  variantId: string | null;
};

export type OrderInput = {
  id: string;
  orderNumber: string;
  day: string; // Stockholm calendar day of the order
  totalPrice: number;
  refunded: number;
  items: OrderItemInput[];
  trackingNumbers: string[];
  /** Payment gateway of the sale ("shopify_payments", "stripe"); null/undefined = Shopify Payments. */
  gateway?: string | null;
  override: { purchaseCostSek: number | null; freightCostSek: number | null; note: string | null } | null;
};

export type AdSchedule = {
  rates: { validFrom: string; dailySek: number }[]; // any order
  days: Map<string, number>;
};

/* ------------------------------------------------------------------ purchase prices */

/** What a product is for pricing: its name. Colours and sizes of one model are separate products
 * with the same name ("H armband"), and the owner's rule is that they cost the same. */
export function modelKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

export type CostIndex = {
  byProduct: Map<string, CostRow[]>;
  byModel: Map<string, CostRow[]>;
  modelOf: Map<string, string>; // productId -> modelKey
};

/** Oldest first. Same day: product-wide before variant-specific, older before newer entry, so the
 * most specific and most recent entry of a day wins. */
function sortRows(list: CostRow[]) {
  list.sort((a, b) => a.validFrom.localeCompare(b.validFrom) || Number(a.variantId !== null) - Number(b.variantId !== null) || a.createdAt.localeCompare(b.createdAt));
}

/** `titles` (productId -> product name) enables the same-model rule; without it only a product's
 * own prices count. */
export function buildCostIndex(rows: CostRow[], titles: Map<string, string> = new Map()): CostIndex {
  const byProduct = new Map<string, CostRow[]>();
  const byModel = new Map<string, CostRow[]>();
  const modelOf = new Map<string, string>();
  for (const [id, title] of titles) modelOf.set(id, modelKey(title));
  for (const r of rows) {
    byProduct.set(r.productId, [...(byProduct.get(r.productId) ?? []), r]);
    const m = modelOf.get(r.productId);
    if (m) byModel.set(m, [...(byModel.get(m) ?? []), { ...r, variantId: null }]); // a size price of one colour counts for the whole model
  }
  for (const list of byProduct.values()) sortRows(list);
  for (const list of byModel.values()) sortRows(list);
  return { byProduct, byModel, modelOf };
}

/** Where a price came from: the product itself, another size of it, or another product of the
 * same model (another colour). */
export type CostFrom = "own" | "size" | "model";

export type UnitCost = { status: "missing" } | { status: CostStatus; unitCostSek: number; row: CostRow; from: CostFrom };

/**
 * The purchase price of a product: the latest 1688 purchase of it, whatever size or colour
 * variant was bought, for every order (the owner's rule 2026-12-11: several purchases at
 * different prices → the most recent purchase counts). Same day: the own variant's purchase,
 * otherwise the highest price.
 * A price entered in admin applies from its own date, only if it is newer than that purchase,
 * so a change never reaches back to older orders. An order placed before the first entered
 * price (and with no purchase) uses that first price.
 * Order of preference: the product itself; another product with the same name (same model,
 * other colour) -- the owner's rule.
 */
export function unitCostFor(index: CostIndex, productId: string | null, variantId: string | null, day: string): UnitCost {
  if (!productId) return { status: "missing" };
  const ownRows = index.byProduct.get(productId) ?? [];
  const model = index.modelOf.get(productId);
  const [pool, fromModel] = ownRows.length ? [ownRows, false] : [(model && index.byModel.get(model)) || [], true];
  const chosen = pickPrice(pool, variantId, day);
  if (!chosen) return { status: "missing" };
  const from: CostFrom = fromModel ? "model" : chosen.variantId === null || chosen.variantId === variantId ? "own" : "size";
  return { status: chosen.status, unitCostSek: chosen.unitCostSek, row: chosen, from };
}

/** `pool` is sorted oldest first (see sortRows). */
function pickPrice(pool: CostRow[], variantId: string | null, day: string): CostRow | null {
  const fits = (r: CostRow) => r.variantId === null || r.variantId === variantId;
  let bought: CostRow | null = null;
  for (const r of pool) {
    if (r.source !== "1688") continue;
    if (!bought || r.validFrom > bought.validFrom) bought = r;
    else if (r.validFrom === bought.validFrom && (fits(r) !== fits(bought) ? fits(r) : r.unitCostSek > bought.unitCostSek)) bought = r;
  }
  const entered = pool.filter((r) => r.source !== "1688");
  const own = entered.filter(fits);
  const manual = own.length || bought ? own : entered; // another variant's entered price only stands in when nothing was bought
  let chosen: CostRow | null = null;
  for (const r of manual) if (r.validFrom <= day && (!bought || r.validFrom >= bought.validFrom)) chosen = r;
  return chosen ?? bought ?? manual[0] ?? null;
}

/* ------------------------------------------------------------------ ad costs */

export function adCostForDay(ads: AdSchedule, day: string): number {
  const fixed = ads.days.get(day);
  if (fixed !== undefined) return fixed;
  let rate: number | null = null;
  let best = "";
  for (const r of ads.rates) {
    if (r.validFrom <= day && r.validFrom >= best) {
      best = r.validFrom;
      rate = r.dailySek;
    }
  }
  return rate ?? 0;
}

/* ------------------------------------------------------------------ Shopify fees */

/** Shopify's fee per paid order: percent of the amount charged + a fixed amount, from a date until
 * the next rate. The fee is not given back when an order is refunded. */
export type FeeRate = { validFrom: string; percent: number; fixedSek: number; currencyPercent?: number };

export function feeRateFor(fees: FeeRate[], day: string): FeeRate | null {
  let best: FeeRate | null = null;
  for (const f of fees) if (f.validFrom <= day && (!best || f.validFrom > best.validFrom)) best = f;
  return best;
}

/** Only sales through Shopify Payments pay Shopify's fee (not e.g. Stripe). */
export function paymentFee(o: Pick<OrderInput, "day" | "totalPrice" | "gateway">, fees: FeeRate[]): number {
  if (o.gateway && o.gateway.toLowerCase() !== "shopify_payments") return 0;
  if (!(o.totalPrice > 0)) return 0;
  const rate = feeRateFor(fees, o.day);
  if (!rate) return 0;
  return Math.round(((o.totalPrice * rate.percent) / 100 + rate.fixedSek) * 100) / 100;
}

/** Currency fee: a percent of the amount charged on every paid order, whatever the payment method,
 * from the same dated rates. Kept when the order is refunded, like Shopify's fee. */
export function currencyFee(o: Pick<OrderInput, "day" | "totalPrice">, fees: FeeRate[]): number {
  if (!(o.totalPrice > 0)) return 0;
  const pct = feeRateFor(fees, o.day)?.currencyPercent ?? 0;
  if (!(pct > 0)) return 0;
  return Math.round(o.totalPrice * pct) / 100;
}

/* ------------------------------------------------------------------ freight */

/**
 * Freight per order. Orders sent in one package (they share a tracking number) are one package:
 * the package is priced on everything in it, then split over its orders in proportion to what
 * each would have cost alone. `context` holds orders outside the period that share a package with
 * one inside it; they are only used to price the package.
 */
export function freightByOrder(orders: OrderInput[], context: OrderInput[] = []): Map<string, number> {
  const all = new Map<string, OrderInput>();
  for (const o of [...context, ...orders]) all.set(o.id, o);

  // Union-find over shared tracking numbers.
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let p = parent.get(id) ?? id;
    while (p !== (parent.get(p) ?? p)) p = parent.get(p) ?? p;
    parent.set(id, p);
    return p;
  };
  const byTracking = new Map<string, string>();
  for (const o of all.values()) {
    for (const t of o.trackingNumbers) {
      const key = t.trim().toUpperCase();
      if (!key) continue;
      const other = byTracking.get(key);
      if (other) parent.set(find(o.id), find(other));
      else byTracking.set(key, o.id);
    }
  }

  const alone = new Map<string, PackageContents>();
  const groups = new Map<string, string[]>();
  for (const o of all.values()) {
    alone.set(o.id, contentsOf(o.items));
    const root = find(o.id);
    groups.set(root, [...(groups.get(root) ?? []), o.id]);
  }

  const result = new Map<string, number>();
  for (const ids of groups.values()) {
    const contents = ids.reduce((c, id) => addContents(c, alone.get(id)!), { bags: 0, wallets: 0, jewellery: 0 });
    const total = packageSek(contents);
    const weights = ids.map((id) => packageSek(alone.get(id)!));
    const weightSum = weights.reduce((a, b) => a + b, 0);
    ids.forEach((id, i) => result.set(id, weightSum > 0 ? (total * weights[i]) / weightSum : 0));
  }
  return result;
}

/* ------------------------------------------------------------------ per order */

export type LineCost = {
  itemId: string;
  title: string;
  quantity: number;
  unitCostSek: number | null;
  totalSek: number | null;
  status: CostStatus | "missing";
  from: CostFrom | null;
};

export type OrderProfit = {
  id: string;
  orderNumber: string;
  day: string;
  revenue: number;
  refunded: number;
  purchase: number; // known costs only -- see purchaseMissingUnits
  purchaseMissingUnits: number;
  purchaseUncertainUnits: number;
  purchaseOverridden: boolean;
  freight: number;
  freightCalculated: number;
  freightOverridden: boolean;
  ads: number;
  fees: number; // Shopify's payment fee
  currencyFee: number; // currency fee, percent of the order
  profit: number;
  lines: LineCost[];
};

export function orderProfit(o: OrderInput, index: CostIndex, freightCalculated: number, adShare: number, feeRates: FeeRate[] = []): OrderProfit {
  const lines: LineCost[] = o.items
    .filter((i) => i.quantity > 0)
    .map((i) => {
      const c = unitCostFor(index, i.productId, i.variantId, o.day);
      if (c.status === "missing") return { itemId: i.id, title: i.title, quantity: i.quantity, unitCostSek: null, totalSek: null, status: "missing", from: null };
      return {
        itemId: i.id,
        title: i.title,
        quantity: i.quantity,
        unitCostSek: c.unitCostSek,
        totalSek: c.unitCostSek * i.quantity,
        status: c.status,
        from: c.from,
      };
    });

  const purchaseOverridden = o.override?.purchaseCostSek != null;
  const freightOverridden = o.override?.freightCostSek != null;
  const purchase = purchaseOverridden ? Number(o.override!.purchaseCostSek) : lines.reduce((s, l) => s + (l.totalSek ?? 0), 0);
  const freight = freightOverridden ? Number(o.override!.freightCostSek) : freightCalculated;
  const revenue = o.totalPrice - o.refunded;
  const fees = paymentFee(o, feeRates);
  const currency = currencyFee(o, feeRates);

  return {
    id: o.id,
    orderNumber: o.orderNumber,
    day: o.day,
    revenue,
    refunded: o.refunded,
    purchase,
    purchaseMissingUnits: purchaseOverridden ? 0 : lines.filter((l) => l.status === "missing").reduce((n, l) => n + l.quantity, 0),
    purchaseUncertainUnits: purchaseOverridden ? 0 : lines.filter((l) => l.status === "uncertain").reduce((n, l) => n + l.quantity, 0),
    purchaseOverridden,
    freight,
    freightCalculated,
    freightOverridden,
    ads: adShare,
    fees,
    currencyFee: currency,
    profit: revenue - purchase - freight - adShare - fees - currency,
    lines,
  };
}

/* ------------------------------------------------------------------ period report */

export type Bucket = "day" | "week" | "month";

export type ProfitTotals = {
  revenue: number;
  refunded: number;
  purchase: number;
  freight: number;
  ads: number;
  fees: number;
  currencyFees: number;
  costs: number;
  profit: number;
  margin: number | null; // profit / revenue
  orders: number;
  aov: number | null;
  roas: number | null; // revenue / ad cost
  missingUnits: number;
  missingOrders: number;
  uncertainUnits: number;
};

export type ProfitReport = {
  startDay: string;
  endDay: string; // inclusive
  bucket: Bucket;
  totals: ProfitTotals;
  series: { date: string; revenue: number; profit: number; costs: number }[];
  missing: { orderId: string; orderNumber: string; title: string; quantity: number }[];
};

export function daysBetween(startDay: string, endDay: string): string[] {
  const out: string[] = [];
  const d = new Date(`${startDay}T12:00:00Z`);
  const end = new Date(`${endDay}T12:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function bucketFor(dayCount: number): Bucket {
  if (dayCount > 120) return "month";
  if (dayCount > 45) return "week";
  return "day";
}

function bucketKey(day: string, bucket: Bucket): string {
  if (bucket === "month") return `${day.slice(0, 7)}-01`;
  if (bucket === "week") {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // Monday
    return d.toISOString().slice(0, 10);
  }
  return day;
}

/** Orders per Stockholm day -- the ad cost of a day is shared equally by that day's orders. */
export function ordersPerDay(orders: { day: string }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) m.set(o.day, (m.get(o.day) ?? 0) + 1);
  return m;
}

export function buildReport(orders: OrderInput[], context: OrderInput[], index: CostIndex, ads: AdSchedule, startDay: string, endDay: string, feeRates: FeeRate[] = []): ProfitReport {
  const days = daysBetween(startDay, endDay);
  const bucket = bucketFor(days.length);
  const freight = freightByOrder(orders, context);

  const series = new Map<string, { revenue: number; profit: number; costs: number }>();
  for (const d of days) series.set(bucketKey(d, bucket), { revenue: 0, profit: 0, costs: 0 });

  const t = { revenue: 0, refunded: 0, purchase: 0, freight: 0, ads: 0, fees: 0, currencyFees: 0, missingUnits: 0, missingOrders: 0, uncertainUnits: 0 };
  const missing: ProfitReport["missing"] = [];

  for (const o of orders) {
    const p = orderProfit(o, index, freight.get(o.id) ?? 0, 0, feeRates);
    t.revenue += p.revenue;
    t.fees += p.fees;
    t.currencyFees += p.currencyFee;
    t.refunded += p.refunded;
    t.purchase += p.purchase;
    t.freight += p.freight;
    t.missingUnits += p.purchaseMissingUnits;
    t.uncertainUnits += p.purchaseUncertainUnits;
    if (p.purchaseMissingUnits > 0) {
      t.missingOrders++;
      for (const l of p.lines) if (l.status === "missing") missing.push({ orderId: o.id, orderNumber: o.orderNumber, title: l.title, quantity: l.quantity });
    }
    const s = series.get(bucketKey(o.day, bucket));
    if (s) {
      s.revenue += p.revenue;
      s.costs += p.purchase + p.freight + p.fees + p.currencyFee;
      s.profit += p.revenue - p.purchase - p.freight - p.fees - p.currencyFee;
    }
  }

  // Ad cost is per day, whether or not anything was sold that day.
  for (const d of days) {
    const a = adCostForDay(ads, d);
    t.ads += a;
    const s = series.get(bucketKey(d, bucket))!;
    s.costs += a;
    s.profit -= a;
  }

  const costs = t.purchase + t.freight + t.ads + t.fees + t.currencyFees;
  const profit = t.revenue - costs;
  return {
    startDay,
    endDay,
    bucket,
    totals: {
      ...t,
      costs,
      profit,
      margin: t.revenue > 0 ? profit / t.revenue : null,
      orders: orders.length,
      aov: orders.length > 0 ? t.revenue / orders.length : null,
      roas: t.ads > 0 ? t.revenue / t.ads : null,
    },
    series: [...series.entries()].map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date)),
    missing,
  };
}
