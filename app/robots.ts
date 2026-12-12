import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

// Crawlers get the storefront only: the admin, API routes, checkout, admin previews, search
// results and the internal collection-view rewrite target are never meant to be indexed.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/", "/kassa", "/preview", "/search", "/collections-view/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
