"use client";

import { Fragment, useEffect, useState } from "react";
import type { OrderTrackingResult, ShipmentTracking, TrackingEvent } from "@/lib/tracking/lookup";

// --- Swedish presentation layer -------------------------------------------------------------
// Everything below maps 17TRACK's raw (English) carrier data onto Swedish labels for display
// only -- none of it changes what lookupOrderTracking/refreshTrackingCache fetch or store.

const STEP_LABELS = ["Skickad", "Under transport", "Ute för leverans", "Levererad"] as const;
type Stage = 0 | 1 | 2 | 3;

const STATUS_SV: Record<string, string> = {
  InfoReceived: "Information mottagen",
  PickedUp: "Hämtat av transportör",
  Departure: "Avgått från terminal",
  Arrival: "Ankommit till terminal",
  InTransit: "Under transport",
  AvailableForPickup: "Klart för upphämtning",
  OutForDelivery: "Ute för leverans",
  DeliveryFailure: "Leveransförsök misslyckades",
  Delivered: "Levererat",
  Exception: "Avvikelse upptäckt",
  Alert: "Avvikelse upptäckt",
  Undelivered: "Kunde inte levereras",
  Expired: "Spårningen har löpt ut",
  NotFound: "Väntar på spårningsdata",
  Returning: "På väg i retur",
  Returned: "Returnerad",
};

const EXCEPTION_STATUSES = new Set([
  "Exception",
  "Alert",
  "Undelivered",
  "Expired",
  "NotFound",
  "Returning",
  "Returned",
  "DeliveryFailure",
]);

// Every per-event status 17TRACK sends is either a bare major status ("Delivered") or a
// "<MajorStatus>_<Variant>" suffixed sub-status ("Delivered_Other", "Exception_Returned",
// "AvailableForPickup_Other", ...) -- confirmed against real data across every registered order
// in this store (not just one). Matching on the major-status prefix, rather than hand-listing
// every suffix variant we happen to have seen so far, makes every lookup below correct for any
// sub-status 17TRACK sends now or in the future, not just the ones already observed.
function majorStatus(rawStatus: string): string {
  const idx = rawStatus.indexOf("_");
  return idx === -1 ? rawStatus : rawStatus.slice(0, idx);
}

function swedishStatusLabel(rawStatus: string): string {
  return STATUS_SV[majorStatus(rawStatus)] ?? "Under transport";
}

function stageForStatus(rawStatus: string): Stage {
  const major = majorStatus(rawStatus);
  if (major === "Delivered") return 3;
  if (major === "OutForDelivery" || major === "AvailableForPickup") return 2;
  return 1; // InfoReceived / PickedUp / Departure / Arrival / InTransit / unknown
}

