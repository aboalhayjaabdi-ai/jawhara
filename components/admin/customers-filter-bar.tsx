"use client";

import { useEffect, useState } from "react";
import { FilterChips, FilterSelect, ListSearchInput, SortSelect, useListParams, type FilterChip } from "./list-controls";
import { IconFilter } from "./icons";

const SORT_OPTIONS = [
  ["created_at:desc", "Senaste först"],
  ["created_at:asc", "Äldsta först"],
  ["name:asc", "Namn A–Ö"],
  ["name:desc", "Namn Ö–A"],
  ["total_spent:desc", "Mest köpt"],
  ["order_count:desc", "Flest ordrar"],
  ["last_order_at:desc", "Senaste beställning"],
] as const;

const MARKETING_OPTIONS = [
  ["yes", "Godkänner marknadsföring"],
  ["no", "Godkänner inte"],
] as const;

/** Number input that writes its query parameter on Enter/blur (not on every keystroke). */
function NumberFilter({ label, param, placeholder }: { label: string; param: string; placeholder: string }) {
  const { get, navigate } = useListParams();
  const url = get(param);
  const [value, setValue] = useState(url);
  useEffect(() => setValue(url), [url]);
  const apply = () => value.trim() !== url && navigate({ [param]: value.trim() || null });
  return (
    <label className="block">
      <span className="adm-label">{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => e.key === "Enter" && apply()}
        placeholder={placeholder}
        className="adm-input w-full"
      />
    </label>
  );
}

/** Customer list search (typo-tolerant search engine), filters behind a toggle, sort, and chips. */
export function CustomersFilterBar({ countries }: { countries: string[] }) {
  const { get } = useListParams();
  const [open, setOpen] = useState(false);

  const chips: FilterChip[] = [];
  if (get("country")) chips.push({ key: "country", text: `Land: ${get("country")}`, clear: { country: null } });
  if (get("acceptsMarketing")) chips.push({ key: "mkt", text: get("acceptsMarketing") === "yes" ? "Godkänner marknadsföring" : "Godkänner inte marknadsföring", clear: { acceptsMarketing: null } });
  if (get("noOrders") === "1") chips.push({ key: "noOrders", text: "Inga beställningar", clear: { noOrders: null } });
  if (get("tag")) chips.push({ key: "tag", text: `Tagg: ${get("tag")}`, clear: { tag: null } });
  if (get("minTotalSpent") || get("maxTotalSpent"))
    chips.push({ key: "spent", text: `Totalt köpt: ${get("minTotalSpent") || "0"}–${get("maxTotalSpent") || "∞"} kr`, clear: { minTotalSpent: null, maxTotalSpent: null } });
  if (get("minOrderCount") || get("maxOrderCount"))
    chips.push({ key: "orders", text: `Ordrar: ${get("minOrderCount") || "0"}–${get("maxOrderCount") || "∞"}`, clear: { minOrderCount: null, maxOrderCount: null } });

  return (
    <div className="border-b border-gray-200">
      <div className="flex items-center gap-2 px-3 py-2">
        <ListSearchInput placeholder="Sök namn, e-post eller telefon…" />
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`adm-btn flex-shrink-0 ${open ? "bg-gray-100" : ""}`}>
          <IconFilter size={16} />
          <span className="hidden sm:inline">Filter</span>
          {chips.length > 0 && <span className="rounded-full bg-[#303030] px-1.5 text-[11px] font-semibold leading-[18px] text-white">{chips.length}</span>}
        </button>
        <SortSelect options={SORT_OPTIONS} defaultValue="created_at:desc" className="adm-select hidden w-auto flex-shrink-0 sm:block" />
      </div>
      {open && (
        <div className="grid grid-cols-1 gap-3 border-t border-gray-100 bg-gray-50 px-3 py-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <FilterSelect label="Land" param="country" options={countries.map((c) => [c, c] as const)} />
          <FilterSelect label="Marknadsföring" param="acceptsMarketing" options={MARKETING_OPTIONS} />
          <FilterSelect label="Beställningar" param="noOrders" options={[["1", "Inga beställningar"]]} allLabel="Alla kunder" />
          <div className="grid grid-cols-2 gap-2">
            <NumberFilter label="Totalt köpt från" param="minTotalSpent" placeholder="kr" />
            <NumberFilter label="till" param="maxTotalSpent" placeholder="kr" />
          </div>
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
