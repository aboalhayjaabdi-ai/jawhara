"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  bulkSetStatus,
  bulkAddTags,
  bulkRemoveTags,
  bulkAddToCollection,
  bulkRemoveFromCollection,
  bulkAdjustPrice,
  bulkSetCompareAtPrice,
  bulkDelete,
} from "@/app/admin/(authenticated)/products/actions/bulk";
import type { AdminLocale } from "@/lib/admin/auth";
import { t } from "@/lib/admin/i18n";
import { BulkBar, MobileSelectStrip, SelectAllCheckbox, rowClickHandler, useSelection } from "./list-controls";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";
import { IconImage } from "./icons";

export type ProductRow = {
  id: string;
  title: string;
  handle: string;
  status: string;
  vendor: string | null;
  source: "shopify" | "manual";
  thumbnailUrl: string | null;
  variantCount: number;
  minPrice: number | null;
  maxPrice: number | null;
  totalInventory: number;
  /** false when no variant tracks inventory (then the quantity means nothing). */
  inventoryTracked?: boolean;
};

const STATUS_KEY = { active: "products.status.active", draft: "products.status.draft", archived: "products.status.archived" } as const;
const STATUS_TONE: Record<string, string> = { active: "adm-badge adm-badge-success", draft: "adm-badge adm-badge-info", archived: "adm-badge" };

function formatPriceRange(min: number | null, max: number | null) {
  if (min == null) return "—";
  const f = (n: number) => Math.round(n).toLocaleString("sv-SE");
  if (max == null || min === max) return `${f(min)} kr`;
  return `${f(min)}–${f(max)} kr`;
}

function StatusBadge({ status, locale }: { status: string; locale: AdminLocale }) {
  const key = STATUS_KEY[status as keyof typeof STATUS_KEY];
  return <span className={STATUS_TONE[status] ?? "adm-badge"}>{key ? t(locale, key) : status}</span>;
}

function Thumb({ url, size }: { url: string | null; size: "sm" | "md" }) {
  const cls = size === "sm" ? "h-10 w-10" : "h-12 w-12";
  return (
    <div className={`relative ${cls} flex-shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50`}>
      {url ? <Image src={url} alt="" fill className="object-cover" sizes="48px" /> : <IconImage size={18} className="absolute inset-0 m-auto text-gray-400" />}
    </div>
  );
}

function Inventory({ p }: { p: ProductRow }) {
  if (p.inventoryTracked === false) return <span className="text-gray-500">Lager spåras inte</span>;
  return (
    <span className={p.totalInventory <= 0 ? "text-[#c70a24]" : "text-gray-700"}>
      {p.totalInventory} i lager
      {p.variantCount > 1 && <span className="text-gray-500"> för {p.variantCount} varianter</span>}
    </span>
  );
}

type BulkAction = "status" | "tags-add" | "tags-remove" | "collection-add" | "collection-remove" | "price" | "compare-at" | "delete";

/**
 * Product index: table from 768px (whole row clickable), card list on phones with a selection
 * mode. mode="fulfillment" is the restricted role's read-only list (no bulk actions, vendor,
 * inventory or source).
 */
