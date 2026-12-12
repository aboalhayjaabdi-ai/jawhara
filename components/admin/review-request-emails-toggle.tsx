"use client";

import { useState, useTransition } from "react";
import { setReviewRequestEmailsEnabled } from "@/app/admin/(authenticated)/reviews/actions/settings";
import { toast } from "./confirm-dialog";

export function ReviewRequestEmailsToggle({ initialEnabled }: { initialEnabled: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [isPending, startTransition] = useTransition();

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    startTransition(async () => {
      const result = await setReviewRequestEmailsEnabled(next);
      if (!result.ok) {
        setEnabled(!next);
        toast("Inställningen kunde inte sparas", { error: true });
      } else toast(next ? "Recensionsmejl aktiverade" : "Recensionsmejl avstängda");
    });
  }

  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-gray-900">Automatiska recensionsmejl</div>
        <div className="text-xs text-gray-600">Skickas 14 dagar efter att en order markerats som skickad.</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="Automatiska recensionsmejl"
        disabled={isPending}
        onClick={toggle}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${enabled ? "bg-[#303030]" : "bg-gray-300"}`}
      >
        <span className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-[22px]" : "translate-x-0.5"}`} />
      </button>
    </div>
  );
}
