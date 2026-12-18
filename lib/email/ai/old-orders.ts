/**
 * Orders from before the current Shopify store (every number that does not start with 9). Jawhara is
 * locked out of the payment systems they were paid in, so returns follow their own reply: no
 * 30/40/50 % offer and no owner notice (owner's decision 2026-12-18).
 */
export function isOldOrder(orderNumber: string | null | undefined): boolean {
  const n = String(orderNumber ?? "").replace(/[^a-z0-9]/gi, "");
  return n !== "" && !n.startsWith("9");
}

/** Marks an old order in the facts; the agent looks for it to apply the rules below. */
export const OLD_ORDER_MARK = "GAMMAL ORDER";
export const OLD_ORDER_LINE = `${OLD_ORDER_MARK}: vill kunden returnera, följ "Retur av gammal order" i butiksinformationen. Inga erbjudanden om 30, 40 eller 50 %.`;

export function isOldOrderReturn(category: string | null | undefined, factsText: string | null | undefined): boolean {
  return category === "return" && String(factsText ?? "").includes(OLD_ORDER_MARK);
}

export function offersPartialRefund(reply: string): boolean {
  return /\b(30|40|50)\s*(%|procent|percent)/i.test(reply);
}
