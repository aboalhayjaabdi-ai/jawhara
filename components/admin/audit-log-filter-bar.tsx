"use client";

import { useState } from "react";
import { FilterChips, FilterSelect, ListSearchInput, useListParams, type FilterChip } from "./list-controls";
import { IconFilter } from "./icons";
import { AUDIT_ENTITY_LABELS } from "@/lib/admin/audit-labels";

const ENTITY_OPTIONS = Object.entries(AUDIT_ENTITY_LABELS).sort((a, b) => a[1].localeCompare(b[1], "sv")) as [string, string][];

function DateFilter({ label, param }: { label: string; param: string }) {
  const { get, navigate } = useListParams();
  return (
    <label className="block">
      <span className="adm-label">{label}</span>
      <input type="date" value={get(param)} onChange={(e) => navigate({ [param]: e.target.value || null })} className="adm-input w-full" />
    </label>
  );
}

/** Search on the action code, with object type and date range behind a Filter toggle. */
export function AuditLogFilterBar() {
  const { get } = useListParams();
  const [open, setOpen] = useState(false);

  const chips: FilterChip[] = [];
  if (get("entityType")) chips.push({ key: "entityType", text: `Typ: ${AUDIT_ENTITY_LABELS[get("entityType")] ?? get("entityType")}`, clear: { entityType: null } });
  if (get("from")) chips.push({ key: "from", text: `Från ${get("from")}`, clear: { from: null } });
  if (get("to")) chips.push({ key: "to", text: `Till ${get("to")}`, clear: { to: null } });

  return (
    <div className="border-b border-gray-200">
      <div className="flex items-center gap-2 px-3 py-2">
        <ListSearchInput placeholder="Sök åtgärd, t.ex. orders.cancel…" />
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`adm-btn flex-shrink-0 ${open ? "bg-gray-100" : ""}`}>
          <IconFilter size={16} />
          <span className="hidden sm:inline">Filter</span>
          {chips.length > 0 && <span className="rounded-full bg-[#303030] px-1.5 text-[11px] font-semibold leading-[18px] text-white">{chips.length}</span>}
        </button>
      </div>
      {open && (
        <div className="grid grid-cols-1 gap-3 border-t border-gray-100 bg-gray-50 px-3 py-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
          <FilterSelect label="Objekt" param="entityType" options={ENTITY_OPTIONS} allLabel="Alla typer" />
          <DateFilter label="Från och med" param="from" />
          <DateFilter label="Till och med" param="to" />
        </div>
      )}
      <FilterChips chips={chips} />
    </div>
  );
}
