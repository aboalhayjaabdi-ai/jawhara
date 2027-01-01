import { supabaseService } from "@/lib/supabase/service-client";
import { cartRecoveryUrl, unsubscribeUrl } from "@/lib/email/system/links";
import { enqueueEmail } from "@/lib/email/system/outbox";
import { getAutomationState } from "@/lib/email/system/automation-state";
import { firstNameOf, normalizeEmail } from "@/lib/email/system/format";
import { escapeHtml } from "@/lib/email/system/format";
import type { EmailItem } from "@/lib/email/system/design";
import { getOrderItemImages } from "@/lib/order-images";
import type { AutomationHandler, HandlerContext, JobRow, PrepareResult } from "@/lib/email/system/types";

if (typeof window !== "undefined") {
  throw new Error("lib/email/automations/cart.ts must never be imported into client code");
}

export type CartLine = {
  title: string;
  variantTitle: string | null;
  quantity: number;
  price: number;
  imageUrl: string | null;
  shopifyVariantId: string | null;
};

export const CART_KEYS = ["abandoned_cart_1", "abandoned_cart_2"];

/** Current stock and price for checkout lines, matched on the Shopify variant id of any store. */
async function verifyLines(lines: CartLine[]): Promise<{ available: EmailItem[]; unavailable: number; total: number }> {
  const ids = lines.map((l) => l.shopifyVariantId).filter(Boolean) as string[];
  const found = new Map<string, any>();
  if (ids.length) {
    const cols = ["shopify_variant_id", "new_shopify_variant_id", "store3_shopify_variant_id"];
    for (const col of cols) {
      const { data } = await supabaseService
        .from("product_variants")
        .select(`id, product_id, price, inventory_quantity, inventory_tracked, inventory_policy, ${col}, products!inner(status, handle)`)
        .in(col, ids);
      for (const v of (data ?? []) as any[]) found.set(String(v[col]), v);
    }
  }
  // Shopify checkouts carry no image, so the shop's own product photos are used (as in order e-mails).
  const images = await getOrderItemImages(
    [...found.values()].map((v) => ({ id: String(v.id), variantId: String(v.id), productId: v.product_id ?? null }))
  ).catch(() => ({} as Record<string, { imageUrl: string | null }>));
  const available: EmailItem[] = [];
  let unavailable = 0;
  let total = 0;
  for (const l of lines) {
    const v = l.shopifyVariantId ? found.get(l.shopifyVariantId) : null;
    if (!v) {
      unavailable += 1;
      continue;
    }
    const active = (v.products?.status ?? "").toLowerCase() === "active";
    const inStock = !v.inventory_tracked || (v.inventory_policy ?? "").toLowerCase() === "continue" || Number(v.inventory_quantity ?? 0) >= l.quantity;
    if (!active || !inStock) {
      unavailable += 1;
      continue;
    }
    const price = Number(v.price ?? l.price);
    total += price * l.quantity;
    available.push({ title: l.title, variantTitle: l.variantTitle, qty: l.quantity, unitPrice: price, imageUrl: l.imageUrl ?? images[String(v.id)]?.imageUrl ?? null, url: v.products?.handle ? `${process.env.NEXT_PUBLIC_SITE_URL ?? "https://jawhara.se"}/products/${v.products.handle}` : null });
  }
  return { available, unavailable, total };
}

async function hasConsent(row: any): Promise<boolean> {
  if ((row.marketing_state ?? "").toUpperCase() === "SUBSCRIBED") return true;
  const { data } = await supabaseService.from("customers").select("id").ilike("email", normalizeEmail(row.email)).eq("accepts_marketing", true).limit(1);
  return (data ?? []).length > 0;
}

async function purchasedSince(email: string, since: string): Promise<{ id: string; total: number } | null> {
  const { data } = await supabaseService
    .from("orders")
    .select("id, total_price")
    .ilike("email", normalizeEmail(email))
    .gte("created_at", since)
    .is("cancelled_at", null)
    .order("created_at")
    .limit(1);
  const o = (data ?? [])[0] as any;
  return o ? { id: o.id, total: Number(o.total_price ?? 0) } : null;
}

