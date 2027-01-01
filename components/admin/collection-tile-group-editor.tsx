"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card } from "./ui";
import { toast } from "./confirm-dialog";
import { IconChevronDown, IconChevronUp, IconX } from "./icons";
import { addTileItem, removeTileItem, reorderTileItems } from "@/app/admin/(authenticated)/collections/[id]/actions/tiles";

export type TileItem = { id: string; collectionId: string; title: string };

export function CollectionTileGroupEditor({
  templateSuffix,
  initialItems,
  allCollections,
}: {
  templateSuffix: string;
  initialItems: TileItem[];
  allCollections: { id: string; title: string }[];
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  useEffect(() => setItems(initialItems), [initialItems]);
  const [selectedToAdd, setSelectedToAdd] = useState(allCollections[0]?.id ?? "");
  const [isPending, startTransition] = useTransition();

  const available = allCollections.filter((c) => !items.some((i) => i.collectionId === c.id));
  const toAdd = available.some((c) => c.id === selectedToAdd) ? selectedToAdd : (available[0]?.id ?? "");

  function add() {
    const selectedToAdd = toAdd;
    if (!selectedToAdd) return;
    const collection = allCollections.find((c) => c.id === selectedToAdd);
    if (!collection) return;
    startTransition(async () => {
      const result = await addTileItem(templateSuffix, selectedToAdd);
      // Refresh instead of inventing an id locally: the new row's real id is needed for later
      // remove/reorder calls.
      if (result.ok) {
        toast(`${collection.title} lades till`);
        router.refresh();
      } else toast(result.error, { error: true });
    });
  }

  function remove(id: string) {
    const before = items;
    setItems((prev) => prev.filter((i) => i.id !== id));
    startTransition(async () => {
      const result = await removeTileItem(id);
      if (!result.ok) {
        setItems(before);
        toast(result.error, { error: true });
      }
    });
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    setItems(next);
    startTransition(async () => {
      const result = await reorderTileItems(templateSuffix, next.map((i) => i.id));
      if (!result.ok) toast(result.error, { error: true });
    });
  }

  return (
    <Card title="Underkategori-rutor" actions={<span className="text-xs text-gray-500">Mall: {templateSuffix}</span>}>
      {items.length === 0 ? (
        <p className="mb-3 text-[13px] text-gray-500">Inga rutor för den här mallen ännu.</p>
      ) : (
        <ul className="mb-3 divide-y divide-gray-100 rounded-lg border border-gray-200">
          {items.map((item, i) => (
            <li key={item.id} className="flex items-center gap-1 py-1 pl-3 pr-1 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-gray-900">{item.title}</span>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Flytta upp ${item.title}`} className="adm-btn-icon h-8 w-8 disabled:opacity-30">
                <IconChevronUp size={16} />
              </button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={`Flytta ned ${item.title}`} className="adm-btn-icon h-8 w-8 disabled:opacity-30">
                <IconChevronDown size={16} />
              </button>
              <button type="button" onClick={() => remove(item.id)} aria-label={`Ta bort ${item.title}`} className="adm-btn-icon h-8 w-8">
                <IconX size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <select value={toAdd} onChange={(e) => setSelectedToAdd(e.target.value)} aria-label="Kollektion att lägga till" className="adm-select min-w-0 flex-1">
          {available.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <button type="button" onClick={add} disabled={isPending || !toAdd} className="adm-btn flex-shrink-0">
          Lägg till
        </button>
      </div>
    </Card>
  );
}
