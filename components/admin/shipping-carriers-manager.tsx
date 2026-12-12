"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createShippingCarrier, updateShippingCarrier, deleteShippingCarrier } from "@/app/admin/(authenticated)/settings/carriers/actions";
import type { ShippingCarrier } from "@/lib/admin/shipping-carriers";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { Dialog } from "@/components/admin/dialog";
import { IconEdit, IconPlus, IconTrash, IconTruck } from "@/components/admin/icons";

type Draft = { id: string | null; name: string; template: string; apiCode: string };

/** Carriers as a list; add and edit share one dialog, delete asks first. */
export function ShippingCarriersManager({ carriers }: { carriers: ShippingCarrier[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function open(c?: ShippingCarrier) {
    setError(null);
    setDraft(
      c
        ? { id: c.id, name: c.name, template: c.trackingUrlTemplate ?? "", apiCode: c.trackingApiCarrierCode?.toString() ?? "" }
        : { id: null, name: "", template: "", apiCode: "" }
    );
  }

  function save() {
    if (!draft) return;
    if (!draft.name.trim()) {
      setError("Ange ett namn.");
      return;
    }
    const code = draft.apiCode.trim();
    if (code && !/^\d+$/.test(code)) {
      setError("17TRACK-koden ska vara ett heltal.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const apiCode = code ? Number(code) : null;
      const result = draft.id ? await updateShippingCarrier(draft.id, draft.name, draft.template, apiCode) : await createShippingCarrier(draft.name, draft.template, apiCode);
      if (result.ok) {
        toast(draft.id ? "Transportören sparades" : "Transportören lades till");
        setDraft(null);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  async function remove(c: ShippingCarrier) {
    const ok = await confirmAction({
      title: `Ta bort ”${c.name}”?`,
      message: "Transportören försvinner från listan i leveransformuläret. Befintliga leveranser påverkas inte.",
      confirmLabel: "Ta bort",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await deleteShippingCarrier(c.id);
      if (result.ok) {
        toast("Transportören togs bort");
        router.refresh();
      } else toast(result.error, { error: true });
    });
  }

  return (
    <section className="adm-card overflow-hidden">
      <div className="adm-card-header">
        <h2 className="adm-card-title">Transportörer</h2>
        <button type="button" onClick={() => open()} className="adm-btn adm-btn-sm">
          <IconPlus className="h-4 w-4" /> Lägg till
        </button>
      </div>
      {carriers.length === 0 ? (
        <p className="px-4 py-10 text-center text-[13px] text-gray-500">Inga transportörer ännu.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {carriers.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-gray-100 text-gray-500">
                <IconTruck className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-gray-900">{c.name}</div>
                <div className="truncate font-mono text-[11px] text-gray-500" title={c.trackingUrlTemplate ?? undefined}>
                  {c.trackingUrlTemplate || "Ingen spårningslänk"}
                </div>
                {c.trackingApiCarrierCode != null && <div className="text-[11px] text-gray-500">17TRACK-kod {c.trackingApiCarrierCode}</div>}
              </div>
              <button type="button" onClick={() => open(c)} aria-label={`Redigera ${c.name}`} title="Redigera" className="adm-btn-plain adm-btn-icon flex-shrink-0">
                <IconEdit className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => remove(c)} disabled={isPending} aria-label={`Ta bort ${c.name}`} title="Ta bort" className="adm-btn-plain adm-btn-icon flex-shrink-0 hover:text-[#8e0b21]">
                <IconTrash className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={draft !== null}
        onClose={() => !isPending && setDraft(null)}
        title={draft?.id ? "Redigera transportör" : "Ny transportör"}
        footer={
          <>
            <button type="button" onClick={() => setDraft(null)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        {draft && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="block">
              <span className="adm-label">Namn</span>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="t.ex. Budbee" className="adm-input w-full" />
            </label>
            <label className="block">
              <span className="adm-label">Spårnings-URL (valfri)</span>
              <input
                value={draft.template}
                onChange={(e) => setDraft({ ...draft, template: e.target.value })}
                placeholder="https://…/track?id={trackingNumber}"
                autoComplete="off"
                spellCheck={false}
                className="adm-input w-full font-mono text-[13px]"
              />
              <span className="adm-help">
                Skriv <code>{"{trackingNumber}"}</code> där spårningsnumret ska stå.
              </span>
            </label>
            <label className="block">
              <span className="adm-label">17TRACK-kod (valfri)</span>
              <input value={draft.apiCode} onChange={(e) => setDraft({ ...draft, apiCode: e.target.value })} inputMode="numeric" className="adm-input w-40" />
              <span className="adm-help">Transportörens nummer i 17TRACK:s lista, för automatisk spårning.</span>
            </label>
            {error && <div className="adm-banner adm-banner-critical">{error}</div>}
            <button type="submit" hidden />
          </form>
        )}
      </Dialog>
    </section>
  );
}