// Known, literal carrier strings observed in real 17TRACK responses, mapped by hand -- never a
// live machine translation. Anything not in this list falls back to the Swedish status label
// instead of showing raw, untranslated English to a customer.
const DESCRIPTION_SV: Record<string, string> = {
  "parcel information received": "Paketinformation mottagen",
  "shipment information received": "Paketinformation mottagen",
  "shipment picked up": "Paketet hämtat",
  "shipment arrived at facility and measured": "Ankom till terminal och mättes",
  "depart from facility to service provider": "Skickat vidare till transportör",
  "clearence processing completed - export": "Tullbehandling slutförd (export)",
  "clearance processing completed - export": "Tullbehandling slutförd (export)",
  "arrived at the origin international airport": "Ankom till internationell flygplats",
  "the country of origin commences customs declaration": "Tulldeklaration påbörjad",
  "shipment is in transit to next facility": "På väg till nästa terminal",
  "departed from sort facility": "Avgick från sorteringsterminal",
  "arrived at origin facility": "Ankom till terminal",
  "waiting for a flight": "Väntar på flygtransport",
  "hand over to airline": "Överlämnad till flygbolag",
  "parcel outbound from transit center": "Paketet har lämnat transitcentralen",
  "departure from the original airport": "Avgått från avreseflygplatsen",
  "arrive in transit center": "Ankommit till transitcentral",
  "arrival to the destination airport": "Ankommit till destinationsflygplatsen",
  "released from customs: customs cleared": "Tullklarerat",
  "the shipment item is under transportation": "Paketet är under transport",
  "arrived at sort facility": "Ankommit till sorteringsterminal",
  "departed from facility": "Avgått från terminal",
  "shipping information received": "Paketinformation mottagen",
  "the shipment item has been loaded": "Paketet har lastats",
  "the shipment item has arrived at the country of destination": "Paketet har ankommit till Sverige",
  "the shipmen item has been delivered to the recipients mailbox": "Paketet har levererats till din postlåda",
  "the shipment item has been delivered to the recipients mailbox": "Paketet har levererats till din postlåda",
  "the shipment item has been delivered to the recipient's mailbox": "Paketet har levererats till din postlåda",
  "customs clearance agent received the shipment in destnation country": "Tullombudet i Sverige har tagit emot paketet",
  "customs clearance agent received the shipment in destination country": "Tullombudet i Sverige har tagit emot paketet",
  "shipment is ready for outbound": "Paketet är redo att skickas",
  "clearance processing completed - import": "Tullbehandling slutförd (import)",
  "clearence processing completed - import": "Tullbehandling slutförd (import)",
  "start customs clearence": "Tullbehandling påbörjad",
  "start customs clearance": "Tullbehandling påbörjad",
  "noa received": "Ankomstavisering mottagen",
  "international flight has departed": "Internationellt flyg har avgått",
  "collected at cargo terminal": "Mottaget vid fraktterminal",
  "international flight has arrived": "Internationellt flyg har landat",
  "delivered to local carrier": "Överlämnat till lokal transportör",
  "arrived at the warehouse of customs broker": "Ankommit till tullombudets lager",
  "in transit,it'sprogressing through delivery network": "Under transport",
  "in transit": "Under transport",
  "the package has arrived at terminal (t1)": "Paketet har ankommit till terminalen",
  "the package has arrived at terminal (t2)": "Paketet har ankommit till terminalen",
  "your item is being processed at our sorting center": "Paketet hanteras på sorteringscentralen",
  "the shipment item has been delivered at the recipient's door": "Paketet har levererats till din dörr",
  "early bird has received the package": "Early Bird har tagit emot paketet",
  "a text message notification has been sent to the recipient": "Ett sms har skickats till dig",
  "the booking of the delivery is completed": "Leveransen är bokad",
  "the package is activated for delivery": "Paketet är klart för leverans",
  "the shipment item has been delivered to a service point": "Paketet har levererats till ombud",
  "the package has been delivered in a bag at the mailbox": "Paketet har levererats i en påse vid postlådan",
  "the shipment item has been delivered": "Paketet har levererats",
  "the package has been delivered to the mailbox": "Paketet har levererats till din postlåda",
  "returned parcel has been recieved by shipper": "Returpaketet har tagits emot av avsändaren",
  "returned parcel has been received by shipper": "Returpaketet har tagits emot av avsändaren",
  "the package's weight and/or size have been updated": "Paketets vikt och/eller storlek har uppdaterats",
  "shipment has been returned to sender": "Paketet har returnerats till avsändaren",
  "delayed operation": "Försenad hantering",
};

// Chinese script, and place names in China, that 17TRACK's carriers put in event texts and
// locations -- nothing about the parcel's origin is ever shown to a customer.
const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const CHINA_PLACES =
  /\b(china|chinese|cn|prc|mainland|hong\s*kong|hk|macau|yiwu|jinhua|nancheng|hongqiao|pudong|shatian|dongguan|humen|changping|shenzhen|guangzhou|baiyun|foshan|zhongshan|huizhou|shanghai|beijing|hangzhou|ningbo|suzhou|wuxi|xiamen|fuzhou|quanzhou|wuhan|chengdu|chongqing|zhengzhou|qingdao|tianjin|nanjing|guangdong|zhejiang|jiangsu|fujian|shandong|henan|hubei|sichuan)\b/i;

