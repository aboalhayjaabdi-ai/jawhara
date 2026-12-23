import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contentsOf, freightKind, packageRmb, packageSek } from "@/lib/profit/freight";
import { adCostForDay, buildCostIndex, buildReport, currencyFee, freightByOrder, orderProfit, paymentFee, unitCostFor, type AdSchedule, type CostRow, type OrderInput } from "@/lib/profit/calc";
import { parsePurchaseLines, buildPricePoints } from "@/lib/profit/purchase-doc";

const near = (a: number, b: number, eps = 0.005) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

function order(id: string, day: string, items: [string, number, string?, string?][], extra: Partial<OrderInput> = {}): OrderInput {
  return {
    id,
    orderNumber: `#${id}`,
    day,
    totalPrice: 1000,
    refunded: 0,
    items: items.map(([title, quantity, productId, variantId], i) => ({ id: `${id}-${i}`, title, quantity, productId: productId ?? null, variantId: variantId ?? null })),
    trackingNumbers: [],
    override: null,
    ...extra,
  };
}

/* ------------------------------------------------------------------ freight (docs/fraktberakning.md) */

test("freight: product kinds from names", () => {
  assert.equal(freightKind("Lilly Väska"), "bag");
  assert.equal(freightKind("H sminkväska"), "bag");
  assert.equal(freightKind("Joélle väska"), "bag");
  assert.equal(freightKind("Yara Plånbok"), "wallet");
  assert.equal(freightKind("Klöver armband"), "jewellery");
  assert.equal(freightKind("Presentask smycken"), "jewellery");
  assert.equal(freightKind("Gift set Lady"), "bag");
});

test("freight: the table in the doc", () => {
  assert.equal(packageRmb(contentsOf([{ title: "Lilly Väska", quantity: 1 }])), 146);
  assert.equal(packageRmb(contentsOf([{ title: "Lilly Väska", quantity: 2 }])), 216);
  assert.equal(
    packageRmb(
      contentsOf([
        { title: "Lilly Väska", quantity: 1 },
        { title: "Yara Plånbok", quantity: 1 },
        { title: "Love ring", quantity: 3 },
      ]),
    ),
    146,
  );
  assert.equal(
    packageRmb(
      contentsOf([
        { title: "Yara Plånbok", quantity: 1 },
        { title: "Love ring", quantity: 1 },
      ]),
    ),
    82,
  );
  assert.equal(packageRmb(contentsOf([{ title: "Love ring", quantity: 5 }])), 58);
  assert.equal(packageRmb(contentsOf([])), 0);
});

test("freight: the doc's examples in kronor", () => {
  near(packageSek(contentsOf([{ title: "Väska", quantity: 1 }])), 236.082);
  // 4–7 dec 2026: 8 single bags, 2 double bags, 2 jewellery-only = 1 716 RMB → 2 774,77 kr
  const orders = [
    ...Array.from({ length: 8 }, (_, i) => order(`a${i}`, "2026-12-05", [["Lilly Väska", 1]])),
    ...Array.from({ length: 2 }, (_, i) => order(`b${i}`, "2026-12-05", [["Lilly Väska", 2]])),
    ...Array.from({ length: 2 }, (_, i) => order(`c${i}`, "2026-12-05", [["Love ring", 1]])),
  ];
  const total = [...freightByOrder(orders).values()].reduce((a, b) => a + b, 0);
  near(total, 2774.772, 0.01);
});

test("freight: orders in one package (same tracking number) are one package, split once", () => {
  const a = order("a", "2026-12-01", [["Lilly Väska", 1]], { trackingNumbers: ["LX1"] });
  const b = order("b", "2026-12-01", [["Lady Väska", 1]], { trackingNumbers: ["lx1 "] });
  const c = order("c", "2026-12-01", [["Love ring", 1]], { trackingNumbers: ["LX2"] });
  const f = freightByOrder([a, b, c]);
  near(f.get("a")! + f.get("b")!, 216 * 1.05 * 1.54);
  near(f.get("a")!, f.get("b")!);
  near(f.get("c")!, 58 * 1.05 * 1.54);
  // Only `a` in the period: its share is still half of the shared package.
  near(freightByOrder([a], [b]).get("a")!, 108 * 1.05 * 1.54);
});

/* ------------------------------------------------------------------ purchase prices */

