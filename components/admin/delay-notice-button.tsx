"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { sendDelayNoticeAction } from "@/app/admin/(authenticated)/forseningar/actions";

/** Sends the delay e-mail for one order after an explicit confirmation – it reaches the customer
 * and can only be sent once per order. */
export function DelayNoticeButton({ orderId, orderNumber, email, code }: { orderId: string; orderNumber: string; email: string | null; code: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [sent, setSent] = useState(false);

  async function send() {
    if (!email) return;
    const ok = await confirmAction({
      title: `Skicka förseningsmejl för ${orderNumber}?`,
      message: `Mejlet skickas till ${email} med rabattkoden ${code}. Kontrollera först på 17TRACK att paketet inte har levererats. Det kan bara skickas en gång.`,
      confirmLabel: "Skicka mejl",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await sendDelayNoticeAction(orderId);
      if (result.ok) {
        setSent(true);
        toast(`Förseningsmejl skickat för ${orderNumber}`);
        router.refresh();
      } else {
        toast(result.error, { error: true });
      }
    });
  }

  if (sent) return <span className="adm-badge adm-badge-success">Skickat</span>;
  return (
    <button type="button" onClick={send} disabled={!email || isPending} title={email ? undefined : "Ordern saknar e-postadress"} className="adm-btn adm-btn-sm whitespace-nowrap">
      {isPending ? "Skickar…" : "Skicka mejl"}
    </button>
  );
}
