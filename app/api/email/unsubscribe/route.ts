import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/email/system/links";
import { suppress } from "@/lib/email/system/suppressions";
import { escapeHtml } from "@/lib/email/system/format";

// Unsubscribe without logging in. GET shows a confirmation button (so link scanners that prefetch
// URLs never unsubscribe anyone); POST unsubscribes immediately -- also Gmail/Apple's one-click
// "List-Unsubscribe-Post: List-Unsubscribe=One-Click" request. Only marketing stops; order and
// delivery e-mails keep coming.

function page(title: string, body: string, status = 200) {
  const html = `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><meta name="robots" content="noindex"/><title>${escapeHtml(title)} – Jawhara</title>
<style>body{margin:0;background:#f3f3f1;font-family:'Red Hat Text',Helvetica,Arial,sans-serif;color:#111}main{max-width:480px;margin:10vh auto;background:#fff;padding:48px 32px;text-align:center}h1{font-family:Newsreader,Georgia,serif;font-weight:400;font-size:28px;margin:0 0 16px}p{line-height:1.6;color:#333;margin:0 0 20px}button,a.btn{display:inline-block;background:#111;color:#fff;border:0;padding:15px 32px;font:600 12px/1 'Red Hat Text',Helvetica,Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;cursor:pointer;text-decoration:none}.logo{font-family:Newsreader,Georgia,serif;letter-spacing:.2em;font-size:20px;margin-bottom:32px}</style></head>
<body><main><div class="logo">JAWHARA</div><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
  return new NextResponse(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("t");
  const email = verifyToken("unsub", token);
  if (!email) return page("Länken fungerar inte", "<p>Länken är ogiltig eller för gammal. Svara på valfritt mejl från oss så avregistrerar vi dig direkt.</p>", 400);
  return page(
    "Avregistrera dig",
    `<p>Vill du sluta få nyhetsbrev och erbjudanden till <strong>${escapeHtml(email)}</strong>? Mejl om dina beställningar och leveranser skickas fortfarande.</p>
<form method="post"><input type="hidden" name="t" value="${escapeHtml(token!)}"/><button type="submit">Avregistrera</button></form>`
  );
}

export async function POST(req: NextRequest) {
  let token = req.nextUrl.searchParams.get("t");
  if (!token) {
    const form = await req.formData().catch(() => null);
    token = (form?.get("t") as string | null) ?? null;
  }
  const email = verifyToken("unsub", token);
  if (!email) return page("Länken fungerar inte", "<p>Länken är ogiltig eller för gammal.</p>", 400);
  await suppress(email, "marketing", "Avregistrerad via länk", "unsubscribe_link");
  return page("Du är avregistrerad", "<p>Du får inte längre nyhetsbrev eller erbjudanden från oss. Mejl om dina beställningar skickas fortfarande.</p><p><a class=\"btn\" href=\"/\">Till butiken</a></p>");
}
