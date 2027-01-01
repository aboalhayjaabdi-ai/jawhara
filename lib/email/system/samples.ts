import { pickProducts } from "@/lib/email/automations/marketing";
import { siteUrl, type EmailItem } from "./design";
import { shipmentSteps, type EmailData, type TemplateDef } from "./catalog";
import { formatDate, formatSek } from "./format";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/samples.ts must never be imported into client code");
}

/**
 * Preview and test data. Products (titles and pictures) are real, from the store's own catalogue,
 * so previews look exactly like real e-mails; the customer, order and tracking numbers are made up
 * and clearly marked as examples. Never used for a real customer send.
 */
export async function sampleEmailData(def: TemplateDef): Promise<EmailData> {
  const products = await pickProducts([], 4).catch(() => []);
  const items: EmailItem[] = (products.length ? products.slice(0, 2) : [{ title: "Exempelprodukt", price: 499, imageUrl: null, url: siteUrl() }]).map((p, i) => ({
    title: p.title,
    qty: i === 0 ? 1 : 2,
    unitPrice: p.price ?? 0,
    imageUrl: p.imageUrl ?? null,
    url: p.url,
  }));
  const subtotal = items.reduce((s, it) => s + (it.unitPrice ?? 0) * it.qty, 0);
  const deadline = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const shipped = def.sections.includes("tracking");
  return {
    vars: {
      firstName: "Sara",
      customerName: "Sara Exempel",
      orderNumber: "#1001",
      orderDate: formatDate(new Date().toISOString()),
      carrier: "PostNord",
      trackingNumber: "EX123456789SE",
      trackingStatus: "På väg",
      pickupLocation: "ICA Nära Exempelgatan, 123 45 Stockholm",
      refundAmount: formatSek(subtotal),
      caseReference: "R-EXEMPEL",
      returnDeadline: formatDate(deadline),
      message: "Det här är ett exempelmeddelande som skrivs av en person i kundtjänst.",
      productTitle: products[0]?.title ?? "Exempelprodukt",
      discountCode: "EXEMPEL10",
      discountText: "10 % rabatt på nästa köp",
      subject: "Fråga om min beställning",
    },
    items,
    totals: [
      { label: "Delsumma", value: formatSek(subtotal) },
      { label: "Frakt", value: formatSek(0) },
      { label: "Totalt", value: formatSek(subtotal), strong: true },
    ],
    shippingAddress: { name: "Sara Exempel", address1: "Exempelgatan 1", zip: "123 45", city: "Stockholm", country: "Sverige" },
    shipments: shipped ? [{ trackingNumber: "EX123456789SE", carrier: "PostNord" }] : [],
    buttonUrl: `${siteUrl()}/sparra-mitt-paket`,
    facts: [
      ["Ordernummer", "#1001"],
      ["Datum", formatDate(new Date().toISOString())],
    ],
    steps: shipmentSteps(def.group === "delivery" ? "in_transit" : "ordered"),
    remainingItems: [],
    noticeHtml: null,
    messageText: "Det här är ett exempelmeddelande som skrivs av en person i kundtjänst.",
    products,
    unsubscribeUrl: def.footer === "marketing" ? `${siteUrl()}/api/email/unsubscribe?t=exempel` : null,
  };
}
