// Copies the second store's policies (refund, privacy, terms, shipping, contact) into the THIRD store
// with every reference to the site and its brand replaced: "www.jawhara.se" -> "denna webbutik",
// "JAWHARA"/"Jawhara" (any case, incl. genitive -s) -> --name, any support@... address -> --email.
// Refuses to write anything if "jawhara" would still appear in any text. Policies are shown in
// Shopify's checkout and order emails, so they are customer-facing.
//
// Dry run by default (prints a summary of what would change). Usage:
//   npx tsx scripts/store3-shopify/import-policies.ts --name="Butiksnamn" --email=support@example.com [--write]
import { store3GraphQL as gql } from "./client.ts";
import { shopifyGraphQL } from "../../lib/shopify/client.ts";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const name = arg("name");
const email = arg("email");
const write = process.argv.includes("--write");
if (!name || !email) throw new Error('usage: import-policies.ts --name="Butiksnamn" --email=support@example.com [--write]');
if (/jawhara/i.test(name + email)) throw new Error("--name/--email must not contain jawhara");

// Source: the second store (read-only).
const src = await shopifyGraphQL<{ shop: { shopPolicies: { type: string; body: string }[] } }>(`{ shop { shopPolicies { type body } } }`, {}, "new");

export function sanitize(body: string): string {
  return body
    .replace(/(på,? och din användning av,? )?webbsidan\s+(https?:\/\/)?(www\.)?jawhara\.se/gi, (_m, pre) => `${pre ?? ""}denna webbutik`)
    .replace(/(https?:\/\/)?(www\.)?jawhara(shop|store)?\.se\/?/gi, "denna webbutik")
    .replace(/[\w.+-]+@jawhara(shop|store)?\.se/gi, email!)
    .replace(/jawhara(?=s\b)/gi, name!)
    .replace(/jawhara/gi, name!);
}

const out = src.shop.shopPolicies.filter((p) => p.body).map((p) => ({ type: p.type, body: sanitize(p.body) }));
const left = out.filter((p) => /jawhara/i.test(p.body)).map((p) => p.type);
if (left.length) throw new Error(`"jawhara" still in: ${left.join(", ")}`);
for (const p of out) console.log(`${p.type}: ${p.body.length} chars`);

if (!write) {
  console.log("Dry run. Pass --write to apply.");
} else {
  for (const p of out) {
    const r = await gql(`mutation($p: ShopPolicyInput!){ shopPolicyUpdate(shopPolicy:$p){ shopPolicy { type } userErrors { field message } } }`, { p: { type: p.type, body: p.body } });
    if (r.shopPolicyUpdate.userErrors.length) throw new Error(`${p.type}: ${JSON.stringify(r.shopPolicyUpdate.userErrors)}`);
    console.log(`written: ${p.type}`);
  }
  const check = await gql(`{ shop { shopPolicies { type body } } }`);
  const bad = check.shop.shopPolicies.filter((p: any) => /jawhara/i.test(p.body)).map((p: any) => p.type);
  console.log(bad.length ? `WARNING: "jawhara" in store3 policies: ${bad.join(", ")}` : `No "jawhara" in any store3 policy.`);
}
