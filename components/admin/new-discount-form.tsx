"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createDiscount } from "@/app/admin/(authenticated)/discounts/new/actions";

export function NewDiscountForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"automatic" | "code">("automatic");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await createDiscount({ title, kind, code });
      if (result.ok) router.push(`/admin/discounts/${result.discountId}`);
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
        <label className="adm-label">Typ</label>
        <select value={kind} onChange={(e) => setKind(e.target.value as "automatic" | "code")} className="adm-input mt-1 w-full">
          <option value="automatic">Automatisk (gäller utan kod)</option>
          <option value="code">Rabattkod (kunden anger en kod)</option>
        </select>
      </div>
      {kind === "code" && (
        <div>
          <label className="adm-label">Kod</label>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="t.ex. SOMMAR20" className="adm-input mt-1 w-full font-mono" />
        </div>
      )}
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <button
        type="button"
        onClick={submit}
        disabled={isPending}
        className="adm-btn-primary"
      >
        {isPending ? "Skapar…" : "Skapa rabatt"}
      </button>
      <p className="text-xs text-gray-400">Du väljer formen (procent på order eller köp X få Y), regler, kombinationer och schemaläggning på nästa sida.</p>
    </div>
  );
}
