import { supabaseService } from "@/lib/supabase/service-client";
import { loadOrderContext, orderVars, isPaid, unshippedItems, type OrderContext } from "@/lib/email/system/order-context";
import { shipmentSteps } from "@/lib/email/system/catalog";
import { formatSek } from "@/lib/email/system/format";
import type { AutomationHandler, JobRow, PrepareResult } from "@/lib/email/system/types";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/order.ts must never be imported into client code");
}

/** Loads the job's order and applies the checks every order e-mail shares. */
export async function orderForJob(job: JobRow, opts: { allowCancelled?: boolean; allowUnpaid?: boolean } = {}): Promise<OrderContext | { skip: string }> {
  const orderId = job.order_id ?? job.payload?.orderId;
  if (!orderId) return { skip: "Ingen order kopplad" };
  const ctx = await loadOrderContext(orderId);
  if (!ctx) return { skip: "Ordern finns inte längre" };
  if (ctx.isTest && !job.payload?.manual) return { skip: "Testorder" };
  if (!ctx.email && !job.to_email) return { skip: "Ordern saknar e-postadress" };
  if (ctx.cancelledAt && !opts.allowCancelled) return { skip: "Ordern är avbruten" };
  if (!opts.allowUnpaid && !isPaid(ctx) && !job.payload?.manual) return { skip: `Ordern är inte betald (${ctx.financialStatus ?? "okänd status"})` };
  return ctx;
}

const to = (job: JobRow, ctx: OrderContext) => (job.payload?.manual && job.to_email ? job.to_email : ctx.email ?? job.to_email ?? "");

const orderConfirmation: AutomationHandler = {
  async prepare(job): Promise<PrepareResult> {
    const ctx = await orderForJob(job, { allowUnpaid: true });
    if ("skip" in ctx) return ctx;
    return {
      to: to(job, ctx),
      templateKey: "order_confirmation",
      orderId: ctx.id,
      customerId: ctx.customerId,
      data: {
        vars: orderVars(ctx),
        facts: [
          ["Ordernummer", ctx.orderNumber],
          ["Orderdatum", orderVars(ctx).orderDate as string],
        ],
        items: ctx.items,
        totals: [
          { label: "Delsumma", value: formatSek(ctx.subtotal) },
          ...(ctx.discounts > 0 ? [{ label: "Rabatt", value: `−${formatSek(ctx.discounts)}` }] : []),
          { label: "Frakt", value: ctx.shipping > 0 ? formatSek(ctx.shipping) : "Gratis" },
          ...(ctx.tax > 0 ? [{ label: "Varav moms", value: formatSek(ctx.tax) }] : []),
          { label: "Totalt", value: formatSek(ctx.total), strong: true },
        ],
        shippingAddress: ctx.shippingAddress,
        buttonUrl: ctx.trackingPageUrl,
      },
    };
  },
};

const orderProcessing: AutomationHandler = {
  async prepare(job): Promise<PrepareResult> {
    const ctx = await orderForJob(job);
    if ("skip" in ctx) return ctx;
    if (ctx.shipments.length) return { skip: "Ordern har redan skickats" };
    return { to: to(job, ctx), templateKey: "order_processing", orderId: ctx.id, customerId: ctx.customerId, data: { vars: orderVars(ctx), steps: shipmentSteps("ordered"), items: ctx.items, buttonUrl: ctx.trackingPageUrl } };
  },
};

const orderPacked: AutomationHandler = {
  async prepare(job): Promise<PrepareResult> {
    const ctx = await orderForJob(job);
    if ("skip" in ctx) return ctx;
    if (ctx.shipments.some((s) => s.trackingNumber)) return { skip: "Ordern har redan skickats" };
    return { to: to(job, ctx), templateKey: "order_packed", orderId: ctx.id, customerId: ctx.customerId, data: { vars: orderVars(ctx), steps: shipmentSteps("ordered"), items: ctx.items } };
  },
};

const orderDelayed: AutomationHandler = {
  async prepare(job): Promise<PrepareResult> {
    const ctx = await orderForJob(job);
    if ("skip" in ctx) return ctx;
    if (ctx.shipments.length) return { skip: "Ordern har skickats" };
    const { data: notice } = await supabaseService.from("audit_log").select("id").eq("action", "email.delay_notice_sent").eq("entity_id", ctx.id).limit(1);
    if ((notice ?? []).length) return { skip: "Förseningsmejl redan skickat manuellt" };
    return { to: to(job, ctx), templateKey: "order_delayed", orderId: ctx.id, customerId: ctx.customerId, data: { vars: orderVars(ctx), steps: shipmentSteps("ordered"), items: unshippedItems(ctx) } };
  },
};

/** Manual: "Problem med beställningen" with a message written in admin. */
const orderProblem: AutomationHandler = {
  async prepare(job): Promise<PrepareResult> {
    const ctx = await orderForJob(job, { allowCancelled: true, allowUnpaid: true });
    if ("skip" in ctx) return ctx;
    const message = String(job.payload?.message ?? "").trim();
    if (!message) return { skip: "Meddelande saknas" };
    return { to: to(job, ctx), templateKey: "order_problem", orderId: ctx.id, customerId: ctx.customerId, data: { vars: orderVars(ctx), messageText: message, items: job.payload?.includeItems ? ctx.items : [] } };
  },
};

const orderCancellationResend: AutomationHandler = {
  async prepare(job): Promise<PrepareResult> {
    const ctx = await orderForJob(job, { allowCancelled: true, allowUnpaid: true });
    if ("skip" in ctx) return ctx;
    if (!ctx.cancelledAt) return { skip: "Ordern är inte avbruten" };
    return {
      to: to(job, ctx),
      templateKey: "order_cancellation",
      orderId: ctx.id,
      customerId: ctx.customerId,
      data: { vars: orderVars(ctx), facts: [["Ordernummer", ctx.orderNumber], ["Anledning", ctx.cancelReason]], items: ctx.items },
    };
  },
};

export const ORDER_HANDLERS: Record<string, AutomationHandler> = {
  order_confirmation: orderConfirmation,
  order_processing: orderProcessing,
  order_packed: orderPacked,
  order_delayed: orderDelayed,
  order_problem: orderProblem,
  order_cancelled: orderCancellationResend,
};
