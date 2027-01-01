import type { MetadataRoute } from "next";
import { supabase } from "@/lib/supabase/client";
import { getAllPageHandles } from "@/lib/pages-content";
import { BLACK_MONTH } from "@/lib/campaign";
import { SITE_URL, isInternalCollection } from "@/lib/seo";

// Pages that only exist as redirects or as part of another page; never listed on their own.
const UNLISTED_PAGE_HANDLES = new Set(["startsida"]);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [{ data: products }, { data: collections }, pageHandles] = await Promise.all([
    supabase.from("products").select("handle, updated_at").eq("status", "active"),
    supabase.from("collections").select("handle, updated_at"),
    getAllPageHandles(),
  ]);

  const staticEntries: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/collections/all`, changeFrequency: "daily", priority: 0.9 },
    ...(BLACK_MONTH.active ? [{ url: `${SITE_URL}${BLACK_MONTH.path}`, changeFrequency: "daily" as const, priority: 0.9 }] : []),
    ...pageHandles.filter((handle) => !UNLISTED_PAGE_HANDLES.has(handle)).map((handle) => ({
      url: `${SITE_URL}/pages/${handle}`,
      changeFrequency: "monthly" as const,
      priority: 0.3,
    })),
  ];

  const productEntries: MetadataRoute.Sitemap = (products ?? []).map((p) => ({
    url: `${SITE_URL}/products/${p.handle}`,
    lastModified: p.updated_at ?? undefined,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  // Ad/feed/internal collections and duplicates are kept out (lib/seo.ts isInternalCollection).
  const collectionEntries: MetadataRoute.Sitemap = (collections ?? []).filter((c) => !isInternalCollection(c.handle)).map((c) => ({
    url: `${SITE_URL}/collections/${c.handle}`,
    lastModified: c.updated_at ?? undefined,
    changeFrequency: "daily",
    priority: 0.8,
  }));

  return [...staticEntries, ...collectionEntries, ...productEntries];
}
