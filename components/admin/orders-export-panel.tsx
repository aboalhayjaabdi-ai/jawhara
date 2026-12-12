"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Popover } from "./popover";
import { IconDownload } from "./icons";

const LIMIT_OPTIONS = [
  { value: "10", label: "10" },
  { value: "50", label: "50" },
  { value: "100", label: "100" },
  { value: "500", label: "500" },
  { value: "all", label: "Alla" },
];

/** Excel export of the orders matching the list's current search + filters. */
export function OrdersExportPanel({ matchingCount }: { matchingCount: number }) {
  const searchParams = useSearchParams();
  const [limit, setLimit] = useState("100");

  const exportParams = new URLSearchParams(searchParams.toString());
  exportParams.delete("page");
  exportParams.set("limit", limit);

  return (
    <Popover
      title="Exportera ordrar"
      label={
        <>
          <IconDownload size={16} />
          <span className="sm:hidden">Exportera</span>
          <span className="hidden sm:inline">Exportera till Excel</span>
        </>
      }
    >
      {(close) => (
        <div>
          <p className="mb-3 text-[13px] text-gray-600">
            {matchingCount} {matchingCount === 1 ? "order matchar" : "ordrar matchar"} nuvarande sökning och filter.
          </p>
          <label className="adm-label" htmlFor="export-limit">
            Antal att exportera
          </label>
          <select id="export-limit" value={limit} onChange={(e) => setLimit(e.target.value)} className="adm-select mb-3 w-full">
            {LIMIT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <a href={`/api/admin/orders/export?${exportParams.toString()}`} onClick={close} className="adm-btn-primary w-full">
            <IconDownload size={16} />
            Ladda ner .xlsx
          </a>
        </div>
      )}
    </Popover>
  );
}
