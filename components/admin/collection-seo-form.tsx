"use client";

import { useState, useTransition } from "react";
import { updateCollectionSeo } from "@/app/admin/(authenticated)/collections/[id]/actions/core";
import { Card } from "./ui";
import { toast } from "./confirm-dialog";

export function CollectionSeoForm({ collectionId, initial }: { collectionId: string; initial: { seoTitle: string | null; seoDescription: string | null } }) {
  const [seoTitle, setSeoTitle] = useState(initial.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(initial.seoDescription ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateCollectionSeo(collectionId, { seoTitle: seoTitle || null, seoDescription: seoDescription || null });
      if (result.ok) toast("SEO-inställningarna sparades");
      else setError(result.error);
    });
  }

  const dirty = seoTitle !== (initial.seoTitle ?? "") || seoDescription !== (initial.seoDescription ?? "");

  return (
    <Card title="Sökmotorlistning" bodyClassName="space-y-3">
      <label className="block">
        <span className="flex items-baseline justify-between">
          <span className="adm-label">Sidtitel</span>
          <span className={`text-xs tabular-nums ${seoTitle.length > 70 ? "text-[#c70a24]" : "text-gray-500"}`}>{seoTitle.length}/70</span>
        </span>
        <input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className="adm-input w-full" />
      </label>
      <label className="block">
        <span className="flex items-baseline justify-between">
          <span className="adm-label">Metabeskrivning</span>
          <span className={`text-xs tabular-nums ${seoDescription.length > 160 ? "text-[#c70a24]" : "text-gray-500"}`}>{seoDescription.length}/160</span>
        </span>
        <textarea value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} rows={3} className="adm-textarea w-full resize-y" />
      </label>
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={isPending || !dirty} className="adm-btn-primary">
          {isPending ? "Sparar…" : "Spara"}
        </button>
      </div>
    </Card>
  );
}
