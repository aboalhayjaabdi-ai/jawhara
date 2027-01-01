import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getDashboardMetrics, getDashboardTasks, resolveRange, type DashboardRange } from "@/lib/admin/analytics";
import { getProfitReport } from "@/lib/profit/report";
import { ProfitKpis, CostOverview } from "@/components/admin/profit/profit-overview";
import { ProfitChart } from "@/components/admin/profit/profit-chart";
import { ORDERS_TO_FULFILL_QUERY } from "@/lib/admin/orders-filters";
import { DateRangePicker } from "@/components/admin/date-range-picker";
import { PageHeader, Card, Banner } from "@/components/admin/ui";
import { IconChevronRight, IconOrders, IconInventory, IconCheck } from "@/components/admin/icons";
import { isRestrictedRole } from "@/lib/admin/permissions";

export const metadata = { title: "Startsida" };

function formatSek(amount: number) {
  return `${Math.round(amount).toLocaleString("sv-SE")} kr`;
}

function greeting() {
  // Swedish time, not the server's UTC clock.
  const hour = Number(new Date().toLocaleString("sv-SE", { hour: "2-digit", hour12: false, timeZone: "Europe/Stockholm" }));
  if (hour < 10) return "God morgon";
  if (hour < 17) return "God dag";
  return "God kväll";
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  // The dashboard shows sales/financial totals -- outside the restricted "fulfillment_staff"
  // role's allowed sections (orders + products only, see lib/admin/permissions.ts). middleware.ts
  // already redirects direct URL hits away from "/admin" for this role; this covers the one case
  // that can't (logging in / navigating to the bare root from inside the app).
  const admin = await requireAdmin();
  if (isRestrictedRole(admin.role)) redirect("/admin/orders");

  const { range: rangeParam, from, to } = await searchParams;

  const RANGES: DashboardRange[] = ["today", "yesterday", "7d", "30d", "month", "lastmonth", "all", "custom"];
  const range: DashboardRange = RANGES.includes(rangeParam as DashboardRange) ? (rangeParam as DashboardRange) : "today";
  const bounds = resolveRange(range, from, to);

  const [metrics, tasks, profit] = await Promise.all([
    getDashboardMetrics(range, from, to),
    getDashboardTasks(),
    getProfitReport({ start: range === "all" ? null : bounds.start, end: bounds.end }).catch((err: unknown) => {
      console.error("profit report failed", err);
      return null;
    }),
  ]);

  const firstName = admin.email?.split("@")[0] ?? "";
  const breakdownTiles = [
    { label: "Bruttoförsäljning", value: formatSek(metrics.grossSales) },
    { label: "Rabatter", value: `−${formatSek(metrics.discounts)}` },
    { label: "Returer", value: `−${formatSek(metrics.returns)}` },
    { label: "Nettoförsäljning", value: formatSek(metrics.netSales) },
    { label: "Frakt betald av kunder", value: formatSek(metrics.shipping) },
    { label: "Moms", value: formatSek(metrics.tax) },
    { label: "Återkommande kunder", value: metrics.returningCustomers.toLocaleString("sv-SE") },
    { label: "Nya kunder", value: metrics.newCustomers.toLocaleString("sv-SE") },
  ];

  const todo = [
    tasks.unfulfilledCount > 0 && {
      href: `/admin/orders?${ORDERS_TO_FULFILL_QUERY}`,
      icon: <IconOrders size={18} />,
      text: `${tasks.unfulfilledCount} ${tasks.unfulfilledCount === 1 ? "order" : "ordrar"} att fulfill`,
    },
    tasks.lowStockCount > 0 && {
      href: "/admin/products/inventory",
      icon: <IconInventory size={18} />,
      text: `${tasks.lowStockCount} ${tasks.lowStockCount === 1 ? "variant" : "varianter"} med 5 eller färre i lager`,
    },
  ].filter(Boolean) as { href: string; icon: React.ReactNode; text: string }[];

  return (
    <div className="adm-page-wide">
      <PageHeader title="Startsida" subtitle={`${greeting()}${firstName ? `, ${firstName}` : ""}! Här är läget för Jawhara.`} actions={<DateRangePicker current={range} from={from} to={to} />} />

      {profit ? (
        <ProfitKpis report={profit} />
      ) : (
        <Banner tone="critical" className="mb-4" title="Vinsten kunde inte beräknas">
          Kostnadstabellerna saknas eller kunde inte läsas. Kör databasmigreringarna 0067 och 0068 (se docs/vinstberakning.md).
        </Banner>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="flex flex-col gap-4">
          {profit && (
            <>
              <Card title="Omsättning och vinst">
                <ProfitChart data={profit.series} bucket={profit.bucket} />
              </Card>
              <CostOverview report={profit} />
            </>
          )}

          <Card title="Försäljningsöversikt">
            <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
              {breakdownTiles.map((tile) => (
                <div key={tile.label}>
                  <dt className="text-xs text-gray-600">{tile.label}</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-gray-900">{tile.value}</dd>
                </div>
              ))}
            </dl>
            <p className="adm-help mt-4">Sessioner och konverteringsgrad visas när Meta Pixel/GA4 är anslutet. Ingen spårning finns ännu, så inga påhittade siffror visas.</p>
          </Card>
        </div>

        <div className="order-first flex flex-col gap-4 lg:order-none">
          <Card title="Att göra" padded={false}>
            {todo.length > 0 ? (
              <ul className="divide-y divide-gray-100">
                {todo.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className="flex items-center gap-3 px-4 py-3 text-[13px] font-medium text-gray-900 hover:bg-gray-50 md:px-5">
                      <span className="text-gray-600">{item.icon}</span>
                      <span className="flex-1">{item.text}</span>
                      <IconChevronRight size={16} className="text-gray-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-2 px-4 py-4 text-[13px] text-gray-600 md:px-5">
                <IconCheck size={18} className="text-[#0c5132]" /> Inget att göra just nu.
              </div>
            )}
          </Card>

          {tasks.lowStock.length > 0 && (
            <Card
              title="Lågt lager"
              padded={false}
              actions={
                <Link href="/admin/products/inventory" className="adm-link text-[13px] font-medium">
                  Visa alla ({tasks.lowStockCount})
                </Link>
              }
            >
              <ul className="divide-y divide-gray-100">
                {tasks.lowStock.map((v) => (
                  <li key={v.variantId}>
                    <Link href={`/admin/products/${v.productId}?variant=${v.variantId}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] hover:bg-gray-50 md:px-5">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-gray-900">{v.title}</span>
                        {v.option && <span className="block truncate text-xs text-gray-500">{v.option}</span>}
                      </span>
                      <span className={`adm-badge flex-shrink-0 ${v.quantity <= 0 ? "adm-badge-critical" : "adm-badge-warning"}`}>{v.quantity <= 0 ? "Slut" : `${v.quantity} kvar`}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
