"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setFeeRate, deleteFeeRate } from "@/app/admin/(authenticated)/kostnader/actions";
import { sekAuto, longDay } from "@/lib/profit/format";

type Rate = { id: string; validFrom: string; percent: number; fixedSek: number; currencyPercent: number };

const pctText = (n: number) => `${n.toLocaleString("sv-SE", { maximumFractionDigits: 3 })} %`;

/** Shopify's fee per order (percent + fixed amount), from a date until the next rate. */
export function FeeEditor({ today, rates }: { today: string; rates: Rate[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [percent, setPercent] = useState(rates[0] ? String(rates[0].percent).replace(".", ",") : "");
  const [fixed, setFixed] = useState(rates[0] ? String(rates[0].fixedSek).replace(".", ",") : "0");
  const [currency, setCurrency] = useState(rates[0] ? String(rates[0].currencyPercent).replace(".", ",") : "0");
  const [validFrom, setValidFrom] = useState(rates.length ? today : "2026-01-01");

  function run(fn: () => ReturnType<typeof setFeeRate>, okText: string) {
    start(async () => {
      const r = await fn();
      setMessage(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }

  return (
    <section className="adm-card adm-card-pad">
      <h2 className="adm-card-title">Shopify- och valutaavgift per order</h2>
      <p className="adm-help mt-1">
        Dras från varje betald order som gått via Shopify Payments: procent av ordersumman plus ett fast belopp. Valutaavgiften är procent av varje betald order, oavsett betalsätt. Avgifterna ligger kvar om ordern återbetalas. Gäller från valt datum tills du anger
        en ny avgift.
      </p>

      {rates.length === 0 && (
        <p className="mt-3 rounded-lg bg-[#fff1e3] px-3 py-2 text-[13px] text-[#5e4200]">
          Ingen avgift är angiven ännu, så vinsten räknas utan Shopify-avgifter. Ange avgiften från din Shopify-plan (Inställningar → Betalningar) och spara.
        </p>
      )}

      <form
        className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setFeeRate({ percent, fixedSek: fixed, currencyPercent: currency, validFrom }), "Sparat. Siffrorna på startsidan är uppdaterade.");
        }}
      >
        <label className="block">
          <span className="adm-label">Procent av ordern</span>
          <input inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="t.ex. 2,1" className="adm-input w-full" required />
        </label>
        <label className="block">
          <span className="adm-label">Fast kr per order</span>
          <input inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value)} className="adm-input w-full" />
        </label>
        <label className="block">
          <span className="adm-label">Valutaavgift %</span>
          <input inputMode="decimal" value={currency} onChange={(e) => setCurrency(e.target.value)} className="adm-input w-full" />
        </label>
        <label className="block">
          <span className="adm-label">Gäller från</span>
          <input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className="adm-input w-full min-w-0" required />
        </label>
        <button type="submit" disabled={pending} className="adm-btn-primary col-span-2 sm:col-span-1">
          {pending ? "Sparar…" : "Spara"}
        </button>
      </form>
      {message && (
        <p role="status" className={`mt-2 text-[13px] ${message.ok ? "text-[#0c5132]" : "text-[#c70a24]"}`}>
          {message.text}
        </p>
      )}

      {rates.length > 0 && (
        <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-100">
          {rates.map((r, i) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-[13px]">
              <span className="text-gray-700">
                Från {longDay(r.validFrom)}
                {i === rates.findIndex((x) => x.validFrom <= today) && <span className="adm-badge adm-badge-success ml-2">Gäller nu</span>}
                {r.validFrom > today && <span className="adm-badge adm-badge-info ml-2">Kommande</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="whitespace-nowrap font-semibold tabular-nums text-gray-900">
                  {pctText(r.percent)}
                  {r.fixedSek > 0 && ` + ${sekAuto(r.fixedSek)}`}
                  {r.currencyPercent > 0 && ` · valuta ${pctText(r.currencyPercent)}`}
                </span>
                <button
                  type="button"
                  className="adm-btn-plain text-[13px] text-[#c70a24]"
                  disabled={pending}
                  onClick={() => {
                    if (confirm(`Ta bort avgiften från ${longDay(r.validFrom)}?`)) run(() => deleteFeeRate(r.id), "Borttagen.");
                  }}
                >
                  Ta bort
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

    </section>
  );
}
