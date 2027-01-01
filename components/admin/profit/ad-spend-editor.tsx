"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setAdRate, deleteAdRate, setAdDays, type CostActionResult } from "@/app/admin/(authenticated)/kostnader/actions";
import { sek, longDay, shortDay } from "@/lib/profit/format";

type Rate = { id: string; validFrom: string; dailySek: number };
type Range = { from: string; to: string; amount: number };

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  function run(fn: () => Promise<CostActionResult>, okText: string) {
    start(async () => {
      const r = await fn();
      setMessage(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }
  return { pending, message, run };
}

function Message({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return (
    <p role="status" className={`mt-2 text-[13px] ${m.ok ? "text-[#0c5132]" : "text-[#c70a24]"}`}>
      {m.text}
    </p>
  );
}

const rangeLabel = (r: Range) => (r.from === r.to ? longDay(r.from) : `${shortDay(r.from)} – ${longDay(r.to)}`);

export function AdSpendEditor({ today, todayCost, rates, ranges }: { today: string; todayCost: number; rates: Rate[]; ranges: Range[] }) {
  const rate = useAction();
  const days = useAction();
  const [daily, setDaily] = useState(rates[0] ? String(rates[0].dailySek) : "500");
  const [validFrom, setValidFrom] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [dayAmount, setDayAmount] = useState("0");

  return (
    <div className="flex flex-col gap-4">
      <section className="adm-card adm-card-pad">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="adm-card-title">Daglig annonskostnad</h2>
          <span className="text-[13px] text-gray-600">
            Idag: <span className="font-semibold tabular-nums text-gray-900">{sek(todayCost)}</span>
          </span>
        </div>
        <p className="adm-help mt-1">Gäller från valt datum och framåt, tills du anger en ny kostnad. Dagar före datumet behåller sin kostnad.</p>

        {rates.length === 0 && (
          <p className="mt-3 rounded-lg bg-[#fff1e3] px-3 py-2 text-[13px] text-[#5e4200]">
            Ingen annonskostnad är angiven ännu, så vinsten räknas utan annonser. Välj från vilket datum 500 kr per dag gäller och spara.
          </p>
        )}

        <form
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            rate.run(() => setAdRate({ dailySek: daily, validFrom }), "Sparat. Siffrorna på startsidan är uppdaterade.");
          }}
        >
          <label className="block">
            <span className="adm-label">Kronor per dag</span>
            <input inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} className="adm-input w-full" required />
          </label>
          <label className="block">
            <span className="adm-label">Gäller från</span>
            <input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className="adm-input w-full min-w-0" required />
          </label>
          <button type="submit" disabled={rate.pending} className="adm-btn-primary col-span-2 sm:col-span-1">
            {rate.pending ? "Sparar…" : "Spara"}
          </button>
        </form>
        <Message m={rate.message} />

        {rates.length > 0 && (
          <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-100">
            {rates.map((r, i) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                <span className="text-gray-700">
                  Från {longDay(r.validFrom)}
                  {i === 0 && r.validFrom <= today && <span className="adm-badge adm-badge-success ml-2">Gäller nu</span>}
                  {r.validFrom > today && <span className="adm-badge adm-badge-info ml-2">Kommande</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className="whitespace-nowrap font-semibold tabular-nums text-gray-900">{sek(r.dailySek)}/dag</span>
                  <button
                    type="button"
                    className="adm-btn-plain text-[13px] text-[#c70a24]"
                    disabled={rate.pending}
                    onClick={() => {
                      if (confirm(`Ta bort kostnaden från ${longDay(r.validFrom)}? Dagarna får då föregående kostnad.`)) rate.run(() => deleteAdRate(r.id), "Borttagen.");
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

      <section className="adm-card adm-card-pad">
        <h2 className="adm-card-title">Specifika datum</h2>
        <p className="adm-help mt-1">Sätt en egen kostnad för en dag eller ett intervall, t.ex. 0 kr när annonserna var avstängda. Går före den dagliga kostnaden.</p>
        <form
          id="ad-days-form"
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            days.run(() => setAdDays({ from, to, amountSek: dayAmount }), "Sparat.");
          }}
        >
          <label className="block">
            <span className="adm-label">Från</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="adm-input w-full min-w-0" required />
          </label>
          <label className="block">
            <span className="adm-label">Till och med</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="adm-input w-full min-w-0" required />
          </label>
          <label className="col-span-2 block sm:col-span-1">
            <span className="adm-label">Kronor per dag</span>
            <input inputMode="decimal" value={dayAmount} onChange={(e) => setDayAmount(e.target.value)} className="adm-input w-full" required />
          </label>
          <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-3">
            <button type="submit" disabled={days.pending} className="adm-btn-primary">
              {days.pending ? "Sparar…" : "Spara för datumen"}
            </button>
            <button type="button" className="adm-btn" disabled={days.pending} onClick={() => days.run(() => setAdDays({ from, to, amountSek: null }), "Datumen följer den dagliga kostnaden igen.")}>
              Återställ till daglig kostnad
            </button>
          </div>
        </form>
        <Message m={days.message} />

        {ranges.length > 0 && (
          <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-100">
            {ranges.map((r) => (
              <li key={r.from} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                <span className="text-gray-700">{rangeLabel(r)}</span>
                <span className="flex items-center gap-2">
                  <span className="whitespace-nowrap font-semibold tabular-nums text-gray-900">{r.amount === 0 ? "Avstängd (0 kr)" : `${sek(r.amount)}/dag`}</span>
                  <button
                    type="button"
                    className="adm-btn-plain text-[13px]"
                    disabled={days.pending}
                    onClick={() => {
                      setFrom(r.from);
                      setTo(r.to);
                      setDayAmount(String(r.amount));
                      document.getElementById("ad-days-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                  >
                    Ändra
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
