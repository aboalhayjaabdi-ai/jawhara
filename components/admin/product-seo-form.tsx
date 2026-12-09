"use client";

import { useState, useTransition } from "react";
import { updateProductSeo } from "@/app/admin/(authenticated)/products/[id]/actions/core";

export function ProductSeoForm({ productId, initial }: { productId: string; initial: { seoTitle: string | null; seoDescription: string | null } }) {
  const [seoTitle, setSeoTitle] = useState(initial.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(initial.seoDescription ?? "");
  const [status, setStatus] = useState<"idle" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateProductSeo(productId, { seoTitle: seoTitle || null, seoDescription: seoDescription || null });
      if (result.ok) {
        setStatus("saved");
        setTimeout(() => setStatus("idle"), 2000);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="adm-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="adm-card-title">Sökmotoroptimering</div>
        {status === "saved" && <span className="text-xs text-[#0c5132]">Sparat</span>}
      </div>
      <div className="space-y-3">
        <div>
          <label className="adm-label">SEO-titel</label>
          <input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className="adm-input mt-1 w-full" />
        </div>
        <div>
          <label className="adm-label">SEO-beskrivning</label>
          <textarea
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
            rows={3}
            className="adm-input mt-1 w-full resize-none"
          />
        </div>
      </div>
      {error && <div className="mt-2 text-sm text-rose-600">{error}</div>}
      <button
        type="button"
        onClick={save}
        disabled={isPending}
        className="adm-btn-primary mt-4"
      >
        {isPending ? "Sparar…" : "Spara"}
      </button>
    </div>
  );
}
