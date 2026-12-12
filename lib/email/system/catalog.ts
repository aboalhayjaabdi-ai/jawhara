// Every e-mail template: its default copy (what "Återställ till original" restores), which
// variables it offers, and how its data-driven parts are laid out. The editable copy itself lives
// in email_templates (published + draft columns); the structured parts -- products, prices,
// tracking numbers, addresses -- always come from verified data and are never free text.
//
// Pure module: no database or network, so it can be unit tested and used by preview routes.

import {
  addressBlock,
  button,
  emailDocument,
  heading as headingBlock,
  itemsTable,
  keyValue,
  notice,
  panel,
  paragraph,
  productGrid,
  richText,
  statusSteps,
  subheading,
  totals as totalsBlock,
  trackingCard,
  type AddressLike,
  type EmailItem,
  type FooterKind,
  type GridProduct,
  type ShipmentLine,
} from "./design";
import { escapeHtml, htmlToText, textToHtml } from "./format";
import { assertCleanOutput, fillVariables, type TemplateVars } from "./variables";

export type TemplateContent = {
  subject: string;
  preheader: string;
  heading: string;
  introHtml: string;
  outroHtml: string;
  buttonLabel: string;
};

export type TemplateSection = "steps" | "intro" | "message" | "notice" | "facts" | "tracking" | "button" | "items" | "totals" | "remaining" | "address" | "products" | "outro";

export type TemplateDef = {
  key: string;
  name: string;
  group: "order" | "delivery" | "return" | "cart" | "post_purchase" | "marketing" | "support";
  footer: FooterKind;
  description: string;
  variables: string[];
  defaults: TemplateContent;
  sections: TemplateSection[];
  /** Show prices in the product list. */
  prices?: boolean;
};

export type EmailData = {
  vars: TemplateVars;
  items?: EmailItem[];
  totals?: Array<{ label: string; value: string; strong?: boolean }>;
  shippingAddress?: AddressLike;
  shipments?: ShipmentLine[];
  buttonUrl?: string | null;
  facts?: Array<[string, string | null | undefined]>;
  factsTitle?: string;
  steps?: { labels: string[]; current: number };
  remainingItems?: EmailItem[];
  remainingTitle?: string;
  noticeHtml?: string | null;
  /** Free text written by a person or the AI (plain text, escaped here). */
  messageText?: string | null;
  products?: GridProduct[];
  unsubscribeUrl?: string | null;
  headingOverride?: string | null;
  subjectOverride?: string | null;
};

export type RenderedEmail = { subject: string; html: string; text: string; preheader: string };

const COMMON_VARS = ["firstName", "customerName", "orderNumber", "storeName"];
const STEPS = ["Beställd", "Skickad", "På väg", "Levererad"];

const p = (s: string) => `<p>${s}</p>`;

