/**
 * Freight from China per package, exactly as docs/fraktberakning.md (and CLAUDE.md) say:
 *   first bag 146 RMB, each extra bag in the same package 70 RMB,
 *   wallet without a bag 82 RMB, only jewellery 58 RMB,
 *   jewellery and wallets travel free with a bag, gift sets count as bags,
 *   +5 % on the sum, 1 RMB = 1,54 kr.
 *
 * This is the forwarder's international freight. The 1688 purchase prices only include the
 * seller's domestic freight inside China (docs/inkopsberakning.md, rule 2), so nothing is counted
 * twice.
 */
export const FREIGHT_RMB = { firstBag: 146, extraBag: 70, walletOnly: 82, jewelleryOnly: 58 } as const;
export const FREIGHT_SURCHARGE = 0.05;
export const RMB_TO_SEK = 1.54;

export type FreightKind = "bag" | "wallet" | "jewellery";

/** What a product is for freight, from its name ("Lilly Väska", "Yara Plånbok", "H sminkväska"). */
export function freightKind(title: string): FreightKind {
  const t = title.toLowerCase();
  if (/plånbok|korthållare/.test(t)) return "wallet";
  if (/väska|gift ?set|presentset/.test(t)) return "bag";
  return "jewellery";
}

export type PackageContents = { bags: number; wallets: number; jewellery: number };

export function contentsOf(items: { title: string; quantity: number }[]): PackageContents {
  const c: PackageContents = { bags: 0, wallets: 0, jewellery: 0 };
  for (const i of items) {
    if (!(i.quantity > 0)) continue;
    const k = freightKind(i.title);
    if (k === "bag") c.bags += i.quantity;
    else if (k === "wallet") c.wallets += i.quantity;
    else c.jewellery += i.quantity;
  }
  return c;
}

/** RMB before the 5 % surcharge. */
export function packageRmb(c: PackageContents): number {
  if (c.bags > 0) return FREIGHT_RMB.firstBag + (c.bags - 1) * FREIGHT_RMB.extraBag;
  if (c.wallets > 0) return FREIGHT_RMB.walletOnly;
  if (c.jewellery > 0) return FREIGHT_RMB.jewelleryOnly;
  return 0;
}

/** Kronor for one package, surcharge included. */
export function packageSek(c: PackageContents): number {
  return packageRmb(c) * (1 + FREIGHT_SURCHARGE) * RMB_TO_SEK;
}

export function addContents(a: PackageContents, b: PackageContents): PackageContents {
  return { bags: a.bags + b.bags, wallets: a.wallets + b.wallets, jewellery: a.jewellery + b.jewellery };
}