function translateDescription(description: string | undefined, fallbackLabel: string): string {
  if (!description) return fallbackLabel;
  // Chinese text, or anything naming a place in China: the Swedish status label instead.
  if (CJK.test(description) || CHINA_PLACES.test(description)) return fallbackLabel;
  const key = description.trim().toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\.+$/, "");
  if (DESCRIPTION_SV[key]) return DESCRIPTION_SV[key];
  // Already Swedish (e.g. a domestic last-mile carrier's own message) -- pass it through rather
  // than translating text that doesn't need it. Swedish letters, or words English never uses.
  if (/[åäö]/i.test(description) || /\b(paketet|paket|ditt|din|har|till|mottagaren|ombud|sändning|aviserad|levererats?|ankommit)\b/i.test(description)) {
    return description;
  }
  return fallbackLabel;
}

// Never show the parcel's country of origin to a customer -- drops Chinese locations entirely
// (see CHINA_PLACES), strips any leftover China/CN, and drops the location if nothing real is left.
function cleanLocation(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  // Any location in China (Chinese script, a Chinese city/province, "China"/"CN") is dropped
  // entirely, as are carrier-internal ids like "60dc4a9adc07fa00085326e1".
  if (CJK.test(raw) || CHINA_PLACES.test(raw) || /^[0-9a-f]{20,}$/i.test(raw.trim())) return undefined;
  const cleaned = raw
    .replace(/mainland china/gi, "")
    .replace(/\bchina\b/gi, "")
    .replace(/,?\s*\bCN\b\.?/g, "")
    .replace(/\s*,\s*,/g, ",")
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function formatEventDate(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" }),
    time: d.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" }),
  };
}

function shipmentPresentation(shipment: ShipmentTracking): { label: string; stage: Stage | null } {
  const latest = shipment.events[0];
  if (!latest) return { label: "Skickad", stage: 0 };
  const isException = EXCEPTION_STATUSES.has(majorStatus(latest.status));
  return { label: swedishStatusLabel(latest.status), stage: isException ? null : stageForStatus(latest.status) };
}

// --- Visual building blocks -------------------------------------------------------------------

function StageIcon({ stage }: { stage: Stage }) {
  const paths: Record<Stage, React.ReactNode> = {
    0: <path d="M4 7l8-4 8 4-8 4-8-4zm0 0v10l8 4m0-14v14m8-14v10l-8 4" />,
    1: <path d="M3 16V7a1 1 0 0 1 1-1h9v10M3 16h10m0 0h3.5a1 1 0 0 0 .9-.55L19 11h-5v-3M3 16a2 2 0 1 0 4 0 2 2 0 0 0-4 0zm10 0a2 2 0 1 0 4 0 2 2 0 0 0-4 0z" />,
    2: <path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />,
    3: <path d="M5 12.5l4.5 4.5L19 7" />,
  };
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[stage]}
    </svg>
  );
}

