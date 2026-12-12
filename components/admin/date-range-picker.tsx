"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { DashboardRange } from "@/lib/admin/analytics";
import { Popover } from "./popover";
import { IconCalendar, IconCheck } from "./icons";

const DEFAULT_OPTIONS: { value: DashboardRange; label: string }[] = [
  { value: "today", label: "Idag" },
  { value: "yesterday", label: "Igår" },
  { value: "7d", label: "Senaste 7 dagarna" },
  { value: "30d", label: "Senaste 30 dagarna" },
  { value: "month", label: "Denna månad" },
  { value: "lastmonth", label: "Föregående månad" },
  { value: "all", label: "Totalt" },
];

function shortDate(iso: string) {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("sv-SE", { day: "numeric", month: "short" });
}

/** Period selector (Shopify's date-range button): one compact button, the choices in a popover. */
export function DateRangePicker({
  current,
  from,
  to,
  basePath = "/admin",
  options = DEFAULT_OPTIONS,
}: {
  current: DashboardRange;
  from?: string;
  to?: string;
  basePath?: string;
  options?: { value: DashboardRange; label: string }[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [customFrom, setCustomFrom] = useState(from ?? "");
  const [customTo, setCustomTo] = useState(to ?? "");

  function go(params: URLSearchParams) {
    startTransition(() => router.push(`${basePath}?${params.toString()}`, { scroll: false }));
  }

  function setRange(range: DashboardRange) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("range", range);
    params.delete("from");
    params.delete("to");
    go(params);
  }

  function applyCustom() {
    if (!customFrom || !customTo) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("range", "custom");
    params.set("from", customFrom);
    params.set("to", customTo);
    go(params);
  }

  const currentLabel =
    current === "custom" && from && to ? `${shortDate(from)} – ${shortDate(to)}` : options.find((o) => o.value === current)?.label ?? "Välj period";

  return (
    <Popover
      title="Period"
      align="right"
      panelClassName="sm:w-72 sm:p-1.5"
      label={
        <>
          {isPending ? <span className="adm-spinner" aria-hidden /> : <IconCalendar size={16} />}
          {currentLabel}
        </>
      }
    >
      {(close) => (
        <div>
          <ul className="flex flex-col gap-0.5">
            {options.map((opt) => (
              <li key={opt.value}>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setRange(opt.value);
                  }}
                  aria-pressed={current === opt.value}
                  className="adm-menu-item justify-between"
                >
                  {opt.label}
                  {current === opt.value && <IconCheck size={16} />}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1.5 border-t border-gray-100 px-1 pb-1 pt-2.5">
            <div className="adm-label">Anpassat intervall</div>
            <div className="grid grid-cols-2 gap-2">
              <input type="date" aria-label="Från" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="adm-input w-full min-w-0 px-2" />
              <input type="date" aria-label="Till" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="adm-input w-full min-w-0 px-2" />
            </div>
            <button
              type="button"
              disabled={!customFrom || !customTo}
              onClick={() => {
                close();
                applyCustom();
              }}
              className="adm-btn-primary mt-2 w-full"
            >
              Använd
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}
