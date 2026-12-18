"use client";

import { useEffect, useState } from "react";
import { createAuthBrowserClient } from "@/lib/supabase/browser-auth";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { PageHeader } from "@/components/admin/ui";
import { CopyButton } from "@/components/admin/copy-button";
import { IconShield } from "@/components/admin/icons";

type Factor = { id: string; friendly_name?: string | null; status: string; factor_type: string };

export default function AdminSecurityPage() {
  const [factors, setFactors] = useState<Factor[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [pendingFactorId, setPendingFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function refreshFactors() {
    const supabase = createAuthBrowserClient();
    const { data } = await supabase.auth.mfa.listFactors();
    setFactors((data?.totp ?? []) as Factor[]);
    setLoading(false);
  }

  useEffect(() => {
    refreshFactors();
  }, []);

  async function startEnroll() {
    setError(null);
    const supabase = createAuthBrowserClient();
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Jawhara admin ${new Date().toLocaleDateString("sv-SE")}` });
    if (enrollError) {
      setError(enrollError.message);
      return;
    }
    setPendingFactorId(data.id);
    setQrCode(data.totp.qr_code);
    setSecret(data.totp.secret);
    setEnrolling(true);
  }

  async function confirmEnroll() {
    setError(null);
    const supabase = createAuthBrowserClient();
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: pendingFactorId! });
    if (challengeError) {
      setError(challengeError.message);
      return;
    }
    const { error: verifyError } = await supabase.auth.mfa.verify({ factorId: pendingFactorId!, challengeId: challenge.id, code });
    if (verifyError) {
      setError("Fel kod. Kontrollera att klockan i din autentiseringsapp är korrekt och försök igen.");
      return;
    }
    toast("Tvåfaktorsautentisering är nu aktiverad för ditt konto");
    setEnrolling(false);
    setQrCode(null);
    setSecret(null);
    setCode("");
    refreshFactors();
  }

  async function cancelEnroll() {
    if (pendingFactorId) {
      const supabase = createAuthBrowserClient();
      await supabase.auth.mfa.unenroll({ factorId: pendingFactorId });
    }
    setEnrolling(false);
    setQrCode(null);
    setSecret(null);
    setCode("");
    setPendingFactorId(null);
  }

  async function removeFactor(factorId: string) {
    setError(null);
    if (!(await confirmAction({ title: "Ta bort tvåfaktorsautentisering?", message: "Ditt konto skyddas då bara av lösenordet tills du aktiverar det igen.", confirmLabel: "Ta bort", destructive: true }))) return;
    const supabase = createAuthBrowserClient();
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });
    if (unenrollError) setError(unenrollError.message);
    else {
      toast("Tvåfaktorsautentisering borttagen");
      refreshFactors();
    }
  }

  const verified = factors.filter((f) => f.status === "verified");
  const hasVerifiedFactor = verified.length > 0;

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Säkerhet" backHref="/admin/settings" backLabel="Tillbaka till inställningar" subtitle="Tvåfaktorsautentisering (TOTP) för ditt eget konto." />

      <section className="adm-card">
        <div className="adm-card-header">
          <h2 className="adm-card-title">Tvåfaktorsautentisering</h2>
          {!loading && (hasVerifiedFactor ? <span className="adm-badge adm-badge-dot adm-badge-success">Aktiv</span> : <span className="adm-badge adm-badge-dot adm-badge-warning">Inte aktiverad</span>)}
        </div>
        <div className="adm-card-pad">
          {loading ? (
            <div className="flex items-center gap-2 text-[13px] text-gray-500">
              <span className="adm-spinner" aria-hidden="true" /> Laddar…
            </div>
          ) : (
            <div className="space-y-3">
              {verified.length > 0 && (
                <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
                  {verified.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <IconShield className="h-4 w-4 flex-shrink-0 text-gray-500" />
                        <span className="truncate text-[13px] text-gray-900">{f.friendly_name || "Autentiseringsapp"}</span>
                      </div>
                      <button type="button" onClick={() => removeFactor(f.id)} className="adm-btn adm-btn-sm">
                        Ta bort
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {!hasVerifiedFactor && !enrolling && (
                <>
                  <p className="text-[13px] text-gray-600">
                    Lägg till ett extra säkerhetslager: efter lösenordet krävs även en 6-siffrig kod från en autentiseringsapp (t.ex.
                    Google Authenticator, 1Password eller Authy) för att logga in.
                  </p>
                  <button type="button" onClick={startEnroll} className="adm-btn-primary">
                    Aktivera tvåfaktorsautentisering
                  </button>
                </>
              )}

              {enrolling && qrCode && (
                <div className="space-y-3">
                  <p className="text-[13px] text-gray-600">Skanna QR-koden med din autentiseringsapp, eller ange nyckeln manuellt.</p>
                  <div className="flex justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrImageSrc(qrCode)} alt="QR-kod för autentiseringsappen" width={176} height={176} className="h-44 w-44 rounded-md border border-gray-200 bg-white p-2" />
                  </div>
                  {secret && (
                    <div className="flex items-center justify-center gap-2">
                      <code className="select-all break-all rounded-md bg-gray-50 px-2 py-1 text-center font-mono text-xs text-gray-700">{secret}</code>
                      <CopyButton value={secret} label="Kopiera nyckel" />
                    </div>
                  )}
                  <div>
                    <label htmlFor="mfa-code" className="adm-label">Ange den 6-siffriga koden från appen</label>
                    <input
                      id="mfa-code"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && code.length === 6) confirmEnroll();
                      }}
                      maxLength={6}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      className="adm-input w-full font-mono tracking-widest"
                      placeholder="123456"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={cancelEnroll} className="adm-btn">
                      Avbryt
                    </button>
                    <button type="button" onClick={confirmEnroll} disabled={code.length !== 6} className="adm-btn-primary">
                      Bekräfta
                    </button>
                  </div>
                </div>
              )}

              {error && <div className="adm-banner adm-banner-critical">{error}</div>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/** auth-js returns the QR code as `data:image/svg+xml;utf-8,<svg…>` (raw markup); percent-encode the
 * markup so it's a valid image URL (a raw `#` would otherwise cut it off). */
function qrImageSrc(qr: string): string {
  const prefix = "data:image/svg+xml;utf-8,";
  const body = qr.startsWith(prefix) ? qr.slice(prefix.length) : qr;
  if (body.startsWith("%3C") || body.startsWith("%3c")) return prefix + body;
  return prefix + encodeURIComponent(body);
}
