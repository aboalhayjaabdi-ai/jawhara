"use client";

import { useState, useTransition } from "react";
import { inviteStaff, updateStaffRole, updateStaffLocale, setStaffDisabled, removeStaff } from "@/app/admin/(authenticated)/staff/actions";
import type { StaffRow } from "@/lib/admin/staff";
import type { AdminLocale, AdminRole } from "@/lib/admin/auth";
import { confirmAction } from "@/components/admin/confirm-dialog";

const ROLE_LABEL: Record<AdminRole, string> = { staff: "Personal", admin: "Administratör", fulfillment_staff: "Fraktpersonal (begränsad)" };
const LOCALE_LABEL: Record<AdminLocale, string> = { sv: "Svenska", zh: "简体中文" };

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric" });
}

export function StaffList({ initial, selfAdminId }: { initial: StaffRow[]; selfAdminId: string }) {
  const [rows, setRows] = useState(initial);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AdminRole>("staff");
  const [locale, setLocale] = useState<AdminLocale>("sv");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleInvite() {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError("Ange en e-postadress.");
      return;
    }
    startTransition(async () => {
      const result = await inviteStaff(email, role, locale);
      if (result.ok) {
        setEmail("");
        setNotice(`Inbjudan skickad till ${email.trim()}.`);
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
      } else {
        setError(result.error);
      }
    });
  }

  function handleToggleDisabled(id: string, disabled: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await setStaffDisabled(id, disabled);
      if (result.ok) {
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, disabled } : r)));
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
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="adm-card adm-card-pad">
        <div className="mb-3 adm-card-title">Bjud in medarbetare</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
          <div>
            <label className="adm-label">E-post</label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="namn@exempel.se"
              type="email"
              className="adm-input w-full"
            />
          </div>
          <div>
            <label className="adm-label">Roll</label>
            <select
              value={role}
              onChange={(e) => {
                const newRole = e.target.value as AdminRole;
                setRole(newRole);
                // Just a convenience default -- freight-forwarder staff are the one role this
                // project expects to actually need the Chinese interface; still fully editable.
                if (newRole === "fulfillment_staff") setLocale("zh");
              }}
              className="adm-input w-full sm:w-auto"
            >
              <option value="staff">{ROLE_LABEL.staff}</option>
              <option value="admin">{ROLE_LABEL.admin}</option>
              <option value="fulfillment_staff">{ROLE_LABEL.fulfillment_staff}</option>
            </select>
          </div>
          <div>
            <label className="adm-label">Språk</label>
            <select value={locale} onChange={(e) => setLocale(e.target.value as AdminLocale)} className="adm-input w-full sm:w-auto">
              <option value="sv">{LOCALE_LABEL.sv}</option>
              <option value="zh">{LOCALE_LABEL.zh}</option>
            </select>
          </div>
          <div className="flex items-end">
            <button type="button" onClick={handleInvite} disabled={isPending} className="adm-btn-primary w-full sm:w-auto">
              {isPending ? "Skickar…" : "Skicka inbjudan"}
            </button>
          </div>
        </div>
        <p className="mt-2 text-xs text-gray-400">
          Personalen får ett e-postmeddelande med en länk för att sätta sitt eget lösenord. Rollen "Administratör" kan hantera
          andra administratörskonton, kundens GDPR-export/radering och full åtkomst; "Personal" har samma åtkomst till det
          löpande arbetet men inte dessa känsliga åtgärder. "Fraktpersonal (begränsad)" kan endast se och behandla ordrar
          samt visa produkter – inga kunder, rabatter, inställningar eller andra administratörsdelar – och får admin-
          gränssnittet på det valda språket.
        </p>
        {error && <div className="mt-2 text-sm text-[#c70a24]">{error}</div>}
        {notice && <div className="mt-2 text-sm text-[#0c5132]">{notice}</div>}
      </div>

      <div className="overflow-hidden adm-card">
        <table className="adm-table">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left adm-card-title">
              <th className="px-4 py-3">E-post</th>
              <th className="px-4 py-3">Roll</th>
              <th className="px-4 py-3">Språk</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Senast inloggad</th>
              <th className="px-4 py-3">Inbjuden av</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isSelf = r.id === selfAdminId;
              return (
                <tr key={r.id} className="">
                  <td className="px-4 py-3 text-gray-900">
                    {r.email} {isSelf && <span className="text-xs text-gray-400">(du)</span>}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={r.role}
                      disabled={isSelf || isPending}
                      onChange={(e) => handleRoleChange(r.id, e.target.value as AdminRole)}
                      className="adm-input adm-input-sm px-2 text-xs disabled:opacity-50"
                    >
                      <option value="staff">{ROLE_LABEL.staff}</option>
                      <option value="admin">{ROLE_LABEL.admin}</option>
                      <option value="fulfillment_staff">{ROLE_LABEL.fulfillment_staff}</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={r.locale}
                      disabled={isPending}
                      onChange={(e) => handleLocaleChange(r.id, e.target.value as AdminLocale)}
                      className="adm-input adm-input-sm px-2 text-xs disabled:opacity-50"
                    >
                      <option value="sv">{LOCALE_LABEL.sv}</option>
                      <option value="zh">{LOCALE_LABEL.zh}</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    {r.disabled ? (
                      <span className="adm-badge">Inaktiverad</span>
                    ) : (
                      <span className="adm-badge adm-badge-success">Aktiv</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-400">{formatDate(r.lastSignInAt)}</td>
                  <td className="px-4 py-3 text-gray-400">{r.invitedByEmail ?? "—"}</td>
                  <td className="px-4 py-3">
                    {!isSelf && (
                      <div className="flex justify-end gap-3">
                        <button type="button" onClick={() => handleToggleDisabled(r.id, !r.disabled)} disabled={isPending} className="text-xs text-gray-500 hover:text-gray-900 disabled:opacity-50">
                          {r.disabled ? "Aktivera" : "Inaktivera"}
                        </button>
                        <button type="button" onClick={() => handleRemove(r.id)} disabled={isPending} className="text-xs text-[#c70a24] hover:text-[#8e0b21] disabled:opacity-50">
                          Ta bort
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="py-12 text-center text-[13px] text-gray-500">Ingen personal ännu.</p>}
      </div>
    </div>
  );
}
