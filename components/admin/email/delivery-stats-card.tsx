import type { DeliveryStats, DeliveryTiming, Dist, Segment } from "@/lib/email/system/delivery-stats";

const d = (x: number | null) => (x == null ? "–" : `${String(x).replace(".", ",")} d`);
const cell = (v: Dist, k: "avg" | "median" | "p90") => d(v[k]);

function Rows({ name, s }: { name: string; s: Segment }) {
  return (
    <tr className="border-t border-gray-100">
      <td className="py-1.5 pr-2 font-medium">{name}</td>
      <td className="px-2 text-right">{s.orderToDelivered.n}</td>
      <td className="px-2 text-right">{cell(s.orderToShipped, "avg")}</td>
      <td className="px-2 text-right">{cell(s.shippedToFirstScan, "avg")}</td>
      <td className="px-2 text-right">{cell(s.gapBetweenUpdates, "avg")}</td>
      <td className="px-2 text-right">{cell(s.shippedToDelivered, "avg")}</td>
      <td className="px-2 text-right">{cell(s.orderToDelivered, "avg")}</td>
      <td className="px-2 text-right">{cell(s.orderToDelivered, "median")}</td>
      <td className="pl-2 text-right">{cell(s.orderToDelivered, "p90")}</td>
    </tr>
  );
}

function Table({ title, rows }: { title: string; rows: Array<[string, Segment]> }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <p className="mb-1 mt-3 text-xs font-semibold text-gray-700">{title}</p>
      <table className="w-full min-w-[640px] text-[12px]">
        <thead className="text-left text-gray-500">
          <tr>
            <th className="pr-2 font-normal" />
            <th className="px-2 text-right font-normal">Levererade</th>
            <th className="px-2 text-right font-normal">Beställning → skickat</th>
            <th className="px-2 text-right font-normal">Skickat → första skanning</th>
            <th className="px-2 text-right font-normal">Mellan uppdateringar</th>
            <th className="px-2 text-right font-normal">Skickat → levererat</th>
            <th className="px-2 text-right font-normal">Beställning → levererat</th>
            <th className="px-2 text-right font-normal">Median</th>
            <th className="pl-2 text-right font-normal">9 av 10 inom</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([n, s]) => (
            <Rows key={n} name={n} s={s} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DeliveryStatsCard({ stats, timings }: { stats: DeliveryStats | null; timings: Array<[string, DeliveryTiming]> }) {
  if (!stats) return <p className="text-[13px] text-gray-600">Statistiken räknas fram vid nästa körning av e-postworkern (inom 5 minuter) och sedan en gång per dygn.</p>;
  const sorted = (o: Record<string, Segment>) => Object.entries(o).sort((a, b) => b[1].orderToDelivered.n - a[1].orderToDelivered.n);
  return (
    <div className="space-y-2 text-[13px]">
      <p className="text-xs text-gray-600">
        Alla ordrar i systemet, uppdateras automatiskt en gång per dygn (senast {new Date(stats.computedAt).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm", dateStyle: "short", timeStyle: "short" })}). Tider i kalenderdagar (d), snitt om inget annat anges. Leveransmejlens tidpunkter räknas fram härifrån.
      </p>
      <p>
        {stats.totals.orders} ordrar, varav {stats.totals.shipped} skickade och {stats.totals.delivered} fullständigt levererade enligt spårningen.
      </p>
      <Table title="Alla och per kategori" rows={[["Alla", stats.overall], ...sorted(stats.byCategory)]} />
      <Table title="Per transportör" rows={sorted(stats.byCarrier)} />
      <Table title="Per produkt (minst 10 levererade ordrar)" rows={sorted(stats.byProduct).slice(0, 15)} />
      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-semibold text-gray-700">Ordrar som inte ingår i leveranstiden ({Object.values(stats.totals.excluded).reduce((a, b) => a + b, 0)})</summary>
        <ul className="mt-1 list-disc pl-5 text-xs text-gray-600">
          {Object.entries(stats.totals.excluded).map(([k, v]) => (
            <li key={k}>
              {k}: {v}
            </li>
          ))}
        </ul>
      </details>
      <details className="mt-1" open>
        <summary className="cursor-pointer text-xs font-semibold text-gray-700">Mejlens tidpunkter just nu</summary>
        <ul className="mt-1 space-y-1 text-xs text-gray-600">
          {timings.map(([cat, t]) => (
            <li key={cat}>
              <span className="font-medium text-gray-800">{cat}:</span> behandlas efter {t.processingAfterDays} d, tar längre tid efter {t.delayedAfterDays} d, på väg-påminnelse {t.midTransitAfterDays} d efter skickat, försenad om ej levererad {t.lateAfterShippedDays} d efter skickat eller ingen spårningshändelse på {t.stalledGapDays} d, ”Har du fått ditt paket?” efter {t.deliveryCheckAfterDays} d om spårningen inte visar leverans, uthämtningspåminnelse efter {t.pickupReminderDays} d. Recension 30 d efter köp när ordern är levererad.
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
