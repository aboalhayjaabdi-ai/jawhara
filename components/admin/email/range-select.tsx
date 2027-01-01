"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useState } from "react";
import { RANGE_OPTIONS } from "@/lib/email/admin/range";

/** Date range filter (Swedish time). "Eget intervall" shows two date fields. */
export function RangeSelect({ value, from, to }: { value: string; from?: string; to?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [range, setRange] = useState(value);
  const [a, setA] = useState(from ?? "");
  const [b, setB] = useState(to ?? "");
  function apply(next: string, f = a, t = b) {
    const params = new URLSearchParams(sp.toString());
    params.set("range", next);
    if (next === "custom") {
      if (f) params.set("from", f);
      if (t) params.set("to", t);
    } else {
      params.delete("from");
      params.delete("to");
    }
    params.delete("page");
    router.push(`${pathname}?${params.toString()}`);
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="email-range">
        Period
      </label>
      <select
        id="email-range"
        className="adm-select w-auto"
        value={range}
        onChange={(e) => {
          setRange(e.target.value);
          if (e.target.value !== "custom") apply(e.target.value);
        }}
      >
        {RANGE_OPTIONS.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      {range === "custom" && (
        <>
          <input type="date" aria-label="Från" className="adm-input adm-input-sm w-auto" value={a} onChange={(e) => setA(e.target.value)} />
          <input type="date" aria-label="Till" className="adm-input adm-input-sm w-auto" value={b} onChange={(e) => setB(e.target.value)} />
          <button type="button" className="adm-btn adm-btn-sm" onClick={() => apply("custom")}>
            Visa
          </button>
        </>
      )}
    </div>
  );
}