const rows: CostRow[] = [
  { id: "1", productId: "P", variantId: null, unitCostSek: 40, validFrom: "2026-08-01", status: "uncertain", source: "1688", createdAt: "2026-12-10T00:00:00Z" },
  { id: "2", productId: "P", variantId: null, unitCostSek: 45, validFrom: "2026-10-01", status: "uncertain", source: "1688", createdAt: "2026-12-10T00:00:00Z" },
  { id: "3", productId: "P", variantId: "V17", unitCostSek: 50, validFrom: "2026-11-01", status: "verified", source: "1688", createdAt: "2026-12-10T00:00:00Z" },
  { id: "4", productId: "Q", variantId: "Q16", unitCostSek: 30, validFrom: "2026-09-01", status: "verified", source: "1688", createdAt: "2026-12-10T00:00:00Z" },
];
const index = buildCostIndex(rows);

test("purchase: the latest purchase of the product counts, whatever variant was bought", () => {
  const c = (day: string, v: string | null = null) => unitCostFor(index, "P", v, day);
  for (const day of ["2026-07-01", "2026-09-15", "2026-10-01", "2026-12-01"]) {
    assert.equal((c(day) as any).unitCostSek, 50); // bought last on 1 Nov (as V17) → 50 for every order
    assert.equal((c(day, "V18") as any).unitCostSek, 50);
  }
  assert.equal((c("2026-09-15") as any).from, "size");
  assert.equal((c("2026-09-15", "V17") as any).from, "own");
  assert.equal(c("2026-09-15").status, "verified");
  // Same day: the own variant's purchase, otherwise the highest price.
  const sameDay = buildCostIndex([
    { id: "a", productId: "R", variantId: "R1", unitCostSek: 20, validFrom: "2026-11-01", status: "verified", source: "1688", createdAt: "2026-12-10T00:00:00Z" },
    { id: "b", productId: "R", variantId: "R2", unitCostSek: 25, validFrom: "2026-11-01", status: "verified", source: "1688", createdAt: "2026-12-10T00:00:00Z" },
  ]);
  assert.equal((unitCostFor(sameDay, "R", "R1", "2026-11-05") as any).unitCostSek, 20);
  assert.equal((unitCostFor(sameDay, "R", "R3", "2026-11-05") as any).unitCostSek, 25);
});

test("purchase: missing is missing, never 0; another size of the product counts", () => {
  assert.equal(unitCostFor(index, "X", null, "2026-12-01").status, "missing");
  assert.equal(unitCostFor(index, null, null, "2026-12-01").status, "missing");
  const other = unitCostFor(index, "Q", "Q18", "2026-12-01");
  assert.equal(other.status, "verified");
  assert.equal((other as any).from, "size");
  assert.equal((other as any).unitCostSek, 30);
});

test("purchase: same name = same model = same price (other colours), own price first", () => {
  const titles = new Map([
    ["P", "H armband"],
    ["P2", "H armband"], // another colour, no price of its own
    ["S", "H armband smal"], // another model
    ["Q", "Love ring"],
  ]);
  const idx = buildCostIndex(rows, titles);
  const c = unitCostFor(idx, "P2", "P2-17", "2026-10-15");
  assert.equal((c as any).unitCostSek, 50); // the model's latest purchase
  assert.equal((c as any).from, "model");
  assert.equal((unitCostFor(idx, "P2", null, "2026-09-01") as any).unitCostSek, 50);
  assert.equal(unitCostFor(idx, "S", null, "2026-10-15").status, "missing"); // "H armband smal" is not "H armband"
  assert.equal((unitCostFor(idx, "P", null, "2026-10-15") as any).from, "size");
  assert.equal((unitCostFor(idx, "Q", "Q16", "2026-10-15") as any).from, "own");
});

test("purchase: a price entered in admin applies from its date, older orders keep theirs", () => {
  const changed = buildCostIndex([...rows, { id: "5", productId: "P", variantId: null, unitCostSek: 99, validFrom: "2026-12-10", status: "verified", source: "manual", createdAt: "2026-12-10T10:00:00Z" }]);
  assert.equal((unitCostFor(changed, "P", null, "2026-09-15") as any).unitCostSek, 50);
  assert.equal((unitCostFor(changed, "P", null, "2026-12-10") as any).unitCostSek, 99);
  // An entered price older than the latest purchase does not override it.
  const old = buildCostIndex([...rows, { id: "6", productId: "P", variantId: null, unitCostSek: 10, validFrom: "2026-10-15", status: "verified", source: "manual", createdAt: "2026-12-10T10:00:00Z" }]);
  assert.equal((unitCostFor(old, "P", null, "2026-12-01") as any).unitCostSek, 50);
  // Only entered prices: by date, the first one before it starts.
  const manual = buildCostIndex([
    { id: "m1", productId: "M", variantId: null, unitCostSek: 12, validFrom: "2026-10-01", status: "verified", source: "manual", createdAt: "2026-12-10T00:00:00Z" },
    { id: "m2", productId: "M", variantId: null, unitCostSek: 15, validFrom: "2026-11-01", status: "verified", source: "manual", createdAt: "2026-12-10T00:00:00Z" },
  ]);
  assert.equal((unitCostFor(manual, "M", null, "2026-09-01") as any).unitCostSek, 12);
  assert.equal((unitCostFor(manual, "M", null, "2026-10-15") as any).unitCostSek, 12);
  assert.equal((unitCostFor(manual, "M", null, "2026-11-15") as any).unitCostSek, 15);
});

