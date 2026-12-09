"use client";

import { useState, useTransition } from "react";
import { updateCustomerNote, updateCustomerTags } from "@/app/admin/(authenticated)/customers/[id]/actions/core";

export function CustomerNotesTags({ customerId, initialNote, initialTags }: { customerId: string; initialNote: string | null; initialTags: string[] }) {
  const [note, setNote] = useState(initialNote ?? "");
  const [tagsInput, setTagsInput] = useState(initialTags.join(", "));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function saveNote() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await updateCustomerNote(customerId, note);
      if (result.ok) setMessage("Anteckning sparad.");
      else setError(result.error);
    });
  }

  function saveTags() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await updateCustomerTags(customerId, tagsInput.split(",").map((t) => t.trim()).filter(Boolean));
      if (result.ok) setMessage("Taggar sparade.");
      else setError(result.error);
    });
  }

  return (
    <div className="space-y-4 adm-card p-4 sm:p-5">
      <div>
        <div className="mb-1 adm-card-title">Anteckning</div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} rows={3} className="adm-input w-full" />
      </div>
      <div>
        <div className="mb-1 adm-card-title">Taggar</div>
        <input
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          onBlur={saveTags}
          placeholder="komma, separerade, taggar"
          className="adm-input w-full"
        />
      </div>
      {message && <div className="text-xs text-[#0c5132]">{message}</div>}
      {error && <div className="text-xs text-[#c70a24]">{error}</div>}
      {isPending && <div className="text-xs text-gray-400">Sparar…</div>}
    </div>
  );
}
