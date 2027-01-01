"use client";

import { IconCopy } from "./icons";
import { toast } from "./confirm-dialog";

/** Small icon button that copies a value (order number, tracking number, address) to the clipboard. */
export function CopyButton({ value, label = "Kopiera", copiedLabel = "Kopierat" }: { value: string; label?: string; copiedLabel?: string }) {
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast(copiedLabel);
        } catch {
          toast("Kunde inte kopiera", { error: true });
        }
      }}
      aria-label={label}
      title={label}
      className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900"
    >
      <IconCopy size={16} />
    </button>
  );
}
