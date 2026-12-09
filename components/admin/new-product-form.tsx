"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createProduct } from "@/app/admin/(authenticated)/products/new/actions";

export function NewProductForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [handle, setHandle] = useState("");
  const [status, setStatus] = useState<"active" | "draft" | "archived">("draft");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setError(null);
    if (!title.trim()) {
      setError("Titel krävs.");
      return;
    }
    startTransition(async () => {
      const result = await createProduct({ title, handle: handle || undefined, status });
      if (result.ok) router.push(`/admin/products/${result.productId}`);
      else setError(result.error);
    });
  }

  return (
    <div className="space-y-4 adm-card p-4 sm:p-6">
      <div>
        <label className="adm-label">Titel</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input mt-1 w-full" />
      </div>
      <div>
        <label className="adm-label">URL-handle (valfritt, genereras annars automatiskt)</label>
        <input value={handle} onChange={(e) => setHandle(e.target.value)} className="adm-input mt-1 w-full" />
      </div>
      <div>
        <label className="adm-label">Status</label>
        <select value={status} onChange={(e) => setStatus(e.target.value as any)} className="adm-input mt-1 w-full">
          <option value="draft">Utkast</option>
          <option value="active">Aktiv</option>
          <option value="archived">Arkiverad</option>
        </select>
      </div>
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <button
        type="button"
        onClick={submit}
        disabled={isPending}
        className="adm-btn-primary"
      >
        {isPending ? "Skapar…" : "Skapa produkt"}
      </button>
    </div>
  );
}
