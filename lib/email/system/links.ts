import crypto from "crypto";
import { siteUrl } from "./design";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/links.ts must never be imported into client code");
}

// Signed, purpose-bound tokens for links in e-mails (same HMAC-with-the-service-key pattern as
// lib/tracking/token.ts). A token carries only an id/e-mail and expiry, never other personal data,
// and a token minted for one purpose never validates for another.

function secret(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing required env var SUPABASE_SERVICE_ROLE_KEY");
  return key;
}

type Purpose = "unsub" | "cart" | "click";

function sign(purpose: Purpose, payload: string): string {
  return crypto.createHmac("sha256", secret()).update(`${purpose}:${payload}`).digest("base64url").slice(0, 32);
}

export function createToken(purpose: Purpose, value: string, ttlDays: number): string {
  const exp = Math.floor(Date.now() / 1000) + Math.round(ttlDays * 86400);
  const payload = `${Buffer.from(value, "utf8").toString("base64url")}.${exp.toString(36)}`;
  return `${payload}.${sign(purpose, payload)}`;
}

export function verifyToken(purpose: Purpose, token: string | null | undefined): string | null {
  if (!token || typeof token !== "string" || token.length > 600) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = sign(purpose, payload);
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const exp = parseInt(parts[1], 36);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return null;
  try {
    return Buffer.from(parts[0], "base64url").toString("utf8");
  } catch {
    return null;
  }
}

/** Unsubscribe link: works without login for 2 years (one-click, RFC 8058 compatible endpoint). */
export function unsubscribeUrl(email: string): string {
  return `${siteUrl()}/api/email/unsubscribe?t=${encodeURIComponent(createToken("unsub", email.trim().toLowerCase(), 730))}`;
}

/** Abandoned-cart link: /r/<token> restores the customer's actual Shopify checkout. */
export function cartRecoveryUrl(abandonedCheckoutId: string, reminder: 1 | 2): string {
  return `${siteUrl()}/r/${encodeURIComponent(createToken("cart", `${abandonedCheckoutId}:${reminder}`, 30))}`;
}
