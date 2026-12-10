"use client";

import { useState, useTransition } from "react";
import { Dialog } from "@/components/admin/dialog";
import { toast } from "@/components/admin/confirm-dialog";
import { adjustVariantInventory } from "@/app/admin/(authenticated)/products/[id]/actions/inventory";

const REASON_LABEL: Record<string, string> = {
  received_stock: "Mottagit lager",
  damaged: "Skadat/kasserat",
  correction: "Rättelse",
  manual_adjustment: "Övrigt",
};

export function InventoryAdjustButton({
  productId,
  variantId,
  currentQuantity,
  onAdjusted,
}: {
  productId: string;
  variantId: string;
  currentQuantity: number;
  onAdjusted: (newQuantity: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"set" | "delta">("delta");
  const [value, setValue] = useState("0");
  const [reason, setReason] = useState<"received_stock" | "damaged" | "correction" | "manual_adjustment">("received_stock");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setError(null);
    const numericValue = Number(value);
    if (value.trim() === "" || !Number.isFinite(numericValue)) {
      setError("Ange ett giltigt tal.");
      return;
    }
    startTransition(async () => {
      const result = await adjustVariantInventory(productId, variantId, { mode, value: numericValue, reason, note: note || undefined });
      if (result.ok) {
        onAdjusted(result.newQuantity);
        setOpen(false);
        setValue("0");
        setNote("");
        toast(`Lagret är nu ${result.newQuantity}`);
      } else {
        setError(result.error);
      }
    });
  }

  const numeric = Number(value);
  const preview = Number.isFinite(numeric) && value.trim() !== "" ? (mode === "delta" ? currentQuantity + numeric : numeric) : null;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-0.5 block whitespace-nowrap text-[11px] text-gray-600 underline hover:text-gray-900">
        Justera lager
      </button>
      <Dialog
        open={open}
        onClose={() => {
          if (!isPending) {
            setOpen(false);
            setError(null);
          }
        }}
        title="Justera lager"
        size="sm"
        initialFocus="input[type=number]"
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={submit} disabled={isPending || preview === null} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="inline-flex rounded-lg border border-gray-200 p-0.5" role="radiogroup" aria-label="Typ av justering">
            {(
              [
                ["delta", "Ändra med"],
                ["set", "Sätt till"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={`rounded-md px-3 py-1 text-[13px] font-medium ${mode === m ? "bg-gray-900 text-white" : "text-gray-700 hover:bg-gray-100"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div>
            <label htmlFor={`adj-${variantId}`} className="adm-label">
              {mode === "delta" ? "Antal (negativt för att minska)" : "Nytt lagersaldo"}
            </label>
            <input
              id={`adj-${variantId}`}
              type="number"
              inputMode="numeric"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
              }}
              className="adm-input w-full"
              placeholder={mode === "delta" ? "t.ex. 10 eller -5" : "ny mängd"}
            />
            <p className="adm-help">
              Nu: <span className="tabular-nums font-medium text-gray-900">{currentQuantity}</span>
              {preview !== null && (
                <>
                  {" "}→ efter: <span className={`tabular-nums font-medium ${preview < 0 ? "text-[#8e0b21]" : "text-gray-900"}`}>{preview}</span>
                </>
              )}
            </p>
          </div>
          <div>
            <label htmlFor={`adj-reason-${variantId}`} className="adm-label">Anledning</label>
            <select id={`adj-reason-${variantId}`} value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} className="adm-select w-full">
              {Object.entries(REASON_LABEL).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`adj-note-${variantId}`} className="adm-label">Anteckning (valfritt)</label>
            <input id={`adj-note-${variantId}`} value={note} onChange={(e) => setNote(e.target.value)} className="adm-input w-full" />
          </div>
          {error && <div className="adm-banner adm-banner-critical">{error}</div>}
        </div>
      </Dialog>
    </>
  );
}
