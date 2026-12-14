"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * A button that opens a small panel: anchored under the button from 640px up, a bottom sheet on
 * phones (so it can never end up off-screen or under the keyboard). Closes on outside click, Esc,
 * or when the content calls `close()`.
 */
export function Popover({
  label,
  title,
  align = "right",
  buttonClassName = "adm-btn",
  panelClassName = "sm:w-72",
  keepMounted = false,
  closeOnClick = false,
  children,
}: {
  label: ReactNode;
  /** Heading of the bottom sheet on phones (and the panel's accessible name). */
  title: string;
  align?: "left" | "right";
  buttonClassName?: string;
  panelClassName?: string;
  /** Keep the content mounted while closed (for items that own a dialog of their own). */
  keepMounted?: boolean;
  /** Close as soon as a button or link inside is clicked (action menus). */
  closeOnClick?: boolean;
  /** Content, or a render function receiving `close` (client components only: functions can't be
   * passed from a server component). */
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState(align);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = () => setOpen(false);

  // From 640px up the panel hangs under the button: flip it to the other side if it would leave the screen.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = ref.current;
    if (!open || !panel || !anchor || window.innerWidth < 640) return setSide(align);
    const a = anchor.getBoundingClientRect();
    const w = panel.offsetWidth;
    const vw = document.documentElement.clientWidth;
    const fitsLeft = a.left + w <= vw - 8; // panel's left edge on the button's left edge
    const fitsRight = a.right - w >= 8; // panel's right edge on the button's right edge
    setSide(align === "left" ? (fitsLeft || !fitsRight ? "left" : "right") : fitsRight || !fitsLeft ? "right" : "left");
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent | TouchEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={id} className={buttonClassName}>
        {label}
      </button>
      {(open || keepMounted) && (
        <>
          {open && <div className="fixed inset-0 z-[60] bg-black/40 sm:hidden" aria-hidden onClick={close} />}
          <div
            id={id}
            ref={panelRef}
            role="dialog"
            aria-label={title}
            hidden={!open}
            onClickCapture={(e) => {
              if (closeOnClick && (e.target as Element).closest("button, a")) setOpen(false);
            }}
            className={`fixed inset-x-0 bottom-0 z-[61] rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:z-50 sm:mt-1.5 sm:rounded-xl sm:p-3 sm:shadow-[var(--adm-shadow-pop)] ${
              side === "right" ? "sm:right-0" : "sm:left-0"
            } ${panelClassName}`}
          >
            <div className="mb-3 text-sm font-semibold text-gray-900 sm:hidden">{title}</div>
            {typeof children === "function" ? children(close) : children}
          </div>
        </>
      )}
    </div>
  );
}
