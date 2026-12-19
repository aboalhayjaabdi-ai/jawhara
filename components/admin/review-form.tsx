"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateReview, deleteReview, type ReviewFormInput } from "@/app/admin/(authenticated)/reviews/[id]/actions";
import { toast } from "@/components/admin/confirm-dialog";
import { Dialog } from "@/components/admin/dialog";

export type ReviewFormInitial = {
  rating: number;
  authorName: string | null;
  body: string | null;
  verifiedBuyer: boolean;
  status: "pending" | "approved" | "rejected";
  source: "judgeme" | "manual" | "storefront";
  customerEmail: string | null;
  createdAt: string;
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

export function ReviewForm({ reviewId, initial }: { reviewId: string; initial: ReviewFormInitial }) {
  const router = useRouter();
  const [rating, setRating] = useState(initial.rating);
  const [authorName, setAuthorName] = useState(initial.authorName ?? "");
  const [body, setBody] = useState(initial.body ?? "");
  const [verifiedBuyer, setVerifiedBuyer] = useState(initial.verifiedBuyer);
  const [status, setStatus] = useState(initial.status);
  const [error, setError] = useState<string | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    const input: ReviewFormInput = { rating, authorName: authorName || null, body: body || null, verifiedBuyer, status };
    startTransition(async () => {
      const result = await updateReview(reviewId, input);
      if (result.ok) {
        toast("Sparat");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function confirmDelete() {
    startTransition(async () => {
      const result = await deleteReview(reviewId, true);
      if (result.ok) {
        toast("Recensionen raderades");
        router.push("/admin/reviews");
      }
      else setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-3 adm-card adm-card-pad">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <h2 className="adm-card-title">Recension</h2>
          <span className="text-xs text-gray-500">
            {initial.source === "judgeme" ? "Importerad från Judge.me" : initial.source === "storefront" ? "Inskickad av kund" : "Manuellt tillagd"} · {formatDate(initial.createdAt)}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className="adm-label">Betyg</label>
            <select value={rating} onChange={(e) => setRating(Number(e.target.value))} className="adm-select w-full">
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} stjärn{n === 1 ? "a" : "or"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="adm-label">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="adm-select w-full">
              <option value="pending">Väntar</option>
              <option value="approved">Publicerad</option>
              <option value="rejected">Avvisad</option>
            </select>
          </div>
        </div>

        <div>
          <label className="adm-label">Författare</label>
          <input value={authorName} onChange={(e) => setAuthorName(e.target.value)} placeholder="Anonym" className="adm-input w-full" />
        </div>

        <div>
          <label className="adm-label">Text</label>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} className="adm-textarea w-full" />
        </div>

        <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
          <input type="checkbox" checked={verifiedBuyer} onChange={(e) => setVerifiedBuyer(e.target.checked)} />
          Verifierat köp
        </label>
        {initial.customerEmail && <p className="text-xs text-gray-400">Kund-e-post: {initial.customerEmail}</p>}
        {initial.source === "judgeme" && (
          <p className="text-xs text-gray-400">
            Importerad från Judge.me utan e-postadress — verifierat-köp-flaggan ovan är den ursprungligen importerade och kan inte
            räknas om automatiskt.
          </p>
        )}
      </div>
      {error && (
        <div role="alert" className="adm-banner adm-banner-critical">
          {error}
        </div>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={() => (setDeleteConfirmed(false), setShowDelete(true))} className="adm-btn text-[#c70a24]">
          Radera recension
        </button>
        <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
          {isPending ? "Sparar…" : "Spara"}
        </button>
      </div>

      <Dialog
        open={showDelete}
        onClose={() => !isPending && setShowDelete(false)}
        role="alertdialog"
        size="sm"
        title="Radera recensionen?"
        footer={
          <>
            <button type="button" onClick={() => setShowDelete(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={confirmDelete} disabled={isPending || !deleteConfirmed} className="adm-btn-critical">
              {isPending ? "Raderar…" : "Radera permanent"}
            </button>
          </>
        }
      >
        <label className="flex items-start gap-2 rounded-lg bg-[#fee9e8] p-3 text-[13px] text-[#8e0b21]">
          <input type="checkbox" checked={deleteConfirmed} onChange={(e) => setDeleteConfirmed(e.target.checked)} className="mt-0.5" />
          Jag förstår att recensionen raderas permanent. Vill du bara dölja den räcker det att sätta status Avvisad.
        </label>
      </Dialog>
    </div>
  );
}
