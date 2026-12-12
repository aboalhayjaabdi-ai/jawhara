"use client";

import { useState, useTransition } from "react";
import { createReturn } from "@/app/admin/(authenticated)/orders/[id]/actions/returns";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

type ReturnableItem = { id: string; title: string; quantity: number };

/** "Registrera retur" button + dialog: which items came back, how many, and whether to restock. */
export function ReturnForm({ orderId, items, className = "adm-btn" }: { orderId: string; items: ReturnableItem[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [qty, setQty] = useState<Record<string, number>>(Object.fromEntries(items.map((i) => [i.id, i.quantity])));
  const [restock, setRestock] = useState<Record<string, boolean>>(Object.fromEntries(items.map((i) => [i.id, true])));
  const [resolution, setResolution] = useState<"refund" | "exchange" | "none">("refund");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (items.length === 0) return null;

  function submit() {
    setError(null);
    const lines = items.filter((i) => checked[i.id] && qty[i.id] > 0).map((i) => ({ orderItemId: i.id, quantity: qty[i.id], restock: restock[i.id] }));
    if (lines.length === 0) {
      setError("Välj minst en artikel.");
      return;
    }
    startTransition(async () => {
      const result = await createReturn(orderId, { reason: reason || undefined, resolution, items: lines });
      if (result.ok) {
        setOpen(false);
        setChecked({});
        toast("Returen är registrerad");
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        Registrera retur
      </button>
      <Dialog
        open={open}
        onClose={() => !isPending && setOpen(false)}
        title="Registrera retur"
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={submit} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Registrerar…" : "Registrera retur"}
            </button>
          </>
        }
      >
        <div className="adm-label">Returnerade artiklar</div>
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
              <input
                type="checkbox"
                id={`ret-${item.id}`}
                checked={!!checked[item.id]}
                onChange={(e) => setChecked((c) => ({ ...c, [item.id]: e.target.checked }))}
                className="h-5 w-5 flex-shrink-0 md:h-4 md:w-4"
              />
              <label htmlFor={`ret-${item.id}`} className="min-w-0 flex-1 cursor-pointer text-gray-900">
                {item.title}
              </label>
              <div className="flex w-full items-center gap-3 pl-8 sm:w-auto sm:pl-0">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={item.quantity}
                  aria-label={`Antal: ${item.title}`}
                  value={qty[item.id]}
                  onChange={(e) => setQty((q) => ({ ...q, [item.id]: Math.min(item.quantity, Math.max(0, Number(e.target.value))) }))}
                  className="adm-input adm-input-sm w-16 text-right"
                />
                <label className="flex items-center gap-1.5 text-xs text-gray-600">
                  <input type="checkbox" checked={!!restock[item.id]} onChange={(e) => setRestock((r) => ({ ...r, [item.id]: e.target.checked }))} />
                  Tillbaka i lager
                </label>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="adm-label" htmlFor={`ret-res-${orderId}`}>
              Åtgärd
            </label>
            <select id={`ret-res-${orderId}`} value={resolution} onChange={(e) => setResolution(e.target.value as typeof resolution)} className="adm-select w-full">
              <option value="refund">Återbetalning</option>
              <option value="exchange">Byte</option>
              <option value="none">Ingen åtgärd</option>
            </select>
          </div>
          <div>
            <label className="adm-label" htmlFor={`ret-reason-${orderId}`}>
              Anledning (valfritt)
            </label>
            <input id={`ret-reason-${orderId}`} value={reason} onChange={(e) => setReason(e.target.value)} className="adm-input w-full" />
          </div>
        </div>
        {resolution === "refund" && <p className="adm-help mt-3">Själva återbetalningen görs separat med knappen Återbetala när returen är registrerad.</p>}
        {error && (
          <div role="alert" className="mt-3 rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
            {error}
          </div>
        )}
      </Dialog>
    </>
  );
}
