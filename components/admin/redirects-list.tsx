"use client";

import { useState, useTransition } from "react";
import { createRedirect, deleteRedirect } from "@/app/admin/(authenticated)/settings/redirects/actions";

export type RedirectRow = { id: string; sourcePath: string; destinationPath: string; createdAt: string };

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", timeZone: "Europe/Stockholm" });
}

export function RedirectsList({ initial }: { initial: RedirectRow[] }) {
  const [rows, setRows] = useState(initial);
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleCreate() {
    setError(null);
    if (!source.trim() || !destination.trim()) {
      setError("Båda fälten krävs.");
      return;
    }
    startTransition(async () => {
      const result = await createRedirect(source, destination);
      if (result.ok) {
        setRows((prev) => [result.redirect, ...prev]);
        setSource("");
        setDestination("");
      } else {
        setError(result.error);
      }
    });
  }

  function handleDelete(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id));
    startTransition(() => {
      deleteRedirect(id);
    });
  }

  return (
    <div className="space-y-4">
      <div className="adm-card adm-card-pad">
        <div className="mb-3 adm-card-title">Ny omdirigering</div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className="adm-label">Från (gammal länk)</label>
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="/gammal-sida" className="adm-input w-full" />
          </div>
          <div>
            <label className="adm-label">Till (ny länk)</label>
            <input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="/ny-sida" className="adm-input w-full" />
          </div>
        </div>
        {error && <div className="mt-2 text-sm text-[#c70a24]">{error}</div>}
        <button type="button" onClick={handleCreate} disabled={isPending} className="adm-btn-primary mt-3">
          {isPending ? "Sparar…" : "Lägg till omdirigering"}
        </button>
      </div>

      <div className="overflow-hidden adm-card">
        <div className="adm-scroll-x"><table className="adm-table">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left adm-card-title">
              <th className="px-4 py-3">Från</th>
              <th className="px-4 py-3">Till</th>
              <th className="px-4 py-3">Skapad</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="">
                <td className="px-4 py-3 font-mono text-xs text-gray-900">{r.sourcePath}</td>
                <td className="px-4 py-3 font-mono text-xs text-gray-500">{r.destinationPath}</td>
                <td className="px-4 py-3 text-gray-400">{formatDate(r.createdAt)}</td>
                <td className="px-4 py-3">
                  <button type="button" onClick={() => handleDelete(r.id)} className="text-xs text-[#c70a24] hover:text-[#8e0b21]">
                    Ta bort
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {rows.length === 0 && <p className="py-12 text-center text-[13px] text-gray-500">Inga omdirigeringar ännu.</p>}
      </div>
    </div>
  );
}
