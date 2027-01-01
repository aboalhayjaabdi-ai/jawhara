// Plain data shared by server code and admin client components. Keep this file free of imports.

export const AI_CATEGORIES = [
  ["delivery", "Leverans och spårning"],
  ["order", "Order och orderstatus"],
  ["return", "Returer och byten"],
  ["complaint", "Reklamationer"],
  ["payment", "Betalning och faktura"],
  ["product", "Produktfrågor"],
  ["other", "Övrigt"],
] as const;
export type AiCategory = (typeof AI_CATEGORIES)[number][0];
