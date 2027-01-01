import Link from "next/link";

export const INVENTORY_REASON_LABEL: Record<string, string> = {
  sale: "Försäljning",
  cancellation: "Avbruten order",
  return_restock: "Returnerat (återlagt)",
  manual_adjustment: "Manuell justering",
  received_stock: "Mottaget lager",
  damaged: "Skadat/kasserat",
  correction: "Rättelse",
  initial_import: "Initial import",
};

export type InventoryMovementItem = {
  id: string;
  createdAt: string;
  delta: number;
  resultingQuantity: number | null;
  reason: string;
  note: string | null;
  orderId: string | null;
  orderNumber: string | null;
  /** Main line: product title (store-wide view) or variant label (product view). */
  title: string;
  titleHref?: string | null;
  subtitle?: string | null;
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

/** One stock-ledger entry per row: what changed, why, linked order, and the resulting quantity. */
export function InventoryMovementList({ items, empty = "Ingen lagerhistorik ännu." }: { items: InventoryMovementItem[]; empty?: string }) {
  if (items.length === 0) return <p className="px-4 py-10 text-center text-[13px] text-gray-500">{empty}</p>;
  return (
    <ul className="divide-y divide-gray-100">
      {items.map((m) => (
        <li key={m.id} className="flex items-start gap-3 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-gray-900">
              {m.titleHref ? (
                <Link href={m.titleHref} prefetch={false} className="hover:underline">
                  {m.title}
                </Link>
              ) : (
                m.title
              )}
              {m.subtitle && <span className="font-normal text-gray-500"> · {m.subtitle}</span>}
            </div>
            <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-gray-500">
              <span>{INVENTORY_REASON_LABEL[m.reason] ?? m.reason}</span>
              {m.orderNumber && (
                <>
                  <span aria-hidden="true">·</span>
                  {m.orderId ? (
                    <Link href={`/admin/orders/${m.orderId}`} prefetch={false} className="adm-link">
                      {m.orderNumber}
                    </Link>
                  ) : (
                    <span>{m.orderNumber}</span>
                  )}
                </>
              )}
              <span aria-hidden="true">·</span>
              <time dateTime={m.createdAt}>{formatDate(m.createdAt)}</time>
            </div>
            {m.note && <div className="mt-0.5 break-words text-xs text-gray-600">{m.note}</div>}
          </div>
          <div className="flex-shrink-0 text-right">
            <div className={`text-[13px] font-semibold tabular-nums ${m.delta > 0 ? "text-[#0c5132]" : m.delta < 0 ? "text-[#8e0b21]" : "text-gray-700"}`}>
              {m.delta > 0 ? `+${m.delta}` : m.delta}
            </div>
            {m.resultingQuantity !== null && <div className="text-xs tabular-nums text-gray-500">→ {m.resultingQuantity}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}
