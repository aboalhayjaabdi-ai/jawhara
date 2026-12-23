"use client";

import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";
import type { BagSizeSpec } from "@/lib/bag-size/spec";

// The modal -- and with it three.js and every 3D module -- is a separate chunk that is only fetched
// when the customer actually asks for it (or hovers/focuses the button, as a head start). Nothing
// 3D is part of the product page's own JavaScript, so its normal load time is unaffected.
const loadModal = () => import("./bag-size-modal");
const BagSizeModal = dynamic(loadModal, {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40" aria-busy="true">
      <div className="flex h-24 w-24 items-center justify-center bg-[#F0EFEB]">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-black/15 border-t-black" aria-hidden />
        <span className="sr-only">Laddar 3D-storleksguiden…</span>
      </div>
    </div>
  ),
});

export function BagSizeButton({ spec, title, image }: { spec: BagSizeSpec; title: string; image?: string | null }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const preload = useCallback(() => {
    void loadModal();
  }, []);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        onPointerEnter={preload}
        onFocus={preload}
        onTouchStart={preload}
        className="btn-fx mt-6 flex h-12 w-full items-center justify-center gap-2.5 border border-fg bg-bg text-xs font-semibold uppercase tracking-[0.16em]"
        aria-haspopup="dialog"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
          <path d="M12 2.8 20 7.2v9.6L12 21.2 4 16.8V7.2z" strokeLinejoin="round" />
          <path d="M4 7.2 12 11.6l8-4.4M12 11.6v9.6" strokeLinejoin="round" />
        </svg>
        Se väskans storlek i 3D
      </button>
      {open && (
        <BagSizeModal
          spec={spec}
          title={title}
          image={image}
          onClose={() => {
            setOpen(false);
            buttonRef.current?.focus();
          }}
        />
      )}
    </>
  );
}
