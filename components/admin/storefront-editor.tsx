"use client";

import { useEffect, useState, useTransition } from "react";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  reorderSectionsAction,
  setSectionVisibleAction,
  addSectionAction,
  deleteSectionAction,
  publishHomeLayoutAction,
  discardDraftAction,
} from "@/app/admin/(authenticated)/storefront/actions/sections";
import { SectionEditPanel } from "@/components/admin/section-edit-panel";
import type { Section, SectionType } from "@/lib/admin/storefront-layout";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { Dialog } from "@/components/admin/dialog";
import { IconDrag, IconEye, IconEyeOff, IconPlus, IconTrash } from "@/components/admin/icons";

type LayoutMeta = {
  draftSectionCount: number;
  publishedSectionCount: number;
  draftUpdatedAt: string | null;
  publishedUpdatedAt: string | null;
  hasUnpublishedChanges: boolean;
  currentVersion: number;
};

const SECTION_TYPE_LABEL: Record<SectionType, string> = {
  hero: "Hero-banner",
  marquee: "Rullande text",
  product_list: "Produktlista",
  text: "Textavsnitt",
  collection_links: "Kollektionslänkar",
  featured_product: "Utvald produkt",
  comparison_slider: "Jämförelseslider",
};

function sectionSummary(section: Section): string {
  const c = section.config as any;
  switch (section.type) {
    case "hero":
      return c.heading ? String(c.heading).split("\n")[0] : c.buttonText ?? "";
    case "marquee":
      return (c.items ?? []).join(" · ");
    case "product_list":
      return c.heading ?? c.collectionHandle ?? "";
    case "text":
      return c.text ?? "";
    case "collection_links":
      return (c.handles ?? []).join(", ");
    case "featured_product":
      return c.handle ?? "";
    case "comparison_slider":
      return c.heading ?? "";
    default:
      return "";
  }
}

