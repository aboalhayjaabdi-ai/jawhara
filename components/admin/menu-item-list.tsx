"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { reorderMenuItemsAction, addMenuItemAction, updateMenuItemAction, deleteMenuItemAction } from "@/app/admin/(authenticated)/storefront/menus/actions";
import type { Menu, MenuItem } from "@/lib/admin/storefront-menus";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { Dialog } from "@/components/admin/dialog";
import { IconDrag, IconEdit, IconPlus, IconTrash } from "@/components/admin/icons";

function SortableItemRow({ item, onEdit, onDelete, disabled }: { item: MenuItem; onEdit: () => void; onDelete: () => void; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };

  return (
    <li ref={setNodeRef} style={style} className="flex items-center gap-1.5 bg-white py-1.5 pl-1 pr-2">
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        className="flex h-9 w-7 flex-shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 active:cursor-grabbing"
        aria-label={`Flytta ${item.title}`}
      >
        <IconDrag className="h-4 w-4" />
      </button>
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 py-0.5 text-left">
        <div className="truncate text-[13px] font-medium text-gray-900">{item.title}</div>
        <div className="truncate text-xs text-gray-500">{item.href}</div>
      </button>
      <button type="button" onClick={onEdit} aria-label={`Redigera ${item.title}`} title="Redigera" className="adm-btn-plain adm-btn-icon flex-shrink-0">
        <IconEdit className="h-4 w-4" />
      </button>
      <button type="button" onClick={onDelete} disabled={disabled} aria-label={`Ta bort ${item.title}`} title="Ta bort" className="adm-btn-plain adm-btn-icon flex-shrink-0 hover:text-[#8e0b21]">
        <IconTrash className="h-4 w-4" />
      </button>
    </li>
  );
}

/** One storefront menu: drag to reorder, add/edit in a dialog, delete with confirmation. Changes
 * are live immediately (menus have no draft step), so every failed save is rolled back and said. */
export function MenuItemList({ menu }: { menu: Menu }) {
  const router = useRouter();
  const [items, setItems] = useState(menu.items);
  const [editing, setEditing] = useState<{ id: string | null; title: string; href: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Follow the server after refreshes (new items get their real ids from the database).
  useEffect(() => setItems(menu.items), [menu.items]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const previous = items;
    const next = arrayMove(items, items.findIndex((i) => i.id === active.id), items.findIndex((i) => i.id === over.id));
    setItems(next);
    startTransition(async () => {
      const result = await reorderMenuItemsAction(menu.id, next.map((i) => i.id));
      if (!result.ok) {
        setItems(previous);
        toast(result.error || "Ordningen kunde inte sparas", { error: true });
      }
    });
  }

  async function handleDelete(item: MenuItem) {
    const ok = await confirmAction({ title: `Ta bort ”${item.title}”?`, message: "Länken försvinner från webbutikens meny direkt.", confirmLabel: "Ta bort", destructive: true });
    if (!ok) return;
    const previous = items;
    setItems(items.filter((i) => i.id !== item.id));
    startTransition(async () => {
      const result = await deleteMenuItemAction(item.id);
      if (result.ok) toast("Länken togs bort");
      else {
        setItems(previous);
        toast(result.error || "Länken kunde inte tas bort", { error: true });
      }
    });
  }

  function save() {
    if (!editing) return;
    const title = editing.title.trim();
    const href = editing.href.trim();
    if (!title || !href) {
      setError("Ange både titel och länk.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = editing.id ? await updateMenuItemAction(editing.id, title, href) : await addMenuItemAction(menu.id, title, href);
      if (result.ok) {
        if (editing.id) setItems((prev) => prev.map((i) => (i.id === editing.id ? { ...i, title, href } : i)));
        toast(editing.id ? "Länken sparades" : "Länken lades till");
        setEditing(null);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <section className="adm-card overflow-hidden">
      <div className="adm-card-header">
        <h2 className="adm-card-title">{menu.label}</h2>
        <span className="text-xs text-gray-500">{items.length} länkar</span>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-center text-[13px] text-gray-500">Menyn är tom.</p>
      ) : (
        /* Explicit id – without it dnd-kit's auto-generated aria-describedby counter drifts
           between the server render and the client hydration pass whenever more than one
           DndContext mounts on a page (e.g. two menus here), causing a hydration warning. */
        <DndContext id={`menu-${menu.id}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            <ul className="divide-y divide-gray-100">
              {items.map((item) => (
                <SortableItemRow
                  key={item.id}
                  item={item}
                  disabled={isPending}
                  onEdit={() => {
                    setError(null);
                    setEditing({ id: item.id, title: item.title, href: item.href });
                  }}
                  onDelete={() => handleDelete(item)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      <div className="border-t border-gray-100 px-3 py-2">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setEditing({ id: null, title: "", href: "" });
          }}
          className="adm-btn-plain adm-btn-sm"
        >
          <IconPlus className="h-4 w-4" /> Lägg till länk
        </button>
      </div>

      <Dialog
        open={editing !== null}
        onClose={() => !isPending && setEditing(null)}
        title={editing?.id ? "Redigera länk" : `Ny länk i ${menu.label}`}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setEditing(null)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={save} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Sparar…" : "Spara"}
            </button>
          </>
        }
      >
        {editing && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="block">
              <span className="adm-label">Titel</span>
              <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className="adm-input w-full" />
            </label>
            <label className="block">
              <span className="adm-label">Länk</span>
              <input
                value={editing.href}
                onChange={(e) => setEditing({ ...editing, href: e.target.value })}
                placeholder="/collections/armband"
                autoComplete="off"
                spellCheck={false}
                className="adm-input w-full"
              />
              <span className="adm-help">En sökväg i butiken (t.ex. /collections/armband) eller en hel adress.</span>
            </label>
            {error && <div className="adm-banner adm-banner-critical">{error}</div>}
            <button type="submit" hidden />
          </form>
        )}
      </Dialog>
    </section>
  );
}
