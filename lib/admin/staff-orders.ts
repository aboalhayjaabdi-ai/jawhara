import { isRestrictedRole } from "@/lib/admin/permissions";
import { PAID_STATUSES } from "@/lib/admin/orders-filters";
import { supabaseService } from "@/lib/supabase/service-client";

type OrderState = { financial_status: string | null; cancelled_at: string | null; hidden_at: string | null };

/**
 * The owner's rule: freight staff only see paid orders. The same set their order list shows
 * (paidOnly + view "active" in lib/admin/orders-filters.ts), for the places that open one order by
 * id: the order page, the packing slip and the fulfillment actions. The owner sees every order.
 */
export function canRoleSeeOrder(role: string | null | undefined, order: OrderState): boolean {
  if (!isRestrictedRole(role)) return true;
  return !order.cancelled_at && !order.hidden_at && PAID_STATUSES.includes(order.financial_status ?? "");
}

/** canRoleSeeOrder() by order id, for Server Actions. */
export async function canRoleSeeOrderId(role: string | null | undefined, orderId: string): Promise<boolean> {
  if (!isRestrictedRole(role)) return true;
  const { data } = await supabaseService.from("orders").select("financial_status, cancelled_at, hidden_at").eq("id", orderId).maybeSingle();
  return !!data && canRoleSeeOrder(role, data);
}
