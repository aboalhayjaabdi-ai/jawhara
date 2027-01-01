"use client";

import { useState, useTransition } from "react";
import { inviteStaff, updateStaffRole, updateStaffLocale, setStaffDisabled, removeStaff } from "@/app/admin/(authenticated)/staff/actions";
import type { StaffRow } from "@/lib/admin/staff";
import type { AdminLocale, AdminRole } from "@/lib/admin/auth";
import { confirmAction, toast } from "@/components/admin/confirm-dialog";
import { Popover } from "@/components/admin/popover";
import { IconDots } from "@/components/admin/icons";

const ROLE_LABEL: Record<AdminRole, string> = { staff: "Personal", admin: "Administratör", fulfillment_staff: "Fraktpersonal (begränsad)" };
const LOCALE_LABEL: Record<AdminLocale, string> = { sv: "Svenska", zh: "简体中文" };

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric", timeZone: "Europe/Stockholm" });
}

export function StaffList({ initial, selfAdminId }: { initial: StaffRow[]; selfAdminId: string }) {
  const [rows, setRows] = useState(initial);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AdminRole>("staff");
  const [locale, setLocale] = useState<AdminLocale>("sv");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleInvite() {
    setError(null);
    if (!email.trim()) {
      setError("Ange en e-postadress.");
      return;
    }
    startTransition(async () => {
      const result = await inviteStaff(email, role, locale);
      if (result.ok) {
        setEmail("");
        toast(`Inbjudan skickad till ${email.trim()}`);
        setRows((prev) => [
          ...prev,
          { id: result.data.id, authUserId: "", email: email.trim(), role, locale, disabled: false, invitedByEmail: null, lastSignInAt: null, createdAt: new Date().toISOString() },
        ]);
      } else {
        setError(result.error);
      }
    });
  }

  function handleRoleChange(id: string, newRole: AdminRole) {
    setError(null);
    startTransition(async () => {
      const result = await updateStaffRole(id, newRole);
      if (result.ok) {
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, role: newRole } : r)));
        toast("Rollen uppdaterades");
      } else {
        setError(result.error);
      }
    });
  }

  function handleLocaleChange(id: string, newLocale: AdminLocale) {
    setError(null);
    startTransition(async () => {
      const result = await updateStaffLocale(id, newLocale);
      if (result.ok) {
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, locale: newLocale } : r)));
        toast("Språket uppdaterades");
      } else {
        setError(result.error);
      }
    });
  }

  async function handleToggleDisabled(id: string, disabled: boolean) {
    setError(null);
    if (disabled && !(await confirmAction({ title: "Inaktivera kontot?", message: "Medarbetaren loggas inte längre in i admin förrän kontot aktiveras igen.", confirmLabel: "Inaktivera", destructive: true }))) return;
    startTransition(async () => {
      const result = await setStaffDisabled(id, disabled);
      if (result.ok) {
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, disabled } : r)));
        toast(disabled ? "Kontot inaktiverades" : "Kontot aktiverades");
      } else {
        setError(result.error);
      }
    });
  }

  async function handleRemove(id: string) {
    setError(null);
    if (!(await confirmAction({ title: "Ta bort admin-åtkomsten?", message: "Kontot förlorar åtkomsten till admin permanent. Själva inloggningskontot påverkas inte.", confirmLabel: "Ta bort", destructive: true }))) return;
    startTransition(async () => {
      const result = await removeStaff(id);
      if (result.ok) {
        setRows((prev) => prev.filter((r) => r.id !== id));
        toast("Åtkomsten togs bort");
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-4">
      <section className="adm-card">
        <div className="adm-card-header">
          <h2 className="adm-card-title">Bjud in medarbetare</h2>
        </div>
        <div className="adm-card-pad">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div>
              <label htmlFor="staff-invite-email" className="adm-label">E-post</label>
              <input
                id="staff-invite-email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleInvite();
                }}
                placeholder="namn@exempel.se"
                type="email"
                autoComplete="off"
                className="adm-input w-full"
              />
            </div>
            <div>
              <label htmlFor="staff-invite-role" className="adm-label">Roll</label>
              <select
                id="staff-invite-role"
                value={role}
                onChange={(e) => {
                  const newRole = e.target.value as AdminRole;
                  setRole(newRole);
                  // Just a convenience default – freight-forwarder staff are the one role this
                  // project expects to actually need the Chinese interface; still fully editable.
                  if (newRole === "fulfillment_staff") setLocale("zh");
                }}
                className="adm-select w-full"
              >
                <option value="staff">{ROLE_LABEL.staff}</option>
                <option value="admin">{ROLE_LABEL.admin}</option>
                <option value="fulfillment_staff">{ROLE_LABEL.fulfillment_staff}</option>
              </select>
            </div>
            <div>
              <label htmlFor="staff-invite-locale" className="adm-label">Språk</label>
              <select id="staff-invite-locale" value={locale} onChange={(e) => setLocale(e.target.value as AdminLocale)} className="adm-select w-full">
                <option value="sv">{LOCALE_LABEL.sv}</option>
                <option value="zh">{LOCALE_LABEL.zh}</option>
              </select>
            </div>
          </div>
          <dl className="mt-3 space-y-1 rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-600">
            <div><dt className="inline font-medium text-gray-800">Administratör: </dt><dd className="inline">full åtkomst, inklusive personalkonton och kunders GDPR-export/radering.</dd></div>
            <div><dt className="inline font-medium text-gray-800">Personal: </dt><dd className="inline">samma åtkomst till det löpande arbetet, men inte de känsliga åtgärderna.</dd></div>
            <div><dt className="inline font-medium text-gray-800">Fraktpersonal (begränsad): </dt><dd className="inline">endast ordrar och produkter, i gränssnittet på det valda språket.</dd></div>
          </dl>
          {error && <div className="adm-banner adm-banner-critical mt-3">{error}</div>}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-gray-500">Medarbetaren får ett mejl med en länk för att välja sitt lösenord.</p>
            <button type="button" onClick={handleInvite} disabled={isPending} className="adm-btn-primary w-full sm:w-auto">
              {isPending ? "Skickar…" : "Skicka inbjudan"}
            </button>
          </div>
        </div>
      </section>

      <section className="adm-card overflow-hidden">
        <div className="adm-card-header">
          <h2 className="adm-card-title">Konton</h2>
          <span className="text-xs text-gray-500">{rows.length} st</span>
        </div>
        {rows.length === 0 ? (
          <p className="py-12 text-center text-[13px] text-gray-500">Ingen personal ännu.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((r) => {
              const isSelf = r.id === selfAdminId;
              return (
                <li key={r.id} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="break-all text-[13px] font-medium text-gray-900">{r.email}</span>
                      {isSelf && <span className="adm-badge adm-badge-info">Du</span>}
                      {r.disabled ? <span className="adm-badge">Inaktiverad</span> : <span className="adm-badge adm-badge-success">Aktiv</span>}
                    </div>
                    <div className="mt-0.5 text-xs text-gray-500">
                      Senast inloggad {formatDate(r.lastSignInAt)}
                      {r.invitedByEmail && <span className="break-all"> · Inbjuden av {r.invitedByEmail}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Roll för ${r.email}`}
                      value={r.role}
                      disabled={isSelf || isPending}
                      title={isSelf ? "Du kan inte ändra din egen roll" : undefined}
                      onChange={(e) => handleRoleChange(r.id, e.target.value as AdminRole)}
                      className="adm-select adm-input-sm min-w-0 flex-1 md:w-48 md:flex-none"
                    >
                      <option value="staff">{ROLE_LABEL.staff}</option>
                      <option value="admin">{ROLE_LABEL.admin}</option>
                      <option value="fulfillment_staff">{ROLE_LABEL.fulfillment_staff}</option>
                    </select>
                    <select
                      aria-label={`Språk för ${r.email}`}
                      value={r.locale}
                      disabled={isPending}
                      onChange={(e) => handleLocaleChange(r.id, e.target.value as AdminLocale)}
                      className="adm-select adm-input-sm w-28"
                    >
                      <option value="sv">{LOCALE_LABEL.sv}</option>
                      <option value="zh">{LOCALE_LABEL.zh}</option>
                    </select>
                    {!isSelf && (
                      <Popover label={<IconDots className="h-4 w-4" />} title="Åtgärder" buttonClassName="adm-btn adm-btn-icon adm-btn-sm" panelClassName="sm:w-48" closeOnClick>
                        <button type="button" onClick={() => handleToggleDisabled(r.id, !r.disabled)} disabled={isPending} className="adm-menu-item">
                          {r.disabled ? "Aktivera konto" : "Inaktivera konto"}
                        </button>
                        <button type="button" onClick={() => handleRemove(r.id)} disabled={isPending} className="adm-menu-item text-[#8e0b21]">
                          Ta bort åtkomst
                        </button>
                      </Popover>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
