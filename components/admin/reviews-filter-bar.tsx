"use client";

import { useState } from "react";
import { FilterChips, FilterSelect, ListSearchInput, SortSelect, useListParams, type FilterChip } from "./list-controls";
import { IconFilter } from "./icons";

const SORT_OPTIONS = [
  ["created_at:desc", "Senaste först"],
  ["created_at:asc", "Äldsta först"],
  ["rating:desc", "Högst betyg"],
  ["rating:asc", "Lägst betyg"],
] as const;
const RATING_OPTIONS = [
  ["5", "5 stjärnor"],
  ["4", "4 stjärnor"],
  ["3", "3 stjärnor"],
  ["2", "2 stjärnor"],
  ["1", "1 stjärna"],
] as const;
const SOURCE_OPTIONS = [
  ["storefront", "Webbutik"],
  ["judgeme", "Judge.me"],
  ["manual", "Manuell"],
] as const;
const VERIFIED_OPTIONS = [
  ["true", "Verifierade köp"],
  ["false", "Ej verifierade"],
] as const;

/** Search, filters behind a toggle (betyg, källa, verifierat köp), sort and chips. Status = tabs. */
export function ReviewsFilterBar() {
  const { get } = useListParams();
  const [open, setOpen] = useState(false);
  const label = (opts: readonly (readonly [string, string])[], v: string) => opts.find(([k]) => k === v)?.[1] ?? v;

  const chips: FilterChip[] = [];
  if (get("rating")) chips.push({ key: "rating", text: `Betyg: ${label(RATING_OPTIONS, get("rating"))}`, clear: { rating: null } });
  if (get("source")) chips.push({ key: "source", text: `Källa: ${label(SOURCE_OPTIONS, get("source"))}`, clear: { source: null } });
  if (get("verified")) chips.push({ key: "verified", text: label(VERIFIED_OPTIONS, get("verified")), clear: { verified: null } });
  if (get("productId")) chips.push({ key: "product", text: "Vald produkt", clear: { productId: null } });

  return (
    <div className="border-b border-gray-200">
      <div className="flex items-center gap-2 px-3 py-2">
        <ListSearchInput placeholder="Sök författare, text eller e-post…" />
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`adm-btn flex-shrink-0 ${open ? "bg-gray-100" : ""}`}>
          <IconFilter size={16} />
          <span className="hidden sm:inline">Filter</span>
          {chips.length > 0 && <span className="rounded-full bg-[#303030] px-1.5 text-[11px] font-semibold leading-[18px] text-white">{chips.length}</span>}
        </button>
        <SortSelect options={SORT_OPTIONS} defaultValue="created_at:desc" className="adm-select hidden w-auto flex-shrink-0 sm:block" />
      </div>
      {open && (
        <div className="grid grid-cols-1 gap-3 border-t border-gray-100 bg-gray-50 px-3 py-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <FilterSelect label="Betyg" param="rating" options={RATING_OPTIONS} />
          <FilterSelect label="Källa" param="source" options={SOURCE_OPTIONS} />
          <FilterSelect label="Köp" param="verified" options={VERIFIED_OPTIONS} />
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
