"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { toast } from "./confirm-dialog";
import { Card } from "./ui";
import { IconImage, IconSearch, IconX } from "./icons";
import { addProductsToCollection, removeProductFromCollection, reorderCollectionProducts } from "@/app/admin/(authenticated)/collections/[id]/actions/membership";

export type MemberProduct = { id: string; title: string; thumbnailUrl: string | null };

function SortableRow({ product, onRemove }: { product: MemberProduct; onRemove: (p: MemberProduct) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: product.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };

  return (
    <li ref={setNodeRef} style={style} className="flex items-center gap-2 bg-white py-1.5 pl-1 pr-2 text-[13px]">
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Flytta ${product.title}`}
        className="flex h-8 w-7 flex-shrink-0 cursor-grab touch-none items-center justify-center rounded text-gray-400 hover:bg-gray-100 active:cursor-grabbing"
      >
        ⠿
      </button>
      <div className="relative h-9 w-9 flex-shrink-0 overflow-hidden rounded-md border border-gray-200 bg-gray-50">
        {product.thumbnailUrl ? <Image src={product.thumbnailUrl} alt="" fill className="object-cover" sizes="36px" /> : <IconImage size={14} className="absolute inset-0 m-auto text-gray-400" />}
      </div>
      <Link href={`/admin/products/${product.id}`} prefetch={false} className="min-w-0 flex-1 truncate text-gray-900 hover:underline">
        {product.title}
      </Link>
      <button type="button" onClick={() => onRemove(product)} aria-label={`Ta bort ${product.title} från kollektionen`} title="Ta bort från kollektionen" className="adm-btn-icon h-8 w-8 flex-shrink-0">
        <IconX size={16} />
      </button>
    </li>
  );
}

export function CollectionProductsManager({ collectionId, initialMembers }: { collectionId: string; initialMembers: MemberProduct[] }) {
  const [members, setMembers] = useState(initialMembers);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: string; title: string }[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const seq = useRef(0);

  async function search(q: string) {
    setQuery(q);
    const mine = ++seq.current;
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const res = await fetch(`/api/admin/products/search?q=${encodeURIComponent(q)}`);
    const data = await res.json().catch(() => ({}));
    if (mine !== seq.current) return; // a newer keystroke's request owns the results
    const memberIds = new Set(members.map((m) => m.id));
    setResults((data.products ?? []).filter((p: any) => !memberIds.has(p.id)));
  }

  function addProduct(product: { id: string; title: string }) {
    setMembers((prev) => [...prev, { id: product.id, title: product.title, thumbnailUrl: null }]);
    setQuery("");
    setResults([]);
    startTransition(async () => {
      const result = await addProductsToCollection(collectionId, [product.id]);
      if (result.ok) toast(`${product.title} lades till`);
      else {
        setMembers((prev) => prev.filter((m) => m.id !== product.id));
        toast(result.error, { error: true });
      }
    });
  }

  function removeProduct(product: MemberProduct) {
    const before = members;
    setMembers((prev) => prev.filter((m) => m.id !== product.id));
    startTransition(async () => {
      const result = await removeProductFromCollection(collectionId, product.id);
      if (!result.ok) {
        setMembers(before);
        toast(result.error, { error: true });
        return;
      }
      toast(`${product.title} togs bort från kollektionen`);
      if (result.discountWarning?.length) setWarning(`Påverkar aktiva rabatter: ${result.discountWarning.join(", ")}`);
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setMembers((prev) => {
      const oldIndex = prev.findIndex((m) => m.id === active.id);
      const newIndex = prev.findIndex((m) => m.id === over.id);
      const next = arrayMove(prev, oldIndex, newIndex);
      startTransition(async () => {
        const result = await reorderCollectionProducts(collectionId, next.map((m) => m.id));
        if (!result.ok) toast(result.error, { error: true });
      });
      return next;
    });
  }

  return (
    <Card title="Produkter" actions={<span className="text-xs text-gray-500">{members.length} st · dra för att sortera</span>}>
      <div className="relative mb-3">
        <IconSearch size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" />
        <input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && (setQuery(""), setResults([]))}
          placeholder="Sök produkt att lägga till (titel, SKU…)"
          aria-label="Sök produkt att lägga till"
          autoComplete="off"
          className="adm-input w-full pl-8"
        />
        {results.length > 0 && (
          <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-[var(--adm-shadow-pop)]">
            {results.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => addProduct(p)} className="adm-menu-item">
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {warning && <div className="adm-banner adm-banner-warning mb-3 text-[13px]">{warning}</div>}

      {members.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-gray-500">Inga produkter i kollektionen ännu.</p>
      ) : (
        // Explicit id -- prevents dnd-kit's auto-generated aria-describedby id from drifting
        // between the server render and client hydration pass (a known dnd-kit SSR quirk).
        <DndContext id="collection-products-manager" sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={members.map((m) => m.id)} strategy={verticalListSortingStrategy}>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {members.map((m) => (
                <SortableRow key={m.id} product={m} onRemove={removeProduct} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </Card>
  );
}
