/**
 * 3D size guide -- the product-data side (no three.js here, so this is safe to import from server
 * components and costs nothing in the product page's own bundle).
 *
 * Turns a product's existing data into a `BagSizeSpec` (real width/height/depth in cm + a generic
 * bag shape), or `null` when the product's real measurements can't be read unambiguously. Nothing
 * is ever invented: no spec -> no "Se väskans storlek i 3D" button.
 *
 * Where the measurements come from, in priority order:
 *   1. A product tag `3d-matt:<bredd>x<höjd>x<djup>` (cm, "," or "." decimals), e.g.
 *      `3d-matt:29x21x14`. Lets the shop fix a product whose description is ambiguous, or add one
 *      whose description has no measurements, from admin (Produkter -> Taggar) without a code change.
 *   2. The description's "Mått:" line, ONLY when it labels all three as Bredd, Höjd and Djup
 *      (206 of 260 active bags as of 2026-12-19, e.g. "Mått: Bredd: 25,5 cm × Höjd: 20 cm × Djup:
 *      6,5 cm"). Lines that use "Längd" are skipped on purpose: the real catalog uses "Längd" for
 *      different axes on different products ("Längd 29 cm, Bredd 14 cm, Höjd 21 cm" where Bredd is
 *      clearly the depth, vs. "Längd 18 cm, Bredd 25 cm" where Längd is the height), so reading them
 *      would mean guessing.
 *
 * Shape: a `3d-typ:<shape>` tag wins (tote | handvaska | axelvaska | crossbody | kuvertvaska),
 * otherwise the bag noun in the product's own description ("shoppingväska" -> tote, "axelväska" ->
 * shoulder, "kameraväska" -> crossbody, ...), otherwise a size-based fallback. The shape only picks
 * which generic model is drawn and how it's carried -- the size always comes from the real numbers.
 */

export type BagShape = "tote" | "handbag" | "shoulder" | "crossbody" | "clutch";
export type CarryMode = "hand" | "shoulder" | "crossbody";

export type BagSizeSpec = {
  widthCm: number;
  heightCm: number;
  depthCm: number;
  shape: BagShape;
  /** Description says "Axelrem: Medföljer" (or the shape implies a strap). */
  hasStrap: boolean;
  /** Carry modes offered in the viewer, default first. */
  carryModes: CarryMode[];
  /** Surface the generic model is rendered with (from the "Material:" line; leather by default). */
  material: BagMaterial;
  /** The shoulder/crossbody strap is a metal chain ("kedjerem", "guldfärgad kedja"). */
  chain?: "gold" | "silver";
  source: "tag" | "description";
};

export type BagMaterial = "leather" | "fabric";

const FABRIC_RE = /canvas|denim|linne|tyg|jacquard|bomull|nylon|polyester|päls|teddy|filt|ull\b|stickad|virkad|sammet|manchester|tweed/i;

/** "Material: Canvas" -> fabric, any leather/PU/unknown -> leather. Prose is only a fallback. */
function materialFrom(lines: string[], prose: string): BagMaterial {
  const line = lines.find((l) => /^Material\s*:/i.test(l));
  if (line) return FABRIC_RE.test(line.replace(/^Material\s*:\s*/i, "")) && !/läder/i.test(line) ? "fabric" : "leather";
  return /\bi [^.]*?(canvas|denim|linne|jacquard|nylon)/i.test(prose) ? "fabric" : "leather";
}

export const BAG_SHAPE_LABEL: Record<BagShape, string> = {
  tote: "Tote / shoppingväska",
  handbag: "Handväska",
  shoulder: "Axelväska",
  crossbody: "Crossbody",
  clutch: "Kuvertväska / clutch",
};

export const CARRY_MODE_LABEL: Record<CarryMode, string> = {
  hand: "I handen",
  shoulder: "På axeln",
  crossbody: "Crossbody",
};

