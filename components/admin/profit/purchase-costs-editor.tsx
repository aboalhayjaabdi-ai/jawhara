"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addPurchaseCost, confirmPurchaseCosts, deletePurchaseCost, type CostActionResult } from "@/app/admin/(authenticated)/kostnader/actions";
import { sek, sekAuto, longDay } from "@/lib/profit/format";
import { IconChevronDown, IconChevronRight } from "@/components/admin/icons";

export type CostEntry = {
  id: string;
  variantId: string | null;
  unitCostSek: number;
  validFrom: string;
  status: "verified" | "uncertain";
  source: "1688" | "manual";
  note: string | null;
  createdAt: string;
};

export type ProductCosts = {
  id: string;
  title: string;
  active: boolean;
  variants: { id: string; title: string }[];
  costs: CostEntry[];
  /** No price of its own, but another product with the same name (same model) has one. */
  modelPrice: number | null;
};

type Filter = "all" | "missing" | "uncertain" | "verified";
type Status = "missing" | "model" | "uncertain" | "verified";

function productStatus(p: ProductCosts): Status {
  if (p.costs.length === 0) return p.modelPrice === null ? "missing" : "model";
  return p.costs.some((c) => c.status === "uncertain") ? "uncertain" : "verified";
}

/** Today's price per variant group (product-wide + each variant): the latest entry that has started. */
function currentPrices(p: ProductCosts, today: string): number[] {
  const latest = new Map<string, CostEntry>();
  for (const c of p.costs) {
    if (c.validFrom > today) continue;
    const key = c.variantId ?? "";
    const prev = latest.get(key);
    if (!prev || c.validFrom > prev.validFrom || (c.validFrom === prev.validFrom && c.createdAt > prev.createdAt)) latest.set(key, c);
  }
  if (latest.size === 0 && p.costs.length > 0) return [Math.min(...p.costs.map((c) => c.unitCostSek))];
  return [...latest.values()].map((c) => c.unitCostSek);
}

const STATUS_BADGE: Record<Status, { cls: string; label: string }> = {
  missing: { cls: "adm-badge adm-badge-critical", label: "Saknar pris" },
  model: { cls: "adm-badge adm-badge-info", label: "Samma modell" },
  uncertain: { cls: "adm-badge adm-badge-warning", label: "Osäker" },
  verified: { cls: "adm-badge adm-badge-success", label: "Bekräftad" },
};

