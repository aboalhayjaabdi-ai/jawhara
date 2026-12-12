import { NextRequest, NextResponse } from "next/server";
import { requireFullAdminSession } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";

/**
 * Downloads a customer attachment: admin only, through a 60-second signed link from the private
 * bucket, always as a download (never rendered inline), and never for files the intake blocked.
 */
export async function GET(req: NextRequest) {
  await requireFullAdminSession();
  const messageId = req.nextUrl.searchParams.get("m") ?? "";
  const index = Number(req.nextUrl.searchParams.get("i"));
  if (!/^[0-9a-f-]{36}$/i.test(messageId) || !Number.isInteger(index) || index < 0) return NextResponse.json({ error: "Ogiltig begäran" }, { status: 400 });
  const { data: m } = await supabaseService.from("email_messages").select("attachments").eq("id", messageId).maybeSingle();
  const att = Array.isArray(m?.attachments) ? (m!.attachments as Array<{ filename: string; path?: string; blocked?: string }>)[index] : null;
  if (!att?.path || att.blocked) return NextResponse.json({ error: "Bilagan finns inte" }, { status: 404 });
  const { data, error } = await supabaseService.storage.from("email-attachments").createSignedUrl(att.path, 60, { download: att.filename || true });
  if (error || !data?.signedUrl) return NextResponse.json({ error: "Kunde inte hämta bilagan" }, { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
