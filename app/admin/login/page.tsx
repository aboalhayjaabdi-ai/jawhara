"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createAuthBrowserClient } from "@/lib/supabase/browser-auth";
import { requestAdminPasswordReset } from "./actions";

export default function AdminLoginPage() {
  const [status, setStatus] = useState<"idle" | "submitting" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [resetStatus, setResetStatus] = useState<"idle" | "submitting" | "sent">("idle");
  const [resetError, setResetError] = useState<string | null>(null);

  async function handleResetSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setResetStatus("submitting");
    setResetError(null);
    const email = new FormData(e.currentTarget).get("email") as string;
    const result = await requestAdminPasswordReset(email);
    if (!result.ok) {
      setResetStatus("idle");
      setResetError(result.error);
      return;
    }
    setResetStatus("sent");
  }

  function showForgot() {
    setMode("forgot");
    setResetStatus("idle");
    setResetError(null);
  }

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
        {mode === "forgot" ? (
          <div className="adm-card adm-card-pad">
            <h2 className="mb-3 text-[15px] font-semibold text-gray-900">Återställ lösenord</h2>
            {resetStatus === "sent" ? (
              <p role="status" className="adm-banner adm-banner-success">
                Om adressen hör till ett administratörskonto har vi skickat en länk för att välja nytt lösenord. Kolla inkorgen (och
                skräpposten).
              </p>
            ) : (
              <form onSubmit={handleResetSubmit} className="flex flex-col gap-3">
                <p className="text-[13px] text-gray-600">Ange din e-post så skickar vi en länk där du kan välja ett nytt lösenord.</p>
                <div>
                  <label htmlFor="reset-email" className="adm-label">
                    E-post
                  </label>
                  <input id="reset-email" name="email" type="email" required autoComplete="username" className="adm-input w-full" />
                </div>
                {resetError && (
                  <p role="alert" className="adm-banner adm-banner-critical">
                    {resetError}
                  </p>
                )}
                <button type="submit" disabled={resetStatus === "submitting"} className="adm-btn-primary mt-1 w-full">
                  {resetStatus === "submitting" ? "Skickar…" : "Skicka länk"}
                </button>
              </form>
            )}
            <button
              type="button"
              onClick={() => setMode("login")}
              className="mt-3 w-full text-center text-[13px] text-gray-600 underline hover:text-gray-900"
            >
              Tillbaka till inloggningen
            </button>
          </div>
        ) : (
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
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  className="adm-input w-full"
                />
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
            <button
              type="button"
              onClick={showForgot}
              className="mt-3 w-full text-center text-[13px] text-gray-600 underline hover:text-gray-900"
            >
              Glömt lösenord?
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
