"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createAuthBrowserClient } from "@/lib/supabase/browser-auth";

export default function AdminLoginPage() {
  const [status, setStatus] = useState<"idle" | "submitting" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("submitting");
    setErrorMessage(null);

    const data = new FormData(e.currentTarget);
    const supabase = createAuthBrowserClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: data.get("email") as string,
      password: data.get("password") as string,
    });

    if (error) {
      setStatus("error");
      setErrorMessage("Fel e-post eller lösenord.");
      return;
    }

    router.push("/admin");
    router.refresh();
  }

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#f1f1f1] px-4 py-10">
      <div className="w-full max-w-[360px]">
        <div className="mb-6 flex flex-col items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1a1a1a] font-[family-name:var(--font-newsreader)] text-xl text-white">
            J
          </span>
          <h1 className="text-[15px] font-semibold text-gray-900">Jawhara Admin</h1>
        </div>
        <div className="adm-card adm-card-pad">
          <h2 className="mb-3 text-[15px] font-semibold text-gray-900">Logga in</h2>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div>
              <label htmlFor="email" className="adm-label">
                E-post
              </label>
              <input id="email" name="email" type="email" required autoComplete="username" className="adm-input w-full" />
            </div>
            <div>
              <label htmlFor="password" className="adm-label">
                Lösenord
              </label>
              <input id="password" name="password" type="password" required autoComplete="current-password" className="adm-input w-full" />
            </div>
            {errorMessage && (
              <p role="alert" className="adm-banner adm-banner-critical">
                {errorMessage}
              </p>
            )}
            <button type="submit" disabled={status === "submitting"} className="adm-btn-primary mt-1 w-full">
              {status === "submitting" ? "Loggar in…" : "Logga in"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
