/**
 * Reads tracking numbers out of free text pasted on admin → Ordrar → Spårningsnummer and decides
 * which product of which order each number belongs to. It only FILLS IN the fields on the page:
 * nothing is saved until the person has looked at the result and pressed save (and seen the
 * summary). Pure, client-safe; tested in tests/fulfillment/parse-tracking-text.test.ts.
 *
 * Understood, in any mix, one or several per line:
 *   #9010189 ZS29441138299                     -> every product of the order still without a number
 *   SE112739 / 112739                          -> orders with a store prefix (#SE112739)
 *   9010189: väska ZS111111111, plånbok 4PX…CN  -> by product words (title/colour)
 *   #9010189 ZS111111111 ZS222222222            -> in product order
 *   #9010189                                    -> an order on its own line applies to the
 *   väska ZS111111111                              lines below it, until the next order
 */

export type ParseOrder = { orderNumber: string; items: { id: string; title: string; variant: string | null; needsTracking: boolean }[] };

export type ParseWarning =
  | { kind: "unknown_order"; value: string }
  | { kind: "no_order"; value: string }
  | { kind: "extra_number"; value: string; orderNumber: string }
  | { kind: "unassigned"; orderNumber: string; count: number };

export type ParseResult = { assignments: { orderItemId: string; trackingNumber: string }[]; warnings: ParseWarning[]; numbersFound: number };

