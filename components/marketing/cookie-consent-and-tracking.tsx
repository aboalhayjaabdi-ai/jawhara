"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { getConsent, setConsent, type ConsentState } from "@/lib/marketing/consent";
import { trackPageView } from "@/lib/marketing/events";
import { logAnalyticsEvent } from "@/lib/marketing/first-party-analytics";
import { captureFbclidFromUrl, persistPendingFbc } from "@/lib/marketing/click-id";
import { newEventId, pixelUserData, sendMetaServerEvent } from "@/lib/marketing/meta-server-events";

/**
 * One combined client component (not split into separate banner/script components) so the
 * consent decision and the conditional script injection share state directly -- clicking
 * "Acceptera" in the banner re-renders this component with consent="accepted" and the Pixel/GA4
 * <Script> tags mount immediately, same page load, no reload needed.
 *
 * Both IDs are real-but-optional strings fetched server-side (lib/admin/marketing-settings.ts's
 * getPublicMarketingIds(), which never selects the CAPI secret column) and passed down as props --
 * when either is empty, that integration's scripts simply never render, regardless of consent.
 */
export function CookieConsentAndTracking({ metaPixelId, ga4MeasurementId }: { metaPixelId: string | null; ga4MeasurementId: string | null }) {
  const [consent, setConsentState] = useState<ConsentState>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setConsentState(getConsent());
    setHydrated(true);
    // Root layout component -> runs once per real page load, i.e. on the ad's landing URL.
    captureFbclidFromUrl();
  }, []);

  // First-party mirror of the Pixel inline script's own PageView above: fires exactly once per
  // real page load (this component lives in the root layout, so it never remounts on client-side
  // route changes). trackPageView()'s own logAnalyticsEvent call covers every later route change
  // (it deliberately skips its own first run below, for the same reason), so the two can never
  // double-count.
  const loggedFirstPageView = useRef(false);
  const trackingActiveForFirstLog = consent === "accepted";
  useEffect(() => {
    if (trackingActiveForFirstLog && !loggedFirstPageView.current) {
      loggedFirstPageView.current = true;
      logAnalyticsEvent("page_view");
    }
  }, [trackingActiveForFirstLog]);

  // The pixel's own init script below fires the very first PageView itself the moment it loads
  // (consent accepted) -- this effect covers every page after that. Without it, PageView only
  // ever fired once per full browser load: Next.js App Router navigation between pages (any
  // <Link> click) never reloads the page, so most real pageviews on this site were never being
  // reported at all.
  // The pixel's own first PageView (inline script below) and its Conversions API copy share this
  // one id so Meta deduplicates them.
  // disablePushState: the pixel otherwise sends its OWN PageView (with no event id) on every
  // history.pushState, i.e. every client-side page change -- and then drops the PageView that
  // trackPageView() sends with the shared id as a duplicate, so the browser and server PageViews
  // never paired up (confirmed against the live pixel, 2026-11-14). allowDuplicatePageViews lets
  // the pixel accept trackPageView()'s one PageView per page change in its place.
  const firstPageViewId = useRef<string | null>(null);
  if (firstPageViewId.current === null) firstPageViewId.current = newEventId();
  const sentFirstServerPageView = useRef(false);
  useEffect(() => {
    if (trackingActiveForFirstLog && metaPixelId && !sentFirstServerPageView.current) {
      sentFirstServerPageView.current = true;
      sendMetaServerEvent("PageView", firstPageViewId.current!);
    }
  }, [trackingActiveForFirstLog, metaPixelId]);

  const pathname = usePathname();
  const skippedFirstRef = useRef(false);
  useEffect(() => {
    if (!skippedFirstRef.current) {
      skippedFirstRef.current = true;
      return;
    }
    trackPageView();
  }, [pathname]);

  function handleAccept() {
    setConsent("accepted");
    setConsentState("accepted");
    persistPendingFbc();
  }
  function handleReject() {
    setConsent("rejected");
    setConsentState("rejected");
  }

  const trackingActive = consent === "accepted";

  return (
    <>
      {trackingActive && metaPixelId && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`
            !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
            n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
            document,'script','https://connect.facebook.net/en_US/fbevents.js');
            window.__jawharaMetaPixelId = ${JSON.stringify(metaPixelId)};
            fbq.disablePushState = true;
            fbq.allowDuplicatePageViews = true;
            fbq('init', ${JSON.stringify(metaPixelId)}, ${JSON.stringify(pixelUserData())});
            fbq('track', 'PageView', {}, { eventID: ${JSON.stringify(firstPageViewId.current)} });
            (window.__jawharaPixelQueue || []).splice(0).forEach(function (a) { fbq.apply(null, a); });
          `}
        </Script>
      )}

      {trackingActive && ga4MeasurementId && (
        <>
          <Script id="ga4-lib" strategy="afterInteractive" src={`https://www.googletagmanager.com/gtag/js?id=${ga4MeasurementId}`} />
          <Script id="ga4-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', '${ga4MeasurementId}');
            `}
          </Script>
        </>
      )}

      {hydrated && consent === null && (
        <div className="fixed inset-x-0 bottom-0 z-[70] border-t border-line bg-bg px-4 py-4 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] sm:px-6">
          <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-3 sm:flex-row">
            <p className="text-xs text-muted sm:text-sm">
              Vi använder cookies för att förbättra din upplevelse och, om du godkänner, för marknadsförings- och
              analysändamål.{" "}
              <a href="/pages/integritetspolicy" className="underline">
                Läs mer i vår integritetspolicy
              </a>
              .
            </p>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={handleReject} className="h-9 px-4 text-xs font-semibold uppercase tracking-wide text-muted hover:text-fg">
                Avvisa
              </button>
              <button type="button" onClick={handleAccept} className="btn-fx h-9 bg-fg px-4 text-xs font-semibold uppercase tracking-wide text-bg">
                Acceptera
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
