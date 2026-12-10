import { supabaseService } from "@/lib/supabase/service-client";
import { orderVars } from "@/lib/email/system/order-context";
import { unsubscribeUrl } from "@/lib/email/system/links";
import { hasMarketingConsent } from "@/lib/email/system/suppressions";
import { mediaUrl } from "@/lib/supabase/media";
import { siteUrl, type GridProduct } from "@/lib/email/system/design";
import { escapeHtml, firstNameOf, normalizeEmail } from "@/lib/email/system/format";
import type { AutomationHandler, PrepareResult } from "@/lib/email/system/types";
import { orderForJob } from "./order";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/marketing.ts must never be imported into client code");
}

/** Active, in-stock products with an image, newest first -- never anything the customer just bought. */
export async function pickProducts(excludeProductIds: string[], limit = 4, onlyIds?: string[]): Promise<GridProduct[]> {
  let q = supabaseService
    .from("products")
    .select("id, title, handle, status, product_variants(price, inventory_quantity, inventory_tracked, inventory_policy), media(storage_path, position)")
    .eq("status", "active")
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(30);
  if (onlyIds?.length) q = q.in("id", onlyIds);
  const { data } = await q;
  const out: GridProduct[] = [];
  for (const p of (data ?? []) as any[]) {
    if (excludeProductIds.includes(p.id)) continue;
    const variants = (p.product_variants ?? []) as any[];
    const sellable = variants.filter((v) => !v.inventory_tracked || (v.inventory_policy ?? "").toLowerCase() === "continue" || Number(v.inventory_quantity ?? 0) > 0);
    if (!sellable.length) continue;
    const img = ((p.media ?? []) as any[]).sort((a, b) => (a.position ?? 0) - (b.position ?? 0))[0];
    if (!img?.storage_path) continue;
    out.push({ title: p.title, price: Math.min(...sellable.map((v) => Number(v.price ?? 0))), imageUrl: mediaUrl(img.storage_path), url: `${siteUrl()}/products/${p.handle}` });
    if (out.length >= limit) break;
  }
  return out;
}

async function newerOrderExists(email: string, since: string): Promise<boolean> {
  const { data } = await supabaseService.from("orders").select("id").ilike("email", normalizeEmail(email)).gt("created_at", since).is("cancelled_at", null).limit(1);
  return (data ?? []).length > 0;
}

const MARKETING_REASON = "Du får det här mejlet eftersom du har godkänt nyhetsbrev och erbjudanden från Jawhara.";

function discountNotice(config: Record<string, unknown>): { html: string | null; code: string | null; text: string | null } {
  const code = String(config.discountCode ?? "").trim();
  const text = String(config.discountText ?? "").trim();
  if (!code) return { html: null, code: null, text: null };
  return { html: `${escapeHtml(text || "Använd rabattkoden")} <strong>${escapeHtml(code)}</strong> i kassan.`, code, text: text || null };
}

const firstPurchase: AutomationHandler = {
  async prepare(job) {
    const ctx = await orderForJob(job);
    if ("skip" in ctx) return ctx;
    const { data } = await supabaseService.from("orders").select("id").ilike("email", normalizeEmail(ctx.email!)).lt("created_at", ctx.createdAt).limit(1);
    if ((data ?? []).length) return { skip: "Inte kundens första köp" };
    return { to: ctx.email!, templateKey: "first_purchase", orderId: ctx.id, customerId: ctx.customerId, data: { vars: orderVars(ctx) } };
  },
};

const postDeliveryFollowup: AutomationHandler = {
  async prepare(job) {
    const ctx = await orderForJob(job);
    if ("skip" in ctx) return ctx;
    const { data: open } = await supabaseService.from("email_conversations").select("id").eq("order_id", ctx.id).neq("status", "closed").limit(1);
    if ((open ?? []).length) return { skip: "Kunden har ett öppet ärende" };
    return { to: ctx.email!, templateKey: "post_delivery_followup", orderId: ctx.id, customerId: ctx.customerId, data: { vars: orderVars(ctx) } };
  },
};

function consentHandler(templateKey: string, build: (job: any, ctx: any) => Promise<PrepareResult>): AutomationHandler {
  return {
    async prepare(job, hctx) {
      const email = job.to_email ?? job.payload?.email;
      if (!email) return { skip: "Ingen e-postadress" };
      if (!(await hasMarketingConsent(email))) return { skip: "Saknar marknadsföringssamtycke" };
      const r = await build(job, hctx);
      if ("skip" in r) return r;
      return { ...r, kind: "marketing", unsubscribeUrl: unsubscribeUrl(email), marketingReason: MARKETING_REASON, templateKey };
    },
  };
}

