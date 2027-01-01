"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { bulkFulfillOrders } from "@/app/admin/(authenticated)/orders/actions/bulk-fulfillment";
import { hideOrders, unhideOrders } from "@/app/admin/(authenticated)/orders/actions/hide";
import { financialStatusLabel, fulfillmentStatusLabel, STATUS_TONE_CLASSES } from "@/lib/admin/order-status-labels";
import type { AdminLocale } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { confirmAction, toast } from "./confirm-dialog";
import { IconX } from "./icons";

export type OrderRow = {
  id: string;
  order_number: string;
  created_at: string;
  email: string | null;
  total_price: number | null;
  currency_code: string;
  financial_status: string | null;
  fulfillment_status: string | null;
  source: "shopify" | "stripe" | "manual";
  cancelled_at?: string | null;
  customerName: string | null;
  itemCount?: number;
  carrier?: string | null;
  isTestOrder?: boolean;
};

const PROVIDER_LABEL: Record<OrderRow["source"], string> = { shopify: "Shopify", stripe: "Webbutik", manual: "Manuell" };

function formatMoney(amount: number | null, currency: string) {
  if (amount == null) return "—";
  return `${new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 0 }).format(Math.round(amount))} ${currency === "SEK" ? "kr" : currency}`;
}

/** "Idag 14:05", "Igår 09:12", "3 dec. 14:05", "3 dec. 2025" -- how Shopify dates its order list. */
function formatWhen(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  // Always Stockholm time, so the server render (UTC on Vercel) and the browser agree.
  const tz = "Europe/Stockholm";
  const dayKey = (x: Date) => x.toLocaleDateString("sv-SE", { timeZone: tz }); // YYYY-MM-DD
  const time = d.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const dayDiff = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(d))) / 86400000);
  if (dayDiff === 0) return `Idag ${time}`;
  if (dayDiff === 1) return `Igår ${time}`;
  if (dayKey(d).slice(0, 4) === dayKey(now).slice(0, 4)) return `${d.toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: tz })} ${time}`;
  return d.toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric", timeZone: tz });
}

const TZ = "Europe/Stockholm";
const dayKey = (iso: string | Date) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ }); // YYYY-MM-DD

