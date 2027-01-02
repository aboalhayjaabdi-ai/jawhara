import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { requireAdmin } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { parseOrdersListFilters, getAdjacentOrderIds } from "@/lib/admin/orders-filters";
import { financialStatusLabel, fulfillmentStatusLabel, shipmentStatusLabel, paymentLabels, STATUS_TONE_CLASSES } from "@/lib/admin/order-status-labels";
import { OrderNotesCard } from "@/components/admin/order-notes-card";
import { FulfillmentForm } from "@/components/admin/fulfillment-form";
import { FulfillmentEditControls } from "@/components/admin/fulfillment-edit-controls";
import { RefundForm } from "@/components/admin/refund-form";
import { CancelOrderButton } from "@/components/admin/cancel-order-button";
import { OrderHideButton } from "@/components/admin/order-hide-button";
import { ReturnForm } from "@/components/admin/return-form";
import { OrderActivityTimeline } from "@/components/admin/order-activity-timeline";
import { getOrderItemImages } from "@/lib/order-images";
import { normalizeVariantTitle } from "@/lib/variant-title";
import { Popover } from "@/components/admin/popover";
import { CopyButton } from "@/components/admin/copy-button";
import { formatPhoneInternational } from "@/lib/admin/phone";
import { Banner } from "@/components/admin/ui";
import { IconChevronLeft, IconChevronUp, IconChevronDown, IconPrint, IconDots, IconEmail, IconPhone, IconExternal } from "@/components/admin/icons";
import { escapeLike } from "@/lib/like";
import { Suspense } from "react";
import { OrderEmailCard } from "@/components/admin/email/order-email-card";
import { OrderProfitSection } from "@/components/admin/profit/order-profit-section";
import { isRestrictedRole } from "@/lib/admin/permissions";
import { supabaseService } from "@/lib/supabase/service-client";
import { canRoleSeeOrder } from "@/lib/admin/staff-orders";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order" };

