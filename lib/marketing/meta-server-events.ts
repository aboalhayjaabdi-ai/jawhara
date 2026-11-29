// Client-only: mirrors a browser pixel event to the server-side Conversions API route
// (app/api/meta/event) with the same event_id, plus the identifiers Meta uses for matching.
// Every function here is a no-op without cookie consent.
import { getConsent } from "./consent";
import { getClientTracking } from "./click-id";
import { getVisitorId } from "./first-party-analytics";

const EMAIL_HASH_KEY = "jawhara_em";

export function newEventId(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/** sha256 hex of the visitor's email, if they gave it to us (newsletter) with consent. */
export function getHashedEmail(): string | null {
  if (typeof window === "undefined" || getConsent() !== "accepted") return null;
  try {
    const v = localStorage.getItem(EMAIL_HASH_KEY);
    return v && /^[a-f0-9]{64}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** Remembers a visitor-supplied email (hashed, never in plain text) for Meta matching on their
 * later events, and hands it to the already-loaded pixel right away. */
export async function rememberEmailForMatching(email: string): Promise<void> {
  if (typeof window === "undefined" || getConsent() !== "accepted") return;
  try {
    const normalized = email.trim().toLowerCase();
    if (!normalized.includes("@")) return;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
    const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(EMAIL_HASH_KEY, hex);
    const pixelId = (window as any).__jawharaMetaPixelId as string | undefined;
    if (pixelId) window.fbq?.("init", pixelId, pixelUserData());
  } catch {
    // ignore
  }
}

/** Advanced-matching data for fbq('init', id, data). The pixel hashes external_id itself; em is
 * already a sha256 hex, which the pixel recognises and passes through unchanged. */
export function pixelUserData(): Record<string, string> {
  const data: Record<string, string> = {};
  const vid = getVisitorId();
  if (vid) data.external_id = vid;
  const em = getHashedEmail();
  if (em) data.em = em;
  return data;
}

function readFbpCookie(): string | null {
  try {
    const m = document.cookie.split("; ").find((c) => c.startsWith("_fbp="));
    return m ? decodeURIComponent(m.slice(5)) : null;
  } catch {
    return null;
  }
}

// This site is served over IPv4 only (no AAAA record on the Vercel domain), so the IP the
// Conversions API route sees in the request headers is always the visitor's IPv4 -- while a
// dual-stack visitor's browser reaches Meta's pixel over IPv6. Meta then flags the server events
// ("Uppdatera till IPv6") and matches them worse. So the browser asks an IPv6-only endpoint for its
// own IPv6 address and hands it to the route. IPv4-only visitors simply fail this lookup and keep
// the header IP. Only ever runs after marketing consent (callers are consent-gated), once per tab
// session, and the answer is cached in sessionStorage.
const IP6_STORAGE_KEY = "jawhara_ip6";
const IP6_LOOKUP_URL = "https://api6.ipify.org?format=json";
const IP6_WAIT_MS = 1500;
let ipv6Promise: Promise<string | null> | null = null;

function looksLikeIpv6(v: unknown): v is string {
  return typeof v === "string" && v.length <= 45 && v.includes(":") && /^[0-9a-fA-F:.]+$/.test(v);
}

function clientIpv6(): Promise<string | null> {
  if (ipv6Promise) return ipv6Promise;
  try {
    const cached = sessionStorage.getItem(IP6_STORAGE_KEY);
    if (cached !== null) return (ipv6Promise = Promise.resolve(looksLikeIpv6(cached) ? cached : null));
  } catch {
    // storage unavailable -- look it up below
  }
  ipv6Promise = (async () => {
    let ip: string | null = null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(IP6_LOOKUP_URL, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (looksLikeIpv6(data?.ip)) ip = data.ip;
      }
    } catch {
      // no IPv6 connectivity (the common IPv4-only case), blocked or timed out
    }
    try {
      sessionStorage.setItem(IP6_STORAGE_KEY, ip ?? "");
    } catch {
      // ignore
    }
    return ip;
  })();
  return ipv6Promise;
}

/** The visitor's IPv6, waiting at most IP6_WAIT_MS for the first lookup of the session. */
function clientIpv6Bounded(): Promise<string | null> {
  return Promise.race([clientIpv6(), new Promise<null>((resolve) => setTimeout(() => resolve(null), IP6_WAIT_MS))]);
}

function post(body: string): void {
  const url = "/api/meta/event";
  try {
    if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "application/json" }))) return;
  } catch {
    // fall through
  }
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
}

export function sendMetaServerEvent(eventName: string, eventId: string, customData: Record<string, unknown> = {}): void {
  if (typeof window === "undefined" || getConsent() !== "accepted") return;

  // Captured now: the page may navigate before the IPv6 lookup below finishes.
  const sourceUrl = window.location.href;
  // Start the lookup right away so it runs alongside the _fbp wait below.
  const ip6 = clientIpv6Bounded();

  const send = () => {
    const tracking = getClientTracking();
    void ip6.then((clientIp) =>
      post(
        JSON.stringify({
          event_name: eventName,
          event_id: eventId,
          event_source_url: sourceUrl,
          custom_data: customData,
          fbp: tracking.fbp,
          fbc: tracking.fbc,
          external_id: getVisitorId(),
          em: getHashedEmail(),
          client_ip: clientIp,
        })
      )
    );
  };

  // Right after consent the pixel script may not have set _fbp yet -- give it a moment so the
  // very first server event carries the same browser id as the browser event.
  if (readFbpCookie()) {
    send();
    return;
  }
  let waited = 0;
  const timer = setInterval(() => {
    waited += 250;
    if (readFbpCookie() || waited >= 2000) {
      clearInterval(timer);
      send();
    }
  }, 250);
}