/* ------------------------------------------------------------------ ads */

test("ads: rate from a date, day overrides, 0 when off", () => {
  const ads: AdSchedule = {
    rates: [
      { validFrom: "2026-11-01", dailySek: 500 },
      { validFrom: "2026-12-05", dailySek: 700 },
    ],
    days: new Map([["2026-11-10", 0]]),
  };
  assert.equal(adCostForDay(ads, "2026-10-31"), 0);
  assert.equal(adCostForDay(ads, "2026-11-01"), 500);
  assert.equal(adCostForDay(ads, "2026-11-10"), 0);
  assert.equal(adCostForDay(ads, "2026-12-04"), 500);
  assert.equal(adCostForDay(ads, "2026-12-05"), 700);
});

/* ------------------------------------------------------------------ Shopify fees */

test("fees: percent + fixed per Shopify Payments order, from a date, kept on refund", () => {
  const fees = [
    { validFrom: "2026-11-01", percent: 2, fixedSek: 1.8 },
    { validFrom: "2026-12-01", percent: 1.5, fixedSek: 0 },
  ];
  const o = order("f", "2026-11-15", [["Klöver armband", 1, "P"]], { totalPrice: 500, refunded: 500 });
  assert.equal(paymentFee(o, fees), 11.8); // 2 % of 500 + 1,80
  assert.equal(paymentFee({ ...o, day: "2026-12-05" }, fees), 7.5);
  assert.equal(paymentFee({ ...o, day: "2026-10-31" }, fees), 0); // before the first rate
  assert.equal(paymentFee({ ...o, gateway: "stripe" }, fees), 0);
  assert.equal(paymentFee({ ...o, gateway: "shopify_payments" }, fees), 11.8);
  const p = orderProfit(o, index, 0, 0, fees);
  assert.equal(p.fees, 11.8);
  near(p.profit, 0 - 50 - 11.8);
  const r = buildReport([o], [], index, { rates: [], days: new Map() }, "2026-11-15", "2026-11-15", fees);
  assert.equal(r.totals.fees, 11.8);
  near(r.totals.costs, 50 + r.totals.freight + 11.8);
  near(r.series[0].profit, r.totals.profit);
});

/* ------------------------------------------------------------------ orders and the period */

test("order: refund lowers revenue, purchase and freight stay; overrides win", () => {
  const o = order("r", "2026-11-15", [["Klöver armband", 2, "P"]], { totalPrice: 600, refunded: 600 });
  const p = orderProfit(o, index, 90.55, 25);
  assert.equal(p.revenue, 0);
  assert.equal(p.purchase, 100); // 2 × 50
  assert.equal(p.freight, 90.55);
  near(p.profit, -100 - 90.55 - 25);

  const ov = orderProfit({ ...o, override: { purchaseCostSek: 70, freightCostSek: 0, note: null } }, index, 90.55, 0);
  assert.equal(ov.purchase, 70);
  assert.equal(ov.freight, 0);
  assert.equal(ov.purchaseMissingUnits, 0);
});

test("order: a missing price is reported, not counted as 0 silently", () => {
  const p = orderProfit(
    order("m", "2026-11-15", [
      ["Okänd", 1, "X"],
      ["Klöver armband", 1, "P"],
    ]),
    index,
    0,
    0,
  );
  assert.equal(p.purchaseMissingUnits, 1);
  assert.equal(p.purchase, 50);
  assert.equal(p.lines[0].status, "missing");
});

