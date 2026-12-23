"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decideReview, retryReview, sendKlarnaTestMail, setAutomation, type KlarnaActionResult } from "@/app/admin/(authenticated)/klarna-kontroll/actions";
import { confirmAction, toast } from "../confirm-dialog";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<KlarnaActionResult>) =>
    start(async () => {
      try {
        const r = await fn();
        toast(r.ok ? r.message : r.error, { error: !r.ok, duration: r.ok ? 3500 : 8000 });
      } catch {
        toast("Något gick fel. Ladda om sidan och kontrollera ordern.", { error: true });
      }
      router.refresh();
    });
  return { pending, run };
}

export function DecisionButtons({ id, name }: { id: string; name: string }) {
  const { pending, run } = useRun();
  async function decide(decision: "approve" | "reject") {
    const ok = await confirmAction(
      decision === "approve"
        ? { title: `Godkänn ${name}?`, message: "Betalningen dras om den bara är reserverad, och leveransen släpps.", confirmLabel: "Godkänn" }
        : { title: `Neka ${name}?`, message: "Ordern avbryts och pengarna går tillbaka. Kunden får Klarna-mejlet och en rabattkod. Det går inte att ångra.", confirmLabel: "Neka och avbryt", cancelLabel: "Behåll ordern", destructive: true },
    );
    if (ok) run(() => decideReview(id, decision));
  }
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="adm-btn-primary" disabled={pending} onClick={() => decide("approve")}>{pending ? "Arbetar…" : "Godkänn"}</button>
      <button type="button" className="adm-btn-critical" disabled={pending} onClick={() => decide("reject")}>Neka och avbryt</button>
    </div>
  );
}

export function RetryButton({ id }: { id: string }) {
  const { pending, run } = useRun();
  return <button type="button" className="adm-btn" disabled={pending} onClick={() => run(() => retryReview(id))}>{pending ? "Försöker…" : "Försök igen nu"}</button>;
}

export function TestMailButton({ disabled }: { disabled: boolean }) {
  const { pending, run } = useRun();
  return <button type="button" className="adm-btn" disabled={pending || disabled} onClick={() => run(sendKlarnaTestMail)}>Skicka testmejl till larmadressen</button>;
}

const CONFIRM = [
  "Klarna eller Shopify har skriftligen bekräftat att vi får neka enskilda Klarna-alternativ",
  "Shopifys egna mejl om avbokning och återbetalning är avstängda eller okej att skicka",
  "Jag har granskat testlägets beslut och de stämmer",
];

export function AutomationSwitch({ live, ready }: { live: boolean; ready: boolean }) {
  const { pending, run } = useRun();
  const [checked, setChecked] = useState<boolean[]>(CONFIRM.map(() => false));
  if (live) {
    return (
      <>
        <p className="mb-3">När du stänger av automatiken fryses alla pågående ordrar. Har butiken manuell betalningsinsamling måste du då dra betalningarna själv i Shopify.</p>
        <button type="button" className="adm-btn-critical" disabled={pending} onClick={() => run(() => setAutomation(false, false))}>Stäng av automatiken</button>
      </>
    );
  }
  return (
    <>
      <p className="mb-3">Automatiken är av (testläge). Slår du på den gäller den bara ordrar som läggs därefter.</p>
      <div className="mb-3 space-y-2">
        {CONFIRM.map((text, i) => (
          <label key={text} className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={checked[i]} onChange={(e) => setChecked(checked.map((c, j) => (j === i ? e.target.checked : c)))} />
            {text}
          </label>
        ))}
      </div>
      <button
        type="button"
        className="adm-btn-primary"
        disabled={pending || !ready || !checked.every(Boolean)}
        onClick={async () => {
          if (await confirmAction({ title: "Slå på automatiken?", message: "Nya ordrar med nekade Klarna-alternativ avbryts och återbetalas automatiskt.", confirmLabel: "Slå på", destructive: true })) run(() => setAutomation(true, true));
        }}
      >
        Slå på automatiken
      </button>
      {!ready && <p className="mt-2 text-xs text-gray-600">Alla krav ovan måste vara klara först.</p>}
    </>
  );
}
