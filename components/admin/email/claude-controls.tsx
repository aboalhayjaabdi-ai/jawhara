"use client";

import { useRouter } from "next/navigation";
import { confirmAction } from "@/components/admin/confirm-dialog";
import { setClaudePaused } from "@/app/admin/(authenticated)/email/actions";
import { SaveSwitch } from "./switch";

export function ClaudePauseSwitch({ paused }: { paused: boolean }) {
  const router = useRouter();
  return (
    <SaveSwitch
      initial={paused}
      label="Pausa Claude"
      description="Claude avslutar nästa körning direkt utan att läsa eller svara på mejl. Orderbekräftelser, leveransmejl och andra automatiska mejl fortsätter som vanligt."
      onChange={async (v) => {
        const r = await setClaudePaused(v);
        router.refresh();
        return r;
      }}
      okOn="Claude är pausad"
      okOff="Claude är igång igen"
      confirmOn={() => confirmAction({ title: "Pausa Claude-kundservicen?", message: "Kundmejl besvaras inte förrän du slår på den igen. Inget går förlorat.", confirmLabel: "Pausa", destructive: true })}
    />
  );
}
