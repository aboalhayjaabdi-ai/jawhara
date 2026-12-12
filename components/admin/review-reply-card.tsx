"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMerchantReply } from "@/app/admin/(authenticated)/reviews/[id]/actions";
import { toast } from "@/components/admin/confirm-dialog";

export function ReviewReplyCard({ reviewId, initialReply }: { reviewId: string; initialReply: string | null }) {
  const router = useRouter();
  const [reply, setReply] = useState(initialReply ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await setMerchantReply(reviewId, reply || null);
      if (result.ok) {
        toast("Sparat. Svaret visas direkt på produktsidan");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function clear() {
    setReply("");
    setError(null);
    startTransition(async () => {
      const result = await setMerchantReply(reviewId, null);
      if (result.ok) {
        toast("Svaret togs bort");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-3 adm-card adm-card-pad">
      <div>
        <h2 className="adm-card-title">Svar från butiken</h2>
        <p className="text-xs text-gray-600">Visas publikt under recensionen på produktsidan direkt när du sparar.</p>
      </div>
      <textarea
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        rows={3}
        placeholder="Skriv ett svar till kunden…"
        className="adm-textarea w-full"
      />
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
          {isPending ? "Sparar…" : "Spara svar"}
        </button>
        {initialReply && (
          <button type="button" onClick={clear} disabled={isPending} className="adm-btn text-[#c70a24]">
            Ta bort svar
          </button>
        )}
      </div>
    </div>
  );
}
