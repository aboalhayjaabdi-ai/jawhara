"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { Card } from "./ui";
import { IconImage, IconUpload } from "./icons";

export function CollectionImageUploader({ collectionId, initialUrl }: { collectionId: string; initialUrl: string | null }) {
  const [url, setUrl] = useState(initialUrl);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleUpload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const res = await fetch(`/api/admin/collections/${collectionId}/image`, { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Uppladdningen misslyckades.");
      else setUrl(data.url);
    } catch {
      setError("Uppladdningen misslyckades. Kontrollera anslutningen.");
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <Card title="Bild">
      <div className="relative mx-auto mb-3 aspect-[4/5] w-full max-w-[260px] overflow-hidden rounded-lg border border-gray-200 bg-gray-50 lg:max-w-none">
        {url ? <Image src={url} alt="" fill className="object-cover" sizes="(min-width: 1024px) 340px, 100vw" /> : <IconImage size={28} className="absolute inset-0 m-auto text-gray-400" />}
      </div>
      {error && <div className="mb-2 text-xs text-[#c70a24]">{error}</div>}
      <label className={`adm-btn w-full cursor-pointer ${uploading ? "pointer-events-none opacity-60" : ""}`}>
        <IconUpload size={16} />
        {uploading ? "Laddar upp…" : url ? "Byt bild" : "Ladda upp bild"}
        <input ref={fileInputRef} type="file" accept="image/*" className="sr-only" onChange={(e) => handleUpload(e.target.files)} disabled={uploading} />
      </label>
    </Card>
  );
}
