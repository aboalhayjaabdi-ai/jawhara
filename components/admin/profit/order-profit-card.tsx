"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveOrderCostOverride } from "@/app/admin/(authenticated)/kostnader/actions";
import type { OrderProfitResult } from "@/lib/profit/report";
import { sek, sekAuto, pct } from "@/lib/profit/format";

function Row({ label, value, sub, strong }: { label: string; value: string; sub?: string | null; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "border-t border-gray-100 pt-2 text-sm font-semibold" : ""}`}>
      <dt className={strong ? "text-gray-900" : "text-gray-600"}>
        {label}
        {sub && <span className="block text-xs font-normal text-gray-500">{sub}</span>}
      </dt>
      <dd className="tabular-nums text-gray-900">{value}</dd>
    </div>
  );
}

/** Ordervärde, inköp, frakt, annonsandel och vinst för en order -- samma beräkning som startsidan. */
export function OrderProfitCard({ orderId, p }: { orderId: string; p: OrderProfitResult }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [purchase, setPurchase] = useState(p.purchaseOverridden ? String(p.purchase) : "");
  const [freight, setFreight] = useState(p.freightOverridden ? String(p.freight) : "");
  const [noteText, setNoteText] = useState(p.overrideNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const positive = p.profit >= 0;
  const missing = p.lines.filter((l) => l.status === "missing");
  const uncertain = p.lines.filter((l) => l.status === "uncertain");

  function save(reset = false) {
    start(async () => {
      const r = await saveOrderCostOverride({
        orderId,
        purchaseCostSek: reset ? null : purchase,
        freightCostSek: reset ? null : freight,
        note: reset ? "" : noteText,
      });
      if (!r.ok) return setError(r.error);
      setError(null);
      setEditing(false);
      if (reset) {
        setPurchase("");
        setFreight("");
        setNoteText("");
      }
      router.refresh();
    });
  }

  return (
    <section className="adm-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5 md:px-5">
        <h2 className="adm-card-title">Vinst</h2>
        <button type="button" className="adm-btn-plain text-[13px]" onClick={() => setEditing((v) => !v)}>
          {editing ? "Stäng" : "Korrigera"}
        </button>
      </div>

      {!p.included && (
        <p className="mx-4 mt-2 rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-600 md:mx-5">
          Ordern räknas inte på startsidan (den är obetald, avbruten, dold eller en testorder). Siffrorna visar vad den skulle ge.
        </p>
      )}

      <dl className="space-y-1.5 px-4 pb-3 pt-3 text-[13px] md:px-5">
        <Row label="Ordervärde" value={sekAuto(p.revenue)} sub={p.refunded > 0 ? `efter återbetalning ${sek(p.refunded)}` : null} />
        <Row
          label="Inköpskostnad"
          value={`−${sekAuto(p.purchase)}`}
          sub={p.purchaseOverridden ? "korrigerad manuellt" : missing.length ? "ofullständig – pris saknas" : uncertain.length ? "osäker koppling" : null}
        />
        <Row label="Fraktkostnad" value={`−${sekAuto(p.freight)}`} sub={p.freightOverridden ? `korrigerad (beräknad ${sek(p.freightCalculated)})` : null} />
        <Row
          label="Annonsandel"
          value={`−${sekAuto(p.ads)}`}
          sub={p.included && p.ordersThatDay > 0 ? `${sek(p.adDay)} delat på ${p.ordersThatDay} ${p.ordersThatDay === 1 ? "order" : "ordrar"} samma dag` : null}
        />
        <div className="flex items-baseline justify-between gap-4 border-t border-gray-100 pt-2">
          <dt className="text-sm font-semibold text-gray-900">Beräknad vinst</dt>
          <dd className={`text-base font-semibold tabular-nums ${positive ? "text-[#0c5132]" : "text-[#c70a24]"}`}>
            {sekAuto(p.profit)}
            {p.revenue > 0 && <span className="ml-1.5 text-xs font-medium">({pct(p.profit / p.revenue)})</span>}
          </dd>
        </div>
      </dl>

      {!p.purchaseOverridden && p.lines.length > 0 && (
        <ul className="space-y-1 border-t border-gray-100 px-4 py-3 text-xs md:px-5">
          {p.lines.map((l) => (
            <li key={l.itemId} className="flex justify-between gap-3">
              <span className="min-w-0 truncate text-gray-600">
                {l.quantity} × {l.title}
              </span>
              {l.status === "missing" ? (
                <Link href="/admin/kostnader?tab=inkop&status=missing" className="flex-shrink-0 font-medium text-[#c70a24] underline">
                  Pris saknas
                </Link>
              ) : (
                <span className={`flex-shrink-0 tabular-nums ${l.status === "uncertain" ? "text-[#8a6116]" : "text-gray-900"}`}>
                  {sekAuto(l.totalSek ?? 0)}
                  {l.status === "uncertain" && " · osäker"}
                  {l.from === "model" && " · samma modell"}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <form
          className="border-t border-gray-100 bg-gray-50 px-4 py-3 md:px-5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="adm-label">Inköpskostnad (kr)</span>
              <input
                inputMode="decimal"
                value={purchase}
                onChange={(e) => setPurchase(e.target.value)}
                placeholder={`Auto: ${Math.round(p.lines.reduce((s, l) => s + (l.totalSek ?? 0), 0))}`}
                className="adm-input w-full"
              />
            </label>
            <label className="block">
              <span className="adm-label">Fraktkostnad (kr)</span>
              <input inputMode="decimal" value={freight} onChange={(e) => setFreight(e.target.value)} placeholder={`Auto: ${Math.round(p.freightCalculated)}`} className="adm-input w-full" />
            </label>
            <label className="col-span-2 block">
              <span className="adm-label">Anteckning (valfri)</span>
              <input value={noteText} onChange={(e) => setNoteText(e.target.value)} className="adm-input w-full" placeholder="t.ex. faktura 12/12" />
            </label>
          </div>
          <p className="adm-help mt-1.5">Lämna ett fält tomt för automatisk beräkning.</p>
          {error && <p className="mt-2 text-[13px] text-[#c70a24]">{error}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className="adm-btn-primary">
              {pending ? "Sparar…" : "Spara"}
            </button>
            {(p.purchaseOverridden || p.freightOverridden) && (
              <button type="button" disabled={pending} className="adm-btn" onClick={() => save(true)}>
                Återställ till automatiskt
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
