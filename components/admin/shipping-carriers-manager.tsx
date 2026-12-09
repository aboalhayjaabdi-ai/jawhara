"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createShippingCarrier, updateShippingCarrier, deleteShippingCarrier } from "@/app/admin/(authenticated)/settings/carriers/actions";
import type { ShippingCarrier } from "@/lib/admin/shipping-carriers";
import { confirmAction } from "@/components/admin/confirm-dialog";

function CarrierRow({ carrier }: { carrier: ShippingCarrier }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(carrier.name);
  const [template, setTemplate] = useState(carrier.trackingUrlTemplate ?? "");
  const [apiCode, setApiCode] = useState(carrier.trackingApiCarrierCode?.toString() ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateShippingCarrier(carrier.id, name, template, apiCode.trim() ? Number(apiCode) : null);
      if (result.ok) {
        setEditing(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  async function remove() {
    if (!(await confirmAction({ title: `Ta bort transportören "${carrier.name}"?`, confirmLabel: "Ta bort", destructive: true }))) return;
    startTransition(async () => {
      await deleteShippingCarrier(carrier.id);
      router.refresh();
    });
  }

  if (editing) {
    return (
      <tr className="">
        <td className="px-4 py-2" colSpan={4}>
          <div className="flex flex-wrap items-end gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} className="adm-input adm-input-sm px-2" />
            <input value={template} onChange={(e) => setTemplate(e.target.value)} placeholder="https://.../track?id={trackingNumber}" className="adm-input adm-input-sm min-w-[280px] flex-1 px-2" />
            <input
              value={apiCode}
              onChange={(e) => setApiCode(e.target.value)}
              placeholder="17TRACK-kod"
              inputMode="numeric"
              className="adm-input adm-input-sm w-28 px-2"
            />
            {error && <span className="text-xs text-[#c70a24]">{error}</span>}
            <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary adm-btn-sm">
              Spara
            </button>
            <button type="button" onClick={() => setEditing(false)} className="text-xs text-gray-500">
              Avbryt
            </button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="">
      <td className="px-4 py-3 font-medium text-gray-900">{carrier.name}</td>
      <td className="px-4 py-3 font-mono text-xs text-gray-400">{carrier.trackingUrlTemplate ?? "—"}</td>
      <td className="px-4 py-3 text-xs text-gray-500">{carrier.trackingApiCarrierCode ?? "—"}</td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-3 text-xs">
          <button type="button" onClick={() => setEditing(true)} className="text-gray-500 hover:text-gray-900">
            Redigera
          </button>
          <button type="button" onClick={remove} disabled={isPending} className="text-[#c70a24] hover:text-[#8e0b21]">
            Ta bort
          </button>
        </div>
      </td>
    </tr>
  );
}

function AddCarrierForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("");
  const [apiCode, setApiCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function add() {
    setError(null);
    startTransition(async () => {
      const result = await createShippingCarrier(name, template, apiCode.trim() ? Number(apiCode) : null);
      if (result.ok) {
        setName("");
        setTemplate("");
        setApiCode("");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="mt-4 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4">
      <div className="mb-2 adm-card-title">Ny transportör</div>
      <div className="flex flex-wrap items-end gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Namn, t.ex. Budbee" className="adm-input" />
        <input
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          placeholder="Spårnings-URL (valfritt), t.ex. https://.../track?id={trackingNumber}"
          className="adm-input min-w-[320px] flex-1"
        />
        <input
          value={apiCode}
          onChange={(e) => setApiCode(e.target.value)}
          placeholder="17TRACK-kod (valfritt)"
          inputMode="numeric"
          className="adm-input w-36"
        />
        {error && <span className="text-xs text-[#c70a24]">{error}</span>}
        <button type="button" onClick={add} disabled={isPending || !name.trim()} className="adm-btn-primary">
          Lägg till
        </button>
      </div>
    </div>
  );
}

export function ShippingCarriersManager({ carriers }: { carriers: ShippingCarrier[] }) {
  return (
    <div>
      <div className="overflow-hidden adm-card">
        <table className="adm-table">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left adm-card-title">
              <th className="px-4 py-3">Namn</th>
              <th className="px-4 py-3">Spårnings-URL</th>
              <th className="px-4 py-3">17TRACK-kod</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {carriers.map((c) => (
              <CarrierRow key={c.id} carrier={c} />
            ))}
          </tbody>
        </table>
        {carriers.length === 0 && <p className="py-12 text-center text-[13px] text-gray-500">Inga transportörer ännu.</p>}
      </div>
      <AddCarrierForm />
    </div>
  );
}
