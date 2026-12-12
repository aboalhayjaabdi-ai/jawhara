/**
 * Swedish wording for carrier tracking events (17TRACK), for e-mails, Claude's facts and the admin.
 * Carriers in China write their events in Chinese ("已妥投【SE Stockholm】") or English; a customer
 * only ever sees Swedish. Known phrases are mapped by hand (never machine translation); anything
 * else falls back to the Swedish label for the shipment status. Places in China are never shown.
 * No imports: safe on both server and client.
 */

export const TRACKING_STATUS_SV: Record<string, string> = {
  InfoReceived: "Information mottagen",
  PickedUp: "Hämtat av transportör",
  Departure: "Avgått från terminal",
  Arrival: "Ankommit till terminal",
  InTransit: "Under transport",
  AvailableForPickup: "Klart för upphämtning",
  OutForDelivery: "Ute för leverans",
  DeliveryFailure: "Leveransförsök misslyckades",
  Delivered: "Levererat",
  Exception: "Avvikelse hos transportören",
  Alert: "Avvikelse hos transportören",
  Undelivered: "Kunde inte levereras",
  Expired: "Spårningen har slutat uppdateras",
  NotFound: "Väntar på spårningsdata",
  Returning: "På väg i retur",
  ReturnedToSender: "På väg tillbaka till avsändaren",
  Returned: "Returnerad",
};

export const CJK = /[　-〿㐀-䶿一-鿿豈-﫿＀-￯]/;
const CJK_ALL = /[　-〿㐀-䶿一-鿿豈-﫿＀-￯]+/g;
const CHINA_PLACES =
  /\b(china|chinese|cn|prc|mainland|hong\s*kong|hk|hkg|szx|pvg|pek|macau|yiwu|jinhua|nancheng|hongqiao|pudong|shatian|dongguan|humen|changping|shenzhen|guangzhou|baiyun|foshan|zhongshan|huizhou|shanghai|beijing|hangzhou|ningbo|suzhou|wuxi|xiamen|fuzhou|quanzhou|wuhan|chengdu|chongqing|zhengzhou|qingdao|tianjin|nanjing|guangdong|zhejiang|jiangsu|fujian|shandong|henan|hubei|sichuan)\b/i;

// China Post / EMS / cainiao wording, most specific first.
const CHINESE_PHRASES: Array<[string, string]> = [
  ["未妥投", "Leveransförsök misslyckades"],
  ["投递失败", "Leveransförsök misslyckades"],
  ["已妥投", "Paketet har levererats"],
  ["妥投", "Paketet har levererats"],
  ["已签收", "Paketet har levererats"],
  ["签收", "Paketet har levererats"],
  ["退回", "Paketet är på väg tillbaka till avsändaren"],
  ["退件", "Paketet är på väg tillbaka till avsändaren"],
  ["待取", "Paketet finns att hämta"],
  ["可取件", "Paketet finns att hämta"],
  ["自提", "Paketet finns att hämta"],
  ["安排投递", "Paketet är ute för leverans"],
  ["投递中", "Paketet är ute för leverans"],
  ["派送中", "Paketet är ute för leverans"],
  ["正在派送", "Paketet är ute för leverans"],
  ["到达投递", "Paketet har ankommit till utdelningskontoret"],
  ["清关完成", "Paketet är tullklarerat"],
  ["放行", "Paketet är tullklarerat"],
  ["进口", "Paketet hanteras av tullen i Sverige"],
  ["出口", "Paketet har passerat exporttullen"],
  ["海关", "Paketet tullbehandlas"],
  ["清关", "Paketet tullbehandlas"],
  ["航班起飞", "Paketet har skickats med flyg"],
  ["起飞", "Paketet har skickats med flyg"],
  ["交航", "Paketet har överlämnats till flygbolaget"],
  ["航班到达", "Paketet har ankommit till destinationslandet"],
  ["到达寄达地", "Paketet har ankommit till Sverige"],
  ["到达目的", "Paketet har ankommit till destinationslandet"],
  ["交换站", "Paketet hanteras vid utväxlingskontoret"],
  ["到达处理中心", "Paketet har ankommit till sorteringscentralen"],
  ["邮件到达", "Paketet har ankommit till sorteringscentralen"],
  ["离开处理中心", "Paketet har lämnat sorteringscentralen"],
  ["邮件离开", "Paketet har lämnat terminalen"],
  ["离开", "Paketet har lämnat terminalen"],
  ["发往", "Paketet är på väg till nästa terminal"],
  ["运输中", "Paketet är under transport"],
  ["转运", "Paketet är under transport"],
  ["启运", "Paketet har skickats"],
  ["已收寄", "Paketet har lämnats in hos transportören"],
  ["收寄", "Paketet har lämnats in hos transportören"],
  ["揽收", "Paketet har lämnats in hos transportören"],
];

