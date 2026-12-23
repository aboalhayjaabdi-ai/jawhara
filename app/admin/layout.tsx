import type { Metadata, Viewport } from "next";
import { Inter, Newsreader } from "next/font/google";
import "./admin.css";

// A separate Next.js root layout (its own <html>/<body>) for the whole /admin subtree -- Next.js
// supports multiple root layouts via route groups precisely for cases like this, where the admin
// area must never render the public storefront's own header/announcement bar/footer/cart. See
// app/(storefront)/layout.tsx for the customer-facing root layout this mirrors structurally.
//
// Inter is the admin's UI typeface (the same family Shopify's admin uses); Newsreader is kept only
// for the "Jawhara" wordmark in the navigation.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  weight: ["500"],
});

export const metadata: Metadata = {
  title: { default: "Jawhara Admin", template: "%s · Jawhara Admin" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1a1a1a",
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="sv">
      <body className={`${inter.variable} ${newsreader.variable} admin-root min-h-screen text-sm`}>{children}</body>
    </html>
  );
}
