"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateFaqPage } from "@/app/admin/(authenticated)/content/actions";
import { toast } from "@/components/admin/confirm-dialog";

type FaqItem = { q: string; a: string };

export function FaqPageForm({ id, handle, initialTitle, initialItems }: { id: string; handle: string; initialTitle: string; initialItems: FaqItem[] }) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [items, setItems] = useState<FaqItem[]>(initialItems);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function updateItem(index: number, field: "q" | "a", value: string) {
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, [field]: value } : it)));
  }

  function addItem() {
    setItems((prev) => [...prev, { q: "", a: "" }]);
  }

  function removeItem(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const result = await updateFaqPage(id, handle, title, items);
      if (result.ok) {
        toast("Sidan sparades");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="adm-card adm-card-pad">
        <label className="adm-label">Titel</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input w-full" />
      </div>

      <div className="space-y-3">
        {items.map((item, i) => (
          <div key={i} className="adm-card adm-card-pad">
            <div className="mb-2 flex items-center justify-between">
              <span className="adm-card-title">Fråga {i + 1}</span>
              <button type="button" onClick={() => removeItem(i)} aria-label={`Ta bort fråga ${i + 1}`} className="adm-btn-plain text-[13px] text-[#c70a24]">
                Ta bort
              </button>
            </div>
            <input
              value={item.q}
              onChange={(e) => updateItem(i, "q", e.target.value)}
              placeholder="Fråga"
              className="adm-input mb-2 w-full"
            />
            <textarea
              value={item.a}
              onChange={(e) => updateItem(i, "a", e.target.value)}
              placeholder="Svar"
              rows={3}
              className="adm-textarea w-full"
            />
          </div>
        ))}
      </div>

      <button type="button" onClick={addItem} className="adm-btn">
        + Lägg till fråga
      </button>

      {error && (
        <div role="alert" className="adm-banner adm-banner-critical">
          {error}
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={handleSave} disabled={isPending} className="adm-btn-primary">
          {isPending ? "Sparar…" : "Spara"}
        </button>
      </div>
    </div>
  );
}
