"use client";

import { useState, useTransition } from "react";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { updateCollectionCore } from "@/app/admin/(authenticated)/collections/[id]/actions/core";

export function CollectionCoreForm({
  collectionId,
  initial,
  templateOptions,
}: {
  collectionId: string;
  initial: { title: string; descriptionHtml: string | null; templateSuffix: string | null };
  templateOptions: { key: string; name: string }[];
}) {
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.descriptionHtml ?? "");
  const [templateSuffix, setTemplateSuffix] = useState(initial.templateSuffix ?? "");
  const [status, setStatus] = useState<"idle" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateCollectionCore(collectionId, { title, descriptionHtml: description || null, templateSuffix: templateSuffix || null });
      if (result.ok) {
        setStatus("saved");
        setTimeout(() => setStatus("idle"), 2000);
      } else setError(result.error);
    });
  }

  return (
    <div className="adm-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="adm-card-title">Kollektionsinformation</div>
        {status === "saved" && <span className="text-xs text-[#0c5132]">Sparat</span>}
      </div>
      <div className="space-y-3">
        <div>
          <label className="adm-label">Titel</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input mt-1 w-full" />
        </div>
        <div>
          <label className="adm-label">Beskrivning</label>
          <div className="mt-1">
            <RichTextEditor value={description} onChange={setDescription} />
          </div>
        </div>
        <div>
          <label className="adm-label">Produktmall (för underkategori-rutor)</label>
          <select value={templateSuffix} onChange={(e) => setTemplateSuffix(e.target.value)} className="adm-input mt-1 w-full">
            <option value="">Ingen mall</option>
            {templateOptions.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error && <div className="mt-3 text-sm text-rose-600">{error}</div>}
      <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary mt-4">
        {isPending ? "Sparar…" : "Spara"}
      </button>
    </div>
  );
}
