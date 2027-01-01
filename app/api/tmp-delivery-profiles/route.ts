import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { shopifyGraphQL } from "@/lib/shopify/client";

// TEMPORARY (2027-01-01): read and fix the checkout store's delivery profiles (bags), removed right
// after. Only a caller holding the token whose sha256 is below can use it, and the only writes it
// passes on are delivery profile mutations.
const TOKEN_SHA256 = "27b3f6297e9f72441dc309fdbc2af7d91a885d43257931db271f2229be06f7db";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = req.headers.get("x-sync-token") ?? "";
  if (createHash("sha256").update(token).digest("hex") !== TOKEN_SHA256) return new NextResponse("Not found", { status: 404 });
  const body = (await req.json().catch(() => null)) as { query?: string; variables?: Record<string, unknown> } | null;
  const query = body?.query ?? "";
  if (/^\s*mutation/.test(query) && !/^\s*mutation[^{]*\{\s*deliveryProfile(Create|Update)\(/.test(query)) {
    return NextResponse.json({ error: "only deliveryProfileCreate/deliveryProfileUpdate mutations" }, { status: 400 });
  }
  try {
    const data = await shopifyGraphQL(query, body?.variables ?? {}, "store3");
    return NextResponse.json({ data });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message.slice(0, 2000) }, { status: 500 });
  }
}
