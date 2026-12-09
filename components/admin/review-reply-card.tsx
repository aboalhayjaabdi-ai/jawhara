"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMerchantReply } from "@/app/admin/(authenticated)/reviews/[id]/actions";

export function ReviewReplyCard({ reviewId, initialReply }: { reviewId: string; initialReply: string | null }) {
  const router = useRouter();
  const [reply, setReply] = useState(initialReply ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await setMerchantReply(reviewId, reply || null);
      if (result.ok) {
        setMessage("Sparat. Svaret visas direkt på produktsidan.");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function clear() {
    setReply("");
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await setMerchantReply(reviewId, null);
      if (result.ok) {
        setMessage("Svaret togs bort.");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-3 adm-card p-4 sm:p-5">
      <div className="adm-card-title">Svar från butiken</div>
      <p className="text-xs text-gray-400">Visas publikt under kundens recension på produktsidan, direkt efter att du sparar.</p>
      <textarea
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        rows={3}
        placeholder="Skriv ett svar till kunden…"
        className="adm-input w-full"
      />
      {message && <div className="text-[13px] text-[#0c5132]">{message}</div>}
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <div className="flex items-center gap-2">
        <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
          {isPending ? "Sparar…" : "Spara svar"}
        </button>
        {initialReply && (
          <button type="button" onClick={clear} disabled={isPending} className="text-[13px] font-medium text-[#c70a24] hover:underline">
            Ta bort svar
          </button>
        )}
      </div>
    </div>
  );
}
