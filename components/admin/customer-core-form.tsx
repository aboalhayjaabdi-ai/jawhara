"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateCustomerCore } from "@/app/admin/(authenticated)/customers/[id]/actions/core";
import { Dialog } from "./dialog";
import { CopyButton } from "./copy-button";
import { toast } from "./confirm-dialog";
import { Card } from "./ui";

type Contact = { firstName: string | null; lastName: string | null; email: string | null; phone: string | null };

/** "Kund" card: contact details at a glance (mail/call/copy), edited in a dialog. */
export function CustomerCoreForm({ customerId, initial }: { customerId: string; initial: Contact }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [firstName, setFirstName] = useState(initial.firstName ?? "");
  const [lastName, setLastName] = useState(initial.lastName ?? "");
  const [email, setEmail] = useState(initial.email ?? "");
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function edit() {
    setFirstName(initial.firstName ?? "");
    setLastName(initial.lastName ?? "");
    setEmail(initial.email ?? "");
    setPhone(initial.phone ?? "");
    setError(null);
    setOpen(true);
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateCustomerCore(customerId, { firstName, lastName, email, phone });
      if (result.ok) {
        setOpen(false);
        toast("Kontaktuppgifterna sparades");
        router.refresh();
      } else setError(result.error);
    });
  }

  return (
    <Card
      title="Kund"
      actions={
        <button type="button" onClick={edit} className="adm-btn-plain text-[13px]">
          Redigera
        </button>
      }
      bodyClassName="space-y-2 text-[13px]"
    >
        <div className="font-medium text-gray-900">{[initial.firstName, initial.lastName].filter(Boolean).join(" ") || "Inget namn"}</div>
        {initial.email ? (
          <div className="flex min-w-0 items-center justify-between gap-2">
            <a href={`mailto:${initial.email}`} className="adm-link truncate">
              {initial.email}
            </a>
            <CopyButton value={initial.email} label="Kopiera e-post" />
          </div>
        ) : (
          <div className="text-gray-500">Ingen e-postadress</div>
        )}
        {initial.phone ? (
          <div className="flex min-w-0 items-center justify-between gap-2">
            <a href={`tel:${initial.phone.replace(/\s/g, "")}`} className="adm-link truncate">
              {initial.phone}
            </a>
            <CopyButton value={initial.phone} label="Kopiera telefonnummer" />
          </div>
        ) : (
          <div className="text-gray-500">Inget telefonnummer</div>
        )}

      <Dialog
        open={open}
        onClose={() => !isPending && setOpen(false)}
        title="Redigera kund"
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
            <label className="block">
              <span className="adm-label">Förnamn</span>
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="off" className="adm-input w-full" />
            </label>
            <label className="block">
              <span className="adm-label">Efternamn</span>
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="off" className="adm-input w-full" />
            </label>
          </div>
          <label className="block">
            <span className="adm-label">E-post</span>
            <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" className="adm-input w-full" />
          </label>
          <label className="block">
            <span className="adm-label">Telefon</span>
            <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" className="adm-input w-full" />
          </label>
          {error && (
            <div role="alert" className="rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
              {error}
            </div>
          )}
        </div>
      </Dialog>
    </Card>
  );
}
