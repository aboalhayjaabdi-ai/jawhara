import type { ConfigField } from "@/components/admin/email/automation-client";

/** Per-automation settings shown on its page (stored in email_automation_settings.config). */
export const AUTOMATION_CONFIG_FIELDS: Record<string, ConfigField[]> = {
  order_confirmation: [{ key: "shopifyDisabledConfirmed", label: "Jag har stängt av Shopifys orderbekräftelse", type: "checkbox", help: "Krävs innan Jawharas version kan aktiveras, annars får kunden två bekräftelser." }],
  payment_confirmation: [{ key: "shopifyDisabledConfirmed", label: "Jag har stängt av Shopifys betalningsmejl", type: "checkbox", help: "Krävs innan Jawharas version kan aktiveras." }],
  return_approved: [
    { key: "returnAddress", label: "Returadress", type: "textarea", help: "Visas i mejlet när en retur godkänns. Utan adress skickas inget godkännandemejl." },
    { key: "returnInstructions", label: "Returinstruktioner", type: "textarea", help: "T.ex. hur paketet ska packas och om kunden betalar returfrakten." },
  ],
  next_purchase_discount: [
    { key: "discountCode", label: "Rabattkod", type: "text", help: "Måste finnas under Rabatter. Utan kod skickas inget mejl." },
    { key: "discountText", label: "Beskrivning av rabatten", type: "text", help: "T.ex. ”10 % på nästa köp”." },
  ],
  winback: [
    { key: "discountCode", label: "Rabattkod (valfri)", type: "text" },
    { key: "discountText", label: "Beskrivning av rabatten", type: "text" },
  ],
};
