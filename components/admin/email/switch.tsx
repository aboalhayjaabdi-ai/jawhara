"use client";

import { useState, useTransition } from "react";
import { toast } from "@/components/admin/confirm-dialog";

type Result = { ok: true; message?: string } | { ok: false; error: string };

/** On/off switch that saves immediately and rolls back if the save fails. */
export function SaveSwitch({
  initial,
  label,
  description,
  onChange,
  okOn = "Aktiverad",
  okOff = "Avstängd",
  disabled,
  confirmOn,
}: {
  initial: boolean;
  label: string;
  description?: React.ReactNode;
  onChange: (next: boolean) => Promise<Result>;
  okOn?: string;
  okOff?: string;
  disabled?: boolean;
  confirmOn?: () => Promise<boolean>;
}) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  async function toggle() {
    const next = !on;
    if (next && confirmOn && !(await confirmOn())) return;
    setOn(next);
    start(async () => {
      const res = await onChange(next);
      if (!res.ok) {
        setOn(!next);
        toast(res.error, { error: true });
      } else toast(res.message ?? (next ? okOn : okOff));
    });
  }
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-gray-900">{label}</div>
        {description && <div className="mt-0.5 text-xs text-gray-600">{description}</div>}
      </div>
      <SwitchButton on={on} label={label} disabled={disabled || pending} onClick={toggle} />
    </div>
  );
}

export function SwitchButton({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-[#303030]" : "bg-gray-300"}`}
    >
      <span className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}
