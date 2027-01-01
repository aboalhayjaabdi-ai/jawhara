"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateStoreSettings, updateLogoUrl, type StoreSettingsInput } from "@/app/admin/(authenticated)/settings/actions";
import { ImageUploadField } from "@/components/admin/image-upload-field";
import { toast } from "@/components/admin/confirm-dialog";

export function StoreSettingsForm({ initial, initialLogoUrl }: { initial: StoreSettingsInput; initialLogoUrl: string | null }) {
  const router = useRouter();
  const [businessName, setBusinessName] = useState(initial.businessName);
  const [supportEmail, setSupportEmail] = useState(initial.supportEmail);
  const [supportPhone, setSupportPhone] = useState(initial.supportPhone);
  const [businessAddress, setBusinessAddress] = useState(initial.businessAddress);
  const [vatRatePercent, setVatRatePercent] = useState(initial.vatRatePercent);
  const [logoUrl, setLogoUrl] = useState(initialLogoUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateStoreSettings({ businessName, supportEmail, supportPhone, businessAddress, vatRatePercent });
      if (result.ok) {
        toast("Sparat");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  function handleLogoChange(url: string) {
    setLogoUrl(url);
    startTransition(async () => {
      const result = await updateLogoUrl(url);
      if (result.ok) {
        toast("Logotyp uppdaterad – syns direkt på webbutiken");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  async function resetLogo() {
    setLogoUrl("");
    startTransition(async () => {
      await updateLogoUrl(null);
      toast("Återställt till standardlogotypen");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-3 adm-card adm-card-pad">
        <div className="adm-card-title">Varumärke</div>
        <ImageUploadField label="Logotyp (visas i sidhuvudet)" value={logoUrl} onChange={handleLogoChange} endpoint="/api/admin/settings/logo" />
        {logoUrl && (
          <button type="button" onClick={resetLogo} className="adm-link text-xs">
            Återställ till standardlogotyp
          </button>
        )}
      </div>

      <div className="space-y-3 adm-card adm-card-pad">
        <div className="adm-card-title">Allmänt</div>
        <div>
          <label className="adm-label">Butiksnamn</label>
          <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="adm-input w-full" />
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className="adm-label">Support-e-post</label>
            <input type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} className="adm-input w-full" />
          </div>
          <div>
            <label className="adm-label">Support-telefon (valfritt)</label>
            <input value={supportPhone} onChange={(e) => setSupportPhone(e.target.value)} className="adm-input w-full" />
          </div>
        </div>
        <div>
          <label className="adm-label">Företagsadress (valfritt, för fakturor/kvitton)</label>
          <textarea value={businessAddress} onChange={(e) => setBusinessAddress(e.target.value)} rows={2} className="adm-textarea w-full" />
        </div>
        <p className="text-xs text-gray-500">
          Valuta: SEK – fast värde, används genomgående i kassan och kan inte ändras här utan en större ombyggnad av betalflödet.
        </p>
      </div>

      <div className="space-y-3 adm-card adm-card-pad">
        <div className="adm-card-title">Moms</div>
        <div>
          <label className="adm-label">Momssats (%)</label>
          <input
            type="number"
            min={0}
            max={100}
            step="0.1"
            value={vatRatePercent}
            onChange={(e) => setVatRatePercent(Number(e.target.value))}
            className="adm-input w-32"
          />
          <p className="mt-1 text-xs text-gray-500">Används av kassan för att beräkna moms på ordersumman. Idag satt till 0% (ursprungligt beslut).</p>
        </div>
      </div>
      {error && (
        <div role="alert" className="adm-banner adm-banner-critical">
          {error}
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
          {isPending ? "Sparar…" : "Spara"}
        </button>
      </div>
    </div>
  );
}
