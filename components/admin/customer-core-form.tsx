"use client";

import { useState, useTransition } from "react";
import { updateCustomerCore } from "@/app/admin/(authenticated)/customers/[id]/actions/core";

export function CustomerCoreForm({
  customerId,
  initial,
}: {
  customerId: string;
  initial: { firstName: string | null; lastName: string | null; email: string | null; phone: string | null };
}) {
  const [firstName, setFirstName] = useState(initial.firstName ?? "");
  const [lastName, setLastName] = useState(initial.lastName ?? "");
  const [email, setEmail] = useState(initial.email ?? "");
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await updateCustomerCore(customerId, { firstName, lastName, email, phone });
      if (result.ok) setMessage("Sparat.");
      else setError(result.error);
    });
  }

  return (
    <div className="space-y-3 adm-card p-4 sm:p-5">
      <div className="adm-card-title">Kontaktuppgifter</div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="adm-label">Förnamn</label>
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className="adm-input mt-1 w-full" />
        </div>
        <div>
          <label className="adm-label">Efternamn</label>
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} className="adm-input mt-1 w-full" />
        </div>
      </div>
      <div>
        <label className="adm-label">E-post</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="adm-input mt-1 w-full" />
      </div>
      <div>
        <label className="adm-label">Telefon</label>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} className="adm-input mt-1 w-full" />
      </div>
      {message && <div className="text-xs text-[#0c5132]">{message}</div>}
      {error && <div className="text-xs text-[#c70a24]">{error}</div>}
      <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
        {isPending ? "Sparar…" : "Spara"}
      </button>
    </div>
  );
}
