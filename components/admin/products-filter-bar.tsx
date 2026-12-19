"use client";

import { useState } from "react";
import type { AdminLocale } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { FilterChips, FilterSelect, ListSearchInput, SortSelect, useListParams, type FilterChip } from "./list-controls";
import { IconFilter } from "./icons";

const STOCK_OPTIONS = [
  ["low", "Lågt lager (5 eller färre)"],
  ["out", "Slut i lager"],
  ["untracked", "Lager spåras inte"],
] as const;
const SORT_OPTIONS = [
  ["created_at:desc", "Senaste först"],
  ["created_at:asc", "Äldsta först"],
  ["title:asc", "Titel A–Ö"],
  ["title:desc", "Titel Ö–A"],
] as const;

/** Search (live, via the search engine), filters behind a toggle, sort, and applied-filter chips. */
export function ProductsFilterBar({ collections = [], mode = "full", locale = "sv" }: { collections?: { id: string; title: string }[]; mode?: "full" | "fulfillment"; locale?: AdminLocale }) {
  const { get } = useListParams();
  const [open, setOpen] = useState(false);
  const full = mode === "full";

  const chips: FilterChip[] = [];
  if (full) {
    const col = collections.find((c) => c.id === get("collectionId"));
    if (get("collectionId")) chips.push({ key: "collection", text: `Kollektion: ${col?.title ?? "vald"}`, clear: { collectionId: null } });
    if (get("stockLevel")) chips.push({ key: "stock", text: `Lager: ${STOCK_OPTIONS.find(([v]) => v === get("stockLevel"))?.[1] ?? get("stockLevel")}`, clear: { stockLevel: null } });
    if (get("vendor")) chips.push({ key: "vendor", text: `Leverantör: ${get("vendor")}`, clear: { vendor: null } });
  }

  return (
    <div className="border-b border-gray-200">
      <div className="flex items-center gap-2 px-3 py-2">
        <ListSearchInput placeholder={full ? "Sök titel, SKU, streckkod, variant, tagg, produkt-ID…" : t(locale, "products.searchPlaceholder")} ariaLabel={t(locale, "common.search")} clearLabel={t(locale, "common.clearSearch")} />
        {full && (
          <>
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`adm-btn flex-shrink-0 ${open ? "bg-gray-100" : ""}`}>
              <IconFilter size={16} />
              <span className="hidden sm:inline">Filter</span>
              {chips.length > 0 && <span className="rounded-full bg-[#303030] px-1.5 text-[11px] font-semibold leading-[18px] text-white">{chips.length}</span>}
            </button>
            <SortSelect options={SORT_OPTIONS} defaultValue="created_at:desc" className="adm-select hidden w-auto flex-shrink-0 sm:block" />
          </>
        )}
      </div>
      {full && open && (
        <div className="grid grid-cols-1 gap-3 border-t border-gray-100 bg-gray-50 px-3 py-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <FilterSelect label="Kollektion" param="collectionId" options={collections.map((c) => [c.id, c.title] as const)} />
          <FilterSelect label="Lager" param="stockLevel" options={STOCK_OPTIONS} />
          <label className="block sm:hidden">
            <span className="adm-label">Sortering</span>
            <SortSelect options={SORT_OPTIONS} defaultValue="created_at:desc" className="adm-select w-full" />
          </label>
        </div>
      )}
      <FilterChips chips={chips} />
    </div>
  );
}
