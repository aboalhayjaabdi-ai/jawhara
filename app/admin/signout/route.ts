import { NextResponse } from "next/server";
import { createAuthServerClient } from "@/lib/supabase/server-auth";

export async function POST(req: Request) {
  const supabase = await createAuthServerClient();
  await supabase.auth.signOut();
  // 303 so the browser follows up with a GET to the login page, not a repeated POST.
  return NextResponse.redirect(new URL("/admin/login", req.url), 303);
}
