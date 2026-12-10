"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { AdminLocale } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { IconFilter, IconSearch, IconX } from "./icons";

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

function quickRange(key: string): { from: string; to: string } {
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  if (key === "today") return { from: isoDate(todayStart), to: isoDate(todayEnd) };
  if (key === "yesterday") {
    const y = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);
    return { from: isoDate(y), to: isoDate(todayStart) };
  }
  if (key === "last7") return { from: isoDate(new Date(todayStart.getTime() - 7 * 86400_000)), to: isoDate(todayEnd) };
  if (key === "last30") return { from: isoDate(new Date(todayStart.getTime() - 30 * 86400_000)), to: isoDate(todayEnd) };
  if (key === "thisMonth") {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return { from: isoDate(monthStart), to: isoDate(todayEnd) };
  }
  return { from: "", to: "" };
}

const STATUS_OPTIONS = [
  ["PAID", "Betald"],
  ["UNPAID", "Obetald"],
  ["PARTIALLY_PAID", "Delvis betald"],
  ["REFUNDED", "Återbetald"],
  ["PARTIALLY_REFUNDED", "Delvis återbetald"],
  ["CANCELLED", "Avbruten"],
] as const;
const FULFILLMENT_OPTIONS = [
  ["UNFULFILLED", "Ej fulfilled"],
  ["PARTIALLY_FULFILLED", "Delvis fulfilled"],
  ["FULFILLED", "Fulfilled"],
] as const;
const PROVIDER_OPTIONS = [
  ["stripe", "Webbutik (Stripe)"],
  ["shopify", "Shopify"],
  ["manual", "Manuell"],
] as const;
const SORT_OPTIONS = [
  ["created_at:desc", "Senaste först"],
  ["created_at:asc", "Äldsta först"],
  ["total_price:desc", "Högst summa"],
  ["total_price:asc", "Lägst summa"],
] as const;

function label(options: readonly (readonly [string, string])[], value: string) {
  return options.find(([v]) => v === value)?.[1] ?? value;
}