const TAG_SHAPES: Record<string, BagShape> = {
  tote: "tote",
  shoppingvaska: "tote",
  handvaska: "handbag",
  handbag: "handbag",
  axelvaska: "shoulder",
  shoulder: "shoulder",
  crossbody: "crossbody",
  kuvertvaska: "clutch",
  kuvert: "clutch",
  clutch: "clutch",
};

/** Template suffixes whose products are bags (same list lib/campaign.ts uses for bag pages). */
export const BAG_TEMPLATE_SUFFIXES = ["vaskor", "erbjudande-vaskor", "gift-sets"] as const;

// Physically plausible bounds for a bag, cm. Outside these a parsed number is far more likely a
// data-entry slip (mm typed as cm, a missing decimal comma) than a real bag -- better no 3D view
// than a wildly wrong one.
const MIN_CM = 1;
const MAX_CM = 90;

function decodeEntities(s: string): string {
  return s
    .replace(/&times;|&#215;/gi, "×")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/** Plain text lines of a product description, split on paragraphs and <br>. */
function descriptionLines(html: string): string[] {
  return decodeEntities(html.replace(/<\/p>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function toCm(value: string, unit: string | undefined): number | null {
  const n = Number(value.replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const cm = unit && unit.toLowerCase() === "mm" ? n / 10 : n;
  return cm >= MIN_CM && cm <= MAX_CM ? cm : null;
}

/**
 * Reads "Bredd/Höjd/Djup" from a "Mått:" value. Returns null unless all three are present exactly
 * once, or the line is one of the "Längd" forms below with three measures.
 */
export function parseMattValue(value: string): { widthCm: number; heightCm: number; depthCm: number } | null {
  const re = /(Bredd|Höjd|Djup|Längd)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(cm|mm)?/gi;
  const found: Record<string, number> = {};
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    const key = m[1].toLowerCase();
    if (key in found) return null; // the same axis twice -> can't tell which is right
    const cm = toCm(m[2], m[3]);
    if (cm == null) return null;
    found[key] = cm;
  }
  if (found["längd"] != null) return fromLength(found["längd"], found["bredd"], found["höjd"], found["djup"]);
  if (found["bredd"] == null || found["höjd"] == null || found["djup"] == null) return null;
  return { widthCm: found["bredd"], heightCm: found["höjd"], depthCm: found["djup"] };
}

/**
 * The catalogue's "Längd" lines name the other axes differently from product to product, but with
 * three measures they can still be read: Längd is the bag's length across the front (its width,
 * the longest of the three). With Höjd given, the remaining measure is the depth ("Längd 29 cm,
 * Bredd 14 cm, Höjd 21 cm"); with Bredd and Djup, the larger is the height and the smaller the
 * depth ("Längd 22 cm, Bredd 7 cm, Djup 14 cm": a Kelly-type bag is never deeper than it is tall).
 * Two measures ("Längd 18 cm, Bredd 25 cm") leave the depth unknown, and it is never guessed.
 */
function fromLength(length: number, bredd?: number, hojd?: number, djup?: number): { widthCm: number; heightCm: number; depthCm: number } | null {
  let dims: { widthCm: number; heightCm: number; depthCm: number } | null = null;
  if (hojd != null && (bredd == null) !== (djup == null)) dims = { widthCm: length, heightCm: hojd, depthCm: (bredd ?? djup)! };
  else if (hojd == null && bredd != null && djup != null) dims = { widthCm: length, heightCm: Math.max(bredd, djup), depthCm: Math.min(bredd, djup) };
  if (!dims || dims.widthCm < dims.heightCm || dims.widthCm < dims.depthCm) return null;
  return dims;
}

function parseTagDimensions(tags: string[]): { widthCm: number; heightCm: number; depthCm: number } | null {
  for (const raw of tags) {
    const m = raw.trim().match(/^3d-matt\s*:\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(cm|mm)?$/i);
    if (!m) continue;
    const w = toCm(m[1], m[4]);
    const h = toCm(m[2], m[4]);
    const d = toCm(m[3], m[4]);
    if (w != null && h != null && d != null) return { widthCm: w, heightCm: h, depthCm: d };
  }
  return null;
}

function parseTagShape(tags: string[]): BagShape | null {
  for (const raw of tags) {
    const m = raw.trim().toLowerCase().match(/^3d-typ\s*:\s*(.+)$/);
    if (!m) continue;
    const key = m[1].normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
    if (TAG_SHAPES[key]) return TAG_SHAPES[key];
  }
  return null;
}

// Bag nouns as the real descriptions write them, mapped to a generic shape. The earliest match in
// the text wins, because the descriptions lead with the bag itself ("Liten shoppingväska ... med
// lång axelrem och en tillhörande pung") and mention accessories later.
const SHAPE_KEYWORDS: [RegExp, BagShape][] = [
  [/shoppingväska|shoppingmodell|tote|resväska|weekendväska|strandväska/, "tote"],
  [/kuvertväska|kuvert|clutch|pochette|plånboksväska|aftonväska|necessär|sminkväska/, "clutch"],
  [/crossbody|kameraväska|messengerväska|kedjeväska|midjeväska|bältesväska|telefonväska/, "crossbody"],
  [/axelväska|sadelformad|sadelväska|baguette|hobo/, "shoulder"],
  [/handväska|hinkväska|bowlingväska|top handle/, "handbag"],
];

function shapeFromText(text: string): BagShape | null {
  const t = text.toLowerCase();
  let best: { idx: number; shape: BagShape } | null = null;
  for (const [re, shape] of SHAPE_KEYWORDS) {
    const m = t.match(re);
    if (m && m.index != null && (!best || m.index < best.idx)) best = { idx: m.index, shape };
  }
  return best?.shape ?? null;
}

/**
 * A strap or chain to wear the bag by, as the prose describes it ("kedjerem", "guldfärgad kedja",
 * "avtagbar rem", "bred axelrem"). A "dragkedja" (zip) is not one; nor are a tote's "läderremmar".
 */
const STRAP_PROSE_RE = /axelrem|axelband|kedjerem|\bkedja\b|\bkedjan\b|\brem\b|\bremmen\b/;
const HANDLE_PROSE_RE = /handtag/;

/**
 * A chain strap: "kedjerem", or a chain with no separate strap mentioned ("guldfärgad kedja",
 * "tunn kedja"). A chain that is only the handle ("kedja som handtag") or that comes alongside a
 * leather strap ("handtag, kedja och avtagbar rem") isn't the strap that goes over the shoulder.
 */
function chainFrom(prose: string): "gold" | "silver" | undefined {
  const chain = /kedjerem|kedjebälte/.test(prose) || (/\bkedja\b/.test(prose) && !/kedja som handtag/.test(prose) && !/(?<!kedje)rem(men)?\b|axelband/.test(prose));
  if (!chain) return undefined;
  return /silver/.test(prose) && !/guld/.test(prose) ? "silver" : "gold";
}

/** Size-only fallback for descriptions with no bag noun (only "Material/Mått/Axelrem" lines). */
function shapeFromSize(w: number, h: number, d: number, hasStrap: boolean, hasHandle: boolean): BagShape {
  if (w >= 35 || h >= 30) return "tote";
  // A flat bag is only a hand-held clutch if nothing says otherwise: with a strap, chain or handle it
  // is a flat shoulder bag (a pochette worn under the arm), never a wallet held in the palm.
  if (d <= 4) return hasStrap || hasHandle ? "shoulder" : "clutch";
  // A bag with a handle on top ("handtag och kedja") is carried by it, and by the strap if it has one.
  if (hasHandle) return "handbag";
  if (hasStrap && w <= 24 && h <= 16) return "crossbody";
  if (hasStrap) return "shoulder";
  return "handbag";
}

function carryModesFor(shape: BagShape, hasStrap: boolean, widthCm: number): CarryMode[] {
  switch (shape) {
    case "tote":
      // Small "shoppingväskor" (Klara, 17,5 cm) are carried by hand first; full-size totes on the shoulder.
      if (widthCm < 30) return hasStrap ? ["hand", "shoulder", "crossbody"] : ["hand", "shoulder"];
      return ["shoulder", "hand"];
    case "handbag":
      return hasStrap ? ["hand", "shoulder", "crossbody"] : ["hand"];
    case "shoulder":
      // Only a strap long enough to cross the body is shown crossbody; a short handle (a pochette
      // worn under the arm) is only worn on the shoulder.
      return hasStrap ? ["shoulder", "crossbody"] : ["shoulder"];
    case "crossbody":
      return ["crossbody", "shoulder"];
    case "clutch":
      return hasStrap ? ["hand", "shoulder", "crossbody"] : ["hand"];
  }
}

export function getBagSizeSpec(product: {
  title?: string | null;
  descriptionHtml: string | null;
  tags?: string[] | null;
  templateSuffix?: string | null;
}): BagSizeSpec | null {
  const tags = product.tags ?? [];
  const tagDims = parseTagDimensions(tags);
  const isBagTemplate = (BAG_TEMPLATE_SUFFIXES as readonly string[]).includes(product.templateSuffix ?? "");
  // Only bags get the guide automatically; any other product only via an explicit 3d-matt tag.
  if (!isBagTemplate && !tagDims) return null;

  const lines = product.descriptionHtml ? descriptionLines(product.descriptionHtml) : [];
  let dims = tagDims;
  let source: BagSizeSpec["source"] = "tag";
  if (!dims) {
    const mattLine = lines.find((l) => /^Mått\s*:/i.test(l));
    dims = mattLine ? parseMattValue(mattLine.replace(/^Mått\s*:\s*/i, "")) : null;
    source = "description";
  }
  if (!dims) return null;

  const prose = lines.filter((l) => !/^[A-ZÅÄÖ][a-zåäö]+\s*:/.test(l)).join(" ");
  const proseLc = prose.toLowerCase();
  const hasStrap = lines.some((l) => /^Axelrem\s*:\s*(medföljer|ja|ingår)/i.test(l)) || STRAP_PROSE_RE.test(proseLc);
  const tagShape = parseTagShape(tags);
  // A handle drop in the measurements ("Mått: Längd 29 cm, …, Handtag 13 cm") is a handle too.
  const hasHandle = HANDLE_PROSE_RE.test(proseLc) || lines.some((l) => /^Mått\s*:.*\bhandtag\b/i.test(l));
  let shape =
    tagShape ?? shapeFromText(prose) ?? shapeFromText(product.title ?? "") ?? shapeFromSize(dims.widthCm, dims.heightCm, dims.depthCm, hasStrap, hasHandle);
  // "Plånboksväska", "kuvertväska" etc. on a chain or strap are worn on the shoulder, not held like
  // a wallet: show them as the flat flap bags they are. (An explicit 3d-typ tag always wins.)
  if (!tagShape && shape === "clutch" && hasStrap) shape = "shoulder";

  // An "axelväska" or crossbody bag has a strap even when no line says so; a flat bag that is only
  // a shoulder bag because of its handle (see shapeFromSize) doesn't.
  const strap = hasStrap || shape === "crossbody" || (shape === "shoulder" && !(dims.depthCm <= 4 && !hasStrap && !shapeFromText(prose) && !tagShape));
  const spec: BagSizeSpec = { ...dims, shape, hasStrap: strap, carryModes: carryModesFor(shape, strap, dims.widthCm), material: materialFrom(lines, prose), source };
  const chain = chainFrom(proseLc);
  if (chain) spec.chain = chain;
  return spec;
}

/** "25,5 cm" -- Swedish decimal comma, no trailing ",0". */
export function formatCm(cm: number): string {
  const rounded = Math.round(cm * 10) / 10;
  return `${String(rounded).replace(".", ",")} cm`;
}
