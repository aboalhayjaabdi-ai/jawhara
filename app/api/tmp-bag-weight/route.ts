import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { syncBagDeliveryProfile } from "@/lib/shopify/store3-bag-profile";

// TEMPORARY (2027-01-01): one run of the bag weight fix (5 kg on bags under 2 kg in store3), removed
// right after. Only a caller holding the token whose sha256 is below can run it.
const TOKEN_SHA256 = "9948aecbe78bac17db118cbb7c99d109e02172ba75682996aaacf1d183d8089f";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = req.headers.get("x-sync-token") ?? "";
  if (createHash("sha256").update(token).digest("hex") !== TOKEN_SHA256) return new NextResponse("Not found", { status: 404 });
  const apply = req.nextUrl.searchParams.get("apply") === "1";
  const r = await syncBagDeliveryProfile({ apply, deadlineMs: 270_000 });
  return NextResponse.json({ bags: r.bags, ok: r.ok, wrong: r.wrong.length, fixed: r.fixed, remaining: r.remaining, notInShopify: r.notInShopify, error: r.error ?? null });
}
