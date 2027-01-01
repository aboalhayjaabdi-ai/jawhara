import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { syncMissingProductsToStore3 } from "@/lib/shopify/store3-product-sync";
import { syncBagDeliveryProfile } from "@/lib/shopify/store3-bag-profile";

// TEMPORARY (2027-01-01): one-off run of the store3 product sync for new bags, removed right after.
// Only a caller holding the token whose sha256 is below can run it.
const TOKEN_SHA256 = "0d26c4d8027b4634eb9f90e7034e4ce00b83d0075d56c2653bcf95d40d91fcf1";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const token = req.headers.get("x-sync-token") ?? "";
  if (createHash("sha256").update(token).digest("hex") !== TOKEN_SHA256) return new NextResponse("Not found", { status: 404 });
  const apply = req.nextUrl.searchParams.get("apply") === "1";
  const r = await syncMissingProductsToStore3({ apply, limit: 500, deadlineMs: 270_000 });
  const bags = await syncBagDeliveryProfile({ apply: apply && r.created.length > 0 });
  return NextResponse.json({ sync: r, bags: { profile: bags.profile?.name ?? null, moved: bags.moved, wrong: bags.wrong.map((w) => w.title), error: bags.error ?? null } });
}
