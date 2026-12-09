"use client";

import { useState, useTransition } from "react";
import { createFulfillment } from "@/app/admin/(authenticated)/orders/[id]/actions/fulfillment";
import type { AdminLocale } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { toast } from "./confirm-dialog";

type UnfulfilledItem = { id: string; title: string; sku: string | null; remaining: number };

export function FulfillmentForm({ orderId, items, locale = "sv" }: { orderId: string; items: UnfulfilledItem[]; locale?: AdminLocale }) {
  const [selected, setSelected] = useState<Record<string, number>>(Object.fromEntries(items.map((i) => [i.id, i.remaining])));
  const [checked, setChecked] = useState<Record<string, boolean>>(Object.fromEntries(items.map((i) => [i.id, true])));
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setError(null);
    const lines = items.filter((i) => checked[i.id] && selected[i.id] > 0).map((i) => ({ orderItemId: i.id, quantity: selected[i.id] }));
    if (lines.length === 0) {
      setError(t(locale, "fulfillment.selectAtLeastOne"));
      return;
    }
    startTransition(async () => {
      const result = await createFulfillment(orderId, {
        items: lines,
        trackingNumber: trackingNumber.trim() || undefined,
        trackingUrl: trackingUrl.trim() || undefined,
      });
      if (!result.ok) setError(result.error);
      else {
        toast(t(locale, "fulfillment.done"));
        setTrackingNumber("");
        setTrackingUrl("");
      }
    });
  }

  if (items.length === 0) return null;

  return (
    <section className="adm-card">
      <div className="adm-card-header">
        <h2 className="adm-card-title flex items-center gap-2">
          <span className="adm-badge adm-badge-dot adm-badge-warning">{t(locale, "orders.status.UNFULFILLED")}</span>
          {t(locale, "fulfillment.title")}
        </h2>
      </div>
      <ul className="divide-y divide-gray-100">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 px-4 py-2.5 md:px-5">
            <input
              type="checkbox"
              id={`ff-${item.id}`}
              checked={checked[item.id]}
              onChange={(e) => setChecked((c) => ({ ...c, [item.id]: e.target.checked }))}
              className="h-5 w-5 flex-shrink-0 md:h-4 md:w-4"
            />
            <label htmlFor={`ff-${item.id}`} className="min-w-0 flex-1 cursor-pointer text-[13px]">
              <span className="block text-gray-900">{item.title}</span>
              {item.sku && <span className="block text-xs text-gray-500">{item.sku}</span>}
            </label>
            <div className="flex flex-shrink-0 items-center gap-1.5 text-xs text-gray-500">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={item.remaining}
                aria-label={`${t(locale, "order.qty")}: ${item.title}`}
                value={selected[item.id]}
                onChange={(e) => setSelected((s) => ({ ...s, [item.id]: Math.min(item.remaining, Math.max(0, Number(e.target.value))) }))}
                className="adm-input adm-input-sm w-16 text-right"
              />
              <span className="whitespace-nowrap">
                {t(locale, "fulfillment.remaining")} {item.remaining}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <div className="border-t border-gray-100 px-4 py-3 md:px-5">
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            value={trackingNumber}
            onChange={(e) => setTrackingNumber(e.target.value)}
            placeholder={t(locale, "fulfillment.trackingNumber")}
            aria-label={t(locale, "fulfillment.trackingNumber")}
            autoCapitalize="characters"
            autoComplete="off"
            className="adm-input w-full"
          />
          <input
            value={trackingUrl}
            onChange={(e) => setTrackingUrl(e.target.value)}
            placeholder={t(locale, "fulfillment.trackingUrl")}
            aria-label={t(locale, "fulfillment.trackingUrl")}
            inputMode="url"
            autoComplete="off"
            className="adm-input w-full"
          />
        </div>
        <p className="adm-help mt-1.5">{t(locale, "fulfillment.notifyHint")}</p>
        {error && (
          <div role="alert" className="mt-2 text-[13px] text-[#c70a24]">
            {error}
          </div>
        )}
        <div className="mt-3 flex justify-end">
          <button type="button" onClick={submit} disabled={isPending} className="adm-btn-primary w-full sm:w-auto">
            {isPending ? t(locale, "fulfillment.submitting") : t(locale, "fulfillment.submit")}
          </button>
        </div>
      </div>
    </section>
  );
}
