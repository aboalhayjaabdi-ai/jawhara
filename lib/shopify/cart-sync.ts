import { after } from "next/server";
import { supabaseService } from "@/lib/supabase/service-client";
import { isVariantAvailable } from "@/lib/inventory";
import { ATTR_CONTENTS, MANAGED_ATTRIBUTE_KEYS } from "@/lib/marketing/cart-tracking-attributes";
import {
  StorefrontConfigError,
  cartCreate,
  cartDiscountCodesUpdate,
  cartGet,
  cartLinesAdd,
  cartLinesRemove,
  cartAttributesUpdate,
  cartBatch,
  type CartBatchOp,
  type CartLineInput,
  type CartUserError,
  type StorefrontCart,
} from "@/lib/shopify/storefront";
import { activeStore, ID_COLUMNS, type StoreKey } from "@/lib/shopify/stores";
import { GIFT_ATTR_ITEM, GIFT_ATTR_VARIANT, giftLineVariantGid, giftVariantIdFromAttributes } from "@/lib/shopify/gift-line";
import { computeCheckoutTotals } from "@/lib/discounts";
import { saveCheckoutAttribution, trackingGoesOnCart } from "@/lib/marketing/checkout-attribution";
import { normalizeVariantTitle } from "@/lib/variant-title";

// The browser keeps the Shopify cart id between visits (localStorage). Carts are per store, so each
// store's cart ids reach the browser with that store's prefix ("new:<gid>", "s3:<gid>"); legacy carts
// keep their bare gid exactly as before. A cart id from another store is simply ignored (a fresh
// cart is made in the active store on the next sync), so a store switch or rollback never sends one
// store's cart id to another store's API.
const CART_PREFIX: Record<StoreKey, string> = { legacy: "", new: "new:", store3: "s3:" };

function storeOfCartId(clientCartId: string): StoreKey {
  if (clientCartId.startsWith(CART_PREFIX.new)) return "new";
  if (clientCartId.startsWith(CART_PREFIX.store3)) return "store3";
  return "legacy";
}

function decodeCartId(clientCartId: string | null): string | null {
  if (!clientCartId) return null;
  const store = activeStore();
  if (storeOfCartId(clientCartId) !== store) return null;
  return clientCartId.slice(CART_PREFIX[store].length);
}

function encodeCartId(cartId: string): string {
  return CART_PREFIX[activeStore()] + cartId;
}

export type ShopifyCartSyncLine = { variantId: string; qty: number };

export type ShopifyCartSyncResult = {
  // null when there is nothing to sync yet, or sync failed outright (caller should retry with
  // the same shopifyCartId it already had -- this function never invents a cart id it can't
  // confirm exists).
  shopifyCartId: string | null;
  // Shopify's hosted checkout page for this exact cart (Phase 3) -- null under the same
  // conditions as shopifyCartId, plus whenever the API route decides checkout isn't enabled yet
  // (see app/api/shopify-cart/sync/route.ts; this function itself doesn't gate on that).
  checkoutUrl: string | null;
  // Phase 4: Shopify's own computed total for this exact cart (after its native discounts,
  // before shipping/tax -- neither is ever added at the cart stage, only at real checkout), in
  // SEK as a plain number. Null whenever shopifyCartId is. Compared against Jawhara's own total
  // (computeCheckoutTotals) by the caller (components/cart/cart-provider.tsx's goToCheckout) as
  // the price-parity guard the Phase 4 spec requires -- this module only ever reports the number,
  // it never decides whether a mismatch should block anything.
  shopifyTotal: number | null;
  // Phase 4: whether the discount code the caller passed in (if any) is one Shopify's cart
  // considers applicable to its current contents. False (not simply absent) is the signal a
  // dead/expired/out-of-scope code gives -- Shopify never errors the mutation itself for that.
  discountCodeApplicable: boolean | null;
  // Swedish, customer-safe messages -- never raw Shopify/GraphQL error text.
  warnings: string[];
};

function describeUserErrors(errors: CartUserError[]): string[] {
  return errors
    .filter((e) => e.message)
    .map(() => "Ett lagerproblem upptäcktes för en vara i varukorgen. Mängden kan ha justerats.");
}

