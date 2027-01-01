import Link from "next/link";
import { notFound } from "next/navigation";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { getCustomerStats } from "@/lib/admin/customer-stats";
import { CustomerCoreForm } from "@/components/admin/customer-core-form";
import { CustomerNotesTags } from "@/components/admin/customer-notes-tags";
import { CustomerMarketingConsent } from "@/components/admin/customer-marketing-consent";
import { CustomerAddressBook, type Address } from "@/components/admin/customer-address-book";
import { CustomerActivityTimeline } from "@/components/admin/customer-activity-timeline";
import { CustomerGdprActions } from "@/components/admin/customer-gdpr-actions";
import { PageHeader } from "@/components/admin/ui";
import { financialStatusLabel, fulfillmentStatusLabel, STATUS_TONE_CLASSES } from "@/lib/admin/order-status-labels";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kund" };

function formatSek(amount: number) {
  return `${Math.round(amount).toLocaleString("sv-SE")} kr`;
}
function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", timeZone: "Europe/Stockholm" });
}

export default async function AdminCustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createAuthServerClient();

  const { data: customer } = await supabase
    .from("customers")
    .select("id, email, first_name, last_name, phone, accepts_marketing, marketing_consent_updated_at, note, tags, source, shopify_id, anonymized_at, created_at")
    .eq("id", id)
    .maybeSingle();
  if (!customer) notFound();

  const [{ data: addresses }, stats, { data: newsletterRow }] = await Promise.all([
    supabase
      .from("addresses")
      .select("id, first_name, last_name, company, address1, address2, city, province, province_code, zip, country, country_code, phone, is_default")
      .eq("customer_id", id)
      .order("is_default", { ascending: false }),
    getCustomerStats(id),
    customer.email ? supabase.from("newsletter_subscribers").select("id").ilike("email", customer.email.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  // Orders linked to the customer record, plus guest orders placed with the same e-mail (case-
  // insensitive exact match: LIKE wildcards in the address are escaped, and the value is passed as
  // a filter argument rather than spliced into an or() expression).
  const orderColumns = "id, order_number, created_at, financial_status, fulfillment_status, total_price, currency_code, source, cancelled_at";
  const [{ data: linkedOrders }, { data: guestOrders }] = await Promise.all([
    supabaseService.from("orders").select(orderColumns).eq("customer_id", id).is("hidden_at", null),
    customer.email
      ? supabaseService
          .from("orders")
          .select(orderColumns)
          .is("customer_id", null)
          .ilike("email", customer.email.replace(/[\\%_]/g, "\\$&"))
          .is("hidden_at", null)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const orders = [...(linkedOrders ?? []), ...(guestOrders ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));

  const addressRows: Address[] = (addresses ?? []).map((a) => ({
    id: a.id,
    firstName: a.first_name,
    lastName: a.last_name,
    company: a.company,
    address1: a.address1,
    address2: a.address2,
    city: a.city,
    province: a.province,
    provinceCode: a.province_code,
    zip: a.zip,
    country: a.country,
    countryCode: a.country_code,
    phone: a.phone,
    isDefault: a.is_default,
  }));

  const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ") || customer.email || "Namnlös kund";
  const aov = stats.orderCount > 0 ? stats.totalSpent / stats.orderCount : null;
  const recentOrders = orders.slice(0, 10);

  const stat = (label: string, value: string) => (
    <div className="min-w-0 px-4 py-3">
      <div className="text-xs text-gray-600">{label}</div>
      <div className="mt-0.5 truncate text-[15px] font-semibold tabular-nums text-gray-900">{value}</div>
    </div>
  );

  return (
    <div className="adm-page">
      <PageHeader
        title={name}
        backHref="/admin/customers"
        backLabel="Tillbaka till kunder"
        badges={customer.anonymized_at && <span className="adm-badge adm-badge-warning">Anonymiserad</span>}
        subtitle={`Kund sedan ${formatDate(customer.created_at)} · ${customer.source === "shopify" ? "Importerad från Shopify" : "Skapad manuellt"}`}
      />

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="contents lg:flex lg:flex-col lg:gap-4">
          <section className="adm-card order-1 grid grid-cols-2 divide-gray-100 sm:grid-cols-4 sm:divide-x lg:order-none [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(-n+2)]:border-gray-100 sm:[&>*:nth-child(-n+2)]:border-b-0">
            {stat("Totalt köpt", formatSek(stats.totalSpent))}
            {stat("Ordrar", String(stats.orderCount))}
            {stat("Snittorder", aov != null ? formatSek(aov) : "—")}
            {stat("Senaste order", stats.lastOrderAt ? formatDate(stats.lastOrderAt) : "—")}
          </section>

          <section className="adm-card order-3 overflow-hidden lg:order-none">
            <div className="adm-card-header">
              <h2 className="adm-card-title">Ordrar</h2>
              {orders.length > recentOrders.length && <span className="text-xs text-gray-500">Visar {recentOrders.length} senaste av {orders.length}</span>}
            </div>
            {recentOrders.length === 0 ? (
              <p className="px-4 py-6 text-center text-[13px] text-gray-500">Kunden har inga ordrar ännu.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {recentOrders.map((o) => {
                  const fin = financialStatusLabel(o.financial_status, o.cancelled_at);
                  const ful = fulfillmentStatusLabel(o.fulfillment_status);
                  return (
                    <li key={o.id}>
                      <Link href={`/admin/orders/${o.id}`} prefetch={false} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 active:bg-gray-50">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-[13px] font-semibold text-gray-900">{o.order_number}</span>
                            <span className={STATUS_TONE_CLASSES[fin.tone]}>{fin.label}</span>
                            {!o.cancelled_at && <span className={STATUS_TONE_CLASSES[ful.tone]}>{ful.label}</span>}
                          </div>
                          <div className="mt-0.5 text-xs text-gray-600">{formatDate(o.created_at)}</div>
                        </div>
                        <span className="flex-shrink-0 text-[13px] tabular-nums text-gray-900">{formatSek(Number(o.total_price))}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {customer.email && orders.length > 0 && (
              <div className="border-t border-gray-100 px-4 py-2.5">
                <Link href={`/admin/orders?q=${encodeURIComponent(customer.email)}`} prefetch={false} className="adm-link text-[13px]">
                  Visa alla ordrar
                </Link>
              </div>
            )}
          </section>

          <div className="order-8 lg:order-none">
            <CustomerActivityTimeline customerId={id} orderIds={orders.map((o) => o.id)} />
          </div>
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-4">
          <div className="order-2 lg:order-none">
            <CustomerCoreForm customerId={id} initial={{ firstName: customer.first_name, lastName: customer.last_name, email: customer.email, phone: customer.phone }} />
          </div>
          <div className="order-4 lg:order-none">
            <CustomerMarketingConsent customerId={id} initialAccepts={customer.accepts_marketing} consentUpdatedAt={customer.marketing_consent_updated_at} isNewsletterSubscriber={!!newsletterRow} />
          </div>
          <div className="order-5 lg:order-none">
            <CustomerAddressBook customerId={id} initialAddresses={addressRows} />
          </div>
          <div className="order-6 flex flex-col gap-4 lg:order-none">
            <CustomerNotesTags customerId={id} initialNote={customer.note} initialTags={customer.tags ?? []} />
          </div>
          <div className="order-9 lg:order-none">
            <CustomerGdprActions customerId={id} customerLabel={name} hasOrders={stats.orderCount > 0} />
          </div>
        </div>
      </div>
    </div>
  );
}
