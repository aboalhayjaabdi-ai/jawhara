"use client";

import { useRef, useState, useTransition } from "react";
import { updateOrderNote, updateOrderTags } from "@/app/admin/(authenticated)/orders/[id]/actions/notes";

/** Internal note + tags, saved automatically when a field loses focus (only if it changed). */
export function OrderNotesCard({ orderId, initialNote, initialTags }: { orderId: string; initialNote: string | null; initialTags: string[] }) {
  const [note, setNote] = useState(initialNote ?? "");
  const [tagsInput, setTagsInput] = useState(initialTags.join(", "));
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const saved = useRef({ note: initialNote ?? "", tags: initialTags.join(", ") });

  function saveNote() {
    if (note === saved.current.note) return;
    startTransition(async () => {
      const result = await updateOrderNote(orderId, note);
      if (result.ok) {
        saved.current.note = note;
        setStatus("saved");
        setError(null);
      } else {
        setStatus("error");
        setError(result.error);
      }
    });
  }

  function saveTags() {
    if (tagsInput === saved.current.tags) return;
    startTransition(async () => {
      const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
      const result = await updateOrderTags(orderId, tags);
      if (result.ok) {
        saved.current.tags = tagsInput;
        setStatus("saved");
        setError(null);
      } else {
        setStatus("error");
        setError(result.error);
      }
    });
  }

  const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);

  return (
    <section className="adm-card adm-card-pad">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="adm-card-title">Anteckning</h2>
        <span className="text-xs text-gray-500" aria-live="polite">
          {isPending ? "Sparar…" : status === "saved" ? "Sparat" : ""}
        </span>
      </div>
      <textarea
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          setStatus("idle");
        }}
        onBlur={saveNote}
        rows={3}
        aria-label="Intern anteckning"
        placeholder="Intern anteckning, syns inte för kunden…"
        className="adm-textarea w-full"
      />

      <label className="adm-label mt-3" htmlFor={`tags-${orderId}`}>
        Taggar
      </label>
      <input
        id={`tags-${orderId}`}
        value={tagsInput}
        onChange={(e) => {
          setTagsInput(e.target.value);
          setStatus("idle");
        }}
        onBlur={saveTags}
        placeholder="Separera med komma"
        className="adm-input w-full"
      />
      {tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {tags.map((tag) => (
            <span key={tag} className="adm-badge">
              {tag}
            </span>
          ))}
        </div>
      )}
      {status === "error" && error && (
        <div role="alert" className="mt-2 text-xs text-[#c70a24]">
          {error}
        </div>
      )}
    </section>
  );
}
