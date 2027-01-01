/** Parser for docs/inkopsberakning.md, section 12 ("Alla orderrader"). Used by the seed script. */

export type PurchaseLine = {
  order1688: string;
  date: string; // YYYY-MM-DD, China time (as in the document)
  category: string;
  quantity: number;
  netRmb: number;
  landedSek: number;
  product: string; // first 8 chars of products.id
  variant: string | null; // first 8 chars of product_variants.id
  verified: boolean; // "verifierad" = confirmed by the owner
};

export type PricePoint = {
  product: string;
  status: "verified" | "uncertain";
  variant: string | null;
  date: string;
  unitCostSek: number;
  quantity: number;
  note: string;
  ref: string;
};

const STORE_CATEGORIES = new Set(["Smycke", "Väska", "Plånbok/korthållare"]);
const PREFIX = /^[0-9a-f]{8}$/;

function tableRows(section: string): string[][] {
  return section
    .split("\n")
    .filter((l) => l.startsWith("| ") && !l.startsWith("|---"))
    .map((l) =>
      l
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim()),
    );
}

export function parsePurchaseLines(doc: string): PurchaseLine[] {
  const start = doc.indexOf("\n## 12.");
  if (start < 0) throw new Error("Avsnitt 12 saknas i inkopsberakning.md");
  const end = doc.indexOf("\n## ", start + 5);
  const rows = tableRows(doc.slice(start, end < 0 ? undefined : end));
  const header = rows.shift() ?? [];
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`Kolumnen "${name}" saknas i avsnitt 12`);
    return i;
  };
  const c = {
    order: col("1688-order"),
    date: col("Datum (Kina)"),
    category: col("Kategori"),
    qty: col("Antal"),
    net: col("Netto"),
    landedSek: col("Landad SEK (uppsk.)"),
    product: col("Butik-produkt"),
    match: col("Matchstatus"),
  };

  const out: PurchaseLine[] = [];
  for (const r of rows) {
    if (r.length !== header.length) throw new Error(`Fel antal kolumner i rad: ${r.slice(0, 3).join(" | ")}`);
    if (r[c.match] !== "osäker" && r[c.match] !== "verifierad") continue;
    if (!STORE_CATEGORIES.has(r[c.category])) continue;
    const [product, variant] = r[c.product].split("/");
    if (!PREFIX.test(product ?? "")) continue;
    const quantity = Number(r[c.qty]);
    const netRmb = Number(r[c.net]);
    const landedSek = Number(r[c.landedSek]);
    if (!(quantity > 0) || !(netRmb > 0) || !(landedSek > 0)) continue; // refunded to zero
    out.push({
      order1688: r[c.order],
      date: r[c.date].slice(0, 10),
      category: r[c.category],
      quantity,
      netRmb,
      landedSek,
      product,
      variant: variant && PREFIX.test(variant) ? variant : null,
      verified: r[c.match] === "verifierad",
    });
  }
  return out;
}

/** One price point per product/variant and day, quantity-weighted. */
export function buildPricePoints(lines: PurchaseLine[]): PricePoint[] {
  const groups = new Map<string, PurchaseLine[]>();
  for (const l of lines) {
    // Owner-verified lines form their own points ("/v"), so the refs of earlier seeds stay valid.
    const key = `${l.product}/${l.variant ?? ""}/${l.date}${l.verified ? "/v" : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  return [...groups.entries()]
    .map(([key, ls]) => {
      const quantity = ls.reduce((n, l) => n + l.quantity, 0);
      const sek = ls.reduce((n, l) => n + l.landedSek, 0);
      const orders = [...new Set(ls.map((l) => l.order1688))];
      return {
        product: ls[0].product,
        status: ls[0].verified ? ("verified" as const) : ("uncertain" as const),
        variant: ls[0].variant,
        date: ls[0].date,
        unitCostSek: Math.round((sek / quantity) * 100) / 100,
        quantity,
        note: `1688: ${quantity} st, order ${orders.join(", ")}`,
        ref: `1688:${key}`,
      };
    })
    .sort((a, b) => a.ref.localeCompare(b.ref));
}
