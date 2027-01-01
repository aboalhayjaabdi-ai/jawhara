import type { AutomationHandler } from "@/lib/email/system/types";
import { ORDER_HANDLERS } from "./order";
import { DELIVERY_HANDLERS } from "./delivery";
import { RETURN_HANDLERS } from "./returns";
import { CART_HANDLERS } from "./cart";
import { MARKETING_HANDLERS } from "./marketing";

/** Send-time logic per automation key (see lib/email/system/registry.ts for the definitions). */
export const HANDLERS: Record<string, AutomationHandler> = {
  ...ORDER_HANDLERS,
  ...DELIVERY_HANDLERS,
  ...RETURN_HANDLERS,
  ...CART_HANDLERS,
  ...MARKETING_HANDLERS,
};
