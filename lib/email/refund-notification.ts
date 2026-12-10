import { sendEmail, type SendEmailResult } from "./send";
import { refundNotificationTemplate, type OrderLineItem } from "./templates";
import { getLiveEmailTemplate } from "@/lib/admin/email-templates";

if (typeof window !== "undefined") {
  throw new Error("lib/email/refund-notification.ts must never be imported into client code");
}

export async function sendRefundNotificationEmail(params: {
  to: string;
  orderNumber: string;
  refundAmount: number;
  reason?: string | null;
  items?: OrderLineItem[];
  orderId?: string | null;
  refundId?: string | null;
  partial?: boolean;
}): Promise<SendEmailResult> {
  const { to, orderId, refundId, ...templateParams } = params;
  const content = await getLiveEmailTemplate("refund_notification");
  const { subject, html } = refundNotificationTemplate(content, templateParams);
  return sendEmail(
    { to, subject, html },
    { idempotencyKey: refundId ? `refund-notification/${refundId}` : undefined, meta: { automationKey: "refund_completed", templateKey: "refund_notification", orderId: orderId ?? null } }
  );
}
