"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateHtmlPage } from "@/app/admin/(authenticated)/content/actions";
import { RichTextEditor } from "@/components/admin/rich-text-editor";

export function HtmlPageForm({ id, handle, initialTitle, initialBodyHtml }: { id: string; handle: string; initialTitle: string; initialBodyHtml: string }) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [bodyHtml, setBodyHtml] = useState(initialBodyHtml);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await updateHtmlPage(id, handle, title, bodyHtml);
      if (result.ok) {
        setSaved(true);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="adm-label">Titel</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input mt-1 w-full" />
      </div>
      <div>
        <label className="adm-label mb-1">Innehåll</label>
        <RichTextEditor value={bodyHtml} onChange={setBodyHtml} />
      </div>
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      {saved && <div className="text-[13px] text-[#0c5132]">Sparat.</div>}
      <button type="button" onClick={handleSave} disabled={isPending} className="adm-btn-primary">
        {isPending ? "Sparar…" : "Spara"}
      </button>
    </div>
  );
}
