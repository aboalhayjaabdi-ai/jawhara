"use client";

import Link from "next/link";
import { useEffect } from "react";

// One consistent error state for every admin page: a plain explanation, a retry that re-renders
// the page, and a way back -- instead of Next's blank default error screen.
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="adm-page-narrow">
      <div className="adm-card px-6 py-10 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#fee9e8] text-[#c70a24]">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <circle cx="10" cy="10" r="7" />
            <path d="M10 6.5v4" strokeLinecap="round" />
            <circle cx="10" cy="13.4" r=".7" fill="currentColor" />
          </svg>
        </div>
        <h1 className="text-base font-semibold text-gray-900">Sidan kunde inte laddas</h1>
        <p className="mx-auto mt-1 max-w-sm text-[13px] text-gray-500">
          Något gick fel när sidan hämtades. Ingen data har ändrats. Försök igen – kvarstår felet, gå tillbaka och prova senare.
        </p>
        {error.digest && <p className="mt-2 font-mono text-[11px] text-gray-400">Felkod: {error.digest}</p>}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={reset} className="adm-btn-primary">
            Försök igen
          </button>
          <Link href="/admin" className="adm-btn">
            Till startsidan
          </Link>
        </div>
      </div>
    </div>
  );
}