function describeDiscountCodeErrors(errors: CartUserError[]): string[] {
  return errors.filter((e) => e.message).map(() => "Rabattkoden kunde inte tillämpas i Shopify-varukorgen.");
}

type VariantRow = {
  id: string;
  // The active store's variant GID, read from whichever column belongs to it (see ID_COLUMNS;
  // aliased to this name in the select so the rest of this file is store-agnostic).
  // Full "gid://shopify/ProductVariant/<id>" -- NOT the legacy `shopify_id` column (just the bare
  // numeric tail, and stale after the store's product/variant ids were regenerated). This is the
  // column the Phase 2 spec actually named, already backfilled and verified 100% current against
  // live Shopify -- see the Phase 2 follow-up investigation for how that was confirmed.
  shopify_variant_id: string | null;
  inventory_quantity: number;
  inventory_tracked: boolean;
  inventory_policy: string | null;
  product_id: string;
  title: string | null;
  products: { status: string; title: string } | { status: string; title: string }[] | null;
};

/** Shopify cart lines this sync wants, keyed by lineKey (merchandiseId, plus the chosen piece for
 * a gift line -- several gift lines share the gift product's one variant). */
type DesiredLines = Map<string, CartLineInput>;

function lineKey(merchandiseId: string, attributes?: { key: string; value: string }[]): string {
  const giftOf = giftVariantIdFromAttributes(attributes);
  return giftOf ? `${merchandiseId}|${giftOf}` : merchandiseId;
}

function productOf(row: VariantRow): { status: string; title: string } | null {
  if (!row.products) return null;
  return Array.isArray(row.products) ? row.products[0] ?? null : row.products;
}

/**
 * Resolves the Jawhara (Supabase) cart lines into the Shopify merchandise lines we're actually
 * allowed to put in a Storefront cart, re-deriving availability from Supabase exactly like
 * computeCheckoutTotals does (lib/discounts.ts) -- never trusts the qty the client asked for
 * once it exceeds real stock. Lines that can't map to Shopify at all (not yet synced, product
 * no longer active) are dropped with a warning instead of ever reaching the Storefront API.
 */
