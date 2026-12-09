import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getDashboardMetrics, getDashboardTasks, type DashboardRange } from "@/lib/admin/analytics";
import { ORDERS_TO_FULFILL_QUERY } from "@/lib/admin/orders-filters";
import { DateRangePicker } from "@/components/admin/date-range-picker";
import { SalesTrendChart } from "@/components/admin/sales-trend-chart";
import { PageHeader, Card } from "@/components/admin/ui";
import { IconChevronRight, IconOrders, IconInventory, IconCheck } from "@/components/admin/icons";

export const metadata = { title: "Startsida" };

function formatSek(amount: number) {
  return `${Math.round(amount).toLocaleString("sv-SE")} kr`;
}

function pctChange(current: number, previous: number): string | null {
  if (previous === 0) return current > 0 ? "+100%" : null;
  const pct = ((current - previous) / previous) * 100;
  const sign = pct >= 0 ? "+" : "";
  return `${sign}${pct.toFixed(0)}%`;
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
  if (admin.role === "fulfillment_staff") redirect("/admin/orders");

  const { range: rangeParam, from, to } = await searchParams;
  const range = (rangeParam as DashboardRange) || "30d";

  const [metrics, tasks] = await Promise.all([getDashboardMetrics(range, from, to), getDashboardTasks()]);

  const firstName = admin.email?.split("@")[0] ?? "";
  const salesChange = pctChange(metrics.totalSales, metrics.previous.totalSales);
  const ordersChange = pctChange(metrics.ordersCount, metrics.previous.ordersCount);

  const headlineTiles = [
    { label: "Total försäljning", value: formatSek(metrics.totalSales), change: salesChange },
    { label: "Ordrar", value: metrics.ordersCount.toLocaleString("sv-SE"), change: ordersChange },
    { label: "Snittordervärde", value: formatSek(metrics.aov), change: null },
    { label: "Sålda produkter", value: metrics.productsSold.toLocaleString("sv-SE"), change: null },
  ];

  const breakdownTiles = [
    { label: "Bruttoförsäljning", value: formatSek(metrics.grossSales) },
    { label: "Rabatter", value: `−${formatSek(metrics.discounts)}` },
    { label: "Returer", value: `−${formatSek(metrics.returns)}` },
    { label: "Nettoförsäljning", value: formatSek(metrics.netSales) },
    { label: "Frakt", value: formatSek(metrics.shipping) },
    { label: "Moms", value: formatSek(metrics.tax) },
    { label: "Återkommande kunder", value: metrics.returningCustomers.toLocaleString("sv-SE") },
    { label: "Nya kunder", value: metrics.newCustomers.toLocaleString("sv-SE") },
  ];

  const todo = [
    tasks.unfulfilledCount > 0 && {
      href: `/admin/orders?${ORDERS_TO_FULFILL_QUERY}`,
      icon: <IconOrders size={18} />,
      text: `${tasks.unfulfilledCount} ${tasks.unfulfilledCount === 1 ? "order" : "ordrar"} att leverera`,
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

      {/* Key figures: one card, four cells (2×2 on phones). */}
      <section aria-label="Nyckeltal" className="adm-card mb-4 grid grid-cols-2 overflow-hidden lg:grid-cols-4">
        {headlineTiles.map((tile, i) => (
          <div key={tile.label} className={`px-4 py-3 md:px-5 md:py-4 ${i % 2 === 1 ? "border-l border-gray-100" : ""} ${i >= 2 ? "border-t border-gray-100 lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}>
            <div className="text-[13px] font-medium text-gray-600">{tile.label}</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
              <span className="text-lg font-semibold tabular-nums text-gray-900 md:text-xl">{tile.value}</span>
              {tile.change && (
                <span className={`text-xs font-medium ${tile.change.startsWith("+") ? "text-[#0c5132]" : "text-[#c70a24]"}`} title="Jämfört med föregående period">
                  {tile.change}
                </span>
              )}
            </div>
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="flex flex-col gap-4">
          <Card title="Försäljning över tid">
            <SalesTrendChart data={metrics.trend} />
          </Card>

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