test("report: totals add up, ad cost counts every day, nothing twice", () => {
  const ads: AdSchedule = { rates: [{ validFrom: "2026-11-01", dailySek: 500 }], days: new Map([["2026-11-03", 0]]) };
  const orders = [
    order("1", "2026-11-01", [["Lilly Väska", 1, "P"]], { totalPrice: 1200 }),
    order("2", "2026-11-01", [["Klöver armband", 1, "P"]], { totalPrice: 400, refunded: 100 }),
    order("3", "2026-11-04", [["Love ring", 1, "Q", "Q16"]], { totalPrice: 300 }),
  ];
  const r = buildReport(orders, [], index, ads, "2026-11-01", "2026-11-04");
  const t = r.totals;
  assert.equal(t.orders, 3);
  assert.equal(t.revenue, 1800);
  assert.equal(t.refunded, 100);
  assert.equal(t.purchase, 50 + 50 + 30); // P: latest purchase 50
  near(t.freight, (146 + 58 + 58) * 1.05 * 1.54);
  assert.equal(t.ads, 500 + 500 + 0 + 500); // 1, 2 (no orders), 3 (off), 4
  near(t.costs, t.purchase + t.freight + t.ads);
  near(t.profit, t.revenue - t.costs);
  near(t.margin!, t.profit / t.revenue);
  near(t.aov!, 600);
  near(t.roas!, 1800 / 1500);
  assert.equal(r.series.length, 4);
  near(
    r.series.reduce((s, p) => s + p.profit, 0),
    t.profit,
  );
  near(
    r.series.reduce((s, p) => s + p.revenue, 0),
    t.revenue,
  );

  // Per-order ad shares (day cost / orders that day) sum to the ad cost of days with orders.
  const shares = [250, 250, 500];
  const perOrder = orders.map((o, i) => orderProfit(o, index, freightByOrder(orders).get(o.id)!, shares[i]).profit);
  near(perOrder.reduce((a, b) => a + b, 0) - 500 /* day 2 had no orders */, t.profit);
});

test("report: buckets by week and month for long periods", () => {
  const ads: AdSchedule = { rates: [], days: new Map() };
  assert.equal(buildReport([], [], index, ads, "2026-10-01", "2026-11-30").bucket, "week");
  assert.equal(buildReport([], [], index, ads, "2026-01-01", "2026-12-10").bucket, "month");
  assert.equal(buildReport([], [], index, ads, "2026-12-01", "2026-12-10").bucket, "day");
});

/* ------------------------------------------------------------------ docs/inkopsberakning.md */

test("purchase doc: every matched store line becomes a price, with its own date and cost", () => {
  const doc = readFileSync("docs/inkopsberakning.md", "utf8");
  const lines = parsePurchaseLines(doc);
  // = the "osäker" (645) and owner-approved "verifierad" (274) rows of section 12 (Smycke/Väska/Plånbok)
  assert.equal(lines.length, 919);
  assert.equal(lines.filter((l) => l.verified).length, 274);
  for (const l of lines) {
    assert.match(l.product, /^[0-9a-f]{8}$/);
    assert.ok(l.landedSek > 0 && l.landedSek / l.quantity < 1500, `${l.order1688} ${l.landedSek}`);
    assert.ok(l.date >= "2026-05-01");
  }
  // Section 10's first link: #SE10193 Lotta armband, 1688 order 5122357884966027537, 41,60 kr.
  const lotta = lines.find((l) => l.order1688 === "5122357884966027537");
  assert.deepEqual([lotta?.product, lotta?.variant, lotta?.date, lotta?.landedSek], ["f6e7363b", "01cbdace", "2026-07-01", 41.6]);

  const points = buildPricePoints(lines);
  near(
    points.reduce((s, p) => s + p.unitCostSek * p.quantity, 0),
    lines.reduce((s, l) => s + l.landedSek, 0),
    2, // rounding of the per-unit price only
  );
  assert.equal(new Set(points.map((p) => p.ref)).size, points.length);
});

test("currency fee: percent of every paid order, any payment method, kept on refund", () => {
  const fees = [{ validFrom: "2026-11-01", percent: 2, fixedSek: 1.8, currencyPercent: 2 }];
  const o = order("c", "2026-11-15", [["Klöver armband", 1, "P"]], { totalPrice: 500, refunded: 500 });
  assert.equal(currencyFee(o, fees), 10);
  assert.equal(currencyFee({ ...o, gateway: "stripe" } as typeof o, fees), 10);
  assert.equal(currencyFee({ ...o, day: "2026-10-31" }, fees), 0);
  const p = orderProfit(o, index, 0, 0, fees);
  assert.equal(p.currencyFee, 10);
  near(p.profit, 0 - 50 - 11.8 - 10);
  const r = buildReport([o], [], index, { rates: [], days: new Map() }, "2026-11-15", "2026-11-15", fees);
  assert.equal(r.totals.currencyFees, 10);
  near(r.totals.costs, 50 + r.totals.freight + 11.8 + 10);
  near(r.series[0].profit, r.totals.profit);
});
