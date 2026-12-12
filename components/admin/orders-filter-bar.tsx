"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { AdminLocale } from "@/lib/admin/auth";
import { t, type I18nKey } from "@/lib/admin/i18n";
import { IconFilter, IconSearch, IconX } from "./icons";

const FULFILLMENT_OPTIONS: readonly (readonly [string, I18nKey])[] = [
  ["UNFULFILLED", "orders.status.UNFULFILLED"],
  ["PARTIALLY_FULFILLED", "orders.status.PARTIALLY_FULFILLED"],
  ["FULFILLED", "orders.status.FULFILLED"],
];

function shortDate(iso: string, locale: AdminLocale) {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(locale === "zh" ? "zh-CN" : "sv-SE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * A native date input. Its empty-state hint ("åååå-mm-dd", "yyyy-mm-dd") comes from the browser's
 * own language, not the page, so for Chinese-speaking staff it is hidden while the field is empty
 * and unfocused and our own hint is drawn over it instead.
 */
function DateField({ locale, value, min, max, onChange }: { locale: AdminLocale; value: string; min?: string; max?: string; onChange: (value: string) => void }) {
  const [focused, setFocused] = useState(false);
  const ownHint = locale === "zh" && !value && !focused;
  return (
    <span className="relative block">
      <input
        type="date"
        lang={locale === "zh" ? "zh-CN" : "sv-SE"}
        value={value}
        min={min || undefined}
        max={max || undefined}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className={`adm-input adm-date-input w-full min-w-0 ${ownHint ? "adm-date-input-hint-hidden" : ""}`}
      />
      {ownHint && (
        <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">
          {t(locale, "orders.filter.datePlaceholder")}
        </span>
      )}
    </span>
  );
}

/**
 * Search + filters for the order list, the same for the owner and fulfillment staff: fulfillment
 * status, an exact day or a from/to range (Swedish calendar days, both ends included) and newest/
 * oldest first. The list is always sorted by date. The search is live (debounced; the URL is the
 * state, so results survive reload/back and can be shared), filters sit behind a "Filter" toggle
 * so the list stays visible on a phone, and every active filter shows as a removable chip.
 */
export function OrdersFilterBar({ mode = "full", locale = "sv" }: { mode?: "full" | "fulfillment"; locale?: AdminLocale }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const urlQ = searchParams.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  const [panelOpen, setPanelOpen] = useState(false);
  const lastPushed = useRef(urlQ);
  const full = mode === "full";

  // A tab click or back/forward changes q underneath the input: follow it.
  useEffect(() => {
    if (urlQ !== lastPushed.current) {
      lastPushed.current = urlQ;
      setQ(urlQ);
    }
  }, [urlQ]);

  function navigate(patch: Record<string, string | null>, replace = false) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    params.delete("page");
    const qs = params.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    startTransition(() => (replace ? router.replace(url, { scroll: false }) : router.push(url, { scroll: false })));
  }

  // Live search: 350ms after the last keystroke, replace (not push) so typing doesn't flood history.
  useEffect(() => {
    const value = q.trim();
    if (value === (lastPushed.current ?? "").trim()) return;
    const timer = setTimeout(() => {
      lastPushed.current = value;
      navigate({ q: value || null }, true);
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const get = (k: string) => searchParams.get(k) ?? "";
  const fulfillmentLabel = (v: string) => {
    const key = FULFILLMENT_OPTIONS.find(([o]) => o === v)?.[1];
    return key ? t(locale, key) : v;
  };
  const chips: { key: string; text: string; clear: Record<string, null> }[] = [];
  if (get("fulfillment")) chips.push({ key: "fulfillment", text: `${t(locale, "orders.filter.fulfillment")}: ${fulfillmentLabel(get("fulfillment"))}`, clear: { fulfillment: null } });
  if (full && get("customerId")) chips.push({ key: "customer", text: "Kund: vald kund", clear: { customerId: null } });
  if (get("date")) chips.push({ key: "date", text: `${t(locale, "orders.filter.date")}: ${shortDate(get("date"), locale)}`, clear: { date: null } });
  else if (get("from") || get("to"))
    chips.push({
      key: "range",
      text: `${t(locale, "orders.filter.date")}: ${get("from") ? shortDate(get("from"), locale) : "…"} – ${get("to") ? shortDate(get("to"), locale) : "…"}`,
      clear: { from: null, to: null },
    });
  const filterCount = chips.length;
  const dir = get("dir") === "asc" ? "asc" : "desc";

  return (
    <div className="border-b border-gray-200">
      <div className="flex items-center gap-2 px-3 py-2">
        <div className="relative min-w-0 flex-1">
          <IconSearch size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                lastPushed.current = q.trim();
                navigate({ q: q.trim() || null }, true);
              }
              if (e.key === "Escape" && q) setQ("");
            }}
            placeholder={full ? "Sök ordernummer, namn, e-post, telefon, adress, spårning, SKU…" : t(locale, "orders.searchAny")}
            aria-label={t(locale, "common.search")}
            enterKeyHint="search"
            autoComplete="off"
            className="adm-input w-full pl-8 pr-8"
          />
          {isPending ? (
            <span className="adm-spinner absolute right-2.5 top-1/2 -translate-y-1/2" aria-hidden />
          ) : (
            q && (
              <button
                type="button"
                onClick={() => setQ("")}
                aria-label={t(locale, "common.clearSearch")}
                className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
              >
                <IconX size={14} />
              </button>
            )
          )}
        </div>
        <button
          type="button"
          onClick={() => setPanelOpen((v) => !v)}
          aria-expanded={panelOpen}
          aria-controls="orders-filter-panel"
          className={`adm-btn flex-shrink-0 gap-1.5 ${panelOpen ? "bg-gray-100" : ""}`}
        >
          <IconFilter size={16} />
          <span className="hidden sm:inline">{t(locale, "orders.filters")}</span>
          {filterCount > 0 && <span className="rounded-full bg-[#303030] px-1.5 text-[11px] font-semibold leading-[18px] text-white">{filterCount}</span>}
        </button>
      </div>

      {panelOpen && (
        // min-w-0 on every cell + .adm-date-input: iOS Safari gives date inputs an intrinsic width
        // wider than half a phone screen, which pushed "Till"/"Exakt datum" past the card edge.
        <div id="orders-filter-panel" className="grid grid-cols-2 gap-3 border-t border-gray-100 bg-gray-50 px-3 py-3 lg:grid-cols-5">
          <label className="block min-w-0">
            <span className="adm-label">{t(locale, "orders.filter.fulfillment")}</span>
            <select value={get("fulfillment")} onChange={(e) => navigate({ fulfillment: e.target.value || null })} className="adm-select w-full min-w-0">
              <option value="">{t(locale, "orders.filter.all")}</option>
              {FULFILLMENT_OPTIONS.map(([v, key]) => (
                <option key={v} value={v}>
                  {t(locale, key)}
                </option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="adm-label">{t(locale, "orders.filter.exactDate")}</span>
            <DateField locale={locale} value={get("date")} onChange={(v) => navigate({ date: v || null, from: null, to: null })} />
          </label>
          <label className="block min-w-0">
            <span className="adm-label">{t(locale, "orders.filter.from")}</span>
            <DateField locale={locale} value={get("from").slice(0, 10)} max={get("to").slice(0, 10)} onChange={(v) => navigate({ from: v || null, date: null })} />
          </label>
          <label className="block min-w-0">
            <span className="adm-label">{t(locale, "orders.filter.to")}</span>
            <DateField locale={locale} value={get("to").slice(0, 10)} min={get("from").slice(0, 10)} onChange={(v) => navigate({ to: v || null, date: null })} />
          </label>
          <label className="block min-w-0">
            <span className="adm-label">{t(locale, "orders.filter.sort")}</span>
            <select value={dir} onChange={(e) => navigate({ sort: null, dir: e.target.value === "asc" ? "asc" : null })} className="adm-select w-full min-w-0">
              <option value="desc">{t(locale, "orders.filter.newest")}</option>
              <option value="asc">{t(locale, "orders.filter.oldest")}</option>
            </select>
          </label>
        </div>
      )}

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 px-3 py-2">
          {chips.map((c) => (
            <span key={c.key} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-gray-300 bg-white py-0.5 pl-2 pr-0.5 text-xs font-medium text-gray-800">
              <span className="truncate">{c.text}</span>
              <button
                type="button"
                onClick={() => navigate(c.clear)}
                aria-label={`${t(locale, "orders.filter.remove")} ${c.text}`}
                className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              >
                <IconX size={12} />
              </button>
            </span>
          ))}
          {chips.length > 1 && (
            <button type="button" onClick={() => navigate({ fulfillment: null, customerId: null, date: null, from: null, to: null })} className="adm-btn-plain px-1.5 text-xs">
              {t(locale, "orders.filter.clearAll")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