async function resolveDesiredLines(
  lines: ShopifyCartSyncLine[],
  discountCode: string | null
): Promise<{ desired: DesiredLines; contents: Map<string, number>; warnings: string[] }> {
  const warnings: string[] = [];
  const desired: DesiredLines = new Map();
  // Jawhara products.id -> quantity, for the _jw_contents cart attribute (Meta content_ids).
  const contents = new Map<string, number>();
  if (lines.length === 0) return { desired, contents, warnings };

  // Which unit of the bag gift offer is free (further down) depends only on the cart lines, so its
  // pricing runs alongside the variant lookup instead of after it. The handler attached here only
  // keeps an early return below from leaving the promise unobserved; the await further down still
  // throws exactly as before if it fails.
  const giftGid = giftLineVariantGid();
  const giftTotals = giftGid ? computeCheckoutTotals(lines, discountCode) : null;
  giftTotals?.catch(() => {});

  const variantIds = [...new Set(lines.map((l) => l.variantId))];
  const { data, error } = await supabaseService
    .from("product_variants")
    .select(`id, shopify_variant_id:${ID_COLUMNS[activeStore()].variant}, inventory_quantity, inventory_tracked, inventory_policy, product_id, title, products!inner(status, title)`)
    .in("id", variantIds);

  if (error || !data) {
    warnings.push("Kunde inte kontrollera varukorgen mot Shopify just nu.");
    return { desired, contents, warnings };
  }

  const rowById = new Map((data as unknown as VariantRow[]).map((r) => [r.id, r]));
  let droppedUnmapped = false;
  let clamped = false;

  for (const line of lines) {
    const row = rowById.get(line.variantId);
    const product = row ? productOf(row) : null;
    if (!row || !product || product.status !== "active") {
      droppedUnmapped = true;
      continue;
    }
    if (!row.shopify_variant_id) {
      droppedUnmapped = true;
      continue;
    }

    let qty = line.qty;
    const available = isVariantAvailable(
      {
        productStatus: product.status,
        inventoryTracked: row.inventory_tracked,
        inventoryPolicy: row.inventory_policy,
        inventoryQuantity: row.inventory_quantity,
      },
      qty
    );
    if (!available) {
      if (row.inventory_tracked && row.inventory_policy !== "CONTINUE" && row.inventory_quantity > 0) {
        qty = row.inventory_quantity;
        clamped = true;
      } else {
        droppedUnmapped = true;
        continue;
      }
    }

    const merchandiseId = row.shopify_variant_id;
    desired.set(merchandiseId, { merchandiseId, quantity: (desired.get(merchandiseId)?.quantity ?? 0) + qty });
    contents.set(row.product_id, (contents.get(row.product_id) ?? 0) + qty);
  }

  // The free piece of the bag gift offer goes to Shopify as a 0 kr gift line, not as the real
  // jewelry (see lib/shopify/gift-line.ts). Which unit is the gift comes from the same calculation
  // the Jawhara cart shows (lib/discounts.ts).
  if (giftGid && giftTotals && desired.size > 0) {
    const totals = await giftTotals;
    const giftOfferIds = new Set(totals.promoProgress.filter((p) => p.shape === "split").map((p) => p.discountId));
    const giftVariantIds = totals.appliedDiscounts.filter((a) => giftOfferIds.has(a.discountId)).flatMap((a) => a.freeVariantIds ?? []);
    for (const variantId of giftVariantIds) {
      const row = rowById.get(variantId);
      const real = row?.shopify_variant_id ? desired.get(row.shopify_variant_id) : undefined;
      if (!row || !real || real.quantity < 1) continue;
      if (real.quantity === 1) desired.delete(real.merchandiseId);
      else real.quantity -= 1;
      const product = productOf(row);
      const name = [product?.title, normalizeVariantTitle(row.title)].filter(Boolean).join(" – ");
      const attributes = [
        { key: GIFT_ATTR_ITEM, value: name },
        { key: GIFT_ATTR_VARIANT, value: row.id },
      ];
      const key = lineKey(giftGid, attributes);
      const existing = desired.get(key);
      if (existing) existing.quantity += 1;
      else desired.set(key, { merchandiseId: giftGid, quantity: 1, attributes });
    }
  }

  if (droppedUnmapped) warnings.push("En eller flera varor kunde inte synkroniseras med Shopify.");
  if (clamped) warnings.push("Mängden för en vara justerades till tillgängligt lager.");

  return { desired, contents, warnings };
}

/** Meta tracking attributes (see lib/marketing/cart-tracking-attributes.ts) plus the cart's
 * content ids, merged over any attribute this module doesn't manage so nothing else is lost
 * (cartAttributesUpdate replaces the whole list). Returns null when nothing would change. */
function desiredAttributes(
  current: { key: string; value: string }[],
  tracking: Record<string, string>,
  contents: Map<string, number>
): { key: string; value: string }[] | null {
  const next = new Map<string, string>();
  for (const a of current) if (!MANAGED_ATTRIBUTE_KEYS.includes(a.key)) next.set(a.key, a.value);
  for (const [key, value] of Object.entries(tracking)) next.set(key, value);
  if (contents.size > 0) next.set(ATTR_CONTENTS, [...contents.entries()].map(([id, qty]) => `${id}:${qty}`).join(","));
  const nextList = [...next.entries()].map(([key, value]) => ({ key, value }));
  const sameSize = nextList.length === current.length;
  const currentMap = new Map(current.map((a) => [a.key, a.value]));
  if (sameSize && nextList.every((a) => currentMap.get(a.key) === a.value)) return null;
  return nextList;
}

/**
 * Reconciles the real Shopify Storefront cart to match the Jawhara cart's current contents.
 * Called after every add/remove/qty change (see components/cart/cart-provider.tsx) with the
 * FULL current line list, not a delta -- same "always recompute from the whole cart" approach
 * as computeCheckoutTotals, so a missed or out-of-order call can never leave Shopify holding
 * stale lines or duplicates.
 *
 * Never throws. Any Storefront API/config failure degrades to a warning and the caller's
 * existing shopifyCartId is returned unchanged, so a transient Shopify outage never breaks the
 * visible Jawhara cart (which is driven entirely by localStorage + Supabase, not by this).
 */
