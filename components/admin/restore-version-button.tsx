"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { restoreVersionAction } from "@/app/admin/(authenticated)/storefront/history/actions";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";

/** Copies a published version into the draft (after confirmation) and opens the editor. */
export function RestoreVersionButton({ version }: { version: number }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  async function restore() {
    const ok = await confirmAction({
      title: `Återställ version ${version} till utkastet?`,
      message: "Det nuvarande utkastet ersätts. Webbutiken påverkas inte förrän du publicerar.",
      confirmLabel: "Återställ",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await restoreVersionAction(version);
      if (result.ok) {
        toast(`Version ${version} är nu utkastet`);
        router.push("/admin/storefront");
      } else toast(result.error, { error: true });
    });
  }

  return (
    <button type="button" onClick={restore} disabled={isPending} className="adm-btn adm-btn-sm whitespace-nowrap">
      {isPending ? "Återställer…" : "Återställ"}
    </button>
  );
}
