"use client";

import { useState, useTransition } from "react";
import { updateCustomerNote, updateCustomerTags } from "@/app/admin/(authenticated)/customers/[id]/actions/core";
import { toast } from "./confirm-dialog";
import { Card } from "./ui";

const parseTags = (s: string) => Array.from(new Set(s.split(",").map((t) => t.trim()).filter(Boolean)));

/** Note + tags, saved on blur -- and only when the value actually changed. */
export function CustomerNotesTags({ customerId, initialNote, initialTags }: { customerId: string; initialNote: string | null; initialTags: string[] }) {
  const [note, setNote] = useState(initialNote ?? "");
  const [savedNote, setSavedNote] = useState(initialNote ?? "");
  const [tagsInput, setTagsInput] = useState(initialTags.join(", "));
  const [savedTags, setSavedTags] = useState(initialTags.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function saveNote() {
    if (note.trim() === savedNote.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await updateCustomerNote(customerId, note);
      if (result.ok) {
        setSavedNote(note);
        toast("Anteckningen sparades");
      } else setError(result.error);
    });
  }

  function saveTags() {
    const tags = parseTags(tagsInput);
    if (tags.join(", ") === parseTags(savedTags).join(", ")) return;
    setError(null);
    startTransition(async () => {
      const result = await updateCustomerTags(customerId, tags);
      if (result.ok) {
        setSavedTags(tags.join(", "));
        setTagsInput(tags.join(", "));
        toast("Taggarna sparades");
      } else setError(result.error);
    });
  }

  const tags = parseTags(savedTags);

  return (
    <>
      <Card title="Taggar" actions={isPending && <span className="adm-spinner" aria-label="Sparar" />}>
          <input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} onBlur={saveTags} onKeyDown={(e) => e.key === "Enter" && saveTags()} placeholder="Separera med komma" aria-label="Taggar" className="adm-input w-full" />
          {tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.map((t) => (
                <span key={t} className="adm-badge">
                  {t}
                </span>
              ))}
            </div>
          )}
      </Card>
      <Card title="Anteckning">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} rows={3} placeholder="Intern anteckning om kunden" aria-label="Anteckning" className="adm-textarea w-full" />
          <p className="adm-help mt-1">Syns bara för personal. Sparas automatiskt.</p>
          {error && <div className="mt-2 text-xs text-[#c70a24]">{error}</div>}
      </Card>
    </>
  );
}
