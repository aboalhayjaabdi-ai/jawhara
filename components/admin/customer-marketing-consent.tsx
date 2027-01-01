"use client";

import { useState, useTransition } from "react";
import { updateMarketingConsent } from "@/app/admin/(authenticated)/customers/[id]/actions/core";
import { Card } from "./ui";
import { toast } from "./confirm-dialog";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

export function CustomerMarketingConsent({
  customerId,
  initialAccepts,
  consentUpdatedAt,
  isNewsletterSubscriber,
}: {
  customerId: string;
  initialAccepts: boolean;
  consentUpdatedAt: string | null;
  isNewsletterSubscriber: boolean;
}) {
  const [accepts, setAccepts] = useState(initialAccepts);
  const [updatedAt, setUpdatedAt] = useState(consentUpdatedAt);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggle() {
    setError(null);
    const next = !accepts;
    startTransition(async () => {
      const result = await updateMarketingConsent(customerId, next);
      if (result.ok) {
        setAccepts(next);
        setUpdatedAt(new Date().toISOString());
        toast(next ? "Markerad som prenumerant" : "Samtycket drogs tillbaka");
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <Card title="Marknadsföring" bodyClassName="space-y-2 text-[13px]">
      <div className="flex items-center justify-between gap-3">
        <span>
          <span className="text-gray-600">E-post: </span>
          {accepts ? <span className="adm-badge adm-badge-success">Prenumererar</span> : <span className="adm-badge">Ej prenumerant</span>}
        </span>
        <button type="button" onClick={toggle} disabled={isPending} className="adm-btn adm-btn-sm">
          {isPending ? "Sparar…" : accepts ? "Dra tillbaka" : "Markera som godkänt"}
        </button>
      </div>
      {updatedAt && <div className="text-xs text-gray-500">Ändrat {formatDate(updatedAt)}</div>}
      <div className="text-xs text-gray-500">
        Nyhetsbrev på webbplatsen: <span className="font-medium text-gray-700">{isNewsletterSubscriber ? "Ja" : "Nej"}</span> (separat lista, kopplas inte automatiskt till samtycket ovan)
      </div>
      {error && <div className="text-xs text-[#c70a24]">{error}</div>}
    </Card>
  );
}