function SortableSectionRow({
  section,
  allCollections,
  isOpen,
  onToggleOpen,
  onToggleVisible,
  onDelete,
  onSaved,
}: {
  section: Section;
  allCollections: { handle: string; title: string }[];
  isOpen: boolean;
  onToggleOpen: () => void;
  onToggleVisible: (visible: boolean) => void;
  onDelete: () => void;
  onSaved: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: section.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
  const label = SECTION_TYPE_LABEL[section.type] ?? section.type;

  return (
    <div ref={setNodeRef} style={style} className={`rounded-lg border bg-white ${isOpen ? "border-gray-400" : "border-gray-200"}`}>
      <div className="flex items-center gap-1.5 py-1.5 pl-1 pr-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          className="flex h-9 w-7 flex-shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 active:cursor-grabbing"
          aria-label={`Flytta ${label}`}
        >
          <IconDrag className="h-4 w-4" />
        </button>
        <button type="button" onClick={onToggleOpen} aria-expanded={isOpen} className="min-w-0 flex-1 py-0.5 text-left">
          <div className={`truncate text-[13px] font-medium ${section.visible ? "text-gray-900" : "text-gray-500"}`}>{label}</div>
          <div className="truncate text-xs text-gray-500">{sectionSummary(section) || "—"}</div>
        </button>
        <button
          type="button"
          onClick={() => onToggleVisible(!section.visible)}
          aria-pressed={!section.visible}
          title={section.visible ? "Dölj sektionen" : "Visa sektionen"}
          aria-label={section.visible ? `Dölj ${label}` : `Visa ${label}`}
          className="adm-btn-plain adm-btn-icon flex-shrink-0"
        >
          {section.visible ? <IconEye className="h-4 w-4" /> : <IconEyeOff className="h-4 w-4" />}
        </button>
        <button type="button" onClick={onDelete} title="Ta bort sektionen" aria-label={`Ta bort ${label}`} className="adm-btn-plain adm-btn-icon flex-shrink-0 hover:text-[#8e0b21]">
          <IconTrash className="h-4 w-4" />
        </button>
      </div>
      {!section.visible && <div className="border-t border-gray-100 px-3 py-1 text-[11px] text-gray-500">Dold i webbutiken</div>}
      {isOpen && (
        <div className="border-t border-gray-100 px-3 pb-3 pt-2">
          <SectionEditPanel section={section} allCollections={allCollections} onSaved={onSaved} />
        </div>
      )}
    </div>
  );
}

export function StorefrontEditor({ initialSections, meta }: { initialSections: Section[]; meta: LayoutMeta }) {
  const [sections, setSections] = useState(initialSections);
  const [currentMeta, setCurrentMeta] = useState(meta);
  const [openId, setOpenId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [previewNonce, setPreviewNonce] = useState(0);
  const [allCollections, setAllCollections] = useState<{ handle: string; title: string }[]>([]);
  const [pane, setPane] = useState<"sections" | "preview">("sections");
  const [addOpen, setAddOpen] = useState(false);
  const [publishNote, setPublishNote] = useState("");
  const [showPublish, setShowPublish] = useState(false);
  const [isPending, startTransition] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  useEffect(() => {
    fetch("/api/admin/storefront/collections")
      .then((r) => (r.ok ? r.json() : { collections: [] }))
      .then((d) => setAllCollections(d.collections ?? []))
      .catch(() => setAllCollections([]));
  }, []);

  function refreshPreview() {
    setPreviewNonce((n) => n + 1);
    setCurrentMeta((m) => ({ ...m, hasUnpublishedChanges: true }));
  }

  /** Optimistic update: apply locally, run the action, roll back and say so if it fails. */
  function mutate(next: Section[], previous: Section[], action: () => Promise<{ ok: boolean; error?: string }>, failMsg: string) {
    setSections(next);
    startTransition(async () => {
      const result = await action().catch(() => ({ ok: false as const, error: undefined }));
      if (result.ok) refreshPreview();
      else {
        setSections(previous);
        toast(result.error || failMsg, { error: true });
      }
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = sections.findIndex((s) => s.id === active.id);
    const newIndex = sections.findIndex((s) => s.id === over.id);
    const next = arrayMove(sections, oldIndex, newIndex);
    mutate(next, sections, () => reorderSectionsAction(next.map((s) => s.id)), "Ordningen kunde inte sparas");
  }

  function handleToggleVisible(id: string, visible: boolean) {
    mutate(
      sections.map((s) => (s.id === id ? { ...s, visible } : s)),
      sections,
      () => setSectionVisibleAction(id, visible),
      "Synligheten kunde inte ändras"
    );
  }

  async function handleDelete(id: string) {
    const section = sections.find((s) => s.id === id);
    const ok = await confirmAction({
      title: "Ta bort sektionen?",
      message: `${section ? SECTION_TYPE_LABEL[section.type] : "Sektionen"} tas bort från utkastet. Webbutiken påverkas först när du publicerar.`,
      confirmLabel: "Ta bort",
      destructive: true,
    });
    if (!ok) return;
    if (openId === id) setOpenId(null);
    mutate(
      sections.filter((s) => s.id !== id),
      sections,
      () => deleteSectionAction(id),
      "Sektionen kunde inte tas bort"
    );
  }

  function handleAdd(type: SectionType) {
    startTransition(async () => {
      const result = await addSectionAction(type, sections.length > 0 ? sections[sections.length - 1].id : null);
      if (result.ok) {
        setSections((prev) => [...prev, result.section]);
        setOpenId(result.section.id);
        refreshPreview();
      } else {
        toast(result.error, { error: true });
      }
    });
  }

  function handlePublish() {
    startTransition(async () => {
      const result = await publishHomeLayoutAction(publishNote.trim() || null);
      if (result.ok) {
        toast(`Publicerad som version ${result.version}`);
        setShowPublish(false);
        setPublishNote("");
        setCurrentMeta((m) => ({ ...m, hasUnpublishedChanges: false, currentVersion: result.version }));
      } else {
        toast(result.error, { error: true });
      }
    });
  }

  async function handleDiscard() {
    const ok = await confirmAction({
      title: "Återställ utkastet?",
      message: "Alla opublicerade ändringar tas bort och utkastet återställs till den publicerade versionen.",
      confirmLabel: "Återställ",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await discardDraftAction();
      if (result.ok) window.location.reload();
      else toast(result.error, { error: true });
    });
  }

  const dirty = currentMeta.hasUnpublishedChanges;

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-10rem)] lg:min-h-[560px]">
      {/* Status + publish bar */}
      <div className="adm-card flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {dirty ? <span className="adm-badge adm-badge-warning adm-badge-dot">Opublicerade ändringar</span> : <span className="adm-badge adm-badge-success adm-badge-dot">Publicerad</span>}
          <span className="text-xs text-gray-500">Version {currentMeta.currentVersion}</span>
          {isPending && <span className="adm-spinner" aria-label="Sparar" />}
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <button type="button" onClick={handleDiscard} disabled={isPending} className="adm-btn adm-btn-sm">
              Återställ
            </button>
          )}
          <button type="button" onClick={() => setShowPublish(true)} disabled={isPending} className="adm-btn-primary adm-btn-sm">
            Publicera
          </button>
        </div>
      </div>

      {/* Phones/tablets: one pane at a time. */}
      <div className="adm-tabs lg:hidden" role="tablist" aria-label="Vy">
        {(
          [
            ["sections", "Sektioner"],
            ["preview", "Förhandsgranskning"],
          ] as const
        ).map(([key, text]) => (
          <button key={key} type="button" role="tab" aria-selected={pane === key} onClick={() => setPane(key)} className="adm-tab" data-active={pane === key ? "" : undefined}>
            {text}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        <div className={`${pane === "sections" ? "flex" : "hidden"} w-full flex-col overflow-hidden rounded-xl border border-gray-200 bg-gray-50 lg:flex lg:w-[400px] lg:flex-shrink-0`}>
          <div className="space-y-2 p-2 lg:flex-1 lg:overflow-y-auto">
            {/* Explicit id – prevents dnd-kit's auto-generated aria-describedby id from drifting
                between the server render and client hydration pass (a known dnd-kit SSR quirk). */}
            <DndContext id="storefront-editor-sections" sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                {sections.map((s) => (
                  <SortableSectionRow
                    key={s.id}
                    section={s}
                    allCollections={allCollections}
                    isOpen={openId === s.id}
                    onToggleOpen={() => setOpenId(openId === s.id ? null : s.id)}
                    onToggleVisible={(v) => handleToggleVisible(s.id, v)}
                    onDelete={() => handleDelete(s.id)}
                    onSaved={refreshPreview}
                  />
                ))}
              </SortableContext>
            </DndContext>
            {sections.length === 0 && <p className="py-8 text-center text-[13px] text-gray-500">Startsidan har inga sektioner ännu.</p>}
          </div>
          <div className="border-t border-gray-200 bg-white p-2">
            <button type="button" onClick={() => setAddOpen(true)} disabled={isPending} className="adm-btn w-full">
              <IconPlus className="h-4 w-4" /> Lägg till sektion
            </button>
          </div>
        </div>

        <div className={`${pane === "preview" ? "flex" : "hidden"} min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-gray-200 bg-gray-100 lg:flex`}>
          <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-1.5">
            <span className="truncate text-xs font-medium text-gray-600" title="Utkastet syns inte för kunder förrän det publiceras">Utkast</span>
            <div className="inline-flex rounded-lg border border-gray-200 p-0.5" role="radiogroup" aria-label="Förhandsgranskningens bredd">
              {(
                [
                  ["desktop", "Dator"],
                  ["mobile", "Mobil"],
                ] as const
              ).map(([m, text]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={previewMode === m}
                  onClick={() => setPreviewMode(m)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${previewMode === m ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100"}`}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-1 justify-center overflow-auto p-2 sm:p-4">
            <iframe
              key={previewNonce}
              src={`/preview?t=${previewNonce}`}
              title="Förhandsgranskning av startsidan"
              className={`h-[75dvh] max-w-full rounded-md bg-white shadow-sm lg:h-full ${previewMode === "mobile" ? "w-[390px]" : "w-full"}`}
            />
          </div>
        </div>
      </div>

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Lägg till sektion" size="sm">
        <div className="-mx-2 flex flex-col">
          {(Object.keys(SECTION_TYPE_LABEL) as SectionType[]).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setAddOpen(false);
                handleAdd(type);
              }}
              className="adm-menu-item"
            >
              {SECTION_TYPE_LABEL[type]}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-gray-500">Sektionen läggs sist i utkastet och öppnas för redigering.</p>
      </Dialog>

      <Dialog
        open={showPublish}
        onClose={() => !isPending && setShowPublish(false)}
        title="Publicera startsidan"
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setShowPublish(false)} disabled={isPending} className="adm-btn">
              Avbryt
            </button>
            <button type="button" onClick={handlePublish} disabled={isPending} className="adm-btn-primary">
              {isPending ? "Publicerar…" : "Publicera"}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[13px] text-gray-700">
          <p>Utkastet blir startsidan som kunderna ser, som version {currentMeta.currentVersion + 1}. Tidigare versioner finns kvar i versionshistoriken.</p>
          <label className="block">
            <span className="adm-label">Anteckning (valfri)</span>
            <input value={publishNote} onChange={(e) => setPublishNote(e.target.value)} className="adm-input w-full" placeholder="Vad ändrades?" maxLength={200} />
          </label>
        </div>
      </Dialog>
    </div>
  );
}