const STOP_WORDS = new Set([
  "order", "ordern", "ordernummer", "nr", "nummer", "sparning", "sparningsnummer", "tracking", "track", "och", "for", "till", "med", "den", "det",
  "produkt", "produkten", "paket", "paketet", "st", "pcs", "the", "and", "orderno", "no",
]);

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const digitsOf = (orderNumber: string) => orderNumber.replace(/^#/, "").toUpperCase();

// Order references that are not in the list: digits (9010189) or a short store prefix (SE112739).
const ORDER_LIKE = /^(\d{4,9}|[A-Z]{1,3}\d{4,8})$/;

function isTrackingToken(tok: string): boolean {
  const s = tok.toUpperCase();
  if (!/^[A-Z0-9]{10,40}$/.test(s)) return false;
  const digits = (s.match(/\d/g) ?? []).length;
  if (/^\d+$/.test(s)) return s.length >= 10;
  return digits >= 5;
}

type Token = { kind: "order"; value: string; known: boolean } | { kind: "tracking"; value: string } | { kind: "word"; value: string };

function tokenize(line: string, known: Set<string>, byNumericTail: Map<string, string>): Token[] {
  const raw = line.split(/[\s,;:|()\[\]{}=→>\/，：；。、]+/).filter(Boolean);
  const out: Token[] = [];
  for (const r of raw) {
    const hash = r.startsWith("#");
    const bare = r.replace(/^#+/, "").replace(/[.!?]+$/, "");
    if (!bare) continue;
    const upper = bare.toUpperCase();
    if (known.has(upper)) out.push({ kind: "order", value: upper, known: true });
    else if (/^\d{4,9}$/.test(upper) && byNumericTail.has(upper)) out.push({ kind: "order", value: byNumericTail.get(upper)!, known: true });
    else if (hash && /^[A-Z0-9-]{3,20}$/i.test(bare)) out.push({ kind: "order", value: upper, known: false });
    else if (ORDER_LIKE.test(upper)) out.push({ kind: "order", value: upper, known: false });
    else if (isTrackingToken(bare)) out.push({ kind: "tracking", value: upper });
    else {
      const w = fold(bare).replace(/[^a-z0-9]/g, "");
      if (w.length >= 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w)) out.push({ kind: "word", value: w });
    }
  }
  return out;
}

function score(hint: string[], item: { title: string; variant: string | null }): number {
  const words = fold(`${item.title} ${item.variant ?? ""}`).split(/[^a-z0-9]+/).filter(Boolean);
  let s = 0;
  for (const h of hint) {
    if (words.some((w) => w === h || (h.length >= 3 && (w.startsWith(h) || h.startsWith(w) && w.length >= 3)))) s += 1;
  }
  return s;
}

export function parseTrackingText(text: string, orders: ParseOrder[]): ParseResult {
  const byDigits = new Map(orders.map((o) => [digitsOf(o.orderNumber), o]));
  const known = new Set(byDigits.keys());
  // "112739" for #SE112739, when only one order in the list has that number.
  const tails = new Map<string, string[]>();
  for (const k of known) {
    const tail = k.replace(/^[A-Z]+/, "");
    if (tail !== k && /^\d+$/.test(tail)) tails.set(tail, [...(tails.get(tail) ?? []), k]);
  }
  const byNumericTail = new Map([...tails].filter(([, ks]) => ks.length === 1).map(([tail, ks]) => [tail, ks[0]]));
  const warnings: ParseWarning[] = [];
  // Per order, in order of appearance: each number with the words that describe it.
  const found = new Map<string, { trackingNumber: string; hint: string[] }[]>();
  let numbersFound = 0;
  let current: ParseOrder | null = null;
  let currentUnknown: string | null = null;

  for (const line of String(text ?? "").split(/\r?\n/)) {
    const tokens = tokenize(line, known, byNumericTail);
    if (!tokens.length) continue;
    const pending: { trackingNumber: string; hint: string[] }[] = [];
    let words: string[] = [];
    for (const tok of tokens) {
      if (tok.kind === "order") {
        if (tok.known) {
          current = byDigits.get(tok.value)!;
          currentUnknown = null;
        } else {
          current = null;
          currentUnknown = tok.value;
          if (!warnings.some((w) => w.kind === "unknown_order" && w.value === `#${tok.value}`)) warnings.push({ kind: "unknown_order", value: `#${tok.value}` });
        }
        words = [];
      } else if (tok.kind === "word") {
        words.push(tok.value);
      } else {
        numbersFound += 1;
        if (!current) {
          if (!currentUnknown) warnings.push({ kind: "no_order", value: tok.value });
          continue;
        }
        const entry = { trackingNumber: tok.value, hint: words };
        pending.push(entry);
        const list = found.get(current.orderNumber) ?? [];
        list.push(entry);
        found.set(current.orderNumber, list);
        words = [];
      }
    }
    // Words after the last number on a line describe that number ("ZS123 väska").
    const last = pending[pending.length - 1];
    if (last && !last.hint.length && words.length) last.hint = words;
  }

  const assignments: ParseResult["assignments"] = [];
  for (const order of orders) {
    const numbers = found.get(order.orderNumber);
    if (!numbers?.length) continue;
    const open = order.items.filter((i) => i.needsTracking);
    const candidates = open.length ? open : order.items;
    const assigned = new Map<string, string>();
    const unmatched: string[] = [];

    for (const n of numbers) {
      if (!n.hint.length) {
        unmatched.push(n.trackingNumber);
        continue;
      }
      let best: (typeof candidates)[number] | null = null;
      let bestScore = 0;
      for (const item of candidates) {
        if (assigned.has(item.id)) continue;
        const s = score(n.hint, item);
        if (s > bestScore) {
          best = item;
          bestScore = s;
        }
      }
      if (best) assigned.set(best.id, n.trackingNumber);
      else unmatched.push(n.trackingNumber);
    }

    const rest = candidates.filter((i) => !assigned.has(i.id));
    if (unmatched.length === 1 && assigned.size === 0) {
      // One number for the order: one package with everything still waiting for a number.
      for (const item of rest) assigned.set(item.id, unmatched[0]);
    } else {
      unmatched.forEach((num, idx) => {
        if (rest[idx]) assigned.set(rest[idx].id, num);
        else warnings.push({ kind: "extra_number", value: num, orderNumber: order.orderNumber });
      });
      const left = rest.length - unmatched.length;
      if (left > 0 && open.length) warnings.push({ kind: "unassigned", orderNumber: order.orderNumber, count: left });
    }
    for (const item of order.items) {
      const num = assigned.get(item.id);
      if (num) assignments.push({ orderItemId: item.id, trackingNumber: num });
    }
  }
  return { assignments, warnings, numbersFound };
}
