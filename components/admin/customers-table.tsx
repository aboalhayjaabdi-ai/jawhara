"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bulkAddTags, bulkRemoveTags, bulkSetMarketingConsent, bulkDelete } from "@/app/admin/(authenticated)/customers/actions/bulk";
import { BulkBar, MobileSelectStrip, SelectAllCheckbox, rowClickHandler, useSelection } from "./list-controls";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

export type CustomerRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  tags: string[];
  acceptsMarketing: boolean;
  source: "shopify" | "manual";
  anonymized: boolean;
  orderCount: number;
  totalSpent: number;
  country: string | null;
};

type BulkAction = "tags-add" | "tags-remove" | "marketing-yes" | "marketing-no" | "delete";

function formatSek(amount: number) {
  return `${Math.round(amount).toLocaleString("sv-SE")} kr`;
}

function ordersLabel(n: number) {
  return `${n} ${n === 1 ? "order" : "ordrar"}`;
}

function MarketingBadge({ on }: { on: boolean }) {
  return on ? <span className="adm-badge adm-badge-success">Prenumererar</span> : <span className="adm-badge">Ej prenumerant</span>;
}

/** Customer index: table from 768px (whole row clickable), card list with a selection mode on phones. */
export function CustomersTable({ customers, total, emptyState }: { customers: CustomerRow[]; total?: number; emptyState?: React.ReactNode }) {
  const router = useRouter();
  const selection = useSelection(customers.map((c) => c.id));
  const [selecting, setSelecting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [action, setAction] = useState<BulkAction>("tags-add");
  const [tagsInput, setTagsInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function openActions(preset: BulkAction) {
    setAction(preset);
    setError(null);
    setConfirmDelete(false);
    setDialogOpen(true);
  }

  function run() {
    setError(null);
    const ids = Array.from(selection.selected);
    const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
    if ((action === "tags-add" || action === "tags-remove") && tags.length === 0) {
      setError("Ange minst en tagg.");
      return;
    }
    startTransition(async () => {
      let result: { ok: boolean; count?: number; error?: string; skipped?: string[] };
      switch (action) {
        case "tags-add":
          result = await bulkAddTags(ids, tags);
          break;
        case "tags-remove":
          result = await bulkRemoveTags(ids, tags);
          break;
        case "marketing-yes":
          result = await bulkSetMarketingConsent(ids, true);
          break;
        case "marketing-no":
          result = await bulkSetMarketingConsent(ids, false);
          break;
        case "delete":
          result = await bulkDelete(ids, confirmDelete);
          break;
      }
      if (result.ok) {
        const skipped = result.skipped?.length ?? 0;
        toast(
          `${result.count} ${result.count === 1 ? "kund uppdaterad" : "kunder uppdaterade"}${skipped ? `. ${skipped} hoppades över (har orderhistorik – använd Anonymisera)` : ""}`,
          { duration: skipped ? 7000 : undefined }
        );
        setDialogOpen(false);
        setTagsInput("");
        selection.clear();
        setSelecting(false);
        router.refresh();
      } else {
        setError(result.error ?? "Åtgärden misslyckades.");
      }
    });
  }

  if (customers.length === 0) return <>{emptyState ?? <p className="px-4 py-12 text-center text-[13px] text-gray-500">Inga kunder hittades.</p>}</>;

  const href = (id: string) => `/admin/customers/${id}`;
  const displayName = (c: CustomerRow) => c.name || c.email || c.phone || "Namnlös kund";

  return (
    <>
      {/* phones */}
      <div className="md:hidden">
        <MobileSelectStrip selecting={selecting} onToggleSelecting={() => (selecting ? (selection.clear(), setSelecting(false)) : setSelecting(true))} total={total ?? customers.length} noun="kunder" selection={selection} />
        <ul className="divide-y divide-gray-100">
          {customers.map((c) => {
            const body = (
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[13px] font-semibold text-gray-900">{displayName(c)}</span>
                  <span className="flex-shrink-0 text-[13px] tabular-nums text-gray-900">{formatSek(c.totalSpent)}</span>
                </div>
                {c.name && c.email && <div className="truncate text-xs text-gray-600">{c.email}</div>}
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-600">
                  <span>{ordersLabel(c.orderCount)}</span>
                  {c.country && <span>· {c.country}</span>}
                  {c.acceptsMarketing && <span className="adm-badge adm-badge-success">Prenumererar</span>}
                  {c.anonymized && <span className="adm-badge adm-badge-warning">Anonymiserad</span>}
                </div>
              </div>
            );
            const checked = selection.selected.has(c.id);
            return (
              <li key={c.id} className={checked ? "bg-[#f1f6fe]" : undefined}>
                {selecting ? (
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                    <input type="checkbox" checked={checked} onChange={() => selection.toggle(c.id)} className="h-5 w-5 flex-shrink-0" />
                    {body}
                  </label>
                ) : (
                  <Link href={href(c.id)} prefetch={false} className="flex px-4 py-3 active:bg-gray-50">
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* tablet / desktop */}
      <div className="adm-scroll-x hidden md:block">
        <table className="adm-table">
          <thead>
            <tr>
              <th className="w-10">
                <SelectAllCheckbox all={selection.allSelected} some={selection.someSelected} onChange={selection.setAll} />
              </th>
              <th>Kund</th>
              <th>E-postmarknadsföring</th>
              <th className="hidden lg:table-cell">Plats</th>
              <th className="text-right">Ordrar</th>
              <th className="text-right">Totalt köpt</th>
              <th className="hidden xl:table-cell">Källa</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} aria-selected={selection.selected.has(c.id)} onClick={rowClickHandler(router, href(c.id))} className="cursor-pointer">
                <td>
                  <input type="checkbox" aria-label={`Välj ${displayName(c)}`} checked={selection.selected.has(c.id)} onChange={() => selection.toggle(c.id)} className="h-4 w-4" />
                </td>
                <td className="max-w-[340px]">
                  <Link href={href(c.id)} prefetch={false} className="block truncate font-semibold text-gray-900 hover:underline">
                    {displayName(c)}
                  </Link>
                  {c.name && c.email && <div className="truncate text-xs text-gray-600">{c.email}</div>}
                  {(c.tags.length > 0 || c.anonymized) && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {c.anonymized && <span className="adm-badge adm-badge-warning">Anonymiserad</span>}
                      {c.tags.slice(0, 3).map((t) => (
                        <span key={t} className="adm-badge">
                          {t}
                        </span>
                      ))}
                      {c.tags.length > 3 && <span className="text-xs text-gray-500">+{c.tags.length - 3}</span>}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap">
                  <MarketingBadge on={c.acceptsMarketing} />
                </td>
                <td className="hidden whitespace-nowrap text-gray-600 lg:table-cell">{c.country ?? "—"}</td>
                <td className="whitespace-nowrap text-right tabular-nums text-gray-700">{ordersLabel(c.orderCount)}</td>
                <td className="whitespace-nowrap text-right tabular-nums text-gray-900">{formatSek(c.totalSpent)}</td>
                <td className="hidden whitespace-nowrap text-gray-600 xl:table-cell">{c.source === "shopify" ? "Shopify" : "Manuell"}</td>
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
        <button type="button" onClick={() => openActions("tags-add")} className="adm-btn adm-btn-sm">
          Taggar
        </button>
        <button type="button" onClick={() => openActions("marketing-yes")} className="adm-btn adm-btn-sm">
          Fler åtgärder
        </button>
      </BulkBar>

      <Dialog
        open={dialogOpen}
        onClose={() => !isPending && setDialogOpen(false)}
        title={`${selection.selected.size} ${selection.selected.size === 1 ? "vald kund" : "valda kunder"}`}
        footer={
          <>
            <button type="button" onClick={() => setDialogOpen(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={run} disabled={isPending || (action === "delete" && !confirmDelete)} className={action === "delete" ? "adm-btn-critical" : "adm-btn-primary"}>
              {isPending ? "Bearbetar…" : action === "delete" ? "Radera permanent" : "Verkställ"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="adm-label">Åtgärd</span>
            <select value={action} onChange={(e) => setAction(e.target.value as BulkAction)} className="adm-select w-full">
              <option value="tags-add">Lägg till taggar</option>
              <option value="tags-remove">Ta bort taggar</option>
              <option value="marketing-yes">Markera: godkänner marknadsföring</option>
              <option value="marketing-no">Markera: godkänner inte marknadsföring</option>
              <option value="delete">Radera (endast kunder utan orderhistorik)</option>
            </select>
          </label>
          {(action === "tags-add" || action === "tags-remove") && (
            <label className="block">
              <span className="adm-label">Taggar</span>
              <input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder="Separera med komma" className="adm-input w-full" />
            </label>
          )}
          {action === "delete" && (
            <label className="flex items-start gap-2 rounded-lg bg-[#fee9e8] p-3 text-[13px] text-[#8e0b21]">
              <input type="checkbox" checked={confirmDelete} onChange={(e) => setConfirmDelete(e.target.checked)} className="mt-0.5" />
              Jag förstår att kunderna raderas permanent. Kunder med orderhistorik hoppas över – använd Anonymisera för dem.
            </label>
          )}
          {error && (
            <div role="alert" className="rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
              {error}
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
