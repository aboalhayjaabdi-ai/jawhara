import { NextRequest, NextResponse } from "next/server";
import { requireFullAdminSession } from "@/lib/admin/auth";
import { getTemplateDef, renderTemplate } from "@/lib/email/system/catalog";
import { getStoredTemplate } from "@/lib/email/system/template-store";
import { sampleEmailData } from "@/lib/email/system/samples";

/** Template preview with example data (draft or published version). */
export async function GET(req: NextRequest) {
  await requireFullAdminSession();
  const key = req.nextUrl.searchParams.get("key") ?? "";
  const version = req.nextUrl.searchParams.get("version") === "live" ? "live" : "draft";
  const def = getTemplateDef(key);
  const stored = def ? await getStoredTemplate(key) : null;
  if (!def || !stored) return new NextResponse("Okänd mall", { status: 404 });
  const r = renderTemplate(def, version === "live" ? stored.live : stored.draft, await sampleEmailData(def));
  const body = req.nextUrl.searchParams.get("format") === "text" ? `<pre style="font:14px/1.6 ui-monospace,monospace;white-space:pre-wrap;padding:16px;margin:0">${r.text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre>` : r.html;
  const html = r.error ? `<p style="font:14px system-ui;padding:16px;color:#8e1f0b">Mallen kan inte visas: ${r.error.replace(/[<>&]/g, "")}</p>${body}` : body;
  return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Frame-Options": "SAMEORIGIN" } });
}