function emptyResult(shopifyCartId: string | null, warnings: string[]): ShopifyCartSyncResult {
  return { shopifyCartId, checkoutUrl: null, shopifyTotal: null, discountCodeApplicable: null, warnings };
}

function finalize(cart: StorefrontCart, discountCode: string | null, warnings: string[]): ShopifyCartSyncResult {
  const applied = discountCode ? cart.discountCodes.find((d) => d.code.toLowerCase() === discountCode.toLowerCase()) : null;
  const applicable = discountCode ? applied?.applicable ?? false : null;
  const allWarnings = applicable === false ? [...warnings, "Rabattkoden gäller inte för den här varukorgen i Shopify."] : warnings;
  return {
    shopifyCartId: encodeCartId(cart.id),
    checkoutUrl: cart.checkoutUrl,
    // The goods total: Shopify's total minus any shipping the customer already picked in its
    // checkout (an earlier visit there leaves e.g. Express Frakt selected on the cart).
    shopifyTotal: Number(cart.cost.totalAmount.amount) - cart.selectedShippingAmount,
    discountCodeApplicable: applicable,
    warnings: allWarnings,
  };
}

/**
 * Which existing cart lines to remove and which lines to add so the Shopify cart holds exactly
 * `desired` (line key -> line with its total quantity).
 *
 * Shopify splits a single variant's quantity across MULTIPLE cart lines whenever an automatic
 * quantity-based discount (e.g. "3 för 2") applies to it, to represent which units are discounted
 * -- e.g. qty 3 of one variant can come back as one line of qty 2 and a second line of qty 1, both
 * sharing the same merchandiseId. Grouping (not collapsing to the last line, which silently dropped
 * the other line's quantity and caused the real production bug: the dropped line stayed in the cart
 * untouched on every subsequent sync, so the total quantity -- and price -- crept upward every time
 * the cart resynced).
 */
function planLineChanges(cart: StorefrontCart, desired: DesiredLines): { toRemove: string[]; toAdd: CartLineInput[] } {
  const currentByKey = new Map<string, { ids: string[]; quantity: number }>();
  for (const l of cart.lines) {
    const key = lineKey(l.merchandiseId, l.attributes);
    const group = currentByKey.get(key);
    if (group) {
      group.ids.push(l.id);
      group.quantity += l.quantity;
    } else {
      currentByKey.set(key, { ids: [l.id], quantity: l.quantity });
    }
  }

  const toRemove: string[] = [];
  for (const [key, group] of currentByKey) {
    if (!desired.has(key)) toRemove.push(...group.ids);
  }

  const toAdd: CartLineInput[] = [];
  for (const [key, line] of desired.entries()) {
    const group = currentByKey.get(key);
    if (!group) {
      toAdd.push(line);
      continue;
    }
    // Already correct in total -- leave Shopify's own line split alone. Patching just one of
    // several lines it's using to track a quantity discount (what this used to do) destabilized
    // the discount itself, sometimes dropping it entirely on the very next sync.
    if (group.quantity === line.quantity) continue;
    // Actually changing: remove every line this variant currently has and add ONE fresh line
    // with the full desired quantity, so Shopify's discount engine recomputes its allocation
    // from a clean slate instead of being handed a half-updated split.
    toRemove.push(...group.ids);
    toAdd.push(line);
  }
  return { toRemove, toAdd };
}

function codesDiffer(desiredCodes: string[], cart: StorefrontCart): boolean {
  const currentCodes = cart.discountCodes.map((d) => d.code);
  return desiredCodes.length !== currentCodes.length || desiredCodes.some((c) => !currentCodes.includes(c));
}

/**
 * The fast path: the same reconciliation as the step-by-step path in syncShopifyCart, in ONE
 * Storefront API request after reading the cart (none at all when nothing changed). A new cart is
 * created with its lines, discount code and tracking attributes together; an existing cart gets its
 * line removals, line additions, code change and attribute update as one batched request, applied
 * by Shopify in that same order (lib/shopify/storefront.ts cartBatch). Each extra Storefront round
 * trip cost ~200-300 ms on the click-to-checkout path, and the step-by-step path needed up to five.
 *
 * Returns null only when Shopify created no cart (same outcome as the step-by-step path). Throws on
 * any transport/GraphQL error; the caller then redoes the sync step by step from a fresh read.
 */
