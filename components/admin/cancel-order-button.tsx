"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelOrder } from "@/app/admin/(authenticated)/orders/[id]/actions/cancellation";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

export function CancelOrderButton({ orderId, className = "adm-btn text-[#c70a24]" }: { orderId: string; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function close() {
    if (isPending) return;
    setOpen(false);
    setError(null);
    setNeedsConfirmation(false);
  }

  function submit(force: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await cancelOrder(orderId, reason, force);
      if (result.ok) {
        setOpen(false);
        toast("Ordern är avbruten");
        router.refresh();
      } else if (result.needsConfirmation) {
        setNeedsConfirmation(true);
        setError(result.error);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        Avbryt order
      </button>
      <Dialog
        open={open}
        onClose={close}
        title="Avbryt order"
        footer={
          <>
            <button type="button" onClick={close} disabled={isPending} className="adm-btn">
              Behåll ordern
            </button>
            <button type="button" onClick={() => submit(needsConfirmation)} disabled={isPending} className="adm-btn-critical">
              {isPending ? "Avbryter…" : needsConfirmation ? "Avbryt trots leverans" : "Avbryt order"}
            </button>
          </>
        }
      >
        <p className="mb-3">Ordern markeras som avbruten. Återbetalning görs separat.</p>
        <label className="adm-label" htmlFor={`cancel-reason-${orderId}`}>
          Anledning (valfritt)
        </label>
        <input id={`cancel-reason-${orderId}`} value={reason} onChange={(e) => setReason(e.target.value)} className="adm-input w-full" />
        {error && (
          <div role="alert" className="mt-3 rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
            {error}
          </div>
        )}
      </Dialog>
    </>
  );
}
