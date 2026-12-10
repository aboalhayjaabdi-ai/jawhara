"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { cancelJob, retryJob } from "@/app/admin/(authenticated)/email/actions";

export function JobActions({ jobId, status }: { jobId: string; status: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (status !== "pending" && status !== "failed") return null;
  return (
    <span className="ml-auto flex gap-1.5">
      {status === "pending" && (
        <button
          type="button"
          className="adm-btn adm-btn-sm"
          disabled={pending}
          onClick={async () => {
            if (!(await confirmAction({ title: "Avbryt det schemalagda mejlet?", confirmLabel: "Avbryt mejlet", cancelLabel: "Behåll", destructive: true }))) return;
            start(async () => {
              const r = await cancelJob(jobId);
              if (!r.ok) toast(r.error, { error: true });
              router.refresh();
            });
          }}
        >
          Avbryt
        </button>
      )}
      {status === "failed" && (
        <button
          type="button"
          className="adm-btn adm-btn-sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await retryJob(jobId);
              if (!r.ok) toast(r.error, { error: true });
              else toast("Försöker igen");
              router.refresh();
            })
          }
        >
          Försök igen
        </button>
      )}
    </span>
  );
}
