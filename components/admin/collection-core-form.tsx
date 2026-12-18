"use client";

import { useState, useTransition } from "react";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { updateCollectionCore } from "@/app/admin/(authenticated)/collections/[id]/actions/core";
import { Card } from "./ui";
import { toast } from "./confirm-dialog";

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
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateCollectionCore(collectionId, { title, descriptionHtml: description || null, templateSuffix: templateSuffix || null });
      if (result.ok) toast("Kollektionen sparades");
      else setError(result.error);
    });
  }

  const dirty = title !== initial.title || description !== (initial.descriptionHtml ?? "") || templateSuffix !== (initial.templateSuffix ?? "");

  return (
    <Card title="Kollektion" bodyClassName="space-y-3">
      <label className="block">
        <span className="adm-label">Titel</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input w-full" />
      </label>
      <div>
        <span className="adm-label">Beskrivning</span>
        <RichTextEditor value={description} onChange={setDescription} />
      </div>
      <label className="block">
        <span className="adm-label">Mall för underkategori-rutor</span>
        <select value={templateSuffix} onChange={(e) => setTemplateSuffix(e.target.value)} className="adm-select w-full">
          <option value="">Ingen mall</option>
          {templateOptions.map((t) => (
            <option key={t.key} value={t.key}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={isPending || !dirty || !title.trim()} className="adm-btn-primary">
          {isPending ? "Sparar…" : "Spara"}
        </button>
      </div>
    </Card>
  );
}
