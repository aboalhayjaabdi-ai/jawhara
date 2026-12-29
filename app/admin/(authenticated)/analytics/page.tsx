import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getWebAnalyticsMetrics, type WebAnalyticsRange } from "@/lib/admin/web-analytics";
import { DateRangePicker } from "@/components/admin/date-range-picker";
import { VisitsTrendChart } from "@/components/admin/visits-trend-chart";
import { ConversionFunnel } from "@/components/admin/conversion-funnel";
import { PageHeader } from "@/components/admin/ui";
import { isRestrictedRole } from "@/lib/admin/permissions";

export const metadata = { title: "Webbplatsstatistik" };

const RANGE_OPTIONS: { value: WebAnalyticsRange; label: string }[] = [
  { value: "today", label: "Idag" },
  { value: "yesterday", label: "Igår" },
  { value: "7d", label: "7 dagar" },
  { value: "30d", label: "30 dagar" },
];

const TRAFFIC_SOURCE_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  google: "Google",
  direct: "Direkt",
  other: "Övrigt",
};

function formatCount(n: number) {
  return n.toLocaleString("sv-SE");
}

function formatPct(value: number, total: number) {
  return total > 0 ? `${((value / total) * 100).toFixed(0)}%` : "0%";
}

export default async function WebAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  // Behavioral + conversion data -- outside the restricted "fulfillment_staff" role's allowed
  // sections (same reasoning as the main dashboard, see app/admin/(authenticated)/page.tsx).
  // middleware.ts already blocks direct URL hits to any path outside its allowlist; this covers
  // in-app navigation to the bare section root the same way the dashboard's own guard does.
  const admin = await requireAdmin();
  if (isRestrictedRole(admin.role)) redirect("/admin/orders");

  const { range: rangeParam, from, to } = await searchParams;
  const range = (rangeParam as WebAnalyticsRange) || "30d";

  const metrics = await getWebAnalyticsMetrics(range, from, to);

  const headlineTiles = [
    { label: "Besök", value: formatCount(metrics.visits), sub: `${formatCount(metrics.uniqueVisitors)} unika besökare` },
    { label: "Produktvisningar", value: formatCount(metrics.productViews), sub: null },
    { label: "Genomförda köp", value: formatCount(metrics.purchases), sub: "Betalda ordrar från webbutiken" },
    {
      label: "Konverteringsgrad",
      value: `${metrics.conversionRate.toLocaleString("sv-SE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`,
      sub: "Köp per besök",
    },
  ];

  const secondaryTiles = [
    { label: "Lagt i varukorg", value: formatCount(metrics.addToCartSessions), sub: `${formatPct(metrics.addToCartSessions, metrics.visits)} av besöken` },
    { label: "Nått kassan", value: formatCount(metrics.checkoutSessions), sub: `${formatPct(metrics.checkoutSessions, metrics.visits)} av besöken` },
    { label: "Övergivna kassor", value: formatCount(metrics.abandonedCheckouts), sub: null },
  ];

  const funnelStages = [
    { label: "Besök", value: metrics.funnel.visits },
    { label: "Produktvisning", value: metrics.funnel.productViews },
    { label: "Varukorg", value: metrics.funnel.addToCart },
    { label: "Kassa", value: metrics.funnel.checkout },
    { label: "Köp", value: metrics.funnel.purchases },
  ];

  const totalTrafficSessions = metrics.trafficSources.reduce((sum, s) => sum + s.sessions, 0);

  const Tile = ({ t }: { t: { label: string; value: string; sub: string | null } }) => (
    <div className="bg-white px-4 py-3 md:px-5 md:py-4">
      <div className="text-[13px] font-medium text-gray-600">{t.label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums text-gray-900 md:text-xl">{t.value}</div>
      {t.sub && <div className="mt-0.5 text-xs text-gray-500">{t.sub}</div>}
    </div>
  );

  return (
    <div className="adm-page-wide">
      <PageHeader title="Webbplatsstatistik" actions={<DateRangePicker current={range} from={from} to={to} basePath="/admin/analytics" options={RANGE_OPTIONS} />} />

      <section aria-label="Nyckeltal" className="adm-card mb-4 grid grid-cols-2 gap-px overflow-hidden bg-gray-100 lg:grid-cols-4">
        {headlineTiles.map((t) => (
          <Tile key={t.label} t={t} />
        ))}
      </section>

      <section aria-label="Köpbeteende" className="adm-card mb-4 grid grid-cols-1 gap-px overflow-hidden bg-gray-100 min-[420px]:grid-cols-3">
        {secondaryTiles.map((t) => (
          <Tile key={t.label} t={t} />
        ))}
      </section>

      <div className="mb-4 adm-card adm-card-pad">
        <h2 className="mb-4 adm-card-title">Konverteringstratt</h2>
        <ConversionFunnel stages={funnelStages} />
        <p className="adm-help mt-4">
          Besök, visningar, varukorg och kassa räknas bara för besökare som har godkänt cookies. Köp räknas från alla betalda ordrar i webbutiken, så andelen köp kan bli något
          högre än den verkliga.
        </p>
      </div>

      <div className="mb-4 adm-card adm-card-pad">
        <h2 className="mb-4 adm-card-title">Besök över tid</h2>
        <VisitsTrendChart data={metrics.dailyVisits.map((d) => ({ date: d.date, visits: d.visits }))} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="adm-card adm-card-pad">
          <h2 className="mb-4 adm-card-title">Trafikkällor</h2>
          {metrics.trafficSources.length === 0 ? (
            <p className="text-[13px] text-gray-500">Inga besök under perioden.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {metrics.trafficSources.map((s) => (
                <div key={s.source}>
                  <div className="mb-1 flex items-center justify-between text-[13px]">
                    <span className="font-medium text-gray-900">{TRAFFIC_SOURCE_LABELS[s.source] ?? s.source}</span>
                    <span className="text-gray-500">
                      {formatCount(s.sessions)} <span className="text-xs text-gray-500">({formatPct(s.sessions, totalTrafficSessions)})</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-gray-100">
                    <div
                      className="h-1.5 rounded-full bg-gray-700"
                      style={{ width: `${totalTrafficSessions > 0 ? (s.sessions / totalTrafficSessions) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="adm-card adm-card-pad">
          <h2 className="mb-4 adm-card-title">Mest visade produkter</h2>
          {metrics.topProducts.length === 0 ? (
            <p className="text-[13px] text-gray-500">Inga produktvisningar under perioden.</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {metrics.topProducts.map((p) => (
                <a
                  key={p.productHandle}
                  href={`/products/${p.productHandle}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-3 py-2 text-[13px] hover:bg-gray-50"
                >
                  <span className="min-w-0 truncate font-medium text-gray-900">{p.productTitle ?? p.productHandle}</span>
                  <span className="flex-shrink-0 tabular-nums text-gray-500">{formatCount(p.views)} visningar</span>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