const recommendations = consentHandler("recommendations", async (job) => {
  const ctx = await orderForJob(job);
  if ("skip" in ctx) return ctx;
  const products = await pickProducts(ctx.itemRows.map((r) => r.productId).filter(Boolean) as string[]);
  if (products.length < 2) return { skip: "För få produkter att rekommendera" };
  return { to: ctx.email!, templateKey: "recommendations", orderId: ctx.id, customerId: ctx.customerId, data: { vars: orderVars(ctx), products, buttonUrl: siteUrl() } };
});

const nextPurchaseDiscount = consentHandler("next_purchase_discount", async (job, hctx) => {
  const ctx = await orderForJob(job);
  if ("skip" in ctx) return ctx;
  if (await newerOrderExists(ctx.email!, ctx.createdAt)) return { skip: "Kunden har handlat igen" };
  const d = discountNotice(hctx.state.config);
  if (!d.code) return { skip: "Ingen rabattkod angiven i automationens inställningar" };
  return { to: ctx.email!, templateKey: "next_purchase_discount", orderId: ctx.id, customerId: ctx.customerId, data: { vars: { ...orderVars(ctx), discountCode: d.code, discountText: d.text }, noticeHtml: d.html, buttonUrl: siteUrl() } };
});

const winback = consentHandler("winback", async (job, hctx) => {
  const ctx = await orderForJob(job);
  if ("skip" in ctx) return ctx;
  if (await newerOrderExists(ctx.email!, ctx.createdAt)) return { skip: "Kunden har handlat igen" };
  const d = discountNotice(hctx.state.config);
  const products = await pickProducts(ctx.itemRows.map((r) => r.productId).filter(Boolean) as string[]);
  return { to: ctx.email!, templateKey: "winback", orderId: ctx.id, customerId: ctx.customerId, data: { vars: { ...orderVars(ctx), discountCode: d.code, discountText: d.text }, products, noticeHtml: d.html, buttonUrl: siteUrl() } };
});

const welcome = consentHandler("welcome", async (job) => {
  const email = job.to_email ?? job.payload?.email;
  return { to: email, templateKey: "welcome", data: { vars: { firstName: firstNameOf(job.payload?.name) }, buttonUrl: siteUrl() } };
});

const backInStock: AutomationHandler = {
  async prepare(job) {
    const { data: req } = await supabaseService.from("back_in_stock_requests").select("id, email, notified_at, variant_id, product_variants(id, product_id, inventory_quantity, inventory_tracked, inventory_policy, products(title))").eq("id", job.payload?.requestId).maybeSingle();
    if (!req) return { skip: "Bevakningen finns inte längre" };
    if (req.notified_at) return { skip: "Redan meddelad" };
    const v = (req as any).product_variants;
    const inStock = v && (!v.inventory_tracked || (v.inventory_policy ?? "").toLowerCase() === "continue" || Number(v.inventory_quantity ?? 0) > 0);
    if (!inStock) return { skip: "Inte i lager" };
    const products = await pickProducts([], 1, [v.product_id]);
    if (!products.length) return { skip: "Produkten är inte tillgänglig" };
    return {
      to: req.email,
      templateKey: "back_in_stock",
      data: { vars: { productTitle: v.products?.title ?? products[0].title }, products, buttonUrl: products[0].url },
      after: async () => {
        await supabaseService.from("back_in_stock_requests").update({ notified_at: new Date().toISOString() }).eq("id", req.id);
      },
    };
  },
};

const campaign: AutomationHandler = {
  async prepare(job) {
    const email = job.to_email;
    if (!email) return { skip: "Ingen e-postadress" };
    if (!(await hasMarketingConsent(email))) return { skip: "Saknar marknadsföringssamtycke" };
    const { data: c } = await supabaseService.from("email_campaigns").select("*").eq("id", job.payload?.campaignId).maybeSingle();
    if (!c) return { skip: "Kampanjen finns inte" };
    if (c.status === "cancelled") return { skip: "Kampanjen är avbruten" };
    const products = c.product_ids?.length ? await pickProducts([], 4, c.product_ids) : [];
    return {
      to: email,
      templateKey: "campaign",
      kind: "marketing",
      unsubscribeUrl: unsubscribeUrl(email),
      marketingReason: MARKETING_REASON,
      contentOverride: { subject: c.subject, preheader: c.preheader ?? "", heading: c.heading, introHtml: c.body_html, outroHtml: "", buttonLabel: c.button_label ?? "" },
      data: { vars: { firstName: firstNameOf(job.payload?.name) }, products, buttonUrl: c.button_url || siteUrl(), noticeHtml: c.discount_code ? `Rabattkod: <strong>${escapeHtml(c.discount_code)}</strong>` : null },
    };
  },
};

export const MARKETING_HANDLERS: Record<string, AutomationHandler> = {
  first_purchase: firstPurchase,
  post_delivery_followup: postDeliveryFollowup,
  recommendations,
  next_purchase_discount: nextPurchaseDiscount,
  winback,
  welcome,
  back_in_stock: backInStock,
  campaign,
};
