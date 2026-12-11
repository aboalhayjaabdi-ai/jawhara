"use server";

import { redirect } from "next/navigation";
import { requireAdmin, requireFullAdmin } from "@/lib/admin/auth";
import { supabaseService } from "@/lib/supabase/service-client";
import { shopifyGraphQL } from "@/lib/shopify/client";
import { scrubStore3Collections, type Gql } from "@/lib/shopify/store3-collection-scrub";

// TEMPORARY (with page.tsx): one-off clean-up of store3's collections. Remove once it has run.

const gql: Gql = (query, variables) => shopifyGraphQL(query, variables ?? {}, "store3");

export async function dryRunStore3Collections() {
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) throw new Error("Inte tillåtet för den här rollen.");
  return scrubStore3Collections(gql, supabaseService, false);
}

export async function applyStore3Collections(formData: FormData) {
  const admin = await requireAdmin();
  if (requireFullAdmin(admin)) throw new Error("Inte tillåtet för den här rollen.");
  if (formData.get("confirm") !== "ja") redirect("/admin/settings/shopify-produktserier?fel=bekrafta");
  let result: string;
  try {
    const report = await scrubStore3Collections(gql, supabaseService, true);
    result = report.stopped
      ? `stopp`
      : `klart-${report.applied?.renamed.length ?? 0}-${report.applied?.deleted ?? 0}-${report.applied?.totalAfter ?? 0}`;
  } catch (e) {
    console.error("store3 collection scrub failed:", e);
    result = "fel";
  }
  redirect(`/admin/settings/shopify-produktserier?resultat=${result}`);
}
