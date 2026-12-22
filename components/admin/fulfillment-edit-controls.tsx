"use client";

import { useState, useTransition } from "react";
import { editFulfillmentTracking, cancelFulfillment } from "@/app/admin/(authenticated)/orders/[id]/actions/fulfillment-edit";
import type { AdminLocale } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { confirmAction, toast } from "./confirm-dialog";

/**
 * canCancel=false is the fulfillment_staff view: tracking only, no "cancel shipment" button.
 */
export function FulfillmentEditControls({
  fulfillmentId,
  orderId,
  currentTrackingNumber,
  locale = "sv",
  canCancel = true,
}: {
  fulfillmentId: string;
  orderId: string;
  currentTrackingNumber: string | null;
  locale?: AdminLocale;
  canCancel?: boolean;
}) {
  const [mode, setMode] = useState<"idle" | "editing">("idle");
  const [trackingNumber, setTrackingNumber] = useState(currentTrackingNumber ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submitEdit() {
    setError(null);
    startTransition(async () => {
      const result = await editFulfillmentTracking(fulfillmentId, orderId, { trackingNumber: trackingNumber.trim() });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMode("idle");
      toast(t(locale, "tracking.saved"));
    });
  }

  async function submitCancel() {
    const ok = await confirmAction({
      title: "Avbryt leveransen?",
      message: "Artiklarna markeras som ej fulfilled igen.",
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
          placeholder={t(locale, "fulfillment.trackingNumber")}
          aria-label={t(locale, "fulfillment.trackingNumber")}
          autoCapitalize="characters"
          autoComplete="off"
          autoFocus
          className="adm-input w-full"
        />
        {!currentTrackingNumber && <p className="adm-help">{t(locale, "tracking.notifyHint")}</p>}
        {error && <div role="alert" className="text-xs text-[#c70a24]">{error}</div>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={submitEdit}
            disabled={isPending || !trackingNumber.trim()}
            className="adm-btn-primary adm-btn-sm"
          >
            {isPending ? t(locale, "tracking.saving") : t(locale, "tracking.save")}
          </button>
          <button type="button" onClick={() => setMode("idle")} className="adm-btn adm-btn-sm">
            {t(locale, "tracking.close")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => setMode("editing")} className="adm-btn adm-btn-sm">
        {t(locale, currentTrackingNumber ? "tracking.edit" : "tracking.add")}
      </button>
      {canCancel && (
        <button type="button" onClick={submitCancel} disabled={isPending} className="adm-btn-plain px-1 text-xs text-[#c70a24]">
          {isPending ? "Avbryter…" : "Avbryt leverans"}
        </button>
      )}
      {error && <div role="alert" className="w-full text-xs text-[#c70a24]">{error}</div>}
    </div>
  );
}
