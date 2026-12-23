"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { resendMessage } from "@/app/admin/(authenticated)/email/actions";

export function ResendButton({ messageId, to }: { messageId: string; to: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="adm-btn"
      disabled={pending}
      onClick={async () => {
        if (!(await confirmAction({ title: "Skicka mejlet igen?", message: `Samma innehåll skickas till ${to} som ett nytt mejl. Originalet ligger kvar i historiken.`, confirmLabel: "Skicka igen" }))) return;
        start(async () => {
          const r = await resendMessage(messageId);
          if (!r.ok) toast(r.error, { error: true });
          else toast(r.message ?? "Skickat");
          router.refresh();
        });
      }}
    >
      {pending ? "Skickar…" : "Skicka igen"}
    </button>
  );
}
