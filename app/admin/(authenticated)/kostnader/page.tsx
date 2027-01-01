import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { stockholmDate } from "@/lib/stockholm-time";
import { adCostForDay, buildCostIndex, unitCostFor } from "@/lib/profit/calc";
import { loadAdSchedule } from "@/lib/profit/report";
import { PageHeader, IndexTabs } from "@/components/admin/ui";
import { AdSpendEditor } from "@/components/admin/profit/ad-spend-editor";
import { FeeEditor } from "@/components/admin/profit/fee-editor";
import { PurchaseCostsEditor, type ProductCosts } from "@/components/admin/profit/purchase-costs-editor";
import { isRestrictedRole } from "@/lib/admin/permissions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kostnader" };

type SP = Record<string, string | string[] | undefined>;

async function all<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return out;
  }
}

/** Groups consecutive days with the same fixed cost into ranges, newest first. */
function dayRanges(days: Map<string, number>) {
  const sorted = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const out: { from: string; to: string; amount: number }[] = [];
  for (const [day, amount] of sorted) {
    const last = out[out.length - 1];
    const next = last && new Date(Date.parse(`${last.to}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
    if (last && next === day && last.amount === amount) last.to = day;
    else out.push({ from: day, to: day, amount });
  }
  return out.reverse();
}

export default async function CostsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await requireAdmin();
  if (isRestrictedRole(admin.role)) redirect("/admin/orders");
  const sp = await searchParams;
  const tab = sp.tab === "inkop" ? "inkop" : sp.tab === "avgifter" ? "avgifter" : "annonser";
  const supabase = await createAuthServerClient();
  const today = stockholmDate();

  let content: React.ReactNode;
  if (tab === "annonser") {
    const [ads, { data: rates }] = await Promise.all([loadAdSchedule(supabase), supabase.from("ad_spend_rates").select("id, valid_from, daily_sek").order("valid_from", { ascending: false })]);
    content = (
      <AdSpendEditor
        today={today}
        todayCost={adCostForDay(ads, today)}
        rates={(rates ?? []).map((r: any) => ({ id: r.id, validFrom: r.valid_from, dailySek: Number(r.daily_sek) }))}
        ranges={dayRanges(ads.days)}
      />
    );
  } else if (tab === "avgifter") {
    const { data: rates } = await supabase.from("payment_fee_rates").select("id, valid_from, percent, fixed_sek, currency_percent").order("valid_from", { ascending: false });
    content = <FeeEditor today={today} rates={(rates ?? []).map((r: any) => ({ id: r.id, validFrom: r.valid_from, percent: Number(r.percent), fixedSek: Number(r.fixed_sek), currencyPercent: Number(r.currency_percent ?? 0) }))} />;
  } else {
    const [products, variants, costs] = await Promise.all([
      all<any>((a, b) => supabase.from("products").select("id, title, status").order("title").order("id").range(a, b)),
      all<any>((a, b) => supabase.from("product_variants").select("id, product_id, title").order("id").range(a, b)),
      all<any>((a, b) => supabase.from("purchase_costs").select("id, product_id, variant_id, unit_cost_sek, valid_from, status, source, note, created_at").order("id").range(a, b)),
    ]);
    const byProduct = new Map<string, ProductCosts>();
    for (const p of products) byProduct.set(p.id, { id: p.id, title: p.title, active: p.status === "active", variants: [], costs: [], modelPrice: null, currentPrice: null });
    for (const v of variants) byProduct.get(v.product_id)?.variants.push({ id: v.id, title: v.title });
    for (const c of costs) {
      byProduct.get(c.product_id)?.costs.push({
        id: c.id,
        variantId: c.variant_id,
        unitCostSek: Number(c.unit_cost_sek),
        validFrom: c.valid_from,
        status: c.status,
        source: c.source,
        note: c.note,
        createdAt: c.created_at,
      });
    }
    // The price orders get today (the latest purchase); products without a price of their own take the
    // price of the same model (same name, other colour).
    const index = buildCostIndex(
      costs.map((c: any) => ({ id: c.id, productId: c.product_id, variantId: c.variant_id, unitCostSek: Number(c.unit_cost_sek), validFrom: c.valid_from, status: c.status, source: c.source, createdAt: c.created_at })),
      new Map(products.map((p: any) => [p.id, p.title]))
    );
    for (const p of byProduct.values()) {
      const c = unitCostFor(index, p.id, null, today);
      if (c.status === "missing") continue;
      if (p.costs.length) p.currentPrice = c.unitCostSek;
      else p.modelPrice = c.unitCostSek;
    }
    const initialFilter = ["missing", "uncertain", "verified"].includes(String(sp.status)) ? (sp.status as "missing" | "uncertain" | "verified") : "all";
    content = <PurchaseCostsEditor products={[...byProduct.values()]} today={today} initialFilter={initialFilter} />;
  }

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Kostnader" backHref="/admin" backLabel="Startsida" subtitle="Annons- och inköpskostnader och Shopify-avgifter som vinsten på startsidan räknas med." />
      <div className="adm-card mb-4 overflow-hidden [&>nav]:border-b-0">
        <IndexTabs
          basePath="/admin/kostnader"
          sp={sp}
          label="Kostnadstyp"
          match={["tab"]}
          keep={[]}
          tabs={[
            { label: "Annonskostnad", params: { tab: undefined } },
            { label: "Inköpspriser", params: { tab: "inkop" } },
            { label: "Shopify-avgift", params: { tab: "avgifter" } },
          ]}
        />
      </div>
      {content}
    </div>
  );
}
