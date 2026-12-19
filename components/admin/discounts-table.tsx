"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bulkSetDiscountStatus, bulkDeleteDiscounts } from "@/app/admin/(authenticated)/discounts/actions/bulk";
import { BulkBar, MobileSelectStrip, SelectAllCheckbox, rowClickHandler, useSelection } from "./list-controls";
import { Dialog } from "./dialog";
import { confirmAction, toast } from "./confirm-dialog";

export type DiscountRow = {
  id: string;
  title: string;
  kind: "automatic" | "code";
  code: string | null;
  status: "draft" | "scheduled" | "active" | "expired";
  shape: "order_percentage" | "bxgy" | "other";
  getPercentage: number | null;
  startsAt: string | null;
  endsAt: string | null;
  redemptionCount: number;
  usageLimit: number | null;
};

const STATUS_LABEL: Record<string, string> = { draft: "Utkast", scheduled: "Schemalagd", active: "Aktiv", expired: "Utgången" };
const STATUS_CLASS: Record<string, string> = {
  draft: "adm-badge adm-badge-info",
  scheduled: "adm-badge adm-badge-warning",
  active: "adm-badge adm-badge-success",
  expired: "adm-badge",
};
const SHAPE_LABEL: Record<string, string> = { order_percentage: "Procent på order", bxgy: "Köp X få Y", other: "Övrigt" };

function formatDate(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", timeZone: "Europe/Stockholm" });
}

function period(d: DiscountRow) {
  const from = formatDate(d.startsAt);
  const to = formatDate(d.endsAt);
  if (!from && !to) return "Ingen tidsgräns";
  if (!to) return `Från ${from}`;
  if (!from) return `Till ${to}`;
  return `${from} – ${to}`;
}

function describe(d: DiscountRow) {
  return `${SHAPE_LABEL[d.shape]}${d.getPercentage != null ? ` · ${d.getPercentage} %` : ""}`;
}

function usage(d: DiscountRow) {
  return `${d.redemptionCount}${d.usageLimit != null ? ` / ${d.usageLimit}` : ""} ${d.usageLimit == null && d.redemptionCount === 1 ? "användning" : "användningar"}`;
}

