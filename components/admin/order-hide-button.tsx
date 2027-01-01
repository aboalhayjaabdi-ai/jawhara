"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { hideOrders, unhideOrders } from "@/app/admin/(authenticated)/orders/actions/hide";
import { confirmAction, toast } from "./confirm-dialog";

export function OrderHideButton({ orderId, hidden, className = "adm-btn" }: { orderId: string; hidden: boolean; className?: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  async function run() {
    if (!hidden) {
      const ok = await confirmAction({
        title: "Ta bort ordern från listan?",
        message: "Ordern flyttas till fliken Borttagna och kan återställas när som helst. Betalningar, bokföring och kunddata påverkas inte.",
        confirmLabel: "Ta bort från listan",
        destructive: true,
      });
      if (!ok) return;
    }
    startTransition(async () => {
      const result = hidden ? await unhideOrders([orderId]) : await hideOrders([orderId]);
      if (!result.ok) {
        toast(result.error, { error: true });
        return;
      }
      toast(hidden ? "Ordern är återställd" : "Ordern är borttagen från listan");
      router.refresh();
    });
  }

  return (
    <button type="button" onClick={run} disabled={isPending} className={className}>
      {isPending ? "Arbetar…" : hidden ? "Återställ order" : "Ta bort från listan"}
    </button>
  );
}
