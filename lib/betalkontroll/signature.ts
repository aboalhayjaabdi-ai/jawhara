import { createHmac, randomUUID } from "node:crypto";

/** Signerade rubriker för ett anrop till betalsystemet (samma formel som i dess src/http.js). */
export function signedHeaders(key: string, body: string, ts = String(Date.now()), nonce: string = randomUUID()): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-bk-time": ts,
    "x-bk-nonce": nonce,
    "x-bk-signature": createHmac("sha256", key).update(`${ts}.${nonce}.${body}`).digest("hex"),
  };
}