// Known, literal English carrier strings (same list as the customer tracking page).
const DESCRIPTION_SV: Record<string, string> = {
  "parcel information received": "Paketinformation mottagen",
  "shipment information received": "Paketinformation mottagen",
  "shipping information received": "Paketinformation mottagen",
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

const SWEDISH_WORDS = /\b(paketet|paket|ditt|din|har|till|mottagaren|ombud|sändning|aviserad|levererats?|ankommit|utlämnat|hämta)\b/i;

export function trackingStatusLabel(status: string | null | undefined): string {
  if (!status) return "Under transport";
  return TRACKING_STATUS_SV[status] ?? TRACKING_STATUS_SV[status.replace(/_([a-z])/g, (_, c) => c.toUpperCase()).replace(/^./, (c) => c.toUpperCase())] ?? "Under transport";
}

/** A place a customer may see: never in China, never Chinese script, no postal-code noise. */
export function swedishLocation(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (CJK.test(raw) || CHINA_PLACES.test(raw) || /^[0-9a-f]{20,}$/i.test(raw.trim())) return null;
  const parts: string[] = [];
  for (const p of raw.split(",").map((s) => s.replace(/^SE\s+/i, "").trim())) {
    if (!p || /^\d{3}\s?\d{2}$/.test(p) || /^(sweden|sverige|se)$/i.test(p)) continue;
    if (!parts.some((x) => x.toLowerCase() === p.toLowerCase())) parts.push(p);
  }
  const out = parts.slice(0, 2).join(", ").trim();
  return out || null;
}

function chineseEvent(description: string): { text: string | null; place: string | null } {
  const phrase = CHINESE_PHRASES.find(([zh]) => description.includes(zh))?.[1] ?? null;
  // Place in 【】 brackets, kept only when it is a Latin-script place outside China ("SE Stockholm").
  let place: string | null = null;
  for (const m of description.matchAll(/【([^】]*)】/g)) {
    const loc = swedishLocation(m[1].split(/[，,]/)[0]);
    if (loc) {
      place = loc;
      break;
    }
  }
  return { text: phrase, place };
}

/** One tracking event in Swedish: "Paketet har levererats, Stockholm". */
export function swedishEventText(description: string | null | undefined, location: string | null | undefined, status: string | null | undefined): string {
  const fallback = trackingStatusLabel(status);
  const desc = (description ?? "").trim();
  let text: string | null = null;
  let place = swedishLocation(location);
  if (!desc) text = fallback;
  else if (CJK.test(desc)) {
    const zh = chineseEvent(desc);
    text = zh.text ?? fallback;
    place = zh.place ?? place;
  } else if (CHINA_PLACES.test(desc)) text = fallback;
  else {
    const key = desc.toLowerCase().replace(/[‘’]/g, "'").replace(/\.+$/, "");
    text = DESCRIPTION_SV[key] ?? (/[åäö]/i.test(desc) || SWEDISH_WORDS.test(desc) ? desc : fallback);
  }
  const out = place && !text.toLowerCase().includes(place.toLowerCase()) ? `${text}, ${place}` : text;
  return stripCjk(out) || fallback;
}

/**
 * A stored "description, location" line (shipment_tracking_state.last_event_text) in Swedish.
 * Lines stored before this module existed may be Chinese or English.
 */
export function swedishTrackingText(stored: string | null | undefined, status: string | null | undefined): string | null {
  if (!stored) return null;
  const s = stored.trim();
  // Already Swedish (stored by the poller since this module): keep as is.
  if (!CJK.test(s) && !CHINA_PLACES.test(s) && (/[åäö]/i.test(s) || SWEDISH_WORDS.test(s))) return s;
  const cut = s.indexOf("】");
  const split = cut >= 0 ? s.indexOf(",", cut) : s.indexOf(", ");
  const desc = split >= 0 ? s.slice(0, split) : s;
  const loc = split >= 0 ? s.slice(split + 1) : null;
  return swedishEventText(desc, loc, status);
}

/** Last line of defence: removes any Chinese characters left in text. */
export function stripCjk(text: string): string {
  return text.replace(/【[^】]*】/g, "").replace(CJK_ALL, "").replace(/\s{2,}/g, " ").replace(/\s+([,.])/g, "$1").replace(/^[\s,]+|[\s,]+$/g, "").trim();
}
