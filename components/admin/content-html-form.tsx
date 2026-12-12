"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateHtmlPage } from "@/app/admin/(authenticated)/content/actions";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { toast } from "@/components/admin/confirm-dialog";

export function HtmlPageForm({ id, handle, initialTitle, initialBodyHtml }: { id: string; handle: string; initialTitle: string; initialBodyHtml: string }) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [bodyHtml, setBodyHtml] = useState(initialBodyHtml);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const result = await updateHtmlPage(id, handle, title, bodyHtml);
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
      <div className="adm-card adm-card-pad space-y-4">
      <div>
        <label className="adm-label">Titel</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="adm-input w-full" />
      </div>
      <div>
        <label className="adm-label">Innehåll</label>
        <RichTextEditor value={bodyHtml} onChange={setBodyHtml} />
      </div>
      </div>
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