/** Day heading for the grouped list: "Måndag 7/12" (with the year when it is not this year). */
function dayHeading(key: string, locale: AdminLocale) {
  const d = new Date(`${key}T12:00:00Z`);
  const weekday = d.toLocaleDateString(locale === "zh" ? "zh-CN" : "sv-SE", { weekday: "long", timeZone: "UTC" });
  const [y, m, day] = key.split("-").map(Number);
  const thisYear = Number(dayKey(new Date()).slice(0, 4));
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${day}/${m}${y !== thisYear ? ` ${y}` : ""}`;
}

/** "Idag" / "Igår" next to the heading of today's and yesterday's groups. */
function relativeDay(key: string, locale: AdminLocale) {
  const diff = Math.round((Date.parse(dayKey(new Date())) - Date.parse(key)) / 86400000);
  if (diff === 0) return locale === "zh" ? "今天" : "Idag";
  if (diff === 1) return locale === "zh" ? "昨天" : "Igår";
  return null;
}

const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

/** Consecutive orders of the same (Stockholm) day, in list order. */
function groupByDay(orders: OrderRow[]) {
  const groups: { key: string; orders: OrderRow[] }[] = [];
  for (const o of orders) {
    const key = dayKey(o.created_at);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.orders.push(o);
    else groups.push({ key, orders: [o] });
  }
  return groups;
}

function StatusBadge({ tone, label }: { tone: keyof typeof STATUS_TONE_CLASSES; label: string }) {
  return <span className={STATUS_TONE_CLASSES[tone]}>{label}</span>;
}

/** Fulfillment-staff labels come from the i18n dictionary; everything else is Swedish. */
function fulfillmentLabel(status: string | null, mode: "full" | "fulfillment", locale: AdminLocale) {
  const base = fulfillmentStatusLabel(status);
  // No i18n key for "not required" (cancelled/digital orders): show the plain label rather than
  // "Unfulfilled", which would invite staff to ship it.
  if (mode === "full" || status === "FULFILLMENT_NOT_REQUIRED") return base;
  const key =
    status === "FULFILLED"
      ? "orders.status.FULFILLED"
      : status === "PARTIALLY_FULFILLED" || status === "IN_PROGRESS"
        ? "orders.status.PARTIALLY_FULFILLED"
        : "orders.status.UNFULFILLED";
  return { ...base, label: t(locale, key) };
}

function isInteractive(target: EventTarget | null) {
  return target instanceof Element && !!target.closest("a, button, input, label, select, textarea");
}

/**
 * The order list: a dense table from 768px up (whole row clickable, checkbox column for bulk
 * actions) and a card list on phones with a "Välj" selection mode, so bulk fulfil/hide/export are
 * available on every screen size. Bulk actions live in a bar pinned to the bottom of the screen
 * that stays reachable however far the list is scrolled.
 *
 * mode="fulfillment" is the restricted fulfillment_staff view: no prices, payment status, e-mail or
 * channel, and bulk fulfilment as the only action (the same Server Action, which re-checks the role).
 */
export function OrdersTable({
  orders,
  total,
  mode = "full",
  locale = "sv",
  viewingHidden = false,
  returnQuery = "",
  emptyState,
  groupByDate = false,
}: {
  orders: OrderRow[];
  /** Matching orders across all pages (the list itself holds one page). */
  total?: number;
  mode?: "full" | "fulfillment";
  locale?: AdminLocale;
  viewingHidden?: boolean;
  returnQuery?: string;
  emptyState?: React.ReactNode;
  /** List is in date order: put the orders under a heading per day ("Måndag 7/12"). */
  groupByDate?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [isPending, startTransition] = useTransition();
  const full = mode === "full";
  const groups = useMemo(() => (groupByDate ? groupByDay(orders) : [{ key: "", orders }]), [groupByDate, orders]);
  // Inside a day group the date is in the heading, so a row only needs the time.
  const when = (iso: string) => (groupByDate ? formatTime(iso) : formatWhen(iso));
  const columnCount = full ? 10 : 6;

  // Drop selections that left the list (page change, filter change, rows hidden by an action).
  const idsKey = useMemo(() => orders.map((o) => o.id).join(","), [orders]);
  useEffect(() => {
    const present = new Set(idsKey.split(","));
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => present.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [idsKey]);

  const href = (id: string) => `/admin/orders/${id}${returnQuery ? `?from=${encodeURIComponent(returnQuery)}` : ""}`;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
    setSelectMode(false);
  }

  async function bulkFulfill() {
    const n = selected.size;
    const ok = await confirmAction({
      title: full ? `Markera ${n} ${n === 1 ? "order" : "ordrar"} som fulfilled?` : `${t(locale, "orders.bulkFulfill")} (${n})`,
      message: full
        ? "Alla återstående artiklar markeras som skickade, utan spårningsnummer. Shopify-ordrar skapas även som leveranser i Shopify. Kunden får leveransmejlet först när spårningsnummer läggs till."
        : undefined,
      confirmLabel: t(locale, "orders.bulkFulfill"),
      cancelLabel: full ? "Avbryt" : locale === "zh" ? "取消" : "Avbryt",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await bulkFulfillOrders(Array.from(selected));
      if (!result.ok) {
        toast(result.error, { error: true });
        return;
      }
      toast(
        `${result.fulfilled} ${t(locale, "orders.fulfilledToast")}${result.skipped.length ? `, ${result.skipped.length} ${t(locale, "orders.skipped")}` : ""}`,
      );
      clearSelection();
      router.refresh();
    });
  }

  async function bulkHide() {
    const n = selected.size;
    const ok = await confirmAction({
      title: `Ta bort ${n} ${n === 1 ? "order" : "ordrar"} från listan?`,
      message: "Ordrarna flyttas till fliken Borttagna och kan återställas när som helst. Betalningar, bokföring och kunddata påverkas inte.",
      confirmLabel: "Ta bort från listan",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await hideOrders(Array.from(selected));
      if (!result.ok) return void toast(result.error, { error: true });
      toast(`${result.count} ${result.count === 1 ? "order borttagen" : "ordrar borttagna"} från listan`);
      clearSelection();
      router.refresh();
    });
  }

  function bulkUnhide() {
    startTransition(async () => {
      const result = await unhideOrders(Array.from(selected));
      if (!result.ok) return void toast(result.error, { error: true });
      toast(`${result.count} ${result.count === 1 ? "order återställd" : "ordrar återställda"}`);
      clearSelection();
      router.refresh();
    });
  }

  const allSelected = orders.length > 0 && selected.size === orders.length;
  const someSelected = selected.size > 0 && !allSelected;

  if (orders.length === 0) {
    return <>{emptyState ?? <p className="px-4 py-12 text-center text-[13px] text-gray-500">{t(locale, "orders.empty")}</p>}</>;
  }

  return (
    <>
      {/* ---------------------------------------------------------------- phones: card list */}
      <div className="md:hidden">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2 text-[13px]">
          {selectMode ? (
            <label className="flex min-h-[2.25rem] items-center gap-2.5 font-medium text-gray-700">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected;
                }}
                onChange={(e) => setSelected(e.target.checked ? new Set(orders.map((o) => o.id)) : new Set())}
                className="h-5 w-5"
              />
              {selected.size > 0 ? `${selected.size} ${t(locale, "orders.selected")}` : t(locale, "common.selectAll")}
            </label>
          ) : (
            <span className="text-gray-500">
              {total ?? orders.length} {t(locale, "orders.count")}
            </span>
          )}
          <button type="button" onClick={() => (selectMode ? clearSelection() : setSelectMode(true))} className="adm-btn-plain min-h-[2.25rem] px-1">
            {selectMode ? t(locale, "common.done") : t(locale, "common.select")}
          </button>
        </div>
        {groups.map((g) => (
          <section key={g.key || "all"} aria-label={g.key ? dayHeading(g.key, locale) : undefined}>
            {g.key && <DayHeading dayKey={g.key} locale={locale} className="border-b border-gray-200 px-4 py-2" />}
            <ul className="divide-y divide-gray-100 border-b border-gray-100 last:border-b-0">
              {g.orders.map((o) => {
                const financial = financialStatusLabel(o.financial_status, o.cancelled_at);
                const fulfillment = fulfillmentLabel(o.fulfillment_status, mode, locale);
                const checked = selected.has(o.id);
                const body = (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-1.5 font-semibold text-gray-900">
                        <span className="truncate">{o.order_number}</span>
                        {o.isTestOrder && <span className="adm-badge adm-badge-warning">Test</span>}
                      </span>
                      {full ? (
                        <span className="flex-shrink-0 font-semibold tabular-nums text-gray-900">{formatMoney(o.total_price, o.currency_code)}</span>
                      ) : (
                        <span className="flex-shrink-0 text-xs text-gray-500">{when(o.created_at)}</span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[13px] text-gray-600">
                      {[o.customerName || (full ? o.email : null) || "—", o.itemCount != null ? `${o.itemCount} ${t(locale, "orders.items")}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone={fulfillment.tone} label={fulfillment.label} />
                      {full && <StatusBadge tone={financial.tone} label={financial.label} />}
                      {full && <span className="ml-auto text-xs text-gray-500">{when(o.created_at)}</span>}
                    </div>
                    {full && (o.carrier || o.source !== "stripe") && (
                      <div className="mt-1.5 text-xs text-gray-500">{[o.carrier, PROVIDER_LABEL[o.source]].filter(Boolean).join(" · ")}</div>
                    )}
                  </>
                );
                return (
                  <li key={o.id} className={checked ? "bg-[#f1f6fe]" : undefined}>
                    {selectMode ? (
                      <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
                        <input type="checkbox" checked={checked} onChange={() => toggle(o.id)} className="mt-0.5 h-5 w-5 flex-shrink-0" />
                        <div className="min-w-0 flex-1">{body}</div>
                      </label>
                    ) : (
                      <Link href={href(o.id)} prefetch={false} className="block px-4 py-3 active:bg-gray-50">
                        {body}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {/* ---------------------------------------------------------------- tablet/desktop: table */}
      <div className="adm-scroll-x hidden md:block">
        <table className="adm-table">
          <thead>
            <tr>
              <th className="w-10">
                <input
                  type="checkbox"
                  aria-label={t(locale, "common.selectAll")}
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  onChange={(e) => setSelected(e.target.checked ? new Set(orders.map((o) => o.id)) : new Set())}
                  className="h-4 w-4"
                />
              </th>
              <th>{t(locale, "orders.col.order")}</th>
              <th>{groupByDate ? (locale === "zh" ? "时间" : "Tid") : t(locale, "orders.col.date")}</th>
              <th>{t(locale, "orders.col.customer")}</th>
              {full && <th className="hidden xl:table-cell">Kanal</th>}
              {full && <th className="text-right">Summa</th>}
              {full && <th>Betalning</th>}
              <th>{full ? "Fulfillment" : t(locale, "orders.col.status")}</th>
              <th className="hidden lg:table-cell">{full ? "Artiklar" : t(locale, "orders.col.items")}</th>
              {full && <th className="hidden xl:table-cell">Transportör</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => [
              g.key && (
                <tr key={`day-${g.key}`} className="adm-table-group">
                  <td colSpan={columnCount}>
                    <DayHeading dayKey={g.key} locale={locale} />
                  </td>
                </tr>
              ),
              ...g.orders.map((o) => {
                const financial = financialStatusLabel(o.financial_status, o.cancelled_at);
                const fulfillment = fulfillmentLabel(o.fulfillment_status, mode, locale);
                const checked = selected.has(o.id);
                return (
                  <tr
                    key={o.id}
                    aria-selected={checked}
                    onClick={(e) => {
                      if (isInteractive(e.target)) return;
                      if (e.metaKey || e.ctrlKey) window.open(href(o.id), "_blank");
                      else router.push(href(o.id));
                    }}
                    className="cursor-pointer"
                  >
                    <td>
                      <input type="checkbox" aria-label={`Välj ${o.order_number}`} checked={checked} onChange={() => toggle(o.id)} className="h-4 w-4" />
                    </td>
                    <td className="whitespace-nowrap">
                      <Link href={href(o.id)} prefetch={false} className="inline-flex items-center gap-1.5 font-semibold text-gray-900 hover:underline">
                        {o.order_number}
                        {o.isTestOrder && <span className="adm-badge adm-badge-warning">Test</span>}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap text-gray-600">{when(o.created_at)}</td>
                    <td className="max-w-[220px] truncate text-gray-900">
                      {o.customerName || (full ? o.email : null) || <span className="text-gray-400">{full ? "Ingen kund" : "—"}</span>}
                    </td>
                    {full && <td className="hidden whitespace-nowrap text-gray-600 xl:table-cell">{PROVIDER_LABEL[o.source]}</td>}
                    {full && <td className="whitespace-nowrap text-right tabular-nums text-gray-900">{formatMoney(o.total_price, o.currency_code)}</td>}
                    {full && (
                      <td className="whitespace-nowrap">
                        <StatusBadge tone={financial.tone} label={financial.label} />
                      </td>
                    )}
                    <td className="whitespace-nowrap">
                      <StatusBadge tone={fulfillment.tone} label={fulfillment.label} />
                    </td>
                    <td className="hidden whitespace-nowrap text-gray-600 lg:table-cell">
                      {o.itemCount ?? 0} {o.itemCount === 1 ? "artikel" : "artiklar"}
                    </td>
                    {full && <td className="hidden whitespace-nowrap text-gray-600 xl:table-cell">{o.carrier ?? "—"}</td>}
                  </tr>
                );
              }),
            ])}
          </tbody>
        </table>
      </div>

      {/* ---------------------------------------------------------------- bulk action bar */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pl-[var(--adm-sidebar-w,15rem)]">
          <div
            role="toolbar"
            aria-label="Massåtgärder"
            className="flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-xl bg-[#1a1a1a] p-2 pl-3 text-[13px] text-white shadow-2xl"
          >
            <span className="mr-auto font-medium">
              {selected.size} {t(locale, "orders.selected")}
            </span>
            {!viewingHidden && (
              <button type="button" onClick={bulkFulfill} disabled={isPending} className="adm-btn adm-btn-sm">
                {isPending ? "…" : t(locale, "orders.bulkFulfill")}
              </button>
            )}
            {full && (
              <a href={`/api/admin/orders/export?ids=${Array.from(selected).join(",")}`} className="adm-btn adm-btn-sm">
                Exportera
              </a>
            )}
            {full &&
              (viewingHidden ? (
                <button type="button" onClick={bulkUnhide} disabled={isPending} className="adm-btn adm-btn-sm">
                  {isPending ? "Återställer…" : "Återställ"}
                </button>
              ) : (
                <button type="button" onClick={bulkHide} disabled={isPending} className="adm-btn adm-btn-sm text-[#c70a24]">
                  Ta bort
                </button>
              ))}
            <button
              type="button"
              onClick={clearSelection}
              aria-label={t(locale, "common.clearSelection")}
              title={t(locale, "common.clearSelection")}
              className="flex h-8 w-8 items-center justify-center rounded-md text-gray-300 hover:bg-white/10 hover:text-white"
            >
              <IconX size={18} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function DayHeading({ dayKey: key, locale, className = "" }: { dayKey: string; locale: AdminLocale; className?: string }) {
  const rel = relativeDay(key, locale);
  return (
    <h3 className={`flex items-baseline gap-2 bg-[#f7f7f7] text-[13px] font-semibold text-gray-900 ${className}`}>
      {dayHeading(key, locale)}
      {rel && <span className="text-xs font-normal text-gray-500">{rel}</span>}
    </h3>
  );
}
