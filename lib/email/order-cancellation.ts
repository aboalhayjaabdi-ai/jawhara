import { sendEmail, type SendEmailResult } from "./send";
import { orderCancellationTemplate, type OrderLineItem } from "./templates";
import { getLiveEmailTemplate } from "@/lib/admin/email-templates";

if (typeof window !== "undefined") {
  throw new Error("lib/email/order-cancellation.ts must never be imported into client code");
}

export async function sendOrderCancellationEmail(params: {
  to: string;
  orderNumber: string;
  items: OrderLineItem[];
  reason?: string | null;
  orderId?: string | null;
}): Promise<SendEmailResult> {
  const { to, orderId, ...templateParams } = params;
  const content = await getLiveEmailTemplate("order_cancellation");
  const { subject, html } = orderCancellationTemplate(content, templateParams);
  return sendEmail(
    { to, subject, html },
    { idempotencyKey: orderId ? `order-cancellation/${orderId}` : undefined, meta: { automationKey: "order_cancelled", templateKey: "order_cancellation", orderId: orderId ?? null } }
  );
}