function ProgressBar({ stage }: { stage: Stage }) {
  return (
    <div>
      <div className="flex items-center">
        {STEP_LABELS.map((_, idx) => (
          <Fragment key={idx}>
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${idx <= stage ? "bg-fg" : "border border-line bg-bg"}`} aria-hidden />
            {idx < STEP_LABELS.length - 1 && <span className={`h-px flex-1 ${idx < stage ? "bg-fg" : "bg-line"}`} aria-hidden />}
          </Fragment>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-4 text-[10px] uppercase tracking-wide">
        {STEP_LABELS.map((label, idx) => (
          <span
            key={label}
            className={`${idx === 0 ? "text-left" : idx === STEP_LABELS.length - 1 ? "text-right" : "text-center"} ${idx <= stage ? "text-fg" : "text-muted"}`}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function EventTimeline({ events }: { events: TrackingEvent[] }) {
  return (
    <ol className="flex flex-col">
      {events.map((ev, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === events.length - 1;
        const label = swedishStatusLabel(ev.status);
        const text = translateDescription(ev.description, label);
        const location = cleanLocation(ev.location);
        const { date, time } = formatEventDate(ev.timestamp);
        return (
          <li key={idx} className="relative flex gap-4 pb-6 last:pb-0">
            {!isLast && <span className="absolute left-[3px] top-3 bottom-0 w-px bg-line" aria-hidden />}
            <span
              className={`relative z-10 mt-1.5 h-[7px] w-[7px] shrink-0 rounded-full ${isFirst ? "bg-fg" : "border border-line bg-bg"}`}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <p className={`text-sm ${isFirst ? "font-medium text-fg" : "text-fg"}`}>{text}</p>
                <p className="whitespace-nowrap text-xs text-muted">
                  {date} · {time}
                </p>
              </div>
              {location && <p className="mt-0.5 text-xs text-muted">{location}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];

/** "28–31 december", "30 december – 2 januari" or "28 december" (dates are Stockholm days). */
function formatEstimate(from: string, to: string): string {
  const [, fm, fd] = from.split("-").map(Number);
  const [, tm, td] = to.split("-").map(Number);
  if (from === to) return `${fd} ${MONTHS[fm - 1]}`;
  if (fm === tm) return `${fd}–${td} ${MONTHS[tm - 1]}`;
  return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]}`;
}

function ShipmentCard({ shipment, index, total, orderNumber }: { shipment: ShipmentTracking; index: number; total: number; orderNumber: string }) {
  const { label, stage } = shipmentPresentation(shipment);

  return (
    <div className="border border-line p-6 sm:p-8">
      {total > 1 && (
        <p className="mb-6 text-xs font-semibold uppercase tracking-wide text-muted">
          Paket {index + 1} av {total}
        </p>
      )}

      <div className="mb-8 flex items-start gap-4">
        <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center border border-line text-fg">
          <StageIcon stage={stage ?? 1} />
        </span>
        <div>
          <p className="font-serif text-2xl leading-snug">{label}</p>
          {shipment.estimate && (
            <p className="mt-1 text-sm text-fg">
              Beräknad leverans: {formatEstimate(shipment.estimate.from, shipment.estimate.to)}
            </p>
          )}
          {shipment.events.length === 0 && (
            <p className="mt-1 text-sm text-muted">
              {shipment.registered
                ? "Inga spårningshändelser ännu. Vi uppdaterar så snart transportören rapporterar status."
                : "Detaljerad spårning är inte tillgänglig ännu för detta paket. Kom tillbaka inom kort."}
            </p>
          )}
        </div>
      </div>

      {stage !== null && (
        <div className="mb-9">
          <ProgressBar stage={stage} />
        </div>
      )}

      <dl className="mb-8 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-6 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-[11px] uppercase tracking-wide text-muted">Ordernummer</dt>
          <dd className="mt-1">{orderNumber}</dd>
        </div>
        {shipment.carrier && (
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-muted">Transportör</dt>
            <dd className="mt-1">{shipment.carrier}</dd>
          </div>
        )}
        {shipment.trackingNumber && (
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-muted">Spårningsnummer</dt>
            <dd className="mt-1 break-all">{shipment.trackingNumber}</dd>
          </div>
        )}
        <div>
          <dt className="text-[11px] uppercase tracking-wide text-muted">Aktuell status</dt>
          <dd className="mt-1">{label}</dd>
        </div>
      </dl>

      {shipment.events.length > 0 && (
        <div className="border-t border-line pt-6">
          <h3 className="mb-5 text-xs font-semibold uppercase tracking-wide text-muted">Spårningshistorik</h3>
          <EventTimeline events={shipment.events} />
        </div>
      )}
    </div>
  );
}

function ShipmentResults({ result }: { result: OrderTrackingResult & { ok: true } }) {
  return (
    <div className="mt-12 border-t border-line pt-10">
      <p className="mb-6 text-xs font-semibold uppercase tracking-wide text-muted">Order {result.orderNumber}</p>

      {result.notYetShipped && (
        <div className="border border-line p-6 text-sm leading-6 text-muted">
          Din beställning har inte skickats än. Så snart den skickas kan du följa leveransen här.
        </div>
      )}

      {!result.notYetShipped && (
        <div className="flex flex-col gap-6">
          {result.shipments.map((shipment, i) => (
            <ShipmentCard
              key={shipment.fulfillmentId}
              shipment={shipment}
              index={i}
              total={result.shipments.length}
              orderNumber={result.orderNumber}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// --- Page component -----------------------------------------------------------------------

export function TrackingLookupForm({ token }: { token?: string }) {
  const [mode, setMode] = useState<"order" | "tracking">("order");
  const [orderNumber, setOrderNumber] = useState("");
  const [email, setEmail] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error">(token ? "loading" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OrderTrackingResult | null>(null);
  // True once a token lookup has been tried (successfully or not) -- the manual form is shown
  // below the loading state while a token is being verified, and stays available afterward
  // either way, per "keep manual lookup available even when arriving via a link."
  const [tokenChecked, setTokenChecked] = useState(!token);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/tracking/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (cancelled) return;
      const data = await res.json();
      if (!res.ok) {
        setStatus("error");
        setError(data.error ?? "Något gick fel.");
      } else {
        setStatus("idle");
        setResult(data as OrderTrackingResult);
      }
      setTokenChecked(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("loading");
    setError(null);
    setResult(null);

    const res = await fetch("/api/tracking/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "tracking" ? { trackingNumber } : { orderNumber, email }),
    });
    const data = await res.json();

    if (!res.ok) {
      setStatus("error");
      setError(data.error ?? "Något gick fel.");
      return;
    }
    setStatus("idle");
    setResult(data as OrderTrackingResult);
  }

  if (token && !tokenChecked) {
    return <p className="text-sm text-muted">Hämtar din beställning…</p>;
  }

  return (
    <div>
      {token && result?.ok && <ShipmentResults result={result} />}

      {/* Manual lookup: always available, per the requirement that a direct visitor (or a
          customer whose link expired) can still search by order number + email. */}
      {(!token || !result?.ok) && (
        <>
          {token && error && <p className="mb-6 text-sm leading-6 text-muted">{error}</p>}
          <div className="mb-6 flex max-w-md border border-line text-xs font-semibold uppercase tracking-wide" role="tablist" aria-label="Sök med">
            {(
              [
                ["order", "Ordernummer + e-post"],
                ["tracking", "Spårningsnummer"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                onClick={() => {
                  setMode(key);
                  setStatus("idle");
                  setError(null);
                  setResult(null);
                }}
                className={`flex-1 px-3 py-3 ${mode === key ? "bg-fg text-bg" : "text-muted"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <form onSubmit={handleSubmit} className="flex max-w-md flex-col gap-4">
            {mode === "tracking" && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="trackingNumber" className="text-xs uppercase tracking-wide text-muted">
                  Spårningsnummer *
                </label>
                <input
                  id="trackingNumber"
                  name="trackingNumber"
                  type="text"
                  required
                  autoCapitalize="characters"
                  autoComplete="off"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  className="h-11 border border-line px-3 text-sm"
                />
                <p className="text-xs leading-5 text-muted">Du hittar spårningsnumret i mejlet du fick när paketet skickades.</p>
              </div>
            )}
            {mode === "order" && (
              <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="orderNumber" className="text-xs uppercase tracking-wide text-muted">
                Ordernummer *
              </label>
              <input
                id="orderNumber"
                name="orderNumber"
                type="text"
                required
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                className="h-11 border border-line px-3 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="email" className="text-xs uppercase tracking-wide text-muted">
                E-postadress *
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-11 border border-line px-3 text-sm"
              />
            </div>
              </>
            )}
            {status === "error" && error && !token && <p className="text-xs text-red-700">{error}</p>}
            <button
              type="submit"
              disabled={status === "loading"}
              className="btn-fx mt-2 flex h-12 items-center justify-center bg-fg px-8 text-xs font-semibold uppercase tracking-widest text-bg disabled:opacity-50"
            >
              {status === "loading" ? "Söker..." : "Spåra beställning"}
            </button>
          </form>

          {result?.ok && <ShipmentResults result={result} />}
        </>
      )}
    </div>
  );
}
