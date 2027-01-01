"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconX } from "./icons";

/**
 * The admin's one modal: a centered dialog from 640px up, a bottom sheet on phones (thumb-reachable
 * buttons, never cut off by the screen edge). Esc and the backdrop close it, focus moves into it and
 * returns to the trigger afterwards, and the page behind does not scroll.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  role = "dialog",
  initialFocus,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  role?: "dialog" | "alertdialog";
  /** CSS selector inside the dialog to focus first; defaults to the first field or button. */
  initialFocus?: string;
  size?: "sm" | "md" | "lg";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const first =
      (initialFocus && panel?.querySelector<HTMLElement>(initialFocus)) ||
      panel?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea") ||
      panel?.querySelector<HTMLElement>("[data-dialog-body] button, [data-dialog-footer] button");
    first?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
      if (e.key === "Tab" && panel) {
        const focusable = [...panel.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])")];
        if (focusable.length === 0) return;
        const i = focusable.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && (i <= 0 || i === -1)) {
          e.preventDefault();
          focusable[focusable.length - 1].focus();
        } else if (!e.shiftKey && i === focusable.length - 1) {
          e.preventDefault();
          focusable[0].focus();
        }
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open, initialFocus]);

  if (!open || typeof document === "undefined") return null;

  const width = size === "sm" ? "sm:max-w-sm" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg";
  return createPortal(
    <div className="admin-root fixed inset-0 z-[100] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[85vh] sm:rounded-xl ${width}`}
      >
        <div className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-gray-200 py-2 pl-4 pr-2">
          <h2 className="py-1 text-sm font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Stäng" className="adm-btn-icon flex-shrink-0">
            <IconX size={18} />
          </button>
        </div>
        {children && (
          <div data-dialog-body className="min-h-0 flex-1 overflow-y-auto px-4 py-4 text-[13px] leading-5 text-gray-700">
            {children}
          </div>
        )}
        {footer && (
          <div data-dialog-footer className="flex flex-shrink-0 flex-col-reverse gap-2 border-t border-gray-200 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:pb-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
