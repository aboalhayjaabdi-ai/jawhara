import { NextRequest, NextResponse } from "next/server";
import { syncShopifyCart, type ShopifyCartSyncLine } from "@/lib/shopify/cart-sync";
import { withBuyerIp } from "@/lib/shopify/storefront";
import { parseCartLines } from "@/lib/discounts";
import { buildTrackingAttributes, parseClientTracking } from "@/lib/marketing/cart-tracking-attributes";

// Keeps the real Shopify Storefront API cart (Phase 2) in step with the Jawhara cart stored in
// the browser, including (Phase 4) its entered discount code, and hands back its checkoutUrl
// (Phase 3) for the "Till kassan" redirect plus Shopify's own computed total -- the price-parity
// guard in components/cart/cart-provider.tsx's goToCheckout compares that against Jawhara's own
// /api/cart/totals before ever navigating anywhere. Always receives the FULL current cart, never
// a single add/remove delta -- see syncShopifyCart's own comment for why.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  // Whole quantities 1-99, at most 50 lines (lib/discounts.ts parseCartLines).
  const lines: ShopifyCartSyncLine[] | null = parseCartLines(body?.lines);
  if (!lines) {
    return NextResponse.json({ error: "Ogiltig varukorg." }, { status: 400 });
  }

  const shopifyCartId = typeof body?.shopifyCartId === "string" ? body.shopifyCartId : null;
  const discountCode = typeof body?.discountCode === "string" && body.discountCode.trim() ? body.discountCode.trim().slice(0, 64) : null;

  // Meta click/browser ids + this browser's user agent, carried onto the Shopify order so the
  // server-side Conversions API Purchase can match the buyer -- only with marketing consent.
  const tracking = parseClientTracking(body?.tracking);
  const trackingAttributes = buildTrackingAttributes(tracking, req.headers.get("user-agent"));

  // The buyer's own IP (Vercel sets x-real-ip), forwarded to Shopify only with a Headless private
  // token, for per-buyer bot protection and throttling. Shopify sees this IP in its checkout anyway.
  const buyerIp = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const result = await withBuyerIp(buyerIp, () => syncShopifyCart({ shopifyCartId, lines, discountCode, trackingAttributes }));

  // Server-side gate, independent of the UI hiding the "Till kassan" button (same philosophy as
  // the old Stripe-era app/api/checkout/route.ts) -- a checkoutUrl is never handed to the browser
  // until checkout is explicitly turned on, however this endpoint is called.
  if (process.env.NEXT_PUBLIC_CHECKOUT_ENABLED !== "true") {
    return NextResponse.json({ ...result, checkoutUrl: null });
  }
  return NextResponse.json(result);
}
