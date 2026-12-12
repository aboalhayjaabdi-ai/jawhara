"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { saveDeliveryRule, deleteDeliveryRule } from "@/app/admin/(authenticated)/email/actions";

type Rule = {
  id: string;
  scope: "default" | "collection" | "product";
  collection_id: string | null;
  product_id: string | null;
  handling_min: number;
  handling_max: number;
  transit_min: number;
  transit_max: number;
  note: string | null;
};
type Option = { id: string; title: string };
type Draft = { id?: string | null; scope: Rule["scope"]; targetId: string; handlingMin: string; handlingMax: string; transitMin: string; transitMax: string; note: string };

const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);

export function DeliveryTimes({ rules, collections, products }: { rules: Rule[]; collections: Option[]; products: Option[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = useMemo(() => new Map([...collections, ...products].map((o) => [o.id, o.title])), [collections, products]);
  const label = (r: Rule) => (r.scope === "default" ? "Standard (alla övriga produkter)" : r.scope === "collection" ? `Kollektion: ${names.get(r.collection_id ?? "") ?? "okänd"}` : `Produkt: ${names.get(r.product_id ?? "") ?? "okänd"}`);
  const ordered = [...rules].sort((a, b) => ["product", "collection", "default"].indexOf(a.scope) - ["product", "collection", "default"].indexOf(b.scope));

  const edit = (r: Rule) => {
    setError(null);
    setDraft({ id: r.id, scope: r.scope, targetId: r.collection_id ?? r.product_id ?? "", handlingMin: String(r.handling_min), handlingMax: String(r.handling_max), transitMin: String(r.transit_min), transitMax: String(r.transit_max), note: r.note ?? "" });
  };
  const submit = () => {
    if (!draft) return;
    const nums = [draft.handlingMin, draft.handlingMax, draft.transitMin, draft.transitMax];
    if (nums.some((v) => !/^\d+$/.test(v.trim()))) return setError("Skriv hela dagar, till exempel 2 och 5");
    if (draft.scope !== "default" && !draft.targetId) return setError(draft.scope === "collection" ? "Välj en kollektion" : "Välj en produkt");
    start(async () => {
      const r = await saveDeliveryRule({ id: draft.id ?? null, scope: draft.scope, targetId: draft.targetId || null, handlingMin: Number(draft.handlingMin), handlingMax: Number(draft.handlingMax), transitMin: Number(draft.transitMin), transitMax: Number(draft.transitMax), note: draft.note });
      if (!r.ok) return setError(r.error);
      toast("Leveranstiden är sparad");
      setDraft(null);
      router.refresh();
    });
  };
  const num = (key: keyof Draft, aria: string) => (
    <input className="adm-input w-16" inputMode="numeric" aria-label={aria} value={(draft?.[key] as string) ?? ""} onChange={(e) => { setError(null); setDraft(draft && { ...draft, [key]: e.target.value }); }} />
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-600">
        Claude använder de här tiderna när kunder frågar var beställningen är eller hur lång tid en produkt tar. Hanteringstid räknas från beställning till skickat, leveranstid från skickat till framme, i arbetsdagar. En produkts egen tid gäller före kollektionens, och kollektionens före standard. Ändringar gäller direkt.
      </p>
      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {ordered.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{label(r)}</span>
              <span className="block text-xs text-gray-600">
                Hantering {range(r.handling_min, r.handling_max)} + leverans {range(r.transit_min, r.transit_max)} arbetsdagar
                {r.note ? ` · ${r.note}` : ""}
              </span>
            </span>
            <button type="button" className="adm-btn adm-btn-sm" onClick={() => edit(r)}>
              Ändra
            </button>
            {r.scope !== "default" && (
              <button
                type="button"
                className="adm-btn adm-btn-sm"
                disabled={pending}
                onClick={async () => {
                  if (!(await confirmAction({ title: `Ta bort leveranstiden för ${label(r)}?`, message: "Produkterna får då standardtiden.", confirmLabel: "Ta bort", destructive: true }))) return;
                  start(async () => {
                    const res = await deleteDeliveryRule(r.id);
                    if (!res.ok) return void toast(res.error, { error: true });
                    toast("Borttagen");
                    router.refresh();
                  });
                }}
              >
                Ta bort
              </button>
            )}
          </li>
        ))}
      </ul>

      {draft ? (
        <div className="space-y-3 rounded-lg border border-gray-300 p-3">
          {!draft.id && (
            <div className="flex flex-wrap gap-2">
              <select className="adm-select" aria-label="Gäller" value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value as Rule["scope"], targetId: "" })}>
                <option value="collection">En kollektion</option>
                <option value="product">En produkt</option>
              </select>
              {draft.scope === "collection" ? (
                <select className="adm-select min-w-0 flex-1" aria-label="Kollektion" value={draft.targetId} onChange={(e) => { setError(null); setDraft({ ...draft, targetId: e.target.value }); }}>
                  <option value="">Välj kollektion</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
              ) : (
                <select className="adm-select min-w-0 flex-1" aria-label="Produkt" value={draft.targetId} onChange={(e) => { setError(null); setDraft({ ...draft, targetId: e.target.value }); }}>
                  <option value="">Välj produkt</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="w-28">Hanteringstid</span>
            {num("handlingMin", "Hanteringstid minst")} <span>till</span> {num("handlingMax", "Hanteringstid högst")} <span>arbetsdagar</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="w-28">Leveranstid</span>
            {num("transitMin", "Leveranstid minst")} <span>till</span> {num("transitMax", "Leveranstid högst")} <span>arbetsdagar</span>
          </div>
          <input className="adm-input w-full" placeholder="Anteckning (valfri, visas inte för kunden)" aria-label="Anteckning" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className="adm-btn" onClick={() => setDraft(null)}>
              Avbryt
            </button>
            <button type="button" className="adm-btn-primary" disabled={pending} onClick={submit}>
              Spara
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="adm-btn" onClick={() => { setError(null); setDraft({ scope: "collection", targetId: "", handlingMin: "2", handlingMax: "5", transitMin: "5", transitMax: "10", note: "" }); }}>
          Lägg till leveranstid för kollektion eller produkt
        </button>
      )}
    </div>
  );
}
