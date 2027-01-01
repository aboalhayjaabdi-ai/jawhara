"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";

// Deliberately NOT createAuthBrowserClient() here: that client (@supabase/ssr) is hardcoded to
// the PKCE flow and only ever looks for a "?code=" query param, but Supabase's password-recovery
// links use the classic implicit-flow "#access_token=...&type=recovery" hash fragment -- a plain
// supabase-js client (detectSessionInUrl: true by default) is what actually reads that. The
// resulting session lives in localStorage only, which is enough to call updateUser() once; the
// normal cookie-based admin session is then established the ordinary way when the user signs in
// again on /admin/login with their new password.
function createRecoveryClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}

// Reached only via a Supabase-issued password-recovery link (carries its session as a URL hash
// fragment the server never sees -- middleware.ts explicitly exempts this path so the page can
// load before that exchange happens). Used both for the first-time password setup on a newly
// invited admin account and for an ordinary "forgot password" reset later.
export default function ResetPasswordPage() {
  const router = useRouter();
  const [supabase] = useState(() => createRecoveryClient());
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "error" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The recovery link's #access_token=...&type=recovery hash is exchanged for a real session
    // by the Supabase client as soon as it initializes client-side -- give it a moment, then
    // confirm a session actually exists before showing the form.
    supabase.auth.getSession().then(({ data }) => {
      setReady(!!data.session);
      if (!data.session) setError("Länken är ogiltig eller har gått ut. Begär en ny via \"Glömt lösenord?\" på inloggningssidan.");
    });
  }, [supabase]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Lösenordet måste vara minst 8 tecken.");
      return;
    }
    if (password !== confirm) {
      setError("Lösenorden matchar inte.");
      return;
    }
    setStatus("submitting");
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setStatus("error");
      setError(updateError.message);
      return;
    }
    setStatus("done");
    setTimeout(() => router.push("/admin/login"), 2000);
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
          {!ready && !error && (
            <p className="flex items-center justify-center gap-2 text-[13px] text-gray-600">
              <span className="adm-spinner" aria-hidden="true" />
              Verifierar länk…
            </p>
          )}

          {ready && status !== "done" && (
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              <p className="text-[13px] text-gray-600">Välj ett nytt lösenord för ditt administratörskonto.</p>
              <div>
                <label htmlFor="password" className="adm-label">
                  Nytt lösenord
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="adm-input w-full"
                />
              </div>
              <div>
                <label htmlFor="confirm" className="adm-label">
                  Bekräfta lösenord
                </label>
                <input
                  id="confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="adm-input w-full"
                />
              </div>
              {error && (
                <p role="alert" className="adm-banner adm-banner-critical">
                  {error}
                </p>
              )}
              <button type="submit" disabled={status === "submitting"} className="adm-btn-primary mt-1 w-full">
                {status === "submitting" ? "Sparar…" : "Spara lösenord"}
              </button>
            </form>
          )}

          {status === "done" && (
            <p role="status" className="adm-banner adm-banner-success">
              Lösenordet är sparat. Skickar dig till inloggningen…
            </p>
          )}
          {!ready && error && (
            <p role="alert" className="adm-banner adm-banner-critical">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
