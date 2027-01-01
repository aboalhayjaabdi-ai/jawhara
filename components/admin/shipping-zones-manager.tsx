"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createShippingZone,
  updateShippingZone,
  deleteShippingZone,
  createShippingRate,
  updateShippingRate,
  deleteShippingRate,
} from "@/app/admin/(authenticated)/settings/shipping/actions";
import type { ShippingZone } from "@/lib/admin/shipping-zones";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { Dialog } from "@/components/admin/dialog";
import { IconEdit, IconGlobe, IconPlus, IconTrash } from "@/components/admin/icons";

type Rate = ShippingZone["rates"][number];
type ZoneDraft = { id: string | null; name: string; countries: string };
type RateDraft = { id: string | null; zoneId: string; zoneName: string; name: string; price: string; minOrderValue: string };

function formatSek(amount: number) {
  return `${amount.toLocaleString("sv-SE")} kr`;
}

function parseCountries(text: string) {
  return text
    .split(/[,\s]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
}

/**
 * Zones and their rates. Deliberately holds no local copy of `zones` – every change calls
 * router.refresh() after a successful Server Action, so the Server Component parent passes a fresh
 * `zones` prop (the lesson from components/admin/redirects-list.tsx). Add/edit happen in dialogs;
 * deletes ask first and report failures.
 */
export function ShippingZonesManager({ zones }: { zones: ShippingZone[] }) {
  const router = useRouter();
  const [zoneDraft, setZoneDraft] = useState<ZoneDraft | null>(null);
  const [rateDraft, setRateDraft] = useState<RateDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast(success);
        after?.();
        router.refresh();
      } else {
        setError(result.error ?? "Något gick fel");
      }
    });
  }

  function saveZone() {
    if (!zoneDraft) return;
    setError(null);
    const countries = parseCountries(zoneDraft.countries);
    run(
      () => (zoneDraft.id ? updateShippingZone(zoneDraft.id, zoneDraft.name, countries) : createShippingZone(zoneDraft.name, countries)),
      zoneDraft.id ? "Zonen sparades" : "Zonen skapades",
      () => setZoneDraft(null)
    );
  }

  function saveRate() {
    if (!rateDraft) return;
    setError(null);
    const price = Number(rateDraft.price.replace(",", "."));
    const min = rateDraft.minOrderValue.trim() === "" ? null : Number(rateDraft.minOrderValue.replace(",", "."));
    if (!Number.isFinite(price) || (min !== null && !Number.isFinite(min))) {
      setError("Ange belopp som siffror.");
      return;
    }
    run(
      () => (rateDraft.id ? updateShippingRate(rateDraft.id, rateDraft.name, price, min) : createShippingRate(rateDraft.zoneId, rateDraft.name, price, min)),
      rateDraft.id ? "Fraktalternativet sparades" : "Fraktalternativet lades till",
      () => setRateDraft(null)
    );
  }

  async function removeZone(zone: ShippingZone) {
    const ok = await confirmAction({
      title: `Ta bort zonen ”${zone.name}”?`,
      message: `Zonen och dess ${zone.rates.length} fraktalternativ tas bort.`,
      confirmLabel: "Ta bort",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await deleteShippingZone(zone.id);
      if (result.ok) {
        toast("Zonen togs bort");
        router.refresh();
      } else toast(result.error, { error: true });
    });
  }

  async function removeRate(rate: Rate) {
    const ok = await confirmAction({ title: `Ta bort ”${rate.name}”?`, confirmLabel: "Ta bort", destructive: true });
    if (!ok) return;
    startTransition(async () => {
      const result = await deleteShippingRate(rate.id);
      if (result.ok) {
        toast("Fraktalternativet togs bort");
        router.refresh();
      } else toast(result.error, { error: true });
    });
  }

  const openZone = (zone?: ShippingZone) => {
    setError(null);
    setZoneDraft(zone ? { id: zone.id, name: zone.name, countries: zone.countries.join(", ") } : { id: null, name: "", countries: "" });
  };
  const openRate = (zone: ShippingZone, rate?: Rate) => {
    setError(null);
    setRateDraft(
      rate
        ? { id: rate.id, zoneId: zone.id, zoneName: zone.name, name: rate.name, price: String(rate.price), minOrderValue: rate.minOrderValue != null ? String(rate.minOrderValue) : "" }
        : { id: null, zoneId: zone.id, zoneName: zone.name, name: "", price: "0", minOrderValue: "" }
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {zones.map((zone) => (
        <section key={zone.id} className="adm-card overflow-hidden">
          <div className="adm-card-header">
            <div className="flex min-w-0 items-center gap-2">
              <IconGlobe className="h-4 w-4 flex-shrink-0 text-gray-500" />
              <div className="min-w-0">
                <h2 className="adm-card-title truncate">{zone.name}</h2>
                <div className="truncate text-xs text-gray-500">{zone.countries.join(", ") || "Inga länder"}</div>
              </div>
            </div>
            <div className="flex flex-shrink-0 items-center">
              <button type="button" onClick={() => openZone(zone)} aria-label={`Redigera zonen ${zone.name}`} title="Redigera zon" className="adm-btn-plain adm-btn-icon">
                <IconEdit className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => removeZone(zone)} disabled={isPending} aria-label={`Ta bort zonen ${zone.name}`} title="Ta bort zon" className="adm-btn-plain adm-btn-icon hover:text-[#8e0b21]">
                <IconTrash className="h-4 w-4" />
              </button>
            </div>
          </div>
          {zone.rates.length === 0 ? (
            <p className="px-4 py-4 text-[13px] text-gray-500">Inga fraktalternativ i zonen ännu.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {zone.rates.map((rate) => (
                <li key={rate.id} className="flex items-center gap-2 px-4 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-gray-900">{rate.name}</div>
                    {rate.minOrderValue != null && <div className="text-xs text-gray-500">Vid order från {formatSek(rate.minOrderValue)}</div>}
                  </div>
                  <span className="flex-shrink-0 text-[13px] tabular-nums text-gray-900">{rate.price === 0 ? "Fri frakt" : formatSek(rate.price)}</span>
                  <button type="button" onClick={() => openRate(zone, rate)} aria-label={`Redigera ${rate.name}`} title="Redigera" className="adm-btn-plain adm-btn-icon flex-shrink-0">
                    <IconEdit className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => removeRate(rate)} disabled={isPending} aria-label={`Ta bort ${rate.name}`} title="Ta bort" className="adm-btn-plain adm-btn-icon flex-shrink-0 hover:text-[#8e0b21]">
                    <IconTrash className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-gray-100 px-3 py-2">
            <button type="button" onClick={() => openRate(zone)} className="adm-btn-plain adm-btn-sm">
              <IconPlus className="h-4 w-4" /> Lägg till fraktalternativ
            </button>
          </div>
        </section>
      ))}

      {zones.length === 0 && <p className="adm-card px-4 py-10 text-center text-[13px] text-gray-500">Inga fraktzoner ännu.</p>}

      <div>
        <button type="button" onClick={() => openZone()} className="adm-btn">
          <IconPlus className="h-4 w-4" /> Lägg till zon
        </button>
      </div>

      <Dialog
        open={zoneDraft !== null}
        onClose={() => !isPending && setZoneDraft(null)}
        title={zoneDraft?.id ? "Redigera zon" : "Ny zon"}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setZoneDraft(null)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={saveZone} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        {zoneDraft && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveZone();
            }}
          >
            <label className="block">
              <span className="adm-label">Namn</span>
              <input value={zoneDraft.name} onChange={(e) => setZoneDraft({ ...zoneDraft, name: e.target.value })} placeholder="t.ex. Norden" className="adm-input w-full" />
            </label>
            <label className="block">
              <span className="adm-label">Länder</span>
              <input
                value={zoneDraft.countries}
                onChange={(e) => setZoneDraft({ ...zoneDraft, countries: e.target.value })}
                placeholder="SE, DK, NO, FI"
                autoCapitalize="characters"
                className="adm-input w-full"
              />
              <span className="adm-help">Landskoder med två bokstäver, separerade med kommatecken.</span>
            </label>
            {error && <div className="adm-banner adm-banner-critical">{error}</div>}
            <button type="submit" hidden />
          </form>
        )}
      </Dialog>

      <Dialog
        open={rateDraft !== null}
        onClose={() => !isPending && setRateDraft(null)}
        title={rateDraft?.id ? "Redigera fraktalternativ" : `Nytt fraktalternativ i ${rateDraft?.zoneName ?? ""}`}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setRateDraft(null)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={saveRate} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        {rateDraft && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveRate();
            }}
          >
            <label className="block">
              <span className="adm-label">Namn</span>
              <input value={rateDraft.name} onChange={(e) => setRateDraft({ ...rateDraft, name: e.target.value })} placeholder="t.ex. Standardfrakt" className="adm-input w-full" />
            </label>
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
              <label className="block">
                <span className="adm-label">Pris (kr)</span>
                <input type="number" min={0} step="1" inputMode="decimal" value={rateDraft.price} onChange={(e) => setRateDraft({ ...rateDraft, price: e.target.value })} className="adm-input w-full" />
                <span className="adm-help">0 = fri frakt</span>
              </label>
              <label className="block">
                <span className="adm-label">Minsta ordervärde (valfritt)</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  inputMode="decimal"
                  value={rateDraft.minOrderValue}
                  onChange={(e) => setRateDraft({ ...rateDraft, minOrderValue: e.target.value })}
                  className="adm-input w-full"
                />
              </label>
            </div>
            {error && <div className="adm-banner adm-banner-critical">{error}</div>}
            <button type="submit" hidden />
          </form>
        )}
      </Dialog>
    </div>
  );
}
