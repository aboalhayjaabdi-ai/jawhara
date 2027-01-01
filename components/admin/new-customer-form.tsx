"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCustomer } from "@/app/admin/(authenticated)/customers/new/actions";

export function NewCustomerForm() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [acceptsMarketing, setAcceptsMarketing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await createCustomer({ firstName, lastName, email, phone, acceptsMarketing });
      if (result.ok) router.push(`/admin/customers/${result.customerId}`);
      else setError(result.error);
    });
  }

  return (
    <div className="space-y-4 adm-card adm-card-pad">
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <div>
          <label className="adm-label">Förnamn</label>
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className="adm-input w-full" />
        </div>
        <div>
          <label className="adm-label">Efternamn</label>
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} className="adm-input w-full" />
        </div>
      </div>
      <div>
        <label className="adm-label">E-post</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="adm-input w-full" />
      </div>
      <div>
        <label className="adm-label">Telefon</label>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} className="adm-input w-full" />
      </div>
      <label className="flex min-h-[2rem] cursor-pointer items-center gap-2 text-[13px] text-gray-900">
        <input type="checkbox" checked={acceptsMarketing} onChange={(e) => setAcceptsMarketing(e.target.checked)} />
        Godkänner marknadsföring
      </label>
      {error && <div className="text-[13px] text-[#c70a24]">{error}</div>}
      <button
        type="button"
        onClick={submit}
        disabled={isPending}
        className="adm-btn-primary"
      >
        {isPending ? "Skapar…" : "Skapa kund"}
      </button>
    </div>
  );
}
