import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { PageHeader, Pagination, pageHref } from "@/components/admin/ui";
import { paymentLabels, STATUS_TONE_CLASSES } from "@/lib/admin/order-status-labels";

export const dynamic = "force-dynamic";
export const metadata = { title: "Betalningar" };

const PAGE_SIZE = 50;

function formatSek(amount: number | null) {
  if (amount == null) return "—";
  return `${Math.round(amount).toLocaleString("sv-SE")} kr`;
}
function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

export default async function AdminPaymentsSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number((Array.isArray(sp.page) ? sp.page[0] : sp.page) || "1") || 1);

  const supabase = await createAuthServerClient();

  const { data: payments, count } = await supabase
    .from("payments")
    .select("id, kind, status, gateway, amount, currency_code, processed_at, stripe_payment_intent_id, orders(id, order_number)", { count: "exact" })
    .order("processed_at", { ascending: false, nullsFirst: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const total = count ?? 0;
  const hasNextPage = page * PAGE_SIZE < total;
  const checkoutEnabled = process.env.NEXT_PUBLIC_CHECKOUT_ENABLED === "true";

  const rows = (payments ?? []).map((p: any) => ({ ...p, labels: paymentLabels(p.kind, p.status, p.gateway) }));
  const offset = (page - 1) * PAGE_SIZE;
  const rangeLabel = total > 0 ? `${offset + 1}–${Math.min(offset + rows.length, total)} av ${total}` : null;

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Betalningar" backHref="/admin/settings" backLabel="Tillbaka till inställningar" />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="adm-card adm-card-pad">
          <h2 className="adm-card-title mb-2">Betalleverantör</h2>
          <span className="adm-badge adm-badge-dot adm-badge-success">Shopify Checkout</span>
          <p className="mt-2 text-xs text-gray-600">Stripe är inte längre kopplat. Äldre Stripe-betalningar visas nedan och återbetalas i Stripe Dashboard.</p>
        </section>
        <section className="adm-card adm-card-pad">
          <h2 className="adm-card-title mb-2">Kassa</h2>
          <span className={checkoutEnabled ? "adm-badge adm-badge-dot adm-badge-success" : "adm-badge adm-badge-dot"}>{checkoutEnabled ? "Aktiverad" : "Avaktiverad"}</span>
          <p className="mt-2 text-xs text-gray-600">Styrs av driftmiljöns inställning NEXT_PUBLIC_CHECKOUT_ENABLED och kan inte ändras här.</p>
        </section>
      </div>

      <section className="adm-card overflow-hidden">
        <div className="adm-card-header">
          <h2 className="adm-card-title">Transaktioner</h2>
          <span className="text-xs text-gray-500">{total.toLocaleString("sv-SE")} st</span>
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-[13px] text-gray-500">Inga betalningar ännu.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((p: any) => {
              const inner = (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[13px] font-semibold text-gray-900">{p.orders?.order_number ?? "Ingen order"}</span>
                      <span className={STATUS_TONE_CLASSES[p.labels.status.tone as keyof typeof STATUS_TONE_CLASSES]}>{p.labels.status.label}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-gray-600">
                      {p.labels.kind}
                      {p.labels.gateway && ` · ${p.labels.gateway}`} · {formatDate(p.processed_at)}
                    </div>
                  </div>
                  <span className={`flex-shrink-0 text-[13px] tabular-nums ${p.kind?.toLowerCase() === "refund" ? "text-gray-600" : "text-gray-900"}`}>
                    {p.kind?.toLowerCase() === "refund" ? "−" : ""}
                    {formatSek(p.amount)}
                  </span>
                </>
              );
              return (
                <li key={p.id}>
                  {p.orders ? (
                    <Link href={`/admin/orders/${p.orders.id}`} prefetch={false} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
                      {inner}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 px-4 py-2.5">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <Pagination prevHref={page > 1 ? pageHref("/admin/settings/payments", sp, page - 1) : null} nextHref={hasNextPage ? pageHref("/admin/settings/payments", sp, page + 1) : null} label={rangeLabel} />
    </div>
  );
}