function formatMoney(amount: number | null, currency: string) {
  if (amount == null) return "—";
  const n = Number(amount);
  return `${new Intl.NumberFormat("sv-SE", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n)} ${currency === "SEK" ? "kr" : currency}`;
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

const CARD_HEADER = "flex items-center justify-between gap-3 px-4 pt-3.5 md:px-5";

const FULFILLMENT_STATUS_LABEL: Record<string, "orders.status.FULFILLED" | "orders.status.PARTIALLY_FULFILLED" | "orders.status.UNFULFILLED"> = {
  FULFILLED: "orders.status.FULFILLED",
  PARTIALLY_FULFILLED: "orders.status.PARTIALLY_FULFILLED",
  UNFULFILLED: "orders.status.UNFULFILLED",
};

export default async function AdminOrderDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const { id } = await params;
  const { from } = await searchParams;
  const admin = await requireAdmin();
  const isFulfillmentStaff = isRestrictedRole(admin.role);
  const locale = admin.locale;
  // Restricted roles get no database access with their own session (is_admin() is admin-only,
  // migration 0098); the server reads for them and strips prices and totals before rendering.
  const supabase = (isFulfillmentStaff ? supabaseService : await createAuthServerClient()) as unknown as Awaited<ReturnType<typeof createAuthServerClient>>;

  const { data: order } = await supabase
    .from("orders")
    .select(
      "id, order_number, email, phone, currency_code, financial_status, fulfillment_status, subtotal_price, total_shipping, total_tax, total_discounts, total_price, note, tags, cancelled_at, cancel_reason, processed_at, created_at, shopify_id, stripe_checkout_session_id, source, shipping_address_id, customer_id, hidden_at, is_test_order, customers(first_name, last_name, email, phone)"
    )
    .eq("id", id)
    .maybeSingle();

  // Freight staff only reach paid orders, also by direct link.
  if (!order || !canRoleSeeOrder(admin.role, order)) notFound();
  const orderId = order.id;

  const [{ data: items }, { data: payments }, { data: fulfillments }, { data: refunds }, { data: shippingAddress }, { data: chinaTracking }] = await Promise.all([
    supabase
      .from("order_items")
      .select(
        "id, title, sku, quantity, unit_price, discounted_unit_price, fulfilled_quantity, refunded_quantity, variant_id, product_id, image_url, image_is_variant_specific, variant_title_snapshot, product_variants(title)"
      )
      .eq("order_id", order.id),
    isFulfillmentStaff
      ? Promise.resolve({ data: [] as any[] })
      : supabase.from("payments").select("id, kind, status, gateway, amount, currency_code, processed_at, stripe_payment_intent_id").eq("order_id", order.id),
    supabase
      .from("fulfillments")
      .select(
        "id, status, tracking_number, tracking_url, tracking_company, created_at, shopify_id, shopify_fulfillment_id, shopify_sync_error, tracking_cache(tracking_api_registered_at)"
      )
      .eq("order_id", order.id),
    isFulfillmentStaff ? Promise.resolve({ data: [] as any[] }) : supabase.from("refunds").select("id, amount, reason, created_at, kind").eq("order_id", order.id),
    order.shipping_address_id
      ? supabase
          .from("addresses")
          .select("first_name, last_name, address1, address2, city, province, zip, country, phone")
          .eq("id", order.shipping_address_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // Chinese domestic tracking numbers (migration 0076): shown to freight staff only, never in the
    // owner's own admin view and never to customers.
    isFulfillmentStaff
      ? supabase.from("china_tracking").select("id, order_item_id, tracking_number").eq("order_id", order.id).order("created_at")
      : Promise.resolve({ data: [] as { id: string; order_item_id: string; tracking_number: string }[] }),
  ]);

  // Prefers each item's immutable snapshot (frozen at order-sync time, see migration 0041) --
  // only items synced before that mechanism existed (image_url never populated) fall back to a
  // live lookup, so this page always shows exactly what every transactional email for the same
  // order item shows (lib/email/build-line-items.ts uses the identical preference order).
  const needingLiveLookup = (items ?? []).filter((i) => i.image_url == null);
  const liveImages = needingLiveLookup.length
    ? await getOrderItemImages(needingLiveLookup.map((i) => ({ id: i.id, variantId: i.variant_id, productId: i.product_id })))
    : {};
  const itemImages: Record<string, { imageUrl: string | null; isVariantSpecific: boolean }> = {};
  for (const i of items ?? []) {
    itemImages[i.id] =
      i.image_url != null ? { imageUrl: i.image_url, isVariantSpecific: !!i.image_is_variant_specific } : liveImages[i.id] ?? { imageUrl: null, isVariantSpecific: false };
  }

  const currencyCode = order.currency_code;
  const customer = order.customers as any;
  const customerName = customer ? [customer.first_name, customer.last_name].filter(Boolean).join(" ") : null;
  const provider = order.source === "shopify" ? "Shopify" : order.source === "stripe" ? "Stripe" : "Manuell";

  // Guest orders (the vast majority -- customer_id is only ever set for Shopify-imported orders)
  // can still resolve to a real customer profile by email, read-only, purely for navigation. Not
  // offered to fulfillment_staff (no customer-section access), so skip the extra query for it.
  let linkedCustomerId: string | null = order.customer_id;
  let matchedCustomerName: string | null = null;
  if (!isFulfillmentStaff && !linkedCustomerId && order.email) {
    const { data: matchedCustomer } = await supabase.from("customers").select("id, first_name, last_name").ilike("email", escapeLike(order.email)).maybeSingle();
    linkedCustomerId = matchedCustomer?.id ?? null;
    matchedCustomerName = matchedCustomer ? [matchedCustomer.first_name, matchedCustomer.last_name].filter(Boolean).join(" ") || null : null;
  }

  const unfulfilledItems = (items ?? [])
    .filter((i) => i.quantity - i.fulfilled_quantity > 0)
    .map((i) => ({ id: i.id, title: i.title, sku: i.sku, remaining: i.quantity - i.fulfilled_quantity }));
  const returnableItems = (items ?? []).map((i) => ({ id: i.id, title: i.title, quantity: i.quantity }));
  const alreadyRefunded = (refunds ?? []).reduce((sum, r) => sum + Number(r.amount), 0);
  const refundableAmount = Math.max(0, Number(order.total_price) - alreadyRefunded);
  const backHref = from ? `/admin/orders?${from}` : "/admin/orders";

  // Up/down prev-next navigation, respecting the same filters/sort the admin was viewing the list
  // under (carried via `from`) -- so paging through orders from a filtered/sorted view stays
  // consistent with what's actually above/below the current order in that same list.
  const listFilters = parseOrdersListFilters(from ? Object.fromEntries(new URLSearchParams(from)) : {});
  // Same as the list page: no channel/carrier filters, staff always on the paid, active list.
  listFilters.carrier = undefined;
  listFilters.provider = undefined;
  if (isFulfillmentStaff) {
    listFilters.view = "active";
    listFilters.paidOnly = true;
    listFilters.status = undefined;
  }
  const { prevId, nextId } = await getAdjacentOrderIds(order.id, listFilters);
  const navHref = (targetId: string) => `/admin/orders/${targetId}${from ? `?from=${encodeURIComponent(from)}` : ""}`;

  const fulfillmentLabel = fulfillmentStatusLabel(order.fulfillment_status);
  const financialLabel = financialStatusLabel(order.financial_status, order.cancelled_at);
  const staffFulfillmentText = FULFILLMENT_STATUS_LABEL[order.fulfillment_status ?? ""] ? t(locale, FULFILLMENT_STATUS_LABEL[order.fulfillment_status ?? ""]) : fulfillmentLabel.label;
  const phone = customer?.phone ?? order.phone ?? shippingAddress?.phone ?? null;
  const email = customer?.email ?? order.email ?? null;
  // Who the order is for: the customer account, else the profile matched by e-mail, else the recipient.
  const recipientName = shippingAddress ? [shippingAddress.first_name, shippingAddress.last_name].filter(Boolean).join(" ") || null : null;
  const displayName = customerName || matchedCustomerName || recipientName;
  const addressLines = shippingAddress
    ? [
        [shippingAddress.first_name, shippingAddress.last_name].filter(Boolean).join(" "),
        shippingAddress.address1,
        shippingAddress.address2,
        [shippingAddress.zip, shippingAddress.city].filter(Boolean).join(" "),
        shippingAddress.province,
        shippingAddress.country,
      ].filter((l): l is string => !!l && l.trim() !== "")
    : [];
  // Fulfillment staff copy the address straight into the carrier's form: name, address and the
  // recipient's phone with country code (+46…) in one block.
  const staffPhone = formatPhoneInternational(shippingAddress?.phone ?? phone);
  const staffAddressLines = staffPhone && addressLines.length > 0 ? [...addressLines, staffPhone] : addressLines;
  const totalQuantity = (items ?? []).reduce((sum, i) => sum + i.quantity, 0);

  // Each purchased line: image, title, variant, SKU, quantity x unit price and line total. Links to
  // the admin product page with the exact purchased variant (?variant=<id>) highlighted there. A
  // deleted product (order_items.product_id is set null, never cascaded) renders as plain text.
  const ItemRow = ({ item, showPrice }: { item: NonNullable<typeof items>[number]; showPrice: boolean }) => {
    const variantTitle = normalizeVariantTitle(item.variant_title_snapshot ?? (item.product_variants as any)?.title);
    const image = itemImages[item.id];
    const href = item.product_id ? `/admin/products/${item.product_id}${item.variant_id ? `?variant=${item.variant_id}` : ""}` : null;
    const unit = item.discounted_unit_price ?? item.unit_price;
    const discounted = item.discounted_unit_price != null && Number(item.discounted_unit_price) < Number(item.unit_price);
    const fulfilledAll = item.fulfilled_quantity >= item.quantity;
    const china = (chinaTracking ?? []).filter((c) => c.order_item_id === item.id);
    return (
      <li className="flex gap-3 px-4 py-3 md:px-5">
        <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50 sm:h-16 sm:w-16">
          {image?.imageUrl ? (
            <Image src={image.imageUrl} alt="" fill sizes="64px" className="object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] leading-3 text-gray-400">{t(locale, "order.noImage")}</div>
          )}
        </div>
        <div className="min-w-0 flex-1 text-[13px]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {href ? (
                <Link href={href} className="font-medium text-gray-900 hover:underline">
                  {item.title}
                </Link>
              ) : (
                <span className="font-medium text-gray-900">{item.title}</span>
              )}
              {variantTitle && <div className="text-gray-600">{variantTitle}</div>}
              {item.sku && <div className="text-xs text-gray-500">SKU: {item.sku}</div>}
              {!href && <div className="mt-0.5 text-xs italic text-gray-500">{t(locale, "order.productDeleted")}</div>}
            </div>
            {showPrice && <div className="flex-shrink-0 font-medium tabular-nums text-gray-900">{formatMoney(unit * item.quantity, currencyCode)}</div>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-gray-600">
            <span className={item.quantity > 1 ? "font-semibold text-gray-900" : undefined}>
              {showPrice ? (
                <>
                  {discounted && <s className="mr-1 text-gray-400">{formatMoney(item.unit_price, currencyCode)}</s>}
                  {formatMoney(unit, currencyCode)} × {item.quantity}
                </>
              ) : (
                <>
                  {t(locale, "order.qty")}: {item.quantity}
                </>
              )}
            </span>
            {item.fulfilled_quantity > 0 && !fulfilledAll && (
              <span className="adm-badge">
                {item.fulfilled_quantity} {t(locale, "fulfillment.remaining")} {item.quantity} {t(locale, "orders.status.FULFILLED").toLowerCase()}
              </span>
            )}
            {showPrice && item.refunded_quantity > 0 && <span className="adm-badge">{item.refunded_quantity} återbetald</span>}
          </div>
          {isFulfillmentStaff && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md border border-[#a9c8f0] bg-[#f0f6fe] px-2 py-1">
              <span className="text-[12px] font-semibold text-[#1f4f8f]">{t(locale, "order.chinaTracking")}:</span>
              {china.length > 0 ? (
                china.map((c) => (
                  <span key={c.id} className="select-all font-mono text-[13px] font-semibold text-[#12355f]">
                    {c.tracking_number}
                  </span>
                ))
              ) : (
                <span className="text-[13px] text-gray-400">—</span>
              )}
            </div>
          )}
        </div>
      </li>
    );
  }

  // Header: back to the list (keeping its filters), the order number with its status badges, and
  // previous/next order in that same list so a queue can be worked through without going back.
  const Header = ({ staff }: { staff: boolean }) => {
    const navBtn = "adm-btn-icon";
    return (
      <div className="mb-4 sm:mb-5">
        <div className="flex items-start gap-1.5">
          <Link href={backHref} aria-label={staff ? t(locale, "order.back") : "Tillbaka till ordrar"} className="adm-btn-icon -ml-1.5 flex-shrink-0">
            <IconChevronLeft />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="adm-page-title">{order.order_number}</h1>
              {!staff && <span className={STATUS_TONE_CLASSES[financialLabel.tone]}>{financialLabel.label}</span>}
              <span className={STATUS_TONE_CLASSES[fulfillmentLabel.tone]}>{staff ? staffFulfillmentText : fulfillmentLabel.label}</span>
              {order.is_test_order && <span className="adm-badge adm-badge-warning">Testorder</span>}
              {!staff && order.hidden_at && <span className="adm-badge adm-badge-critical">Borttagen från listan</span>}
            </div>
            <div className="mt-0.5 text-[13px] text-gray-500">
              {formatDate(order.created_at)}
              {!staff && <> · {provider === "Stripe" ? "Webbutik (Stripe)" : provider}</>}
            </div>
          </div>
          <div className="flex flex-shrink-0 items-center gap-0.5">
            {prevId ? (
              <Link href={navHref(prevId)} aria-label={t(locale, "order.prev")} title={t(locale, "order.prev")} className={navBtn}>
                <IconChevronUp />
              </Link>
            ) : (
              <span aria-hidden className={`${navBtn} cursor-default text-gray-300 hover:bg-transparent`}>
                <IconChevronUp />
              </span>
            )}
            {nextId ? (
              <Link href={navHref(nextId)} aria-label={t(locale, "order.next")} title={t(locale, "order.next")} className={navBtn}>
                <IconChevronDown />
              </Link>
            ) : (
              <span aria-hidden className={`${navBtn} cursor-default text-gray-300 hover:bg-transparent`}>
                <IconChevronDown />
              </span>
            )}
          </div>
        </div>

        {!staff && (
          <div className="mt-3 flex flex-wrap items-center gap-2 sm:pl-8">
            <Link href={`/admin/print/orders/${orderId}/packing-slip`} target="_blank" prefetch={false} className="adm-btn">
              <IconPrint size={16} />
              Skriv ut följesedel
            </Link>
            {order.source !== "shopify" && <RefundForm orderId={order.id} maxAmount={refundableAmount} currency={order.currency_code} />}
            <ReturnForm orderId={order.id} items={returnableItems} />
            <Popover
              title="Fler åtgärder"
              align="left"
              keepMounted
              closeOnClick
              panelClassName="sm:w-56 sm:p-1.5"
              label={
                <>
                  Fler åtgärder
                  <IconDots size={16} />
                </>
              }
            >
              <div className="flex flex-col gap-0.5">
                <OrderHideButton orderId={order.id} hidden={!!order.hidden_at} className="adm-menu-item" />
                {!order.cancelled_at && <CancelOrderButton orderId={order.id} className="adm-menu-item text-[#c70a24]" />}
              </div>
            </Popover>
          </div>
        )}
      </div>
    );
  }

  const itemsCard = (showPrice: boolean) => (
    <section className="adm-card overflow-hidden">
      <div className={CARD_HEADER}>
        <h2 className="adm-card-title">
          {t(locale, "order.items")} <span className="font-normal text-gray-500">({totalQuantity})</span>
        </h2>
      </div>
      <ul className="mt-2 divide-y divide-gray-100 border-t border-gray-100">
        {(items ?? []).map((item) => (
          <ItemRow key={item.id} item={item} showPrice={showPrice} />
        ))}
        {(items ?? []).length === 0 && <li className="px-5 py-6 text-center text-[13px] text-gray-500">{t(locale, "order.noItems")}</li>}
      </ul>
    </section>
  );

  const shipmentsCard = (staff: boolean) =>
    (fulfillments ?? []).length > 0 && (
      <section className="adm-card overflow-hidden">
        <div className={CARD_HEADER}>
          <h2 className="adm-card-title">
            {t(locale, "order.shipments")} <span className="font-normal text-gray-500">({(fulfillments ?? []).length})</span>
          </h2>
        </div>
        <ul className="mt-2 divide-y divide-gray-100 border-t border-gray-100">
          {(fulfillments ?? []).map((f) => {
            const st = shipmentStatusLabel(f.status);
            const syncNote = f.shopify_id
              ? "Synkad till Shopify"
              : f.shopify_sync_error
                ? `Shopify-synk misslyckades: ${f.shopify_sync_error}`
                : order.source === "shopify"
                  ? "Inte synkad till Shopify"
                  : null;
            return (
              <li key={f.id} className="px-4 py-3 text-[13px] md:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={STATUS_TONE_CLASSES[st.tone]}>
                    {staff ? (f.status === "CANCELLED" ? st.label : t(locale, "orders.status.FULFILLED")) : st.label}
                  </span>
                  <span className="text-xs text-gray-500">{formatDate(f.created_at)}</span>
                </div>
                {f.tracking_number ? (
                  <div className="mt-1.5 flex items-center gap-1">
                    <span className="text-gray-500">{f.tracking_company || t(locale, "order.trackingNumber")}:</span>
                    {!staff ? (
                      <a
                        href={`https://t.17track.net/sv#nums=${encodeURIComponent(f.tracking_number)}`}
                        target="_blank"
                        rel="noreferrer"
                        title="Spåra på 17TRACK"
                        className="adm-link inline-flex min-w-0 items-center gap-1 font-medium"
                      >
                        <span className="truncate">{f.tracking_number}</span>
                        <IconExternal size={14} />
                      </a>
                    ) : (
                      <span className="min-w-0 truncate font-medium text-gray-900">{f.tracking_number}</span>
                    )}
                    <CopyButton value={f.tracking_number} label={t(locale, "order.copy")} copiedLabel={t(locale, "order.copied")} />
                  </div>
                ) : (
                  !staff && <div className="mt-1.5 text-gray-500">Inget spårningsnummer ännu</div>
                )}
                {!staff && (f.tracking_number || syncNote) && (
                  <div className="mt-1 text-xs text-gray-500">
                    {[
                      f.tracking_number ? ((f as any).tracking_cache?.tracking_api_registered_at ? "Registrerad hos 17TRACK" : "Inte registrerad hos 17TRACK") : null,
                      syncNote,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}
                {!staff && f.shopify_sync_error && (
                  <div className="mt-2">
                    <Banner tone="critical">Shopify-synk misslyckades: {f.shopify_sync_error}</Banner>
                  </div>
                )}
                {/* Fulfillment staff can add a missing number (e.g. after a bulk "mark as fulfilled"), nothing else. */}
                {f.status !== "CANCELLED" && (!staff || !f.tracking_number) && (
                  <FulfillmentEditControls
                    fulfillmentId={f.id}
                    orderId={order.id}
                    currentTrackingNumber={f.tracking_number}
                    locale={staff ? locale : "sv"}
                    canCancel={!staff}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );

  const addressBlock = (staff: boolean) => {
    const lines = staff ? staffAddressLines : addressLines;
    return shippingAddress && (
      <div className="border-t border-gray-100 px-4 py-3 md:px-5">
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-gray-900">{t(locale, "order.shippingAddress")}</h3>
          <CopyButton value={lines.join("\n")} label={t(locale, "order.copy")} copiedLabel={t(locale, "order.copied")} />
        </div>
        <address className="text-[13px] not-italic leading-5 text-gray-700">
          {lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </address>
        {!staff && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLines.slice(1).join(", "))}`}
            target="_blank"
            rel="noreferrer"
            className="adm-link mt-1 inline-flex items-center gap-1 text-xs"
          >
            Visa på karta <IconExternal size={12} />
          </a>
        )}
      </div>
    );
  };

  if (isFulfillmentStaff) {
    return (
      <div className="adm-page">
        <Header staff />
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-5">
          <div className="contents lg:flex lg:flex-col lg:gap-5">
            <div className="order-1 lg:order-none">{itemsCard(false)}</div>
            <div className="order-2 empty:hidden lg:order-none">
              {!order.cancelled_at ? (
                <FulfillmentForm orderId={order.id} items={unfulfilledItems} locale={locale} />
              ) : (
                <Banner tone="warning">{t(locale, "order.alreadyCancelled")}</Banner>
              )}
            </div>
            <div className="order-4 empty:hidden lg:order-none">{shipmentsCard(true)}</div>
          </div>
          <div className="contents lg:flex lg:flex-col lg:gap-5">
            <section className="adm-card order-3 overflow-hidden lg:order-none">
              <div className="px-4 py-3 md:px-5">
                <h2 className="adm-card-title mb-1">{t(locale, "order.customer")}</h2>
                <div className="text-[13px] text-gray-900">{displayName || t(locale, "order.guest")}</div>
                {staffPhone && (
                  <a href={`tel:${staffPhone}`} className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-gray-700 hover:underline">
                    <IconPhone size={14} /> {staffPhone}
                  </a>
                )}
              </div>
              {addressBlock(true)}
            </section>
          </div>
        </div>
      </div>
    );
  }

  const discounts = Number(order.total_discounts ?? 0);
  return (
    <div className="adm-page">
      <Header staff={false} />

      {order.cancelled_at && (
        <Banner tone="warning" title={`Ordern avbröts ${formatDate(order.cancelled_at)}`} className="mb-4">
          {order.cancel_reason ? `Anledning: ${order.cancel_reason}` : "Ingen anledning angavs."}
        </Banner>
      )}

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* On phones both columns dissolve (display: contents) into one list ordered by order-N: the
            customer and address come right after the items, before payment history. */}
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="order-1 lg:order-none">{itemsCard(true)}</div>
          {!order.cancelled_at && unfulfilledItems.length > 0 && (
            <div className="order-2 lg:order-none">
              <FulfillmentForm orderId={order.id} items={unfulfilledItems} locale={locale} />
            </div>
          )}
          {(fulfillments ?? []).length > 0 && <div className="order-4 lg:order-none">{shipmentsCard(false)}</div>}

          <section className="adm-card order-5 overflow-hidden lg:order-none">
            <div className={CARD_HEADER}>
              <h2 className="adm-card-title flex items-center gap-2">
                Betalning
                <span className={STATUS_TONE_CLASSES[financialLabel.tone]}>{financialLabel.label}</span>
              </h2>
            </div>
            <dl className="space-y-1.5 px-4 pb-3 pt-3 text-[13px] md:px-5">
              <div className="flex justify-between gap-4">
                <dt className="text-gray-600">
                  Delsumma <span className="text-gray-500">· {totalQuantity} {totalQuantity === 1 ? "artikel" : "artiklar"}</span>
                </dt>
                <dd className="tabular-nums text-gray-900">{formatMoney(order.subtotal_price, order.currency_code)}</dd>
              </div>
              {discounts > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-gray-600">Rabatt</dt>
                  <dd className="tabular-nums text-gray-900">−{formatMoney(discounts, order.currency_code)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-gray-600">Frakt</dt>
                <dd className="tabular-nums text-gray-900">{formatMoney(order.total_shipping, order.currency_code)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-gray-600">Moms (ingår)</dt>
                <dd className="tabular-nums text-gray-900">{formatMoney(order.total_tax, order.currency_code)}</dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-gray-100 pt-2 text-sm font-semibold text-gray-900">
                <dt>Totalt</dt>
                <dd className="tabular-nums">{formatMoney(order.total_price, order.currency_code)}</dd>
              </div>
              {alreadyRefunded > 0 && (
                <>
                  <div className="flex justify-between gap-4">
                    <dt className="text-gray-600">Återbetalt</dt>
                    <dd className="tabular-nums text-gray-900">−{formatMoney(alreadyRefunded, order.currency_code)}</dd>
                  </div>
                  <div className="flex justify-between gap-4 font-semibold text-gray-900">
                    <dt>Nettobelopp</dt>
                    <dd className="tabular-nums">{formatMoney(Number(order.total_price) - alreadyRefunded, order.currency_code)}</dd>
                  </div>
                </>
              )}
            </dl>

            {(payments ?? []).length > 0 && (
              <div className="border-t border-gray-100 px-4 py-3 md:px-5">
                <h3 className="mb-1.5 text-xs font-semibold text-gray-600">Transaktioner</h3>
                <ul className="space-y-1.5">
                  {(payments ?? []).map((p) => {
                    const pl = paymentLabels(p.kind, p.status, p.gateway);
                    return (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[13px]">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="text-gray-900">{pl.kind}</span>
                          <span className="truncate text-gray-500">{[pl.gateway ?? provider, p.processed_at ? formatDate(p.processed_at) : null].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          {pl.status.tone !== "neutral" && <span className={STATUS_TONE_CLASSES[pl.status.tone]}>{pl.status.label}</span>}
                          <span className="tabular-nums text-gray-900">{formatMoney(p.amount, p.currency_code ?? order.currency_code)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {(refunds ?? []).length > 0 && (
              <div className="border-t border-gray-100 px-4 py-3 md:px-5">
                <h3 className="mb-1.5 text-xs font-semibold text-gray-600">Återbetalningar</h3>
                <ul className="space-y-1.5">
                  {(refunds ?? []).map((r) => (
                    <li key={r.id} className="flex items-start justify-between gap-3 text-[13px]">
                      <div className="min-w-0">
                        <div className="text-gray-900">{r.reason || (r.kind === "full" ? "Full återbetalning" : r.kind === "partial" ? "Delvis återbetalning" : "Återbetalning")}</div>
                        <div className="text-xs text-gray-500">{formatDate(r.created_at)}</div>
                      </div>
                      <div className="tabular-nums text-gray-900">−{formatMoney(r.amount, order.currency_code)}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {order.source === "shopify" && refundableAmount > 0 && (
              <div className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500 md:px-5">
                Ordern kommer från Shopify: återbetalningar görs i Shopify Admin och syns här automatiskt när Shopify har bekräftat dem.
              </div>
            )}
          </section>

          <div className="order-7 lg:order-none">
            <Suspense fallback={<section className="adm-card px-4 py-3.5 text-[13px] text-gray-500 md:px-5">Hämtar e-post…</section>}>
              <OrderEmailCard order={{ id: order.id, email: order.email ?? null, cancelled_at: order.cancelled_at, customerName: displayName || null, hasShipments: (fulfillments ?? []).length > 0 }} />
            </Suspense>
          </div>

          <div className="order-8 lg:order-none">
            <OrderActivityTimeline orderId={order.id} />
          </div>
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <section className="adm-card order-3 overflow-hidden lg:order-none">
            <div className="px-4 py-3 md:px-5">
              <h2 className="adm-card-title mb-1.5">Kund</h2>
              {linkedCustomerId ? (
                <Link href={`/admin/customers/${linkedCustomerId}`} className="adm-link text-[13px] font-medium">
                  {displayName || "Visa kundprofil"}
                </Link>
              ) : (
                <div className="text-[13px] text-gray-900">
                  {displayName || "Gäst"}
                  <span className="block text-xs text-gray-500">Inget kundkonto</span>
                </div>
              )}
            </div>
            <div className="border-t border-gray-100 px-4 py-3 md:px-5">
              <h3 className="mb-1 text-[13px] font-semibold text-gray-900">Kontaktuppgifter</h3>
              {email ? (
                <div className="flex items-center gap-1">
                  <a href={`mailto:${email}`} className="adm-link flex min-w-0 items-center gap-1.5 text-[13px]">
                    <IconEmail size={14} className="flex-shrink-0" />
                    <span className="truncate">{email}</span>
                  </a>
                  <CopyButton value={email} label="Kopiera e-post" />
                </div>
              ) : (
                <div className="text-[13px] text-gray-500">Ingen e-postadress</div>
              )}
              {phone ? (
                <div className="mt-0.5 flex items-center gap-1">
                  <a href={`tel:${phone}`} className="adm-link flex items-center gap-1.5 text-[13px]">
                    <IconPhone size={14} />
                    {phone}
                  </a>
                  <CopyButton value={phone} label="Kopiera telefonnummer" />
                </div>
              ) : (
                <div className="mt-0.5 text-[13px] text-gray-500">Inget telefonnummer</div>
              )}
            </div>
            {addressBlock(false)}
          </section>

          {!isFulfillmentStaff && (
            <div className="order-5 lg:order-none">
              <Suspense fallback={<section className="adm-card px-4 py-3.5 text-[13px] text-gray-500 md:px-5">Beräknar vinst…</section>}>
                <OrderProfitSection orderId={order.id} />
              </Suspense>
            </div>
          )}

          <div className="order-6 lg:order-none">
            <OrderNotesCard orderId={order.id} initialNote={order.note} initialTags={order.tags ?? []} />
          </div>
        </div>
      </div>
    </div>
  );
}