function cartHandler(reminder: 1 | 2): AutomationHandler {
  return {
    async prepare(job: JobRow, ctx: HandlerContext): Promise<PrepareResult> {
      const s = ctx.settings.abandonedCart;
      const { data: row } = await supabaseService.from("abandoned_checkouts").select("*").eq("id", job.payload?.checkoutId).maybeSingle();
      if (!row) return { skip: "Varukorgen finns inte längre" };
      const expected = reminder === 1 ? ["scheduled", "tracking"] : ["reminded_1"];
      if (!expected.includes(row.status)) return { skip: `Varukorgens status är "${row.status}"` };
      if (!row.email) return { skip: "Ingen e-postadress" };
      if (row.shopify_completed_at) return { skip: "Köpet slutfördes" };
      const bought = await purchasedSince(row.email, row.abandoned_at);
      if (bought) {
        await supabaseService.from("abandoned_checkouts").update({ status: "stopped", stop_reason: "Kunden har handlat", updated_at: new Date().toISOString() }).eq("id", row.id);
        return { skip: "Kunden har handlat efter att varukorgen övergavs" };
      }
      if (!ctx.settings.testMode && !s.shopifyEmailsDisabled) return { skip: "Bekräfta först att Shopifys egna påminnelser är avstängda (Inställningar → Övergivna varukorgar)" };
      if (s.requireConsent && !(await hasConsent(row))) {
        await supabaseService.from("abandoned_checkouts").update({ status: "ineligible", stop_reason: "Saknar marknadsföringssamtycke", updated_at: new Date().toISOString() }).eq("id", row.id);
        return { skip: "Saknar marknadsföringssamtycke" };
      }
      if (s.crossFlowCooldownHours > 0) {
        const since = new Date(Date.now() - s.crossFlowCooldownHours * 3_600_000).toISOString();
        const { data: recent } = await supabaseService
          .from("email_messages")
          .select("id")
          .ilike("to_email", normalizeEmail(row.email))
          .eq("is_marketing", true)
          .eq("status", "sent")
          .gte("created_at", since)
          .not("automation_key", "in", `(${CART_KEYS.join(",")})`)
          .limit(1);
        if ((recent ?? []).length) return { skip: `Kunden fick annan marknadsföring inom ${s.crossFlowCooldownHours} timmar` };
      }
      const { available, unavailable, total } = await verifyLines((row.line_items ?? []) as CartLine[]);
      if (!available.length) {
        await supabaseService.from("abandoned_checkouts").update({ status: "stopped", stop_reason: "Produkterna finns inte längre i lager", updated_at: new Date().toISOString() }).eq("id", row.id);
        return { skip: "Inga av produkterna finns i lager" };
      }
      if (s.minValue > 0 && total < s.minValue) return { skip: `Varukorgens värde under ${s.minValue} kr` };

      const discount = s.discountEnabled && s.discountCode.trim() ? s.discountCode.trim() : null;
      const noticeParts = [
        unavailable ? "Några av produkterna i din varukorg finns inte längre i lager och visas därför inte här." : null,
        discount ? `${escapeHtml(s.discountText || "Använd rabattkoden")} <strong>${escapeHtml(discount)}</strong> i kassan.` : null,
      ].filter(Boolean);

      return {
        to: row.email,
        templateKey: `abandoned_cart_${reminder}`,
        kind: "marketing",
        customerId: row.customer_id,
        unsubscribeUrl: unsubscribeUrl(row.email),
        marketingReason: "Du får det här mejlet eftersom du har godkänt e-post från Jawhara och lämnade produkter i varukorgen.",
        data: {
          vars: { firstName: firstNameOf(row.customer_name), discountCode: discount, discountText: discount ? s.discountText : null },
          items: available,
          buttonUrl: cartRecoveryUrl(row.id, reminder),
          noticeHtml: noticeParts.length ? noticeParts.join(" ") : null,
        },
        after: async () => {
          const now = new Date().toISOString();
          await supabaseService
            .from("abandoned_checkouts")
            .update(reminder === 1 ? { status: "reminded_1", reminder1_sent_at: now, updated_at: now } : { status: "reminded_2", reminder2_sent_at: now, updated_at: now })
            .eq("id", row.id);
          if (reminder === 1) {
            const state = await getAutomationState("abandoned_cart_2");
            if (state?.enabled) {
              const due = Math.max(new Date(row.abandoned_at).getTime() + (state.delayMinutes ?? s.secondDelayMinutes) * 60_000, Date.now() + 60 * 60_000);
              await enqueueEmail({ automationKey: "abandoned_cart_2", idempotencyKey: `abandoned_cart_2:${row.id}`, to: row.email, payload: { checkoutId: row.id }, sendAfter: new Date(due) });
            }
          }
        },
      };
    },
  };
}

export const CART_HANDLERS: Record<string, AutomationHandler> = {
  abandoned_cart_1: cartHandler(1),
  abandoned_cart_2: cartHandler(2),
};
