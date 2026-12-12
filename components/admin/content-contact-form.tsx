"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateContactPage } from "@/app/admin/(authenticated)/content/actions";
import { toast } from "@/components/admin/confirm-dialog";

export function ContactPageForm({
  id,
  handle,
  initialTitle,
  initialIntro,
  initialEmailNote,
}: {
  id: string;
  handle: string;
  initialTitle: string;
  initialIntro: string;
  initialEmailNote: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [intro, setIntro] = useState(initialIntro);
  const [emailNote, setEmailNote] = useState(initialEmailNote);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const result = await updateContactPage(id, handle, title, intro, emailNote);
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
        <label className="adm-label">Introtext (ovanför formuläret)</label>
        <input value={intro} onChange={(e) => setIntro(e.target.value)} className="adm-input w-full" />
      </div>
      <div>
        <label className="adm-label">E-postnotis (under formuläret)</label>
        <input value={emailNote} onChange={(e) => setEmailNote(e.target.value)} className="adm-input w-full" />
      </div>
      <p className="text-xs text-gray-400">Själva kontaktformuläret (fält och funktion) redigeras inte här – bara texten runt det.</p>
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
