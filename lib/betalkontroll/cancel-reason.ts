/**
 * Betalsystemet avbryter nekade Klarna-ordrar med Shopifys orsak DECLINED ("betalning nekad") och
 * skickar ett eget mejl. Hemsidans vanliga avbokningsmejl ska då inte också gå ut.
 */
export function isCancelledByPaymentControl(cancelReason: string | null | undefined): boolean {
  return cancelReason === "DECLINED";
}