async function syncInOneCall(
  existing: StorefrontCart | null,
  desired: DesiredLines,
  desiredCodes: string[],
  tracking: Record<string, string>,
  contents: Map<string, number>
): Promise<{ cart: StorefrontCart | null; warnings: string[] }> {
  if (!existing) {
    const lines: CartLineInput[] = [...desired.values()];
    const attributes = desiredAttributes([], tracking, contents) ?? [];
    const { cart, userErrors } = await cartCreate(lines, { discountCodes: desiredCodes, attributes });
    return { cart, warnings: describeUserErrors(userErrors) };
  }

  const { toRemove, toAdd } = planLineChanges(existing, desired);
  const ops: CartBatchOp[] = [];
  if (toRemove.length > 0) ops.push({ kind: "linesRemove", lineIds: toRemove });
  if (toAdd.length > 0) ops.push({ kind: "linesAdd", lines: toAdd });
  if (codesDiffer(desiredCodes, existing)) ops.push({ kind: "discountCodesUpdate", discountCodes: desiredCodes });
  // Line/code mutations never change cart attributes, so the current ones are the right base.
  const attrs = desiredAttributes(existing.attributes, tracking, contents);
  if (attrs) ops.push({ kind: "attributesUpdate", attributes: attrs });
  if (ops.length === 0) return { cart: existing, warnings: [] };

  const results = await cartBatch(existing.id, ops);
  let cart = existing;
  const warnings: string[] = [];
  results.forEach((r, i) => {
    if (r.cart) cart = r.cart;
    const kind = ops[i].kind;
    if (kind === "linesRemove" || kind === "linesAdd") warnings.push(...describeUserErrors(r.userErrors));
    if (kind === "discountCodesUpdate") warnings.push(...describeDiscountCodeErrors(r.userErrors));
    // attributesUpdate userErrors are ignored, exactly as in the step-by-step path.
  });
  return { cart, warnings };
}

/**
 * Reconciles the real Shopify Storefront cart to match the Jawhara cart's current contents and
 * entered discount code. Called after every add/remove/qty/code change (see components/cart/
 * cart-provider.tsx) with the FULL current line list, not a delta -- same "always recompute from
 * the whole cart" approach as computeCheckoutTotals, so a missed or out-of-order call can never
 * leave Shopify holding stale lines, duplicates, or a stale code.
 *
 * Never throws. Any Storefront API/config failure degrades to a warning and the caller's
 * existing shopifyCartId is returned unchanged, so a transient Shopify outage never breaks the
 * visible Jawhara cart (which is driven entirely by localStorage + Supabase, not by this).
 */