export function ProductsTable({
  products,
  total,
  collections = [],
  mode = "full",
  locale = "sv",
  emptyState,
}: {
  products: ProductRow[];
  total?: number;
  collections?: { id: string; title: string }[];
  mode?: "full" | "fulfillment";
  locale?: AdminLocale;
  emptyState?: React.ReactNode;
}) {
  const router = useRouter();
  const full = mode === "full";
  const selection = useSelection(products.map((p) => p.id));
  const [selecting, setSelecting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [action, setAction] = useState<BulkAction>("status");
  const [status, setStatus] = useState<"active" | "draft" | "archived">("active");
  const [tagsInput, setTagsInput] = useState("");
  const [collectionId, setCollectionId] = useState(collections[0]?.id ?? "");
  const [priceMode, setPriceMode] = useState<"percent" | "amount">("percent");
  const [priceValue, setPriceValue] = useState(0);
  const [compareAtValue, setCompareAtValue] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function openActions(preset?: BulkAction) {
    if (preset) setAction(preset);
    setError(null);
    setConfirmDelete(false);
    setDialogOpen(true);
  }

  function run() {
    setError(null);
    const ids = Array.from(selection.selected);
    startTransition(async () => {
      let result: { ok: boolean; count?: number; error?: string; skipped?: string[] };
      switch (action) {
        case "status":
          result = await bulkSetStatus(ids, status);
          break;
        case "tags-add":
          result = await bulkAddTags(ids, tagsInput.split(",").map((x) => x.trim()).filter(Boolean));
          break;
        case "tags-remove":
          result = await bulkRemoveTags(ids, tagsInput.split(",").map((x) => x.trim()).filter(Boolean));
          break;
        case "collection-add":
          result = await bulkAddToCollection(ids, collectionId);
          break;
        case "collection-remove":
          result = await bulkRemoveFromCollection(ids, collectionId);
          break;
        case "price":
          result = await bulkAdjustPrice(ids, { mode: priceMode, value: priceValue, applyToCompareAt: false });
          break;
        case "compare-at":
          result = await bulkSetCompareAtPrice(ids, compareAtValue);
          break;
        case "delete":
          result = await bulkDelete(ids, confirmDelete);
          break;
      }
      if (result.ok) {
        toast(`${result.count} ${result.count === 1 ? "produkt uppdaterad" : "produkter uppdaterade"}${result.skipped?.length ? `, ${result.skipped.length} hoppades över` : ""}`);
        setDialogOpen(false);
        selection.clear();
        setSelecting(false);
        router.refresh();
      } else {
        setError(result.error ?? "Åtgärden misslyckades.");
      }
    });
  }

  if (products.length === 0) return <>{emptyState ?? <p className="px-4 py-12 text-center text-[13px] text-gray-500">{t(locale, "products.empty")}</p>}</>;

  const href = (id: string) => `/admin/products/${id}`;

  return (
    <>
      {/* phones */}
      <div className="md:hidden">
        {full && (
          <MobileSelectStrip selecting={selecting} onToggleSelecting={() => (selecting ? (selection.clear(), setSelecting(false)) : setSelecting(true))} total={total ?? products.length} noun="produkter" selection={selection} />
        )}
        <ul className="divide-y divide-gray-100">
          {products.map((p) => {
            const body = (
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Thumb url={p.thumbnailUrl} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-gray-900">{p.title}</div>
                  <div className="mt-0.5 text-xs">{full ? <Inventory p={p} /> : <span className="text-gray-600">{formatPriceRange(p.minPrice, p.maxPrice)}</span>}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <StatusBadge status={p.status} locale={locale} />
                    {full && <span className="text-xs text-gray-600">{formatPriceRange(p.minPrice, p.maxPrice)}</span>}
                  </div>
                </div>
              </div>
            );
            const checked = selection.selected.has(p.id);
            return (
              <li key={p.id} className={checked ? "bg-[#f1f6fe]" : undefined}>
                {selecting ? (
                  <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                    <input type="checkbox" checked={checked} onChange={() => selection.toggle(p.id)} className="h-5 w-5 flex-shrink-0" />
                    {body}
                  </label>
                ) : (
                  <Link href={href(p.id)} prefetch={false} className="flex px-4 py-3 active:bg-gray-50">
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* tablet / desktop */}
      <div className="adm-scroll-x hidden md:block">
        <table className="adm-table">
          <thead>
            <tr>
              {full && (
                <th className="w-10">
                  <SelectAllCheckbox all={selection.allSelected} some={selection.someSelected} onChange={selection.setAll} />
                </th>
              )}
              <th>{t(locale, "products.col.title")}</th>
              <th>{t(locale, "products.col.status")}</th>
              {full && <th>Lager</th>}
              <th className="text-right">{t(locale, "products.col.price")}</th>
              {full && <th className="hidden lg:table-cell">Leverantör</th>}
              {full && <th className="hidden xl:table-cell">Källa</th>}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} aria-selected={selection.selected.has(p.id)} onClick={rowClickHandler(router, href(p.id))} className="cursor-pointer">
                {full && (
                  <td>
                    <input type="checkbox" aria-label={`Välj ${p.title}`} checked={selection.selected.has(p.id)} onChange={() => selection.toggle(p.id)} className="h-4 w-4" />
                  </td>
                )}
                <td className="max-w-[420px]">
                  <div className="flex items-center gap-3">
                    <Thumb url={p.thumbnailUrl} size="sm" />
                    <Link href={href(p.id)} prefetch={false} className="truncate font-semibold text-gray-900 hover:underline">
                      {p.title}
                    </Link>
                  </div>
                </td>
                <td className="whitespace-nowrap">
                  <StatusBadge status={p.status} locale={locale} />
                </td>
                {full && (
                  <td className="whitespace-nowrap">
                    <Inventory p={p} />
                  </td>
                )}
                <td className="whitespace-nowrap text-right tabular-nums text-gray-900">{formatPriceRange(p.minPrice, p.maxPrice)}</td>
                {full && <td className="hidden max-w-[160px] truncate text-gray-600 lg:table-cell">{p.vendor || "—"}</td>}
                {full && <td className="hidden whitespace-nowrap text-gray-600 xl:table-cell">{p.source === "shopify" ? "Shopify" : "Manuell"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {full && (
        <BulkBar
          count={selection.selected.size}
          onClear={() => {
            selection.clear();
            setSelecting(false);
          }}
        >
          <button type="button" onClick={() => openActions("status")} className="adm-btn adm-btn-sm">
            Ändra status
          </button>
          <button type="button" onClick={() => openActions()} className="adm-btn adm-btn-sm">
            Fler åtgärder
          </button>
        </BulkBar>
      )}

      {full && (
        <Dialog
          open={dialogOpen}
          onClose={() => !isPending && setDialogOpen(false)}
          title={`${selection.selected.size} ${selection.selected.size === 1 ? "vald produkt" : "valda produkter"}`}
          footer={
            <>
              <button type="button" onClick={() => setDialogOpen(false)} disabled={isPending} className="adm-btn">
                Avbryt
              </button>
              <button type="button" onClick={run} disabled={isPending || (action === "delete" && !confirmDelete)} className={action === "delete" ? "adm-btn-critical" : "adm-btn-primary"}>
                {isPending ? "Bearbetar…" : action === "delete" ? "Radera permanent" : "Verkställ"}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <label className="block">
              <span className="adm-label">Åtgärd</span>
              <select value={action} onChange={(e) => setAction(e.target.value as BulkAction)} className="adm-select w-full">
                <option value="status">Ändra status</option>
                <option value="tags-add">Lägg till taggar</option>
                <option value="tags-remove">Ta bort taggar</option>
                <option value="collection-add">Lägg till i kollektion</option>
                <option value="collection-remove">Ta bort från kollektion</option>
                <option value="price">Justera pris</option>
                <option value="compare-at">Sätt jämförpris</option>
                <option value="delete">Radera</option>
              </select>
            </label>

            {action === "status" && (
              <label className="block">
                <span className="adm-label">Ny status</span>
                <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="adm-select w-full">
                  <option value="active">Aktiv</option>
                  <option value="draft">Utkast</option>
                  <option value="archived">Arkiverad</option>
                </select>
              </label>
            )}
            {(action === "tags-add" || action === "tags-remove") && (
              <label className="block">
                <span className="adm-label">Taggar</span>
                <input value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} placeholder="Separera med komma" className="adm-input w-full" />
              </label>
            )}
            {(action === "collection-add" || action === "collection-remove") && (
              <label className="block">
                <span className="adm-label">Kollektion</span>
                <select value={collectionId} onChange={(e) => setCollectionId(e.target.value)} className="adm-select w-full">
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {action === "price" && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="adm-label">Typ</span>
                  <select value={priceMode} onChange={(e) => setPriceMode(e.target.value as typeof priceMode)} className="adm-select w-full">
                    <option value="percent">Procent</option>
                    <option value="amount">Belopp (kr)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="adm-label">Ändring</span>
                  <input type="number" inputMode="decimal" value={priceValue} onChange={(e) => setPriceValue(Number(e.target.value))} className="adm-input w-full" />
                </label>
                <p className="adm-help col-span-2">Negativt värde sänker priset, t.ex. −10 för 10 % rabatt.</p>
              </div>
            )}
            {action === "compare-at" && (
              <label className="block">
                <span className="adm-label">Jämförpris (kr)</span>
                <input type="number" inputMode="decimal" min={1} value={compareAtValue || ""} onChange={(e) => setCompareAtValue(Number(e.target.value))} placeholder="t.ex. 649" className="adm-input w-full" />
                <span className="adm-help mt-1 block">Sätts på alla varianter. Priset ändras inte.</span>
              </label>
            )}
            {action === "delete" && (
              <label className="flex items-start gap-2 rounded-lg bg-[#fee9e8] p-3 text-[13px] text-[#8e0b21]">
                <input type="checkbox" checked={confirmDelete} onChange={(e) => setConfirmDelete(e.target.checked)} className="mt-0.5" />
                Jag förstår att produkterna raderas permanent och inte kan återställas.
              </label>
            )}
            {error && (
              <div role="alert" className="rounded-lg bg-[#fee9e8] px-3 py-2 text-[13px] text-[#8e0b21]">
                {error}
              </div>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
