"use client";

import { FilterChips, ListSearchInput, SortSelect, useListParams, type FilterChip } from "./list-controls";

const SORT_OPTIONS = [
  ["created_at:desc", "Senaste först"],
  ["created_at:asc", "Äldsta först"],
  ["title:asc", "Titel A–Ö"],
  ["title:desc", "Titel Ö–A"],
  ["starts_at:desc", "Startdatum"],
] as const;

/** Live search on title/code, type select and sort. Status lives in the view tabs above. */
export function DiscountsFilterBar() {
  const { get, navigate } = useListParams();
  const chips: FilterChip[] = [];
  if (get("kind")) chips.push({ key: "kind", text: `Typ: ${get("kind") === "code" ? "Rabattkod" : "Automatisk"}`, clear: { kind: null } });

  return (
    <div className="border-b border-gray-200">
      <div className="flex items-center gap-2 px-3 py-2">
        <ListSearchInput placeholder="Sök titel eller rabattkod…" />
        <select value={get("kind")} onChange={(e) => navigate({ kind: e.target.value || null })} aria-label="Typ" className="adm-select w-auto flex-shrink-0">
          <option value="">Alla typer</option>
          <option value="code">Rabattkod</option>
          <option value="automatic">Automatisk</option>
        </select>
        <SortSelect options={SORT_OPTIONS} defaultValue="created_at:desc" className="adm-select hidden w-auto flex-shrink-0 sm:block" />
      </div>
      <FilterChips chips={chips} />
    </div>
  );
}
