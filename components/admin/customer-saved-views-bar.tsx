"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSavedView, deleteSavedView } from "@/app/admin/(authenticated)/customers/actions/saved-views";
import type { CustomersListFilters } from "@/lib/admin/customers-filters";
import { Dialog } from "./dialog";
import { confirmAction, toast } from "./confirm-dialog";
import { IconPlus, IconX } from "./icons";

export type SavedView = { id: string; name: string; filters: CustomersListFilters };

const QUICK_SEGMENTS: { label: string; filters: Partial<CustomersListFilters> }[] = [
  { label: "Inga beställningar", filters: { noOrders: true } },
  { label: "Återkommande (2+)", filters: { minOrderCount: 2 } },
  { label: "VIP (1000+ kr)", filters: { minTotalSpent: 1000 } },
  { label: "Godkänner marknadsföring", filters: { acceptsMarketing: "yes" } },
];

/** Filter params a view/segment can set -- sort, dir, page and q are not part of "which view". */
const VIEW_KEYS = ["tag", "country", "acceptsMarketing", "noOrders", "minTotalSpent", "maxTotalSpent", "minOrderCount", "maxOrderCount"] as const;

function filtersToParams(filters: Partial<CustomersListFilters>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value == null || value === "" || value === false) continue;
    params.set(key, value === true ? "1" : String(value));
  }
  return params;
}

function viewSignature(params: URLSearchParams): string {
  return VIEW_KEYS.map((k) => `${k}=${params.get(k) ?? ""}`).join("&");
}

/**
 * Customer segments as view tabs: "Alla", the built-in quick segments and the shop's saved views.
 * A tab is active when the URL's filters equal its own; "Spara vy" stores the current filters.
 */
export function CustomerSavedViewsBar({ savedViews }: { savedViews: SavedView[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const current = viewSignature(new URLSearchParams(searchParams.toString()));
  const hasFilters = VIEW_KEYS.some((k) => searchParams.get(k)) || !!searchParams.get("q");

  function tab(key: string, label: string, filters: Partial<CustomersListFilters>, onRemove?: () => void) {
    const params = filtersToParams(filters);
    const active = viewSignature(params) === current;
    const qs = params.toString();
    return (
      <span key={key} className="flex flex-shrink-0 items-center">
        <Link href={qs ? `/admin/customers?${qs}` : "/admin/customers"} prefetch={false} aria-current={active ? "page" : undefined} className="adm-tab">
          {label}
        </Link>
        {onRemove && active && (
          <button type="button" onClick={onRemove} disabled={isPending} aria-label={`Ta bort vyn ${label}`} title="Ta bort vy" className="-ml-1 flex h-7 w-7 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-[#c70a24]">
            <IconX size={14} />
          </button>
        )}
      </span>
    );
  }

  function saveCurrent() {
    setError(null);
    if (!name.trim()) {
      setError("Ange ett namn.");
      return;
    }
    const num = (k: string) => (searchParams.get(k) ? Number(searchParams.get(k)) : undefined);
    const filters: CustomersListFilters = {
      q: searchParams.get("q") ?? undefined,
      tag: searchParams.get("tag") ?? undefined,
      country: searchParams.get("country") ?? undefined,
      acceptsMarketing: (searchParams.get("acceptsMarketing") as "yes" | "no" | null) ?? undefined,
      noOrders: searchParams.get("noOrders") === "1",
      minTotalSpent: num("minTotalSpent"),
      maxTotalSpent: num("maxTotalSpent"),
      minOrderCount: num("minOrderCount"),
      maxOrderCount: num("maxOrderCount"),
      sort: (searchParams.get("sort") as CustomersListFilters["sort"]) ?? undefined,
      dir: (searchParams.get("dir") as CustomersListFilters["dir"]) ?? undefined,
    };
    startTransition(async () => {
      const result = await createSavedView(name, filters);
      if (result.ok) {
        setSaving(false);
        setName("");
        toast("Vyn sparades");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  async function remove(view: SavedView) {
    const ok = await confirmAction({ title: `Ta bort vyn "${view.name}"?`, message: "Kunderna påverkas inte, bara den sparade vyn.", confirmLabel: "Ta bort", destructive: true });
    if (!ok) return;
    startTransition(async () => {
      await deleteSavedView(view.id);
      toast("Vyn togs bort");
      router.push("/admin/customers");
      router.refresh();
    });
  }

  return (
    <div className="flex items-center border-b border-gray-200">
      <nav className="adm-tabs min-w-0 flex-1" aria-label="Kundsegment">
        {tab("all", "Alla", {})}
        {QUICK_SEGMENTS.map((seg) => tab(seg.label, seg.label, seg.filters))}
        {savedViews.map((view) => tab(view.id, view.name, view.filters, () => remove(view)))}
      </nav>
      {hasFilters && (
        <button type="button" onClick={() => setSaving(true)} className="adm-btn-plain mr-2 flex-shrink-0 gap-1 px-2 text-xs" title="Spara nuvarande filter som vy">
          <IconPlus size={14} />
          <span className="hidden sm:inline">Spara vy</span>
        </button>
      )}

      <Dialog
        open={saving}
        onClose={() => !isPending && setSaving(false)}
        title="Spara vy"
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setSaving(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={saveCurrent} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        <label className="block">
          <span className="adm-label">Namn på vyn</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && saveCurrent()}
            placeholder="t.ex. Stockholmskunder"
            className="adm-input w-full"
            autoFocus
          />
        </label>
        <p className="adm-help mt-2">Vyn sparar nuvarande sökning, filter och sortering.</p>
        {error && (
          <div role="alert" className="mt-3 rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
            {error}
          </div>
        )}
      </Dialog>
    </div>
  );
}
