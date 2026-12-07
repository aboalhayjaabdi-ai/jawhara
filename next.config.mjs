/** @type {import('next').NextConfig} */
const nextConfig = {
  // middleware.ts needs the Node.js runtime (not the default Edge runtime) because it imports
  // undici to route through this environment's required outbound proxy -- Edge Runtime's fetch
  // can't be proxied that way at all, and can't bundle Node built-ins like node:dns either.
  experimental: {
    nodeMiddleware: true,
  },
  // No "X-Powered-By: Next.js" on every response.
  poweredByHeader: false,
  // Baseline security headers on every route (storefront, admin, API). Deliberately no script/
  // style CSP: the Meta Pixel, GA4 and the IPv6 lookup load third-party scripts after consent, and a
  // script allowlist that misses one would silently break tracking or checkout. The CSP below only
  // carries directives that can't break anything the site does:
  //   frame-ancestors 'self' -- no other site can put jawhara.se (admin included) in a frame
  //                             (clickjacking); the admin's own same-origin previews still work
  //   base-uri 'self', object-src 'none' -- no injected <base> or plugin content
  // X-Frame-Options says the same as frame-ancestors for older browsers.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // same-origin: no other site (Shopify checkout, image CDNs, payment pages) is told the visitor came from jawhara.se.
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Old Shopify URL preservation. Product/collection/page paths already match
      // Shopify's own URL scheme exactly (no redirect needed, see
      // docs/migration-verification.md). This one real exception: the ParcelPanel
      // order-tracking app isn't migrated yet (later-phase work), so its old URL
      // would otherwise 404 -- send it to Contact in the meantime.
      { source: "/apps/parcelpanel", destination: "/pages/contact", permanent: false },
      // The terms pages were reorganised (migration 0055): the old Shopify handle for Köpvillkor
      // and the old "Startsida" page (a link back to the homepage) keep working for old links.
      { source: "/pages/aterbetalningspolicy", destination: "/pages/kopvillkor", permanent: true },
      { source: "/pages/startsida", destination: "/", permanent: true },
    ];
  },
  images: {
    // A custom loader (lib/image-loader.ts) means next/image never calls Vercel's own Image
    // Optimization endpoint at all -- this is what keeps the Hobby plan's 5,000/month
    // transformation limit from ever being hit again, regardless of traffic. remotePatterns/
    // minimumCacheTTL only apply to Next's built-in optimizer, so they're unused (and unneeded)
    // once a custom loader is set; real caching now happens via the far-future Cache-Control the
    // images themselves are uploaded with (lib/supabase/upload-with-variants.ts) and Shopify's
    // own CDN for the handful of not-yet-rehosted collection banners.
    loader: "custom",
    loaderFile: "./lib/image-loader.ts",
  },
};

export default nextConfig;
