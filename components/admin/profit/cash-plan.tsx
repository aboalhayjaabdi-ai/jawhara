"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveBalance, saveCashSettings, type CashActionResult } from "@/app/admin/(authenticated)/vinstuttag/actions";
import type { CashReport } from "@/lib/profit/cash-report";
import { sek, longDay, shortDay } from "@/lib/profit/format";

const numText = (n: number) => String(n).replace(".", ",");

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  function run(fn: () => Promise<CashActionResult>, okText: string) {
    start(async () => {
      const r = await fn();
      setMessage(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }
  return { pending, message, run };
}

function Status({ message }: { message: { ok: boolean; text: string } | null }) {
  if (!message) return null;
  return (
    <p role="status" className={`mt-2 text-[13px] ${message.ok ? "text-[#0c5132]" : "text-[#c70a24]"}`}>
      {message.text}
    </p>
  );
}

function Row({ label, sub, value, strong, minus }: { label: string; sub?: string | null; value: number; strong?: boolean; minus?: boolean }) {
  return (
    <li className={`flex items-start justify-between gap-3 py-2 ${strong ? "font-semibold text-gray-900" : "text-gray-700"}`}>
      <span>
        {label}
        {sub && <span className="block text-[12px] font-normal text-gray-500">{sub}</span>}
      </span>
      <span className="whitespace-nowrap tabular-nums">
        {minus && value > 0 ? "− " : ""}
        {sek(value)}
      </span>
    </li>
  );
}

export function CashPlanView({ report }: { report: CashReport }) {
  const s = report.settings;
  const balanceAction = useAction();
  const settingsAction = useAction();
  const [balance, setBalance] = useState(s.balanceSek != null && s.balanceDate === report.today ? numText(s.balanceSek) : "");
  const [purchasedThrough, setPurchasedThrough] = useState(s.purchasedThrough ?? "");
  const [freightPaidThrough, setFreightPaidThrough] = useState(s.freightPaidThrough ?? "");
  const [buffer, setBuffer] = useState(numText(s.bufferSek));
  const [days, setDays] = useState(String(s.payoutBusinessDays));
  const [invoiceDays, setInvoiceDays] = useState(String(s.invoiceDaysAfterShipping));

  const blocked = report.blockers.length > 0;
  const needs: string[] = [];
  if (report.blockers.includes("balance")) needs.push(s.balanceDate ? `dagens saldo (senast angivet ${longDay(s.balanceDate)})` : "dagens saldo");
  if (report.blockers.includes("purchasedThrough")) needs.push("till vilket datum du har köpt in");
  if (report.blockers.includes("freightPaidThrough")) needs.push("till vilket orderdatum senaste betalda fraktfakturan gick");

  const upcomingTotal = report.upcoming.reduce((n, u) => n + u.amount, 0);

  return (
    <div className="space-y-4">
      {/* The answer */}
      <section className="adm-card adm-card-pad">
        <h2 className="adm-card-title">Det här kan du ta ut i dag</h2>
        {blocked ? (
          <p className="mt-3 rounded-lg bg-[#fff1e3] px-3 py-2 text-[13px] text-[#5e4200]">Inget belopp visas förrän du har angett {needs.join(", ")}. Det är för att sidan aldrig ska visa mer än du kan ta ut.</p>
        ) : report.takeOut > 0 ? (
          <p className="mt-2 text-[32px] font-semibold tabular-nums text-[#0c5132]">{sek(report.takeOut)}</p>
        ) : (
          <p className="mt-2 text-[15px] font-semibold text-[#c70a24]">Ta inte ut något i dag. Pengarna på kontot behövs till inköp och frakt som inte är betalda än.</p>
        )}

        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            balanceAction.run(() => saveBalance({ balance }), "Saldot är sparat.");
          }}
        >
          <label className="block min-w-[200px] flex-1">
            <span className="adm-label">Saldo på företagskontot just nu</span>
            <input inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="t.ex. 48 000" className="adm-input w-full" required />
          </label>
          <button type="submit" disabled={balanceAction.pending} className="adm-btn-primary">
            {balanceAction.pending ? "Sparar…" : "Räkna"}
          </button>
        </form>
        <Status message={balanceAction.message} />
        <p className="adm-help mt-2">Skriv in saldot samma dag som du tar ut. Ett saldo från en annan dag används inte.</p>
      </section>

      {/* How it is worked out */}
      <section className="adm-card adm-card-pad">
        <h2 className="adm-card-title">Så räknas det</h2>
        <ul className="mt-2 divide-y divide-gray-100 text-[14px]">
          <Row label="Saldo på kontot" value={report.balance} strong />
          <Row
            label="Inköp du inte har gjort än"
            sub={
              report.unpurchased.orders
                ? `${report.unpurchased.orders} ordrar efter ${s.purchasedThrough ? shortDay(s.purchasedThrough) : "–"}` +
                  (report.unpurchased.missingUnits ? `, varav ${report.unpurchased.missingUnits} st utan inköpspris räknade som ${sek(report.fallbackUnitSek)} st (dyraste priset)` : "")
                : "Allt är inköpt"
            }
            value={report.unpurchased.total}
            minus
          />
          <Row
            label="Frakt att betala"
            sub={
              report.freight.orders
                ? `${report.freight.orders} ordrar efter ${s.freightPaidThrough ? shortDay(s.freightPaidThrough) : "–"} som skickades för minst ${s.invoiceDaysAfterShipping} dagar sedan (fakturan har kommit), samma fraktpris som vinstberäkningen`
                : "Ingen fraktfaktura att betala"
            }
            value={report.freight.total}
            minus
          />
          {report.freightLater.orders > 0 && (
            <li className="py-2 text-[12px] text-gray-500">
              Räknas en kommande fredag: frakt för {report.freightLater.orders} nyligen skickade ordrar, {sek(report.freightLater.total)}
              {report.freightLater.firstDue ? ` (första fakturan väntas ${shortDay(report.freightLater.firstDue)})` : ""}. Dras inte nu.
            </li>
          )}
          <Row label="Buffert" sub="Annonser som inte dragits än, returer och oväntade kostnader" value={report.buffer} minus />
          <Row label="Du kan ta ut (avrundat nedåt)" value={blocked ? 0 : report.takeOut} strong />
        </ul>
      </section>

      {/* Settings */}
      <section className="adm-card adm-card-pad">
        <h2 className="adm-card-title">Uppgifter</h2>
        <p className="adm-help mt-1">Uppdatera datumen när du har köpt in eller betalat en fraktfaktura. Glömmer du det räknar sidan med att kostnaden är obetald, så du tar aldrig ut för mycket.</p>
        <form
          className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            settingsAction.run(() => saveCashSettings({ purchasedThrough, freightPaidThrough, bufferSek: buffer, payoutBusinessDays: days, invoiceDaysAfterShipping: invoiceDays }), "Sparat.");
          }}
        >
          <label className="block">
            <span className="adm-label">Inköpt till och med orderdatum</span>
            <input type="date" max={report.today} value={purchasedThrough} onChange={(e) => setPurchasedThrough(e.target.value)} className="adm-input w-full" required />
          </label>
          <label className="block">
            <span className="adm-label">Senaste betalda fraktfakturan gällde ordrar till och med</span>
            <input type="date" max={report.today} value={freightPaidThrough} onChange={(e) => setFreightPaidThrough(e.target.value)} className="adm-input w-full" required />
          </label>
          <label className="block">
            <span className="adm-label">Buffert (kr)</span>
            <input inputMode="decimal" value={buffer} onChange={(e) => setBuffer(e.target.value)} className="adm-input w-full" required />
          </label>
          <label className="block">
            <span className="adm-label">Fraktfakturan kommer (dagar efter skick)</span>
            <input inputMode="numeric" value={invoiceDays} onChange={(e) => setInvoiceDays(e.target.value)} className="adm-input w-full" required />
          </label>
          <label className="block">
            <span className="adm-label">Utbetalning efter (vardagar)</span>
            <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} className="adm-input w-full" required />
          </label>
          <div className="flex items-end">
            <button type="submit" disabled={settingsAction.pending} className="adm-btn-primary w-full sm:w-auto">
              {settingsAction.pending ? "Sparar…" : "Spara uppgifter"}
            </button>
          </div>
        </form>
        <Status message={settingsAction.message} />
      </section>

      {/* Payouts still to come -- information only, never counted above */}
      <section className="adm-card adm-card-pad">
        <h2 className="adm-card-title">Utbetalningar på väg in</h2>
        <p className="adm-help mt-1">
          Uppskattat: ordersumman minus Shopify- och valutaavgift, {s.payoutBusinessDays} vardagar efter ordern (helgdagar räknas som vanliga dagar; lördag, söndag och måndag kommer samma dag). Räknas <strong>inte</strong> in i beloppet ovan förrän pengarna finns på kontot.
        </p>
        {report.upcoming.length === 0 ? (
          <p className="mt-3 text-[13px] text-gray-500">Inga utbetalningar väntas.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100 text-[13px]">
            {report.upcoming.map((u) => (
              <li key={u.day} className="flex items-center justify-between gap-3 py-2">
                <span className="text-gray-700">
                  {new Date(`${u.day}T12:00:00Z`).toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}
                  <span className="ml-2 text-gray-500">{u.orders} ordrar</span>
                </span>
                <span className="whitespace-nowrap font-semibold tabular-nums text-gray-900">{sek(u.amount)}</span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 py-2 font-semibold">
              <span>Totalt på väg in</span>
              <span className="tabular-nums">{sek(upcomingTotal)}</span>
            </li>
          </ul>
        )}
      </section>
    </div>
  );
}
