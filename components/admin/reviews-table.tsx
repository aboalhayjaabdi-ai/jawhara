"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bulkSetReviewStatus, bulkDeleteReviews } from "@/app/admin/(authenticated)/reviews/actions/bulk";
import { BulkBar, MobileSelectStrip, SelectAllCheckbox, rowClickHandler, useSelection } from "./list-controls";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

export type ReviewRow = {
  id: string;
  productId: string;
  productTitle: string;
  rating: number;
  authorName: string | null;
  body: string | null;
  verifiedBuyer: boolean;
  status: "pending" | "approved" | "rejected";
  source: "judgeme" | "manual" | "storefront";
  hasReply: boolean;
  createdAt: string;
};

const STATUS_LABEL: Record<string, string> = { pending: "Väntar", approved: "Publicerad", rejected: "Avvisad" };
const STATUS_CLASS: Record<string, string> = {
  pending: "adm-badge adm-badge-warning",
  approved: "adm-badge adm-badge-success",
  rejected: "adm-badge adm-badge-critical",
};
const SOURCE_LABEL: Record<string, string> = { judgeme: "Judge.me", storefront: "Webbutik", manual: "Manuell" };

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", timeZone: "Europe/Stockholm" });
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="whitespace-nowrap tracking-tight text-[#b98900]" aria-label={`${rating} av 5 stjärnor`} title={`${rating} av 5`}>
      {"★★★★★".slice(0, rating)}
      <span className="text-gray-300">{"★★★★★".slice(rating)}</span>
    </span>
  );
}

/** Review index: table from 768px (whole row clickable), card list with selection on phones. */
export function ReviewsTable({ reviews, total, emptyState }: { reviews: ReviewRow[]; total?: number; emptyState?: React.ReactNode }) {
  const router = useRouter();
  const selection = useSelection(reviews.map((r) => r.id));
  const [selecting, setSelecting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function finish(count: number, verb: string) {
    toast(`${count} ${count === 1 ? "recension" : "recensioner"} ${verb}`);
    selection.clear();
    setSelecting(false);
    setDeleteOpen(false);
    router.refresh();
  }

  function setStatus(status: "approved" | "rejected" | "pending") {
    const ids = Array.from(selection.selected);
    startTransition(async () => {
      const result = await bulkSetReviewStatus(ids, status);
      if (result.ok) finish(result.count, status === "approved" ? "publicerade" : status === "rejected" ? "avvisade" : "satta som väntande");
      else toast(result.error, { error: true });
    });
  }

  function runDelete() {
    setError(null);
    const ids = Array.from(selection.selected);
    startTransition(async () => {
      const result = await bulkDeleteReviews(ids, confirmDelete);
      if (result.ok) finish(result.count, "raderade");
      else setError(result.error);
    });
  }

  if (reviews.length === 0) return <>{emptyState ?? <p className="px-4 py-12 text-center text-[13px] text-gray-500">Inga recensioner hittades.</p>}</>;

  const href = (id: string) => `/admin/reviews/${id}`;

  return (
    <>
      <div className="md:hidden">
        <MobileSelectStrip selecting={selecting} onToggleSelecting={() => (selecting ? (selection.clear(), setSelecting(false)) : setSelecting(true))} total={total ?? reviews.length} noun="recensioner" selection={selection} />
        <ul className="divide-y divide-gray-100">
          {reviews.map((r) => {
            const body = (
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <Stars rating={r.rating} />
                  <span className={STATUS_CLASS[r.status]}>{STATUS_LABEL[r.status]}</span>
                </div>
                <div className="mt-1 truncate text-[13px] font-semibold text-gray-900">{r.productTitle}</div>
                {r.body && <p className="mt-0.5 line-clamp-2 text-[13px] text-gray-700">{r.body}</p>}
                <div className="mt-1 text-xs text-gray-500">
                  {r.authorName ?? "Anonym"}
                  {r.verifiedBuyer && " · Verifierat köp"} · {formatDate(r.createdAt)}
                </div>
              </div>
            );
            const checked = selection.selected.has(r.id);
            return (
              <li key={r.id} className={checked ? "bg-[#f1f6fe]" : undefined}>
                {selecting ? (
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                    <input type="checkbox" checked={checked} onChange={() => selection.toggle(r.id)} className="h-5 w-5 flex-shrink-0" />
                    {body}
                  </label>
                ) : (
                  <Link href={href(r.id)} prefetch={false} className="flex px-4 py-3 active:bg-gray-50">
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
              <th>Recension</th>
              <th>Betyg</th>
              <th>Status</th>
              <th className="hidden lg:table-cell">Kund</th>
              <th className="hidden xl:table-cell">Källa</th>
              <th className="text-right">Datum</th>
            </tr>
          </thead>
          <tbody>
            {reviews.map((r) => (
              <tr key={r.id} aria-selected={selection.selected.has(r.id)} onClick={rowClickHandler(router, href(r.id))} className="cursor-pointer">
                <td>
                  <input type="checkbox" aria-label={`Välj recension av ${r.authorName ?? "anonym"}`} checked={selection.selected.has(r.id)} onChange={() => selection.toggle(r.id)} className="h-4 w-4" />
                </td>
                <td className="max-w-[440px]">
                  <Link href={href(r.id)} prefetch={false} className="block truncate font-semibold text-gray-900 hover:underline">
                    {r.productTitle}
                  </Link>
                  {r.body && <p className="line-clamp-2 text-xs text-gray-600">{r.body}</p>}
                  {r.hasReply && <span className="adm-badge mt-1">Besvarad</span>}
                </td>
                <td>
                  <Stars rating={r.rating} />
                </td>
                <td className="whitespace-nowrap">
                  <span className={STATUS_CLASS[r.status]}>{STATUS_LABEL[r.status]}</span>
                </td>
                <td className="hidden max-w-[180px] lg:table-cell">
                  <div className="truncate text-gray-700">{r.authorName ?? "Anonym"}</div>
                  {r.verifiedBuyer && <div className="text-xs text-[#0c5132]">Verifierat köp</div>}
                </td>
                <td className="hidden whitespace-nowrap text-gray-600 xl:table-cell">{SOURCE_LABEL[r.source] ?? r.source}</td>
                <td className="whitespace-nowrap text-right text-gray-600">{formatDate(r.createdAt)}</td>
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
        <button type="button" onClick={() => setStatus("approved")} disabled={isPending} className="adm-btn adm-btn-sm">
          Publicera
        </button>
        <button type="button" onClick={() => setStatus("rejected")} disabled={isPending} className="adm-btn adm-btn-sm">
          Avvisa
        </button>
        <button type="button" onClick={() => setStatus("pending")} disabled={isPending} className="adm-btn adm-btn-sm hidden sm:inline-flex">
          Väntande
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
        title={`Radera ${selection.selected.size} ${selection.selected.size === 1 ? "recension" : "recensioner"}?`}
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
          Jag förstår att recensionerna raderas permanent. Vill du bara dölja dem i webbutiken räcker det att avvisa dem.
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