export async function syncShopifyCart(input: {
  shopifyCartId: string | null;
  lines: ShopifyCartSyncLine[];
  discountCode: string | null;
  // Meta tracking cart attributes, already consent-gated and validated by the caller
  // (buildTrackingAttributes) -- empty when the visitor hasn't accepted marketing cookies.
  trackingAttributes?: Record<string, string>;
}): Promise<ShopifyCartSyncResult> {
  // The existing cart is read from Shopify while the lines are resolved in Supabase: the two don't
  // depend on each other, and doing them one after the other cost a full Storefront round trip on
  // every sync, including the one the "Till kassan" click can wait on. Settled into a value here so
  // a failure is only raised where the cart is used (the fast path below), exactly as before.
  const existingCartId = decodeCartId(input.shopifyCartId);
  const earlyRead: Promise<{ cart: StorefrontCart | null } | { error: unknown }> | null =
    existingCartId && input.lines.length > 0 ? cartGet(existingCartId).then((cart) => ({ cart }), (error) => ({ error })) : null;

  const { desired, contents: lineContents, warnings } = await resolveDesiredLines(input.lines, input.discountCode);

  // Tracking data goes on the Shopify cart only for the stores whose checkout pixel reads it there.
  // For the others (store3) Shopify gets none of it; it is kept in Supabase against the cart token
  // instead (lib/marketing/checkout-attribution.ts), after the cart is known below. That write is
  // only read when the order's Purchase is reported minutes later, so it runs after the response
  // has been sent (next/server's after) instead of delaying it; outside a request (scripts) it is
  // simply awaited.
  const onCart = trackingGoesOnCart();
  const tracking = onCart ? input.trackingAttributes ?? {} : {};
  const contents = onCart ? lineContents : new Map<string, number>();
  const keepOffCart = async (cart: StorefrontCart) => {
    if (onCart) return;
    const save = () => saveCheckoutAttribution(cart.id, input.trackingAttributes ?? {});
    try {
      after(save);
    } catch {
      await save();
    }
  };

  if (desired.size === 0) {
    // Either the Jawhara cart is empty, or nothing in it could map to Shopify -- nothing to
    // write. Keep whatever cart id we already had (it may still hold items from before a
    // removal that hasn't round-tripped yet); next sync with real lines will reconcile it.
    return emptyResult(input.shopifyCartId, warnings);
  }

  try {
    // Storefront API Cart has no field exposing "already converted to an order" in this API
    // version -- any cart id that still resolves is treated as usable. Checkout isn't wired to
    // actually convert a cart yet (Phase 3 only redirects to it; nothing completes a purchase),
    // so this can't yet go stale in practice -- revisit if that changes.
    const desiredCodes = input.discountCode ? [input.discountCode] : [];

    // Fast path (see syncInOneCall). On any error it falls through to the original step-by-step
    // path below, which re-reads the cart first, so a half-applied batch is simply reconciled.
    try {
      let read: StorefrontCart | null = null;
      if (earlyRead) {
        const r = await earlyRead;
        if ("error" in r) throw r.error;
        read = r.cart;
      }
      const fast = await syncInOneCall(read, desired, desiredCodes, tracking, contents);
      if (!fast.cart) return emptyResult(null, [...warnings, ...fast.warnings]);
      await keepOffCart(fast.cart);
      return finalize(fast.cart, input.discountCode, [...warnings, ...fast.warnings]);
    } catch (err) {
      if (err instanceof StorefrontConfigError) throw err;
      console.error("Shopify one-call cart sync failed, retrying step by step:", err);
    }

    let cart = existingCartId ? await cartGet(existingCartId) : null;
    const extraWarnings: string[] = [];

    if (!cart) {
      const lines: CartLineInput[] = [...desired.values()];
      const { cart: created, userErrors } = await cartCreate(lines);
      extraWarnings.push(...describeUserErrors(userErrors));
      if (!created) return emptyResult(null, [...warnings, ...extraWarnings]);
      cart = created;
    } else {
      const { toRemove, toAdd } = planLineChanges(cart, desired);

      if (toRemove.length > 0) {
        const { cart: updated, userErrors } = await cartLinesRemove(cart.id, toRemove);
        if (updated) cart = updated;
        extraWarnings.push(...describeUserErrors(userErrors));
      }
      if (toAdd.length > 0) {
        const { cart: updated, userErrors } = await cartLinesAdd(cart.id, toAdd);
        if (updated) cart = updated;
        extraWarnings.push(...describeUserErrors(userErrors));
      }
    }

    // Only re-applied when it actually changed -- a discount code almost never changes between
    // syncs (items do, every time), so this avoids a redundant Storefront API call on every
    // qty +/- click.
    if (codesDiffer(desiredCodes, cart)) {
      const { cart: updated, userErrors } = await cartDiscountCodesUpdate(cart.id, desiredCodes);
      if (updated) cart = updated;
      extraWarnings.push(...describeDiscountCodeErrors(userErrors));
    }

    // Never allowed to fail the sync itself: worst case the order just lacks tracking data.
    try {
      const attrs = desiredAttributes(cart.attributes, tracking, contents);
      if (attrs) {
        const { cart: updated } = await cartAttributesUpdate(cart.id, attrs);
        if (updated) cart = updated;
      }
    } catch (err) {
      console.error("Shopify cart attributes update failed:", err);
    }

    await keepOffCart(cart);
    return finalize(cart, input.discountCode, [...warnings, ...extraWarnings]);
  } catch (err) {
    const message =
      err instanceof StorefrontConfigError
        ? "Shopify-varukorgen är inte konfigurerad ännu."
        : "Kunde inte synkronisera varukorgen med Shopify just nu.";
    return emptyResult(input.shopifyCartId, [...warnings, message]);
  }
}