export const TEMPLATES: TemplateDef[] = [
  // ---------------------------------------------------------------- order
  {
    key: "order_confirmation",
    name: "Orderbekräftelse",
    group: "order",
    footer: "transactional",
    description: "Skickas av Shopify i dag. Jawharas version används bara om du aktiverar den.",
    variables: [...COMMON_VARS, "orderDate"],
    sections: ["intro", "facts", "items", "totals", "address", "button", "outro"],
    prices: true,
    defaults: {
      subject: "Din beställning har bekräftats – {{orderNumber}}",
      preheader: "Tack för din beställning. Här är en sammanfattning.",
      heading: "Tack för din beställning",
      introHtml: p("Hej {{firstName}},") + p("Vi har tagit emot din beställning och börjar förbereda den. Du får ett nytt mejl med spårningsnummer när paketet har skickats."),
      outroHtml: p("Hanteringstiden är normalt 2–5 arbetsdagar och leveranstiden därefter 5–15 arbetsdagar. Tiderna är uppskattningar."),
      buttonLabel: "Följ din beställning",
    },
  },
  {
    key: "order_processing",
    name: "Beställningen behandlas",
    group: "order",
    footer: "transactional",
    description: "Beställningen förbereds.",
    variables: COMMON_VARS,
    sections: ["steps", "intro", "items", "button", "outro"],
    defaults: {
      subject: "Vi förbereder din beställning – {{orderNumber}}",
      preheader: "Din beställning är under behandling.",
      heading: "Vi förbereder din beställning",
      introHtml: p("Hej {{firstName}},") + p("Din beställning {{orderNumber}} behandlas nu. Vi hör av oss igen så snart paketet har skickats."),
      outroHtml: "",
      buttonLabel: "Följ din beställning",
    },
  },
  {
    key: "order_packed",
    name: "Beställningen är packad",
    group: "order",
    footer: "transactional",
    description: "Paketet är packat.",
    variables: COMMON_VARS,
    sections: ["steps", "intro", "items", "outro"],
    defaults: {
      subject: "Din beställning är packad – {{orderNumber}}",
      preheader: "Paketet lämnas snart till fraktbolaget.",
      heading: "Din beställning är packad",
      introHtml: p("Hej {{firstName}},") + p("Vi har packat din beställning {{orderNumber}}. Den lämnas snart till fraktbolaget och du får spårningsnumret i ett separat mejl."),
      outroHtml: "",
      buttonLabel: "",
    },
  },
  {
    key: "order_cancellation",
    name: "Order avbruten",
    group: "order",
    footer: "transactional",
    description: "Bekräftar att ordern är avbruten.",
    variables: COMMON_VARS,
    sections: ["intro", "facts", "items", "outro"],
    defaults: {
      subject: "Din beställning har avbrutits – {{orderNumber}}",
      preheader: "Din beställning är avbruten.",
      heading: "Din beställning har avbrutits",
      introHtml: p("Hej {{firstName}},") + p("Din beställning {{orderNumber}} har avbrutits. Har du betalat för beställningen återbetalas beloppet till samma betalsätt som du använde."),
      outroHtml: p("Har du frågor? Svara på det här mejlet så hjälper vi dig."),
      buttonLabel: "",
    },
  },
  {
    key: "order_problem",
    name: "Problem med beställningen",
    group: "order",
    footer: "transactional",
    description: "Manuellt mejl när något behöver lösas. Texten skrivs i samband med utskicket.",
    variables: [...COMMON_VARS, "message"],
    sections: ["intro", "message", "items", "outro"],
    defaults: {
      subject: "Angående din beställning {{orderNumber}}",
      preheader: "Vi behöver stämma av en sak med dig.",
      heading: "Angående din beställning",
      introHtml: p("Hej {{firstName}},"),
      outroHtml: p("Svara gärna direkt på det här mejlet så löser vi det tillsammans."),
      buttonLabel: "",
    },
  },
  {
    key: "order_delayed",
    name: "Beställningen tar längre tid",
    group: "order",
    footer: "transactional",
    description: "Ordern har inte skickats inom den förväntade tiden. Lovar inga datum.",
    variables: COMMON_VARS,
    sections: ["steps", "intro", "items", "outro"],
    defaults: {
      subject: "Din beställning tar lite längre tid – {{orderNumber}}",
      preheader: "Vi vill hålla dig uppdaterad om din beställning.",
      heading: "Din beställning tar lite längre tid",
      introHtml:
        p("Hej {{firstName}},") +
        p("Vi vill hålla dig uppdaterad: din beställning {{orderNumber}} har ännu inte skickats och tar längre tid än vanligt att förbereda. Vi arbetar på den och skickar den så snart vi kan."),
      outroHtml: p("Du får ett mejl med spårningsnummer så fort paketet har skickats. Har du frågor under tiden är du välkommen att svara på det här mejlet."),
      buttonLabel: "",
    },
  },
  // ---------------------------------------------------------------- delivery
  {
    key: "shipping_confirmation",
    name: "Beställningen är skickad",
    group: "delivery",
    footer: "transactional",
    description: "En per försändelse. Vid delleverans byts rubriken automatiskt och det som återstår listas.",
    variables: [...COMMON_VARS, "carrier", "trackingNumber"],
    sections: ["steps", "intro", "notice", "tracking", "button", "items", "remaining", "address", "outro"],
    defaults: {
      subject: "Din beställning är på väg!",
      preheader: "Ditt paket har lämnat oss. Följ det med spårningslänken.",
      heading: "Din beställning är på väg",
      introHtml: p("Hej {{firstName}},") + p("Ditt paket har lämnat oss och är på väg till dig. Du kan följa leveransen med knappen nedan."),
      outroHtml: p("Spårningen kan ta upp till ett par dagar innan den visar de första händelserna."),
      buttonLabel: "Spåra paketet",
    },
  },
  {
    key: "tracking_reminder",
    name: "Påminnelse om spårning",
    group: "delivery",
    footer: "transactional",
    description: "Halvvägs genom den vanliga transporttiden (leveransstatistiken), om paketet inte har kommit fram.",
    variables: COMMON_VARS,
    sections: ["steps", "intro", "tracking", "button", "outro"],
    defaults: {
      subject: "Ditt paket är på väg — order {{orderNumber}}",
      preheader: "Följ ditt paket hela vägen fram.",
      heading: "Ditt paket är på väg till dig",
      introHtml: p("Hej!") + p("Vi ville bara påminna dig om att din beställning är på väg. Paketet har lämnat oss och rör sig mot dig – du kan följa hela resan via länken nedan."),
      outroHtml: p("Har paketet redan kommit fram? Då kan du bortse från det här mejlet – vi hoppas att du gillar det!"),
      buttonLabel: "Spåra ditt paket",
    },
  },
  {
    key: "tracking_update",
    name: "Spårningsuppdatering",
    group: "delivery",
    footer: "transactional",
    description: "Ny händelse i transporten.",
    variables: [...COMMON_VARS, "trackingStatus"],
    sections: ["steps", "intro", "facts", "button", "outro"],
    defaults: {
      subject: "Nytt om ditt paket – {{orderNumber}}",
      preheader: "{{trackingStatus}}",
      heading: "Nytt om ditt paket",
      introHtml: p("Hej {{firstName}},") + p("Det har kommit en ny uppdatering om ditt paket."),
      outroHtml: "",
      buttonLabel: "Spåra paketet",
    },
  },
  {
    key: "tracking_stalled",
    name: "Spårningen står still",
    group: "delivery",
    footer: "transactional",
    description: "När leveransen är långsammare än normalt eller spårningen står still (leveransstatistiken). Spårningen kontrolleras först.",
    variables: COMMON_VARS,
    sections: ["intro", "tracking", "button", "outro"],
    defaults: {
      subject: "Vi håller koll på ditt paket – {{orderNumber}}",
      preheader: "Spårningen har inte uppdaterats på ett tag.",
      heading: "Vi håller koll på ditt paket",
      introHtml:
        p("Hej {{firstName}},") +
        p("Spårningen för ditt paket har inte uppdaterats på några dagar. Det är vanligt under vissa delar av transporten, till exempel vid tull eller omlastning, men vi bevakar försändelsen och hör av oss om något behöver göras."),
      outroHtml: p("Har du frågor kan du svara på det här mejlet."),
      buttonLabel: "Spåra paketet",
    },
  },
  {
    key: "out_for_delivery",
    name: "Ute för leverans",
    group: "delivery",
    footer: "transactional",
    description: "Paketet körs ut i dag.",
    variables: COMMON_VARS,
    sections: ["steps", "intro", "tracking", "button"],
    defaults: {
      subject: "Ditt paket levereras i dag – {{orderNumber}}",
      preheader: "Paketet är ute för leverans.",
      heading: "Ditt paket är ute för leverans",
      introHtml: p("Hej {{firstName}},") + p("Fraktbolaget meddelar att ditt paket är ute för leverans."),
      outroHtml: "",
      buttonLabel: "Spåra paketet",
    },
  },
  {
    key: "ready_for_pickup",
    name: "Paketet finns att hämta",
    group: "delivery",
    footer: "transactional",
    description: "Paketet väntar på utlämningsstället.",
    variables: [...COMMON_VARS, "pickupLocation"],
    sections: ["steps", "intro", "facts", "tracking", "button", "outro"],
    defaults: {
      subject: "Ditt paket finns att hämta – {{orderNumber}}",
      preheader: "Ditt paket väntar på utlämningsstället.",
      heading: "Ditt paket finns att hämta",
      introHtml: p("Hej {{firstName}},") + p("Ditt paket har kommit fram och kan hämtas på ditt utlämningsställe. Ta med giltig legitimation och spårnings- eller avinummer."),
      outroHtml: p("Paket som inte hämtas skickas tillbaka till oss efter fraktbolagets liggtid."),
      buttonLabel: "Se paketets status",
    },
  },
  {
    key: "pickup_reminder",
    name: "Påminnelse om uthämtning",
    group: "delivery",
    footer: "transactional",
    description: "Paketet har inte hämtats.",
    variables: [...COMMON_VARS, "pickupLocation"],
    sections: ["intro", "facts", "tracking", "button", "outro"],
    defaults: {
      subject: "Påminnelse: ditt paket väntar på dig – {{orderNumber}}",
      preheader: "Glöm inte att hämta ditt paket.",
      heading: "Ditt paket väntar fortfarande",
      introHtml: p("Hej {{firstName}},") + p("Ditt paket finns fortfarande att hämta på utlämningsstället. Hämta det gärna så snart du kan."),
      outroHtml: p("Paket som inte hämtas ut skickas tillbaka till oss. Enligt våra köpvillkor debiteras då en avgift på 49 kr för returfrakten."),
      buttonLabel: "Se paketets status",
    },
  },
  {
    key: "delivered",
    name: "Beställningen har levererats",
    group: "delivery",
    footer: "transactional",
    description: "Hela eller delar av beställningen har levererats.",
    variables: COMMON_VARS,
    sections: ["steps", "intro", "notice", "items", "remaining", "outro"],
    defaults: {
      subject: "Din beställning har levererats",
      preheader: "Ditt paket har levererats.",
      heading: "Din beställning har levererats",
      introHtml: p("Hej {{firstName}},") + p("Fraktbolaget meddelar att ditt paket har levererats. Vi hoppas att du blir nöjd med din beställning."),
      outroHtml: p("Är något fel med leveransen, eller har du inte fått paketet? Svara på det här mejlet så hjälper vi dig."),
      buttonLabel: "",
    },
  },
  {
    key: "delivery_failed",
    name: "Leveransen misslyckades",
    group: "delivery",
    footer: "transactional",
    description: "Fraktbolaget kunde inte leverera.",
    variables: COMMON_VARS,
    sections: ["intro", "facts", "tracking", "button", "outro"],
    defaults: {
      subject: "Leveransen av ditt paket misslyckades – {{orderNumber}}",
      preheader: "Fraktbolaget kunde inte leverera ditt paket.",
      heading: "Vi kunde inte leverera ditt paket",
      introHtml: p("Hej {{firstName}},") + p("Fraktbolaget meddelar att ett leveransförsök inte lyckades. Följ instruktionerna i spårningen eller från fraktbolaget för att få paketet levererat."),
      outroHtml: p("Behöver du hjälp? Svara på det här mejlet så tittar vi på det tillsammans med dig."),
      buttonLabel: "Se paketets status",
    },
  },
  {
    key: "returned_to_sender",
    name: "Paketet skickas tillbaka",
    group: "delivery",
    footer: "transactional",
    description: "Paketet är på väg tillbaka till Jawhara.",
    variables: COMMON_VARS,
    sections: ["intro", "tracking", "outro"],
    defaults: {
      subject: "Ditt paket är på väg tillbaka till oss – {{orderNumber}}",
      preheader: "Vi hör av oss om hur vi går vidare.",
      heading: "Ditt paket är på väg tillbaka till oss",
      introHtml: p("Hej {{firstName}},") + p("Fraktbolaget meddelar att paketet med din beställning {{orderNumber}} skickas tillbaka till oss."),
      outroHtml: p("Vi kontaktar dig om hur vi går vidare. Vill du att vi skickar paketet igen, svara gärna på det här mejlet och bekräfta din adress."),
      buttonLabel: "",
    },
  },
  // ---------------------------------------------------------------- returns
  {
    key: "return_requested",
    name: "Returförfrågan mottagen",
    group: "return",
    footer: "transactional",
    description: "Bekräftelse på returförfrågan.",
    variables: [...COMMON_VARS, "caseReference"],
    sections: ["intro", "facts", "items", "outro"],
    defaults: {
      subject: "Vi har tagit emot din returförfrågan – {{orderNumber}}",
      preheader: "Vi återkommer med besked.",
      heading: "Vi har tagit emot din returförfrågan",
      introHtml: p("Hej {{firstName}},") + p("Tack, vi har tagit emot din returförfrågan för beställning {{orderNumber}}. Vi går igenom den och återkommer med besked och returinstruktioner."),
      outroHtml: p("Skicka inte tillbaka något innan du har fått returinstruktionerna från oss."),
      buttonLabel: "",
    },
  },
  {
    key: "return_approved",
    name: "Retur godkänd",
    group: "return",
    footer: "transactional",
    description: "Godkänd retur med instruktioner. Returadressen hämtas från inställningarna.",
    variables: [...COMMON_VARS, "caseReference", "returnDeadline"],
    sections: ["intro", "facts", "message", "items", "outro"],
    defaults: {
      subject: "Din retur är godkänd – {{orderNumber}}",
      preheader: "Här är dina returinstruktioner.",
      heading: "Din retur är godkänd",
      introHtml: p("Hej {{firstName}},") + p("Din retur för beställning {{orderNumber}} är godkänd. Följ instruktionerna nedan."),
      outroHtml:
        p("Returfrakten betalas av dig. Använd gärna ett spårbart fraktsätt och spara kvittot tills returen är hanterad.") +
        p("När returen har kommit fram och kontrollerats får du ett mejl från oss."),
      buttonLabel: "",
    },
  },
  {
    key: "return_instructions",
    name: "Returinstruktioner",
    group: "return",
    footer: "transactional",
    description: "Separata returinstruktioner.",
    variables: [...COMMON_VARS, "caseReference", "returnDeadline"],
    sections: ["intro", "facts", "message", "outro"],
    defaults: {
      subject: "Returinstruktioner – {{orderNumber}}",
      preheader: "Så skickar du tillbaka din retur.",
      heading: "Så skickar du din retur",
      introHtml: p("Hej {{firstName}},") + p("Här är instruktionerna för din retur."),
      outroHtml: p("Returfrakten betalas av dig. Spara kvittot tills returen är hanterad."),
      buttonLabel: "",
    },
  },
  {
    key: "return_reminder",
    name: "Påminnelse om retur",
    group: "return",
    footer: "transactional",
    description: "Returen har inte kommit in.",
    variables: [...COMMON_VARS, "caseReference", "returnDeadline"],
    sections: ["intro", "facts", "outro"],
    defaults: {
      subject: "Påminnelse om din retur – {{orderNumber}}",
      preheader: "Vi har inte tagit emot din retur ännu.",
      heading: "En påminnelse om din retur",
      introHtml: p("Hej {{firstName}},") + p("Vi har ännu inte registrerat din retur för beställning {{orderNumber}}. Har du redan skickat den kan du bortse från det här mejlet."),
      outroHtml: p("Har du ändrat dig eller behöver hjälp? Svara på det här mejlet."),
      buttonLabel: "",
    },
  },
  {
    key: "return_received",
    name: "Retur mottagen",
    group: "return",
    footer: "transactional",
    description: "Returen har kommit fram.",
    variables: [...COMMON_VARS, "caseReference"],
    sections: ["intro", "facts", "items", "outro"],
    defaults: {
      subject: "Vi har tagit emot din retur – {{orderNumber}}",
      preheader: "Vi kontrollerar returen.",
      heading: "Vi har tagit emot din retur",
      introHtml: p("Hej {{firstName}},") + p("Din retur för beställning {{orderNumber}} har kommit fram till oss. Vi kontrollerar den och hör av oss när den är hanterad."),
      outroHtml: "",
      buttonLabel: "",
    },
  },
  {
    key: "return_processing",
    name: "Returen behandlas",
    group: "return",
    footer: "transactional",
    description: "Returen kontrolleras.",
    variables: [...COMMON_VARS, "caseReference"],
    sections: ["intro", "outro"],
    defaults: {
      subject: "Vi kontrollerar din retur – {{orderNumber}}",
      preheader: "Din retur behandlas.",
      heading: "Vi kontrollerar din retur",
      introHtml: p("Hej {{firstName}},") + p("Vi kontrollerar nu din retur för beställning {{orderNumber}}. Du får ett mejl när den är klar."),
      outroHtml: "",
      buttonLabel: "",
    },
  },
  {
    key: "refund_approved",
    name: "Återbetalning godkänd",
    group: "return",
    footer: "transactional",
    description: "Godkänd men inte genomförd återbetalning.",
    variables: [...COMMON_VARS, "refundAmount", "caseReference"],
    sections: ["intro", "facts", "outro"],
    defaults: {
      subject: "Din återbetalning är godkänd – {{orderNumber}}",
      preheader: "Vi genomför återbetalningen.",
      heading: "Din återbetalning är godkänd",
      introHtml: p("Hej {{firstName}},") + p("Vi har godkänt en återbetalning för beställning {{orderNumber}}. Återbetalningen är ännu inte genomförd – du får ett nytt mejl när den är klar."),
      outroHtml: p("Pengarna återbetalas till samma betalsätt som du använde vid köpet."),
      buttonLabel: "",
    },
  },
  {
    key: "refund_notification",
    name: "Återbetalning genomförd",
    group: "return",
    footer: "transactional",
    description: "Hel eller delvis återbetalning är genomförd (manuella återbetalningar; Shopify aviserar sina egna).",
    variables: [...COMMON_VARS, "refundAmount"],
    sections: ["intro", "facts", "items", "outro"],
    defaults: {
      subject: "Din återbetalning är genomförd – {{orderNumber}}",
      preheader: "Vi har återbetalat {{refundAmount}}.",
      heading: "Din återbetalning är genomförd",
      introHtml: p("Hej {{firstName}},") + p("Vi har genomfört en återbetalning för din beställning {{orderNumber}}."),
      outroHtml: p("Beroende på din bank eller betalningsleverantör kan det ta några bankdagar innan beloppet syns på ditt konto."),
      buttonLabel: "",
    },
  },
  {
    key: "complaint_received",
    name: "Reklamation mottagen",
    group: "return",
    footer: "transactional",
    description: "Bekräftar reklamationen.",
    variables: [...COMMON_VARS, "caseReference"],
    sections: ["intro", "facts", "items", "outro"],
    defaults: {
      subject: "Vi har tagit emot din reklamation – {{orderNumber}}",
      preheader: "Vi går igenom ditt ärende.",
      heading: "Vi har tagit emot din reklamation",
      introHtml: p("Hej {{firstName}},") + p("Tack för att du hörde av dig. Vi har tagit emot din reklamation för beställning {{orderNumber}} och går igenom den."),
      outroHtml: p("Om du inte redan har gjort det, svara gärna på det här mejlet med bilder som visar felet. Det hjälper oss att hantera ärendet snabbare."),
      buttonLabel: "",
    },
  },
  {
    key: "complaint_info_request",
    name: "Komplettering av reklamation",
    group: "return",
    footer: "transactional",
    description: "Ber om mer information. Meddelandet skrivs vid utskicket (kan formuleras av AI).",
    variables: [...COMMON_VARS, "caseReference", "message"],
    sections: ["intro", "message", "outro"],
    defaults: {
      subject: "Vi behöver lite mer information – {{orderNumber}}",
      preheader: "För att kunna hantera din reklamation.",
      heading: "Vi behöver lite mer information",
      introHtml: p("Hej {{firstName}},"),
      outroHtml: p("Svara direkt på det här mejlet, gärna med bilder bifogade."),
      buttonLabel: "",
    },
  },
  {
    key: "replacement_approved",
    name: "Ersättning godkänd",
    group: "return",
    footer: "transactional",
    description: "En ersättning skickas.",
    variables: [...COMMON_VARS, "caseReference"],
    sections: ["intro", "items", "outro"],
    defaults: {
      subject: "Vi skickar en ersättning – {{orderNumber}}",
      preheader: "Din ersättning är godkänd.",
      heading: "Vi skickar en ersättning",
      introHtml: p("Hej {{firstName}},") + p("Vi har godkänt en ersättning för din beställning {{orderNumber}}. Du får ett mejl med spårningsnummer när den har skickats."),
      outroHtml: "",
      buttonLabel: "",
    },
  },
  {
    key: "replacement_shipped",
    name: "Ersättning skickad",
    group: "return",
    footer: "transactional",
    description: "Ersättningen är skickad.",
    variables: [...COMMON_VARS, "caseReference"],
    sections: ["intro", "tracking", "button", "items", "outro"],
    defaults: {
      subject: "Din ersättning är på väg – {{orderNumber}}",
      preheader: "Ersättningen har skickats.",
      heading: "Din ersättning är på väg",
      introHtml: p("Hej {{firstName}},") + p("Ersättningen för din beställning {{orderNumber}} har skickats."),
      outroHtml: "",
      buttonLabel: "Spåra paketet",
    },
  },
  {
    key: "case_closed",
    name: "Ärende avslutat",
    group: "return",
    footer: "transactional",
    description: "Ärendet är avslutat.",
    variables: [...COMMON_VARS, "caseReference"],
    sections: ["intro", "outro"],
    defaults: {
      subject: "Ditt ärende är avslutat – {{orderNumber}}",
      preheader: "Tack för ditt tålamod.",
      heading: "Ditt ärende är avslutat",
      introHtml: p("Hej {{firstName}},") + p("Vi har nu avslutat ditt ärende {{caseReference}}. Tack för ditt tålamod."),
      outroHtml: p("Om något fortfarande inte stämmer kan du svara på det här mejlet, så öppnar vi ärendet igen."),
      buttonLabel: "",
    },
  },
  // ---------------------------------------------------------------- cart
  {
    key: "abandoned_cart_1",
    name: "Övergiven varukorg 1",
    group: "cart",
    footer: "marketing",
    description: "Första påminnelsen.",
    variables: ["firstName", "storeName", "discountCode", "discountText"],
    sections: ["intro", "items", "button", "notice", "outro"],
    prices: true,
    defaults: {
      subject: "Glömde du något?",
      preheader: "Dina favoriter väntar på dig.",
      heading: "Dina favoriter väntar på dig",
      introHtml: p("Hej {{firstName}},") + p("Du lade några produkter i varukorgen men slutförde inte köpet. Vi har sparat dem åt dig."),
      outroHtml: "",
      buttonLabel: "Gå till varukorgen",
    },
  },
  {
    key: "abandoned_cart_2",
    name: "Övergiven varukorg 2",
    group: "cart",
    footer: "marketing",
    description: "Andra och sista påminnelsen.",
    variables: ["firstName", "storeName", "discountCode", "discountText"],
    sections: ["intro", "items", "button", "notice", "outro"],
    prices: true,
    defaults: {
      subject: "Har du fortfarande något i tankarna?",
      preheader: "Hitta tillbaka till dina favoriter.",
      heading: "Hitta tillbaka till dina favoriter",
      introHtml: p("Hej {{firstName}},") + p("Produkterna du tittade på finns kvar i din varukorg. Har du frågor om storlek, material eller leverans svarar vi gärna."),
      outroHtml: "",
      buttonLabel: "Slutför ditt köp",
    },
  },
  // ---------------------------------------------------------------- post purchase / marketing
  {
    key: "first_purchase",
    name: "Tack för ditt första köp",
    group: "post_purchase",
    footer: "transactional",
    description: "Personligt tack till nya kunder.",
    variables: COMMON_VARS,
    sections: ["intro", "outro"],
    defaults: {
      subject: "Tack för att du valde Jawhara",
      preheader: "Ett tack för ditt första köp.",
      heading: "Tack för att du valde oss",
      introHtml: p("Hej {{firstName}},") + p("Tack för ditt första köp hos Jawhara. Vi hoppas att du kommer att trivas med det du har valt."),
      outroHtml: p("Har du frågor om dina produkter, skötsel eller leverans är det bara att svara på det här mejlet."),
      buttonLabel: "",
    },
  },
  {
    key: "post_delivery_followup",
    name: "Uppföljning efter leverans",
    group: "post_purchase",
    footer: "transactional",
    description: "Kom allt fram som det skulle?",
    variables: COMMON_VARS,
    sections: ["intro", "outro"],
    defaults: {
      subject: "Kom allt fram som det skulle? – {{orderNumber}}",
      preheader: "Vi vill försäkra oss om att du är nöjd.",
      heading: "Kom allt fram som det skulle?",
      introHtml: p("Hej {{firstName}},") + p("Din beställning {{orderNumber}} levererades för några dagar sedan. Vi vill försäkra oss om att allt kom fram som det skulle."),
      outroHtml: p("Om något inte stämmer, svara på det här mejlet så löser vi det."),
      buttonLabel: "",
    },
  },
  {
    key: "review_request",
    name: "Recensionsförfrågan",
    group: "post_purchase",
    footer: "transactional",
    description: "Befintligt recensionssystem.",
    variables: COMMON_VARS,
    sections: ["intro", "items", "outro"],
    defaults: {
      subject: "Hur nöjd är du med din beställning? – {{orderNumber}}",
      preheader: "Berätta vad du tycker.",
      heading: "Vad tycker du?",
      introHtml: p("Hej!") + p("Vi hoppas att du trivs med din beställning. Berätta gärna vad du tycker – det hjälper andra kunder."),
      outroHtml: "",
      buttonLabel: "",
    },
  },
  {
    key: "recommendations",
    name: "Rekommendationer",
    group: "marketing",
    footer: "marketing",
    description: "Produktförslag.",
    variables: ["firstName", "storeName"],
    sections: ["intro", "products", "button", "outro"],
    defaults: {
      subject: "Utvalt för dig",
      preheader: "Produkter som passar till ditt senaste köp.",
      heading: "Utvalt för dig",
      introHtml: p("Hej {{firstName}},") + p("Här är några produkter som passar fint till det du valde senast."),
      outroHtml: "",
      buttonLabel: "Se fler nyheter",
    },
  },
  {
    key: "next_purchase_discount",
    name: "Rabatt på nästa köp",
    group: "marketing",
    footer: "marketing",
    description: "Erbjudande till befintliga kunder.",
    variables: ["firstName", "storeName", "discountCode", "discountText"],
    sections: ["intro", "notice", "button", "outro"],
    defaults: {
      subject: "Ett erbjudande till dig",
      preheader: "{{discountText}}",
      heading: "Ett erbjudande till dig",
      introHtml: p("Hej {{firstName}},") + p("Som tack för ditt senaste köp får du ett erbjudande på din nästa beställning."),
      outroHtml: "",
      buttonLabel: "Handla nu",
    },
  },
  {
    key: "winback",
    name: "Vi saknar dig",
    group: "marketing",
    footer: "marketing",
    description: "Till kunder som inte handlat på länge.",
    variables: ["firstName", "storeName", "discountCode", "discountText"],
    sections: ["intro", "products", "notice", "button", "outro"],
    defaults: {
      subject: "Det var ett tag sedan",
      preheader: "Se vad som är nytt hos Jawhara.",
      heading: "Det var ett tag sedan",
      introHtml: p("Hej {{firstName}},") + p("Det har kommit nya produkter sedan ditt senaste besök. Här är några av dem."),
      outroHtml: "",
      buttonLabel: "Se nyheterna",
    },
  },
  {
    key: "welcome",
    name: "Välkomstmejl",
    group: "marketing",
    footer: "marketing",
    description: "Till nya prenumeranter.",
    variables: ["firstName", "storeName"],
    sections: ["intro", "button", "outro"],
    defaults: {
      subject: "Välkommen till Jawhara",
      preheader: "Tack för att du prenumererar.",
      heading: "Välkommen",
      introHtml: p("Hej {{firstName}},") + p("Tack för att du vill ha nyheter från Jawhara. Vi hör av oss när det finns något nytt att visa."),
      outroHtml: "",
      buttonLabel: "Upptäck kollektionen",
    },
  },
  {
    key: "back_in_stock",
    name: "Åter i lager",
    group: "marketing",
    footer: "transactional",
    description: "Till kunder som bett om att bli meddelade.",
    variables: ["firstName", "productTitle"],
    sections: ["intro", "products", "button", "outro"],
    defaults: {
      subject: "{{productTitle}} finns i lager igen",
      preheader: "Produkten du bevakade finns tillgänglig.",
      heading: "Finns i lager igen",
      introHtml: p("Hej,") + p("Produkten du bad oss bevaka finns nu i lager igen."),
      outroHtml: p("Du får det här mejlet eftersom du bad om att bli meddelad. Vi skickar det bara en gång."),
      buttonLabel: "Se produkten",
    },
  },
  {
    key: "campaign",
    name: "Kampanj",
    group: "marketing",
    footer: "marketing",
    description: "Grundmall för kampanjutskick.",
    variables: ["firstName", "storeName"],
    sections: ["intro", "products", "button", "outro"],
    defaults: {
      subject: "Nyheter från Jawhara",
      preheader: "",
      heading: "Nyheter från Jawhara",
      introHtml: p("Hej {{firstName}},"),
      outroHtml: "",
      buttonLabel: "Handla nu",
    },
  },
  // ---------------------------------------------------------------- support
  {
    key: "support_reply",
    name: "Kundservicesvar",
    group: "support",
    footer: "support",
    description: "Svar från inkorgen. Enkel, personlig layout utan logotyp och sidfot.",
    variables: ["firstName", "subject"],
    sections: ["message"],
    defaults: {
      subject: "Re: {{subject}}",
      preheader: "",
      heading: "",
      introHtml: "",
      outroHtml: "",
      buttonLabel: "",
    },
  },
];