export function PurchaseCostsEditor({ products, today, initialFilter }: { products: ProductCosts[]; today: string; initialFilter: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const withStatus = useMemo(() => products.map((p) => ({ p, status: productStatus(p) })), [products]);
  const counts = useMemo(() => {
    const c = { all: 0, missing: 0, uncertain: 0, verified: 0 };
    for (const { p, status } of withStatus) {
      if (!p.active && status === "missing") continue; // archived products without a price are not a gap
      c.all++;
      c[status === "model" ? "verified" : status]++; // same-model prices count as priced
    }
    return c;
  }, [withStatus]);

  const q = query.trim().toLowerCase();
  const order: Record<Status, number> = { missing: 0, uncertain: 1, model: 2, verified: 3 };
  const list = withStatus
    .filter(({ p, status }) => (p.active || status !== "missing") && (filter === "all" || status === filter || (filter === "verified" && status === "model")) && (!q || p.title.toLowerCase().includes(q)))
    .sort((a, b) => order[a.status] - order[b.status] || a.p.title.localeCompare(b.p.title, "sv"));

  const tabs: { key: Filter; label: string }[] = [
    { key: "all", label: "Alla" },
    { key: "missing", label: "Saknar pris" },
    { key: "uncertain", label: "Osäkra" },
    { key: "verified", label: "Har pris" },
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="adm-help">
        Priserna kommer från 1688-inköpen (docs/inkopsberakning.md) inklusive inrikes frakt i Kina. <b>Osäker</b> betyder att produkten är kopplad via bildjämförelse men inte bekräftad av dig. Ett
        nytt pris gäller från valt datum – äldre ordrar behåller sitt pris.
      </p>
      <div className="adm-card overflow-hidden">
        <div className="flex flex-wrap gap-1 p-2">
          {tabs.map((t) => (
            <button key={t.key} type="button" className="adm-tab" aria-pressed={filter === t.key} aria-current={filter === t.key ? "page" : undefined} onClick={() => setFilter(t.key)}>
              {t.label} <span className="tabular-nums text-gray-500">{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <div className="border-t border-gray-100 p-2">
          <input type="search" placeholder="Sök produkt" value={query} onChange={(e) => setQuery(e.target.value)} className="adm-input w-full" aria-label="Sök produkt" />
        </div>
        <ul className="divide-y divide-gray-100 border-t border-gray-100">
          {list.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-gray-500">Inga produkter här.</li>}
          {list.map(({ p, status }) => {
            const prices = currentPrices(p, today);
            const lo = Math.min(...prices);
            const hi = Math.max(...prices);
            const isOpen = open === p.id;
            return (
              <li key={p.id}>
                <button type="button" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-gray-900">{p.title}</span>
                    <span className="block text-xs text-gray-500">
                      {p.costs.length === 0 ? (p.modelPrice !== null ? "Pris från samma modell (annan färg)" : "Inget inköpspris") : `${p.costs.length} ${p.costs.length === 1 ? "pris" : "priser"}`}
                      {!p.active && " · arkiverad"}
                    </span>
                  </span>
                  {p.costs.length === 0 && p.modelPrice !== null && <span className="text-[13px] font-semibold tabular-nums text-gray-500">{sekAuto(p.modelPrice)}</span>}
                  {prices.length > 0 && p.costs.length > 0 && <span className="text-[13px] font-semibold tabular-nums text-gray-900">{lo === hi ? sekAuto(lo) : `${sek(lo)}–${sek(hi)}`}</span>}
                  <span className={STATUS_BADGE[status].cls}>{STATUS_BADGE[status].label}</span>
                  {isOpen ? <IconChevronDown size={16} className="text-gray-400" /> : <IconChevronRight size={16} className="text-gray-400" />}
                </button>
                {isOpen && <ProductDetail p={p} today={today} />}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function ProductDetail({ p, today }: { p: ProductCosts; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [price, setPrice] = useState("");
  const [validFrom, setValidFrom] = useState(today);
  const [variantId, setVariantId] = useState("");
  const [showAll, setShowAll] = useState(false);

  const variantName = (id: string | null) => (id ? (p.variants.find((v) => v.id === id)?.title ?? "Borttagen variant") : "Alla varianter");
  const realVariants = p.variants.filter((v) => v.title !== "Default Title");
  const history = [...p.costs].sort((a, b) => b.validFrom.localeCompare(a.validFrom) || b.createdAt.localeCompare(a.createdAt));
  const shown = showAll ? history : history.slice(0, 8);
  const uncertain = p.costs.filter((c) => c.status === "uncertain").length;

  function run(fn: () => Promise<CostActionResult>, okText: string, after?: () => void) {
    start(async () => {
      const r = await fn();
      setMessage(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  }

  return (
    <div className="bg-gray-50 px-4 pb-4 pt-1">
      <form
        className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addPurchaseCost({ productId: p.id, variantId: variantId || null, unitCostSek: price, validFrom }),
            "Priset är sparat.",
            () => setPrice(""),
          );
        }}
      >
        <label className="block">
          <span className="adm-label">Inköpspris (kr/st)</span>
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="adm-input w-full" placeholder="t.ex. 45" required />
        </label>
        <label className="block">
          <span className="adm-label">Gäller från</span>
          <input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className="adm-input w-full min-w-0" required />
        </label>
        {realVariants.length > 1 ? (
          <label className="col-span-2 block sm:col-span-1">
            <span className="adm-label">Variant</span>
            <select value={variantId} onChange={(e) => setVariantId(e.target.value)} className="adm-select w-full">
              <option value="">Alla varianter</option>
              {realVariants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="hidden sm:block" />
        )}
        <button type="submit" disabled={pending} className="adm-btn-primary col-span-2 sm:col-span-1">
          {pending ? "Sparar…" : "Spara pris"}
        </button>
      </form>
      <p className="adm-help mt-1.5">Välj ett tidigare datum om du rättar ett fel – då får alla ordrar från det datumet det nya priset.</p>
      {message && <p className={`mt-2 text-[13px] ${message.ok ? "text-[#0c5132]" : "text-[#c70a24]"}`}>{message.text}</p>}

      {uncertain > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#fff8db] px-3 py-2 text-[13px] text-[#4f4700]">
          <span>
            {uncertain} {uncertain === 1 ? "pris är kopplat" : "priser är kopplade"} från 1688 men inte bekräftade.
          </span>
          <button type="button" className="adm-btn" disabled={pending} onClick={() => run(() => confirmPurchaseCosts(p.id), "Priserna är bekräftade.")}>
            Bekräfta
          </button>
        </div>
      )}

      {history.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
          {shown.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-3 px-3 py-2 text-[13px]">
              <div className="min-w-0">
                <div className="text-gray-900">
                  Från {longDay(c.validFrom)}
                  {realVariants.length > 1 && <span className="text-gray-500"> · {variantName(c.variantId)}</span>}
                </div>
                <div className="truncate text-xs text-gray-500">
                  {c.source === "1688" ? "1688" : "Manuellt"}
                  {c.status === "uncertain" ? " · osäker" : ""}
                  {c.note ? ` · ${c.note}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tabular-nums text-gray-900">{sekAuto(c.unitCostSek)}</span>
                <button
                  type="button"
                  className="adm-btn-plain text-xs text-[#c70a24]"
                  disabled={pending}
                  onClick={() => {
                    if (confirm("Ta bort priset? Ordrar som använde det får närmast föregående pris.")) run(() => deletePurchaseCost(c.id), "Priset är borttaget.");
                  }}
                >
                  Ta bort
                </button>
              </div>
            </li>
          ))}
          {history.length > shown.length && (
            <li>
              <button type="button" className="adm-btn-plain w-full py-2 text-[13px]" onClick={() => setShowAll(true)}>
                Visa alla {history.length}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
