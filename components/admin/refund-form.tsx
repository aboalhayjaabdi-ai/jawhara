"use client";

import { useState, useTransition } from "react";
import { createRefund } from "@/app/admin/(authenticated)/orders/[id]/actions/refunds";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

/** "Återbetala" button + dialog (Stripe/manual orders; Shopify refunds are made in Shopify). */
export function RefundForm({ orderId, maxAmount, currency, className = "adm-btn" }: { orderId: string; maxAmount: number; currency: string; className?: string }) {
  const [amount, setAmount] = useState(maxAmount);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (maxAmount <= 0) return null;

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await createRefund(orderId, { amount, reason: reason || undefined });
      if (res.ok) {
        setOpen(false);
        toast(res.mode === "manual" ? "Återbetalningen är registrerad manuellt" : "Återbetalningen är genomförd");
      } else {
        setError(res.error);
      }
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAmount(maxAmount);
          setOpen(true);
        }}
        className={className}
      >
        Återbetala
      </button>
      <Dialog
        open={open}
        onClose={() => !isPending && setOpen(false)}
        title="Återbetala"
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={submit} disabled={isPending || amount <= 0} className="adm-btn-primary">
              {isPending ? "Bearbetar…" : `Återbetala ${amount} ${currency}`}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="adm-label" htmlFor={`refund-amount-${orderId}`}>
              Belopp ({currency})
            </label>
            <input
              id={`refund-amount-${orderId}`}
              type="number"
              inputMode="decimal"
              min={0}
              max={maxAmount}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(Math.min(maxAmount, Math.max(0, Number(e.target.value))))}
              className="adm-input w-full"
            />
            <div className="adm-help mt-1">
              Högst {maxAmount} {currency} kan återbetalas.
            </div>
          </div>
          <div>
            <label className="adm-label" htmlFor={`refund-reason-${orderId}`}>
              Anledning (valfritt)
            </label>
            <input id={`refund-reason-${orderId}`} value={reason} onChange={(e) => setReason(e.target.value)} className="adm-input w-full" />
          </div>
          {error && (
            <div role="alert" className="rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
              {error}
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