export const TEMPLATE_BY_KEY = new Map(TEMPLATES.map((t) => [t.key, t]));

export function getTemplateDef(key: string): TemplateDef | null {
  return TEMPLATE_BY_KEY.get(key) ?? null;
}

export function shipmentSteps(stage: "ordered" | "shipped" | "in_transit" | "delivered"): { labels: string[]; current: number } {
  return { labels: STEPS, current: { ordered: 0, shipped: 1, in_transit: 2, delivered: 3 }[stage] };
}

function sectionHtml(section: TemplateSection, def: TemplateDef, content: TemplateContent, data: EmailData): string {
  const vars = data.vars;
  switch (section) {
    case "steps":
      return data.steps ? statusSteps(data.steps.labels, data.steps.current) : "";
    case "intro":
      return richText(fillVariables(content.introHtml, vars, "html"));
    case "outro":
      return richText(fillVariables(content.outroHtml, vars, "html"));
    case "message":
      return data.messageText && data.messageText.trim() ? textToHtml(data.messageText).replace(/<p style="margin:0 0 14px;">/g, `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#222222;">`) : "";
    case "notice":
      return data.noticeHtml ? notice(data.noticeHtml) : "";
    case "facts": {
      const kv = keyValue(data.facts ?? []);
      return kv ? panel(kv, { title: data.factsTitle }) : "";
    }
    case "tracking":
      return trackingCard(data.shipments ?? []);
    case "button":
      return button(fillVariables(content.buttonLabel, vars, "text"), data.buttonUrl ?? null);
    case "items":
      return data.items?.length ? itemsTable(data.items, { showPrice: !!def.prices }) : "";
    case "totals":
      return data.totals?.length ? totalsBlock(data.totals) : "";
    case "remaining":
      return data.remainingItems?.length ? subheading(data.remainingTitle ?? "Skickas separat") + itemsTable(data.remainingItems, { imageSize: 56 }) : "";
    case "address":
      return addressBlock("Leveransadress", data.shippingAddress);
    case "products":
      return productGrid(data.products ?? []);
  }
}