/** Discount index: table from 768px (whole row clickable), card list with selection on phones. */
export function DiscountsTable({ discounts, total, emptyState }: { discounts: DiscountRow[]; total?: number; emptyState?: React.ReactNode }) {
  const router = useRouter();
  const selection = useSelection(discounts.map((d) => d.id));
  const [selecting, setSelecting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  type Result = { ok: true; count: number; shopifyWarning?: string } | { ok: false; error: string };
  function done(result: Result, verb: string) {
    if (result.ok) {
      toast(`${result.count} ${result.count === 1 ? "rabatt" : "rabatter"} ${verb}`);
      if (result.shopifyWarning) toast(result.shopifyWarning, { error: true, duration: 8000 });
      selection.clear();
      setSelecting(false);
      setDeleteOpen(false);
      router.refresh();
      return true;
    }
    return false;
  }

  async function setStatus(status: "active" | "draft") {
    const ids = Array.from(selection.selected);
    const ok = await confirmAction({
      title: status === "active" ? `Aktivera ${ids.length} ${ids.length === 1 ? "rabatt" : "rabatter"}?` : `Gör ${ids.length} ${ids.length === 1 ? "rabatt" : "rabatter"} till utkast?`,
      message: status === "active" ? "Rabatterna börjar gälla i webbutiken direkt (inom sin period)." : "Rabatterna slutar gälla i webbutiken tills de aktiveras igen.",
      confirmLabel: status === "active" ? "Aktivera" : "Gör till utkast",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await bulkSetDiscountStatus(ids, status);
      if (!result.ok) toast(result.error || "Åtgärden misslyckades", { error: true });
      else done(result, status === "active" ? "aktiverade" : "satta som utkast");
    });
  }

  function runDelete() {
    setError(null);
    const ids = Array.from(selection.selected);
    startTransition(async () => {
      const result = await bulkDeleteDiscounts(ids, confirmDelete);
      if (!result.ok) setError(result.error || "Åtgärden misslyckades.");
      else done(result, "raderade");
    });
  }

  if (discounts.length === 0) return <>{emptyState ?? <p className="px-4 py-12 text-center text-[13px] text-gray-500">Inga rabatter hittades.</p>}</>;

  const href = (id: string) => `/admin/discounts/${id}`;

  return (
    <>
      <div className="md:hidden">
        <MobileSelectStrip selecting={selecting} onToggleSelecting={() => (selecting ? (selection.clear(), setSelecting(false)) : setSelecting(true))} total={total ?? discounts.length} noun="rabatter" selection={selection} />
        <ul className="divide-y divide-gray-100">
          {discounts.map((d) => {
            const body = (
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 truncate text-[13px] font-semibold text-gray-900">{d.title}</span>
                  <span className={`${STATUS_CLASS[d.status]} flex-shrink-0`}>{STATUS_LABEL[d.status]}</span>
                </div>
                {d.code && <div className="mt-0.5 truncate font-mono text-xs text-gray-700">{d.code}</div>}
                <div className="mt-0.5 text-xs text-gray-600">{describe(d)}</div>
                <div className="text-xs text-gray-500">
                  {period(d)} · {usage(d)}
                </div>
              </div>
            );
            const checked = selection.selected.has(d.id);
            return (
              <li key={d.id} className={checked ? "bg-[#f1f6fe]" : undefined}>
                {selecting ? (
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                    <input type="checkbox" checked={checked} onChange={() => selection.toggle(d.id)} className="h-5 w-5 flex-shrink-0" />
                    {body}
                  </label>
                ) : (
                  <Link href={href(d.id)} prefetch={false} className="flex px-4 py-3 active:bg-gray-50">
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="adm-scroll-x hidden md:block">
        <table className="adm-table">
          <thead>
            <tr>
              <th className="w-10">
                <SelectAllCheckbox all={selection.allSelected} some={selection.someSelected} onChange={selection.setAll} />
              </th>
              <th>Rabatt</th>
              <th>Status</th>
              <th>Metod</th>
              <th className="hidden lg:table-cell">Period</th>
              <th className="text-right">Använd</th>
            </tr>
          </thead>
          <tbody>
            {discounts.map((d) => (
              <tr key={d.id} aria-selected={selection.selected.has(d.id)} onClick={rowClickHandler(router, href(d.id))} className="cursor-pointer">
                <td>
                  <input type="checkbox" aria-label={`Välj ${d.title}`} checked={selection.selected.has(d.id)} onChange={() => selection.toggle(d.id)} className="h-4 w-4" />
                </td>
                <td className="max-w-[360px]">
                  <Link href={href(d.id)} prefetch={false} className="block truncate font-semibold text-gray-900 hover:underline">
                    {d.title}
                  </Link>
                  <div className="truncate text-xs text-gray-600">{describe(d)}</div>
                </td>
                <td className="whitespace-nowrap">
                  <span className={STATUS_CLASS[d.status]}>{STATUS_LABEL[d.status]}</span>
                </td>
                <td className="whitespace-nowrap text-gray-700">{d.kind === "automatic" ? "Automatisk" : d.code ? <span className="font-mono text-xs">{d.code}</span> : "Rabattkod"}</td>
                <td className="hidden whitespace-nowrap text-gray-600 lg:table-cell">{period(d)}</td>
                <td className="whitespace-nowrap text-right tabular-nums text-gray-700">
                  {d.redemptionCount}
                  {d.usageLimit != null && <span className="text-gray-500"> / {d.usageLimit}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <BulkBar
        count={selection.selected.size}
        onClear={() => {
          selection.clear();
          setSelecting(false);
        }}
      >
        <button type="button" onClick={() => setStatus("active")} disabled={isPending} className="adm-btn adm-btn-sm">
          Aktivera
        </button>
        <button type="button" onClick={() => setStatus("draft")} disabled={isPending} className="adm-btn adm-btn-sm">
          Utkast
        </button>
        <button type="button" onClick={() => (setConfirmDelete(false), setError(null), setDeleteOpen(true))} disabled={isPending} className="adm-btn adm-btn-sm text-[#c70a24]">
          Radera
        </button>
      </BulkBar>

      <Dialog
        open={deleteOpen}
        onClose={() => !isPending && setDeleteOpen(false)}
        role="alertdialog"
        size="sm"
        title={`Radera ${selection.selected.size} ${selection.selected.size === 1 ? "rabatt" : "rabatter"}?`}
        footer={
          <>
            <button type="button" onClick={() => setDeleteOpen(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={runDelete} disabled={isPending || !confirmDelete} className="adm-btn-critical">
              {isPending ? "Raderar…" : "Radera permanent"}
            </button>
          </>
        }
      >
        <label className="flex items-start gap-2 rounded-lg bg-[#fee9e8] p-3 text-[13px] text-[#8e0b21]">
          <input type="checkbox" checked={confirmDelete} onChange={(e) => setConfirmDelete(e.target.checked)} className="mt-0.5" />
          Jag förstår att rabatterna raderas permanent och slutar gälla direkt.
        </label>
        {error && (
          <div role="alert" className="mt-3 rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
            {error}
          </div>
        )}
      </Dialog>
    </>
  );
}
