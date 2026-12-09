"use client";

import { useEffect, useState } from "react";

export type PickerItem = { shopifyId: string; title: string };

/**
 * Picks the products/collections a discount's buy or get rule applies to. Discount eligibility
 * (lib/discounts.ts's qualifies()) matches by real Shopify product/collection ID -- a
 * manually-created product or collection has no shopify_id and can never be matched by any
 * discount rule, so it's excluded from this picker entirely rather than offered as a selection
 * that would silently never apply at checkout.
 */
export function DiscountItemPicker({
  itemType,
  selected,
  onChange,
  allCollections,
}: {
  itemType: "all" | "product" | "collection" | null;
  selected: PickerItem[];
  onChange: (items: PickerItem[]) => void;
  allCollections?: PickerItem[];
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickerItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (itemType !== "product" || query.trim().length < 2) {
      setResults([]);
      return;
    }
    const handle = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/admin/discounts/search-items?q=${encodeURIComponent(query)}`);
        const data = await res.json();
        setResults(data.items ?? []);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [query, itemType]);

  function add(item: PickerItem) {
    if (selected.some((s) => s.shopifyId === item.shopifyId)) return;
    onChange([...selected, item]);
    setQuery("");
    setResults([]);
  }

  function remove(shopifyId: string) {
    onChange(selected.filter((s) => s.shopifyId !== shopifyId));
  }

  function toggleCollection(item: PickerItem) {
    if (selected.some((s) => s.shopifyId === item.shopifyId)) remove(item.shopifyId);
    else add(item);
  }

  if (itemType === "all" || itemType === null) return null;

  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((s) => (
            <span key={s.shopifyId} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-gray-300 bg-white py-0.5 pl-2 pr-0.5 text-xs font-medium text-gray-800">
              <span className="truncate">{s.title}</span>
              <button type="button" onClick={() => remove(s.shopifyId)} aria-label={`Ta bort ${s.title}`} className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900">
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {itemType === "product" && (
        <div className="relative">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            type="search"
            autoComplete="off"
            placeholder="Sök produkt att lägga till…"
            className="adm-input w-full pr-8"
          />
          {loading && <span className="adm-spinner absolute right-2.5 top-2.5" aria-label="Söker" />}
          {results.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-[var(--adm-shadow-pop)]">
              {results.map((r) => (
                <li key={r.shopifyId}>
                  <button type="button" onClick={() => add(r)} className="adm-menu-item">
                    {r.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {itemType === "collection" && (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-gray-200 px-2 py-1">
          {(allCollections ?? []).map((c) => (
            <label key={c.shopifyId} className="flex min-h-[2.25rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
              <input type="checkbox" checked={selected.some((s) => s.shopifyId === c.shopifyId)} onChange={() => toggleCollection(c)} className="h-4 w-4 flex-shrink-0" />
              {c.title}
            </label>
          ))}
          {(allCollections ?? []).length === 0 && <p className="text-xs text-gray-400">Inga kollektioner med Shopify-ID hittades.</p>}
        </div>
      )}
    </div>
  );
}
