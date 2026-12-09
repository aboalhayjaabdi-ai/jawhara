"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconRefresh } from "./icons";
import { toast } from "./confirm-dialog";

export function SyncShopifyButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function sync() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/orders/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error ?? "Synkning misslyckades.", { error: true });
      } else {
        toast(`${data.importedCount} av ${data.pulledCount} ordrar synkade`);
        router.refresh();
      }
    } catch {
      toast("Synkning misslyckades.", { error: true });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={sync}
        disabled={loading}
        className="adm-btn"
      >
        <IconRefresh size={16} className={loading ? "animate-spin" : undefined} />
        <span className="sm:hidden">{loading ? "Synkar…" : "Synka"}</span>
        <span className="hidden sm:inline">{loading ? "Synkar…" : "Synka från Shopify"}</span>
      </button>
    </>
  );
}
