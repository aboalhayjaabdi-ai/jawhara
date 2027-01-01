export const revalidate = 3600; // admin edits refresh these pages at once (revalidatePath); this only bounds staleness from other changes (e.g. stock after orders)

import { getPublishedHomeSections } from "@/lib/queries";
import { SectionList } from "@/components/home/section-registry";
import { applyBlackMonthHomepage } from "@/lib/campaign-homepage";
import type { Metadata } from "next";
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, SITE_NAME, SITE_URL, jsonLd, openGraphFor } from "@/lib/seo";

export const metadata: Metadata = {
  title: { absolute: DEFAULT_TITLE },
  description: DEFAULT_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: openGraphFor({ title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, path: "/" }),
};

// Organization + WebSite (with the site search) for search engines' knowledge panel/sitelinks.
const HOME_JSON_LD = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/brand/logo.png`,
    sameAs: ["https://www.instagram.com/jawharasverige", "https://www.tiktok.com/@jawhara.sverige"],
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    inLanguage: "sv-SE",
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/search?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  },
];

// Section order/content is admin-editable via /admin/storefront (Phase 7's visual storefront
// editor) and lives in the `storefront_layouts` table (status='published') -- never hardcoded
// here. Seeded verbatim from the original 16 hardcoded sections; see migration
// 0021_phase7_storefront_seed.sql for the exact original content this replaced.
export default async function HomePage() {
  // While Black Month is active, a campaign layer puts jewelry first and H/Noélle bags ahead of
  // other bags (lib/campaign-homepage.ts); with the campaign off this is the admin layout as-is.
  const adminSections = await getPublishedHomeSections();
  const campaign = await applyBlackMonthHomepage(adminSections).catch((err) => {
    console.error("[homepage] Black Month layer failed, showing the admin layout as-is", err);
    return { sections: adminSections, presetProducts: new Map() };
  });
  return (
    <>
      {/* The homepage is built from image sections with no heading of its own: one real H1 for
          search engines and screen readers, visually hidden so the design is unchanged. */}
      <h1 className="sr-only">Jawhara – smycken, väskor och accessoarer</h1>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(HOME_JSON_LD) }} />
      <SectionList sections={campaign.sections} allowHeaderOverlay presetProducts={campaign.presetProducts} />
    </>
  );
}
