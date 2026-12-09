"use client";

import { useState, useTransition } from "react";
import { editFulfillmentTracking, cancelFulfillment } from "@/app/admin/(authenticated)/orders/[id]/actions/fulfillment-edit";
import { confirmAction, toast } from "./confirm-dialog";

export function FulfillmentEditControls({
  fulfillmentId,
  orderId,
  currentTrackingNumber,
  currentTrackingUrl,
}: {
  fulfillmentId: string;
  orderId: string;
  currentTrackingNumber: string | null;
  currentTrackingUrl: string | null;
}) {
  const [mode, setMode] = useState<"idle" | "editing">("idle");
  const [trackingNumber, setTrackingNumber] = useState(currentTrackingNumber ?? "");
  const [trackingUrl, setTrackingUrl] = useState(currentTrackingUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submitEdit() {
    setError(null);
    startTransition(async () => {
      const result = await editFulfillmentTracking(fulfillmentId, orderId, { trackingNumber, trackingUrl: trackingUrl || undefined });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMode("idle");
      toast("Spårningen är sparad");
    });
  }

  async function submitCancel() {
    const ok = await confirmAction({
      title: "Avbryt leveransen?",
      message: "Artiklarna markeras som ej levererade igen.",
      confirmLabel: "Avbryt leverans",
      cancelLabel: "Behåll",
      destructive: true,
    });
    if (!ok) return;
    setError(null);
    startTransition(async () => {
      const result = await cancelFulfillment(fulfillmentId, orderId);
      if (!result.ok) setError(result.error);
      else toast("Leveransen är avbruten");
    });
  }

  if (mode === "editing") {
    return (
      <div className="mt-3 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
        <input
          value={trackingNumber}
          onChange={(e) => setTrackingNumber(e.target.value)}
          placeholder="Spårningsnummer"
          aria-label="Spårningsnummer"
          autoFocus
          className="adm-input w-full"
        />
        <input
          value={trackingUrl}
          onChange={(e) => setTrackingUrl(e.target.value)}
          placeholder="Spårningslänk (valfritt)"
          aria-label="Spårningslänk"
          inputMode="url"
          className="adm-input w-full"
        />
        {error && <div className="text-xs text-[#c70a24]">{error}</div>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={submitEdit}
            disabled={isPending || !trackingNumber.trim()}
            className="adm-btn-primary adm-btn-sm"
          >
            {isPending ? "Sparar..." : "Spara"}
          </button>
          <button type="button" onClick={() => setMode("idle")} className="adm-btn adm-btn-sm">
            Avbryt
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => setMode("editing")} className="adm-btn adm-btn-sm">
        {currentTrackingNumber ? "Redigera spårning" : "Lägg till spårning"}
      </button>
      <button type="button" onClick={submitCancel} disabled={isPending} className="adm-btn-plain px-1 text-xs text-[#c70a24]">
        {isPending ? "Avbryter…" : "Avbryt leverans"}
      </button>
      {error && <div role="alert" className="w-full text-xs text-[#c70a24]">{error}</div>}
    </div>
  );
}
