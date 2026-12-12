"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addAddress, updateAddress, deleteAddress, setDefaultAddress, type AddressInput } from "@/app/admin/(authenticated)/customers/[id]/actions/addresses";
import { Card } from "./ui";
import { Dialog } from "./dialog";
import { confirmAction, toast } from "./confirm-dialog";
import { CopyButton } from "./copy-button";

export type Address = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  province: string | null;
  provinceCode: string | null;
  zip: string | null;
  country: string | null;
  countryCode: string | null;
  phone: string | null;
  isDefault: boolean;
};

function emptyAddress(): AddressInput {
  return {
    firstName: null,
    lastName: null,
    company: null,
    address1: null,
    address2: null,
    city: null,
    province: null,
    provinceCode: null,
    zip: null,
    country: null,
    countryCode: null,
    phone: null,
    isDefault: false,
  };
}

function Field({ label, value, onChange, className, autoComplete }: { label: string; value: string | null; onChange: (v: string | null) => void; className?: string; autoComplete?: string }) {
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="adm-label">{label}</span>
      <input value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} autoComplete={autoComplete ?? "off"} className="adm-input w-full" />
    </label>
  );
}

function AddressFields({ form, set }: { form: AddressInput; set: (patch: Partial<AddressInput>) => void }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <Field label="Förnamn" value={form.firstName} onChange={(v) => set({ firstName: v })} />
        <Field label="Efternamn" value={form.lastName} onChange={(v) => set({ lastName: v })} />
      </div>
      <Field label="Företag" value={form.company} onChange={(v) => set({ company: v })} />
      <Field label="Adress" value={form.address1} onChange={(v) => set({ address1: v })} />
      <Field label="Lägenhet, c/o m.m." value={form.address2} onChange={(v) => set({ address2: v })} />
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        <Field label="Postnummer" value={form.zip} onChange={(v) => set({ zip: v })} />
        <Field label="Ort" value={form.city} onChange={(v) => set({ city: v })} />
      </div>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <Field label="Län/region" value={form.province} onChange={(v) => set({ province: v })} />
        <Field label="Land" value={form.country} onChange={(v) => set({ country: v })} />
      </div>
      <Field label="Telefon" value={form.phone} onChange={(v) => set({ phone: v })} />
      <label className="flex items-center gap-2 text-[13px] text-gray-700">
        <input type="checkbox" checked={form.isDefault} onChange={(e) => set({ isDefault: e.target.checked })} className="h-4 w-4" />
        Standardadress
      </label>
    </div>
  );
}

function formatLines(a: Address): string[] {
  return [
    [a.firstName, a.lastName].filter(Boolean).join(" "),
    a.company,
    a.address1,
    a.address2,
    [a.zip, a.city].filter(Boolean).join(" "),
    [a.province, a.country].filter(Boolean).join(", "),
  ].filter((l): l is string => !!l && l.trim() !== "");
}

/**
 * Address book: read-only blocks with copy, edit/add in a dialog, delete behind a confirmation.
 * Saves go through the server actions and then refresh the page data, so a newly added address
 * gets its real id right away (and can be edited/deleted without a reload).
 */
export function CustomerAddressBook({ customerId, initialAddresses }: { customerId: string; initialAddresses: Address[] }) {
  const router = useRouter();
  const [addresses, setAddresses] = useState(initialAddresses);
  const [editing, setEditing] = useState<{ id: string | null; form: AddressInput } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => setAddresses(initialAddresses), [initialAddresses]);

  function save() {
    if (!editing) return;
    setError(null);
    const { id, form } = editing;
    startTransition(async () => {
      const result = id ? await updateAddress(customerId, id, form) : await addAddress(customerId, form);
      if (result.ok) {
        setEditing(null);
        toast(id ? "Adressen uppdaterades" : "Adressen lades till");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  async function remove(a: Address) {
    const ok = await confirmAction({ title: "Ta bort adressen?", message: formatLines(a).join(", "), confirmLabel: "Ta bort", destructive: true });
    if (!ok) return;
    setError(null);
    startTransition(async () => {
      const result = await deleteAddress(customerId, a.id);
      if (result.ok) {
        setAddresses((prev) => prev.filter((x) => x.id !== a.id));
        toast("Adressen togs bort");
        router.refresh();
      } else setError(result.error);
    });
  }

  function makeDefault(addressId: string) {
    setError(null);
    startTransition(async () => {
      const result = await setDefaultAddress(customerId, addressId);
      if (result.ok) {
        setAddresses((prev) => prev.map((a) => ({ ...a, isDefault: a.id === addressId })));
        router.refresh();
      } else setError(result.error);
    });
  }

  return (
    <Card
      title="Adresser"
      actions={
        <button type="button" onClick={() => (setError(null), setEditing({ id: null, form: { ...emptyAddress(), isDefault: addresses.length === 0 } }))} className="adm-btn-plain text-[13px]">
          Lägg till
        </button>
      }
      bodyClassName="text-[13px]"
    >
      {error && !editing && <div className="mb-2 text-xs text-[#c70a24]">{error}</div>}
      {addresses.length === 0 ? (
        <p className="text-gray-500">Inga sparade adresser.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {addresses.map((a) => {
            const lines = formatLines(a);
            return (
              <li key={a.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <address className="min-w-0 not-italic text-gray-700">
                    {a.isDefault && <span className="adm-badge mb-1">Standard</span>}
                    {lines.map((l, i) => (
                      <div key={i} className={i === 0 ? "font-medium text-gray-900" : undefined}>
                        {l}
                      </div>
                    ))}
                    {a.phone && <div>{a.phone}</div>}
                  </address>
                  {lines.length > 0 && <CopyButton value={lines.join("\n")} label="Kopiera adress" />}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  <button type="button" onClick={() => (setError(null), setEditing({ id: a.id, form: { ...a } }))} className="adm-link">
                    Redigera
                  </button>
                  {!a.isDefault && (
                    <button type="button" onClick={() => makeDefault(a.id)} disabled={isPending} className="adm-link">
                      Gör till standard
                    </button>
                  )}
                  <button type="button" onClick={() => remove(a)} disabled={isPending} className="text-[#c70a24] hover:underline">
                    Ta bort
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={!!editing}
        onClose={() => !isPending && setEditing(null)}
        title={editing?.id ? "Redigera adress" : "Lägg till adress"}
        footer={
          <>
            <button type="button" onClick={() => setEditing(null)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        {editing && <AddressFields form={editing.form} set={(patch) => setEditing((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e))} />}
        {error && editing && (
          <div role="alert" className="mt-3 rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
            {error}
          </div>
        )}
      </Dialog>
    </Card>
  );
}
