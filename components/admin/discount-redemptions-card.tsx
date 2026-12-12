import type { DiscountStats } from "@/lib/admin/discount-stats";
import Link from "next/link";

function formatSek(amount: number) {
  return `${Math.round(amount)} kr`;
}
function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

export function DiscountRedemptionsCard({ stats }: { stats: DiscountStats }) {
  return (
    <section className="adm-card overflow-hidden">
      <div className="adm-card-header">
        <h2 className="adm-card-title">Användning</h2>
      </div>
      <div className="grid grid-cols-2 divide-x divide-gray-100 border-b border-gray-100">
        <div className="px-4 py-3">
          <div className="text-xs text-gray-600">Antal användningar</div>
          <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-gray-900">{stats.redemptionCount}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-gray-600">Tillskriven rabattsumma</div>
          <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-gray-900">{formatSek(stats.attributedAmount)}</div>
        </div>
      </div>
      {stats.stackedOrderCount > 0 && (
        <p className="border-b border-gray-100 px-4 py-2.5 text-xs text-gray-600">
          {stats.stackedOrderCount} av ordrarna hade även en annan rabatt samtidigt. Rabattbeloppet för dem kan inte delas upp exakt och räknas därför inte in i summan.
        </p>
      )}
      {stats.redemptions.length > 0 ? (
        <ul className="divide-y divide-gray-100">
          {stats.redemptions.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/orders/${r.orderId}`} prefetch={false} className="flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-gray-50">
                <span className="font-semibold text-gray-900">{r.orderNumber ?? r.orderId.slice(0, 8)}</span>
                <span className="min-w-0 flex-1 truncate text-gray-600">{r.customerEmail ?? "Okänd kund"}</span>
                <span className="flex-shrink-0 text-xs text-gray-500">{formatDate(r.redeemedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-4 text-[13px] text-gray-500">Rabatten har inte använts ännu.</p>
      )}
    </section>
  );
}
