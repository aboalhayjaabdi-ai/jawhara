import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { Newsreader, Red_Hat_Text } from "next/font/google";
import { preconnect } from "react-dom";
import "../globals.css";
import { AnnouncementBar } from "@/components/layout/announcement-bar";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { CartProvider } from "@/components/cart/cart-provider";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { CookieConsentAndTracking } from "@/components/marketing/cookie-consent-and-tracking";
import { getSiteMenus, getLogoUrl } from "@/lib/queries";
import { getPublicMarketingIds } from "@/lib/admin/marketing-settings";
import { getGiftBoxOffer } from "@/lib/gift-box";
import { SITE_URL, SITE_NAME, DEFAULT_TITLE, DEFAULT_DESCRIPTION, DEFAULT_OG_IMAGE } from "@/lib/seo";

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  weight: ["400", "500", "600"],
});

const redHatText = Red_Hat_Text({
  subsets: ["latin"],
  variable: "--font-red-hat-text",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  // Always the www origin (lib/seo.ts): canonical/og URLs must not point at the redirecting bare domain.
  metadataBase: new URL(SITE_URL),
  title: { default: DEFAULT_TITLE, template: "%s | Jawhara" },
  description: DEFAULT_DESCRIPTION,
  openGraph: { siteName: SITE_NAME, locale: "sv_SE", type: "website", title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, images: [DEFAULT_OG_IMAGE] },
  twitter: { card: "summary_large_image" },
};

// This layout wraps EVERY storefront route, including ones that can never be statically
// cached (e.g. /search, /pages/[handle] -- they read request-specific data elsewhere on the
// page). Without caching, that meant up to 4 live Supabase round trips (menus, logo, marketing
// IDs, the gift-box product+variants+media) before the header/nav/footer/cart drawer could even
// start rendering, on every single one of those requests. None of this data is per-visitor or
// security-sensitive -- unstable_cache (Next's cross-request Data Cache, unlike React's cache()
// which only dedupes within one request) lets every request reuse the same result for 60s,
// matching the revalidate=60 convention already used throughout this codebase.
const getCachedSiteMenus = unstable_cache(getSiteMenus, ["layout-site-menus"], { revalidate: 3600 });
const getCachedLogoUrl = unstable_cache(getLogoUrl, ["layout-logo-url"], { revalidate: 3600 });
const getCachedPublicMarketingIds = unstable_cache(getPublicMarketingIds, ["layout-public-marketing-ids"], { revalidate: 3600 });
const getCachedGiftBoxOffer = unstable_cache(getGiftBoxOffer, ["layout-gift-box-offer"], { revalidate: 3600 });

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [menus, logoUrl, marketingIds, giftBoxOffer] = await Promise.all([
    getCachedSiteMenus(),
    getCachedLogoUrl(),
    getCachedPublicMarketingIds(),
    getCachedGiftBoxOffer(),
  ]);
  // Every product photo is served from Supabase Storage: open that connection at the very top of
  // the page instead of when the first image tag happens to be parsed.
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) preconnect(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin);
  return (
    <html lang="sv">
      <body className={`${newsreader.variable} ${redHatText.variable} font-sans`}>
        <CartProvider>
          <AnnouncementBar />
          <Header navItems={menus.mainMenu} logoUrl={logoUrl} />
          <main>{children}</main>
          <Footer footerLinks={menus.footer} aboutLinks={menus.about} termsLinks={menus.terms} socialLinks={menus.social} />
          <CartDrawer giftBoxOffer={giftBoxOffer} />
          <CookieConsentAndTracking metaPixelId={marketingIds.metaPixelId} ga4MeasurementId={marketingIds.ga4MeasurementId} />
        </CartProvider>
      </body>
    </html>
  );
}