function shortDate(iso: string) {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Search + filters for the order list. The search is live (debounced; the URL is the state, so
 * results survive reload/back and can be shared), filters sit behind a "Filter" toggle so the
 * list stays visible on a phone, and every active filter shows as a removable chip.
 *
 * mode="fulfillment" (restricted role) gets the search only -- its tabs cover the filters it needs.
 */
export function OrdersFilterBar({ carriers = [], mode = "full", locale = "sv" }: { carriers?: string[]; mode?: "full" | "fulfillment"; locale?: AdminLocale }) {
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
  const chips: { key: string; text: string; clear: Record<string, null> }[] = [];
  if (full) {
    if (get("status")) chips.push({ key: "status", text: `Betalning: ${label(STATUS_OPTIONS, get("status"))}`, clear: { status: null } });
    if (get("fulfillment")) chips.push({ key: "fulfillment", text: `Fulfillment: ${label(FULFILLMENT_OPTIONS, get("fulfillment"))}`, clear: { fulfillment: null } });
    if (get("provider")) chips.push({ key: "provider", text: `Kanal: ${label(PROVIDER_OPTIONS, get("provider"))}`, clear: { provider: null } });
    if (get("carrier")) chips.push({ key: "carrier", text: `Transportör: ${get("carrier")}`, clear: { carrier: null } });
    if (get("customerId")) chips.push({ key: "customer", text: "Kund: vald kund", clear: { customerId: null } });
    if (get("date")) chips.push({ key: "date", text: `Datum: ${shortDate(get("date"))}`, clear: { date: null } });
    else if (get("from") || get("to"))
      chips.push({
        key: "range",
        text: `Datum: ${get("from") ? shortDate(get("from")) : "…"} – ${get("to") ? shortDate(get("to")) : "…"}`,
        clear: { from: null, to: null },
      });
  }
  const filterCount = chips.length;
  const sortValue = `${get("sort") || "created_at"}:${get("dir") || "desc"}`;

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
        {full && (
          <>
            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              aria-expanded={panelOpen}
              aria-controls="orders-filter-panel"
              className={`adm-btn flex-shrink-0 gap-1.5 ${panelOpen ? "bg-gray-100" : ""}`}
            >
              <IconFilter size={16} />
              <span className="hidden sm:inline">Filter</span>
              {filterCount > 0 && <span className="rounded-full bg-[#303030] px-1.5 text-[11px] font-semibold leading-[18px] text-white">{filterCount}</span>}
            </button>
            <select value={sortValue} onChange={(e) => {
                const [sort, dir] = e.target.value.split(":");
                navigate({ sort: sort === "created_at" ? null : sort, dir: dir === "desc" ? null : dir });
              }}
              aria-label="Sortera"
              className="adm-select hidden w-auto flex-shrink-0 sm:block"
            >
              {SORT_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      {full && panelOpen && (
        <div id="orders-filter-panel" className="grid grid-cols-1 gap-3 border-t border-gray-100 bg-gray-50 px-3 py-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="adm-label">Betalning</span>
            <select value={get("status")} onChange={(e) => navigate({ status: e.target.value || null })} className="adm-select w-full">
              <option value="">Alla</option>
              {STATUS_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="adm-label">Fulfillment</span>
            <select value={get("fulfillment")} onChange={(e) => navigate({ fulfillment: e.target.value || null })} className="adm-select w-full">
              <option value="">Alla</option>
              {FULFILLMENT_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="adm-label">Kanal</span>
            <select value={get("provider")} onChange={(e) => navigate({ provider: e.target.value || null })} className="adm-select w-full">
              <option value="">Alla</option>
              {PROVIDER_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="adm-label">Transportör</span>
            <select value={get("carrier")} onChange={(e) => navigate({ carrier: e.target.value || null })} className="adm-select w-full" disabled={carriers.length === 0}>
              <option value="">Alla</option>
              {carriers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="adm-label">Period</span>
            <select
              value=""
              onChange={(e) => {
                if (!e.target.value) return;
                const { from, to } = quickRange(e.target.value);
                navigate({ date: null, from, to });
              }}
              className="adm-select w-full"
            >
              <option value="">Välj period…</option>
              <option value="today">Idag</option>
              <option value="yesterday">Igår</option>
              <option value="last7">Senaste 7 dagarna</option>
              <option value="last30">Senaste 30 dagarna</option>
              <option value="thisMonth">Denna månad</option>
            </select>
          </label>
          <label className="block">
            <span className="adm-label">Exakt datum</span>
            <input type="date" value={get("date")} onChange={(e) => navigate({ date: e.target.value || null, from: null, to: null })} className="adm-input w-full" />
          </label>
          <label className="block">
            <span className="adm-label">Från</span>
            <input type="date" value={get("from").slice(0, 10)} onChange={(e) => navigate({ from: e.target.value || null, date: null })} className="adm-input w-full" />
          </label>
          <label className="block">
            <span className="adm-label">Till</span>
            <input type="date" value={get("to").slice(0, 10)} onChange={(e) => navigate({ to: e.target.value || null, date: null })} className="adm-input w-full" />
          </label>
          <label className="block sm:hidden">
            <span className="adm-label">Sortering</span>
            <select
              value={sortValue}
              onChange={(e) => {
                const [sort, dir] = e.target.value.split(":");
                navigate({ sort: sort === "created_at" ? null : sort, dir: dir === "desc" ? null : dir });
              }}
              className="adm-select w-full"
            >
              {SORT_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 px-3 py-2">
          {chips.map((c) => (
            <span key={c.key} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-gray-300 bg-white py-0.5 pl-2 pr-0.5 text-xs font-medium text-gray-800">
              <span className="truncate">{c.text}</span>
              <button type="button" onClick={() => navigate(c.clear)} aria-label={`Ta bort filter ${c.text}`} className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900">
                <IconX size={12} />
              </button>
            </span>
          ))}
          {chips.length > 1 && (
            <button
              type="button"
              onClick={() => navigate({ status: null, fulfillment: null, provider: null, carrier: null, customerId: null, date: null, from: null, to: null })}
              className="adm-btn-plain px-1.5 text-xs"
            >
              Rensa alla
            </button>
          )}
        </div>
      )}
    </div>
  );
}
