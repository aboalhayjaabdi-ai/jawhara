"use client";

import { createRoot } from "react-dom/client";
import { Dialog } from "./dialog";

/**
 * Promise-based replacement for window.confirm(): `if (!(await confirmAction({...}))) return;`.
 * Renders the shared admin Dialog (Swedish buttons, destructive styling, fits a 320px phone)
 * instead of the browser's unstyled native box.
 */
export type ConfirmOptions = {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

function ConfirmModal({ title, message, confirmLabel = "Bekräfta", cancelLabel = "Avbryt", destructive = false, onClose }: ConfirmOptions & { onClose: (ok: boolean) => void }) {
  return (
    <Dialog
      open
      role="alertdialog"
      size="sm"
      title={title}
      onClose={() => onClose(false)}
      initialFocus={destructive ? "[data-cancel]" : "[data-confirm]"}
      footer={
        <>
          <button type="button" data-cancel onClick={() => onClose(false)} className="adm-btn">
            {cancelLabel}
          </button>
          <button type="button" data-confirm onClick={() => onClose(true)} className={destructive ? "adm-btn-critical" : "adm-btn-primary"}>
            {confirmLabel}
          </button>
        </>
      }
    >
      {message}
    </Dialog>
  );
}

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const close = (ok: boolean) => {
      root.unmount();
      host.remove();
      resolve(ok);
    };
    root.render(<ConfirmModal {...options} onClose={close} />);
  });
}

/* ------------------------------------------------------------------ toast */

/**
 * Small transient confirmation at the bottom of the screen (Shopify's "toast"), for results of
 * background actions that don't otherwise change what's visible: `toast("3 ordrar levererade")`.
 */
export function toast(message: string, { error = false, duration = 3500 }: { error?: boolean; duration?: number } = {}) {
  let region = document.getElementById("adm-toast-region");
  if (!region) {
    region = document.createElement("div");
    region.id = "adm-toast-region";
    region.setAttribute("aria-live", "polite");
    region.className = "pointer-events-none fixed inset-x-0 bottom-0 z-[110] flex flex-col items-center gap-2 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]";
    document.body.appendChild(region);
  }
  const el = document.createElement("div");
  el.setAttribute("role", error ? "alert" : "status");
  el.className = `pointer-events-auto max-w-[min(92vw,420px)] rounded-xl px-4 py-2.5 text-[13px] font-medium text-white shadow-lg transition-all duration-200 ${
    error ? "bg-[#c70a24]" : "bg-[#1a1a1a]"
  }`;
  el.style.opacity = "0";
  el.style.transform = "translateY(8px)";
  el.textContent = message;
  region.appendChild(el);
  requestAnimationFrame(() => {
    el.style.opacity = "1";
    el.style.transform = "translateY(0)";
  });
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    setTimeout(() => el.remove(), 250);
  }, duration);
}
