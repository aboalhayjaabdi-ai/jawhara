import { NextRequest, NextResponse } from "next/server";
import { requireFullAdminSession } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";

/**
 * The stored HTML of one e-mail, for the sandboxed preview frame in the history. Inbound customer
 * HTML is shown with a strict CSP (no scripts, no remote loads) so nothing in it can run or track.
 */
export async function GET(req: NextRequest) {
  await requireFullAdminSession();
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Ogiltig begäran", { status: 400 });
  const { data: m } = await supabaseService.from("email_messages").select("html, text_body, direction").eq("id", id).maybeSingle();
  if (!m) return new NextResponse("Hittades inte", { status: 404 });
  const html = m.html || `<pre style="font:14px/1.5 system-ui;white-space:pre-wrap;padding:16px">${String(m.text_body ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre>`;
  const csp = m.direction === "inbound" ? "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'" : "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src https: data:";
  return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp, "X-Frame-Options": "SAMEORIGIN", "Cache-Control": "private, no-store" } });
}
