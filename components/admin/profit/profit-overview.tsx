import Link from "next/link";
import type { ProfitReport } from "@/lib/profit/calc";
import { sek, pct } from "@/lib/profit/format";
import { Banner, Card } from "@/components/admin/ui";

type Report = ProfitReport & { adsConfigured: boolean; feesConfigured?: boolean };

function figures(report: Report) {
  const t = report.totals;
  const profitTone = t.profit >= 0 ? "text-[#0c5132]" : "text-[#c70a24]";

  const headlineTiles = [
    { label: "Beräknad vinst", value: sek(t.profit), cls: profitTone },
    { label: "Omsättning", value: sek(t.revenue), sub: t.refunded > 0 ? `efter ${sek(t.refunded)} återbetalt` : null },
    { label: "Totala kostnader", value: sek(t.costs) },
    { label: "Vinstmarginal", value: pct(t.margin), cls: t.margin === null ? "" : profitTone },
  ];
  const secondaryTiles = [
    { label: "Beställningar", value: t.orders.toLocaleString("sv-SE") },
    { label: "Snittordervärde", value: t.aov === null ? "–" : sek(t.aov) },
    { label: "ROAS", value: t.roas === null ? "–" : `${t.roas.toLocaleString("sv-SE", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}×`, sub: "omsättning / annonser" },
  ];
  const costRows = [
    { label: "Inköp", value: t.purchase, color: "#303030" },
    { label: "Frakt", value: t.freight, color: "#8a8a8a" },
    { label: "Annonser", value: t.ads, color: "#c9c9c9" },
    { label: "Shopify-avgifter", value: t.fees, color: "#e3e3e3" },
    { label: "Valutaavgift", value: t.currencyFees, color: "#f1f1f1" },
  ];
  const missingProducts = [...new Set(report.missing.map((m) => m.title))];
  return { t, profitTone, headlineTiles, secondaryTiles, costRows, missingProducts };
}

/** Warnings and key figures at the top of the dashboard. */
export function ProfitKpis({ report }: { report: Report }) {
  const { t, headlineTiles, secondaryTiles, missingProducts } = figures(report);
  return (
    <>
      {t.missingUnits > 0 && (
        <Banner
          tone="warning"
          className="mb-4"
          title={`${t.missingUnits} ${t.missingUnits === 1 ? "såld produkt saknar" : "sålda produkter saknar"} inköpspris (${t.missingOrders} ${t.missingOrders === 1 ? "order" : "ordrar"})`}
          action={
            <Link href="/admin/kostnader?tab=inkop&status=missing" className="adm-btn">
              Ange inköpspriser
            </Link>
          }
        >
          Deras inköp ingår inte, så vinsten är för hög. {missingProducts.slice(0, 4).join(", ")}
          {missingProducts.length > 4 ? ` och ${missingProducts.length - 4} till.` : "."}
        </Banner>
      )}
      {!report.adsConfigured && (
        <Banner
          tone="info"
          className="mb-4"
          title="Ingen annonskostnad är angiven"
          action={
            <Link href="/admin/kostnader" className="adm-btn">
              Ange annonskostnad
            </Link>
          }
        >
          Välj från vilket datum 500 kr per dag gäller, så räknas annonserna med i vinsten.
        </Banner>
      )}

      {report.feesConfigured === false && (
        <Banner
          tone="info"
          className="mb-4"
          title="Ingen Shopify-avgift är angiven"
          action={
            <Link href="/admin/kostnader?tab=avgifter" className="adm-btn">
              Ange avgift
            </Link>
          }
        >
          Ange Shopifys avgift per order (procent + fast belopp), så dras den från vinsten.
        </Banner>
      )}

      {/* Key figures: profit first. 2×2 on phones, one row on desktop. */}
      <section aria-label="Nyckeltal" className="adm-card mb-3 grid grid-cols-2 overflow-hidden lg:grid-cols-4">
        {headlineTiles.map((tile, i) => (
          <div
            key={tile.label}
            className={`px-4 py-3 md:px-5 md:py-4 ${i % 2 === 1 ? "border-l border-gray-100" : ""} ${i >= 2 ? "border-t border-gray-100 lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}
          >
            <div className="text-[13px] font-medium text-gray-600">{tile.label}</div>
            <div className={`mt-1 text-lg font-semibold tabular-nums md:text-xl ${tile.cls || "text-gray-900"}`}>{tile.value}</div>
            {tile.sub && <div className="mt-0.5 text-xs text-gray-500">{tile.sub}</div>}
          </div>
        ))}
      </section>
      <section aria-label="Försäljning" className="adm-card mb-4 grid grid-cols-3 overflow-hidden">
        {secondaryTiles.map((tile, i) => (
          <div key={tile.label} className={`px-3 py-2.5 md:px-5 md:py-3 ${i > 0 ? "border-l border-gray-100" : ""}`}>
            <div className="truncate text-xs font-medium text-gray-600">{tile.label}</div>
            <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-gray-900 md:text-base">{tile.value}</div>
            {tile.sub && <div className="hidden text-[11px] text-gray-500 sm:block">{tile.sub}</div>}
          </div>
        ))}
      </section>
    </>
  );
}

/** Purchase / freight / ads, with their share of the costs. */
export function CostOverview({ report }: { report: Report }) {
  const { t, costRows } = figures(report);
  return (
    <Card
      title="Kostnadsöversikt"
      actions={
        <Link href="/admin/kostnader" className="adm-link text-[13px] font-medium">
          Ändra kostnader
        </Link>
      }
    >
      <div className="mb-3 flex h-2.5 overflow-hidden rounded-full bg-gray-100" aria-hidden>
        {t.costs > 0 && costRows.map((c) => <div key={c.label} style={{ width: `${(c.value / t.costs) * 100}%`, background: c.color }} className="border-r-2 border-white last:border-r-0" />)}
      </div>
      <dl className="space-y-1.5 text-[13px]">
        {costRows.map((c) => (
          <div key={c.label} className="flex items-center justify-between gap-4">
            <dt className="flex items-center gap-2 text-gray-600">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />
              {c.label}
              {c.label === "Inköp" && t.uncertainUnits > 0 && <span className="text-xs text-gray-500">({t.uncertainUnits} st osäkra)</span>}
            </dt>
            <dd className="tabular-nums text-gray-900">
              {sek(c.value)} <span className="ml-1 inline-block w-12 text-right text-xs text-gray-500">{t.costs > 0 ? pct(c.value / t.costs) : "–"}</span>
            </dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t border-gray-100 pt-2 font-semibold text-gray-900">
          <dt>Totala kostnader</dt>
          <dd className="tabular-nums">
            {sek(t.costs)} <span className="ml-1 inline-block w-12" />
          </dd>
        </div>
      </dl>
      <p className="adm-help mt-3">
        Omsättning = betalda ordrar minus återbetalningar. Inköp = 1688-pris inkl. frakt inom Kina. Frakt = frakt från Kina enligt fraktreglerna (146/70/82/58 RMB, +5 %, 1,54 kr). Annonser = kostnad
        per dag. Shopify-avgifter = procent + fast belopp per order via Shopify Payments. Valutaavgift = procent av varje order.
      </p>
    </Card>
  );
}