/**
 * Renders one e-mail. Returns an `error` instead of HTML when the result would be broken (a
 * placeholder left unfilled, an empty value or a dead link) -- the caller then skips the send.
 */
export function renderTemplate(
  def: TemplateDef,
  content: TemplateContent,
  data: EmailData,
  opts: { testBanner?: string | null; unsubscribeUrl?: string | null; marketingReason?: string | null } = {}
): RenderedEmail & { error: string | null } {
  const vars: TemplateVars = { storeName: "Jawhara", ...data.vars };
  const d = { ...data, vars };
  const subject = (data.subjectOverride ?? fillVariables(content.subject, vars, "text")).replace(/\s+/g, " ").trim();
  const preheader = fillVariables(content.preheader, vars, "text").trim();
  const headingText = (data.headingOverride ?? fillVariables(content.heading, vars, "text")).trim();
  const body = [headingText ? headingBlock(headingText) : "", ...def.sections.map((s) => sectionHtml(s, def, content, d))].filter(Boolean).join("\n");
  const html = emailDocument({
    preheader,
    bodyHtml: body,
    footer: def.footer,
    unsubscribeUrl: opts.unsubscribeUrl ?? data.unsubscribeUrl ?? null,
    marketingReason: opts.marketingReason,
    testBanner: opts.testBanner,
  });
  const text = htmlToText(html);
  let error = assertCleanOutput(html, subject);
  if (!subject) error = error ?? "Ämnesrad saknas";
  if (def.footer === "marketing" && !(opts.unsubscribeUrl ?? data.unsubscribeUrl)) error = error ?? "Avregistreringslänk saknas i marknadsföringsmejl";
  return { subject, html, text, preheader, error };
}

/** Renders a plain-text support reply in the support layout (no logo, no footer). */
export function renderSupportReply(text: string, subject: string): RenderedEmail {
  const def = TEMPLATE_BY_KEY.get("support_reply")!;
  const r = renderTemplate(def, def.defaults, { vars: { subject }, messageText: text, subjectOverride: subject });
  return { subject: r.subject, html: r.html, text: text.trim(), preheader: "" };
}

export function escapeForPreview(s: string): string {
  return escapeHtml(s);
}
