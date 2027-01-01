"use client";

import { useState, useTransition } from "react";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { updateProductCore } from "@/app/admin/(authenticated)/products/[id]/actions/core";

export function ProductCoreForm({
  productId,
  initial,
  templateOptions,
}: {
  productId: string;
  initial: { title: string; vendor: string | null; productType: string | null; descriptionHtml: string | null; tags: string[]; templateSuffix: string | null };
  templateOptions: { key: string; name: string }[];
}) {
  const [title, setTitle] = useState(initial.title);
  const [vendor, setVendor] = useState(initial.vendor ?? "");
  const [productType, setProductType] = useState(initial.productType ?? "");
  const [description, setDescription] = useState(initial.descriptionHtml ?? "");
  const [tagsInput, setTagsInput] = useState(initial.tags.join(", "));
  const [templateSuffix, setTemplateSuffix] = useState(initial.templateSuffix ?? "");
  const [status, setStatus] = useState<"idle" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateProductCore(productId, {
        title,
        vendor: vendor || null,
        productType: productType || null,
        descriptionHtml: description || null,
        tags: tagsInput.split(",").map((t) => t.trim()).filter(Boolean),
        templateSuffix: templateSuffix || null,
      });
      if (result.ok) {
        setStatus("saved");
        setTimeout(() => setStatus("idle"), 2000);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="adm-card adm-card-pad">
      <div className="mb-3 flex items-center justify-between">
        <div className="adm-card-title">Produktinformation</div>
        {status === "saved" && <span className="text-xs text-[#0c5132]">Sparat</span>}
      </div>

      <div className="space-y-3">
        <div>
          <label className="adm-label">Titel</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input w-full" />
        </div>
        <div>
          <label className="adm-label">Beskrivning</label>
          <div className="mt-1">
            <RichTextEditor value={description} onChange={setDescription} />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className="adm-label">Leverantör</label>
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} className="adm-input w-full" />
          </div>
          <div>
            <label className="adm-label">Produkttyp</label>
            <input value={productType} onChange={(e) => setProductType(e.target.value)} className="adm-input w-full" />
          </div>
        </div>
        <div>
          <label className="adm-label">Taggar</label>
          <input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder="komma, separerade, taggar" className="adm-input w-full" />
        </div>
        <div>
          <label className="adm-label">Produktmall</label>
          <select value={templateSuffix} onChange={(e) => setTemplateSuffix(e.target.value)} className="adm-select w-full">
            <option value="">Ingen mall</option>
            {templateOptions.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <div className="mt-3 text-sm text-[#c70a24]">{error}</div>}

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
