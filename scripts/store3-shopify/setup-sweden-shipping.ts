// Sets up selling to Sweden in the THIRD store (store3), copying the second store's shipping exactly:
//   zone "Sverige" (SE): Normal 65 kr, Normal 0 kr from 470 kr order value, Express 99 kr.
// Plus a Sweden market (region SE), enabled, if the store has none.
//
// Rates are amounts in the SHOP currency, so this refuses to run unless the store currency is SEK
// (Shopify admin -> Settings -> General -> Store currency; not settable through the API).
//
// Idempotent: an existing "Sverige" zone in the default profile is replaced with exactly these rates.
// Writes ONLY to STORE3_SHOPIFY_STORE_DOMAIN. Usage: npx tsx scripts/store3-shopify/setup-sweden-shipping.ts [--write]
import { store3GraphQL as gql } from "./client.ts";

const write = process.argv.includes("--write");
const RATES = [
  { name: "Normal", price: "65.0" },
  { name: "Normal", price: "0.0", minTotal: "470.0" },
  { name: "Express", price: "99.0" },
];

const shop = await gql(`{ shop { currencyCode } markets(first:20){ nodes { id name enabled regions(first:50){ nodes { ... on MarketRegionCountry { code } } } } } }`);
if (shop.shop.currencyCode !== "SEK") throw new Error(`Store currency is ${shop.shop.currencyCode}, not SEK. Change it in Shopify admin first.`);
const seMarket = shop.markets.nodes.find((m: any) => m.regions.nodes.some((r: any) => r.code === "SE"));
console.log(seMarket ? `Sweden market: ${seMarket.name} (enabled: ${seMarket.enabled})` : "No market includes Sweden.");

const prof = await gql(`{ deliveryProfiles(first:10){ nodes { id default profileLocationGroups { locationGroup { id } locationGroupZones(first:50){ nodes { zone { id name countries { code { countryCode } } } } } } } } }`);
const def = prof.deliveryProfiles.nodes.find((p: any) => p.default);
const group = def.profileLocationGroups[0];
const existing = group.locationGroupZones.nodes.find((z: any) => z.zone.countries.some((c: any) => c.code.countryCode === "SE"));
console.log(existing ? `Existing SE zone: ${existing.zone.name} (${existing.zone.id}) -> will be replaced` : "No SE zone yet -> will be created");

if (!write) {
  console.log("Dry run. Pass --write to apply.");
  process.exit(0);
}

if (!seMarket) {
  const r = await gql(`mutation($input: MarketCreateInput!){ marketCreate(input:$input){ market { id name } userErrors { field message } } }`, {
    input: { name: "Sverige", status: "ACTIVE", conditions: { regionsCondition: { regions: [{ countryCode: "SE" }] } } },
  });
  if (r.marketCreate.userErrors.length) throw new Error(`marketCreate: ${JSON.stringify(r.marketCreate.userErrors)}`);
  console.log(`Created market ${r.marketCreate.market.name}`);
} else if (!seMarket.enabled) {
  console.log("Sweden market exists but is disabled: enable it in Shopify admin -> Settings -> Markets.");
}

const zoneInput = {
  name: "Sverige",
  countries: [{ code: "SE", includeAllProvinces: true }],
  methodDefinitionsToCreate: RATES.map((r) => ({
    name: r.name,
    active: true,
    rateDefinition: { price: { amount: r.price, currencyCode: "SEK" } },
    ...(r.minTotal ? { priceConditionsToCreate: [{ operator: "GREATER_THAN_OR_EQUAL_TO", criteria: { amount: r.minTotal, currencyCode: "SEK" } }] } : {}),
  })),
};
const r = await gql(
  `mutation($id: ID!, $profile: DeliveryProfileInput!){ deliveryProfileUpdate(id:$id, profile:$profile){ profile { id } userErrors { field message } } }`,
  {
    id: def.id,
    profile: {
      ...(existing ? { zonesToDelete: [existing.zone.id] } : {}),
      locationGroupsToUpdate: [{ id: group.locationGroup.id, zonesToCreate: [zoneInput] }],
    },
  }
);
if (r.deliveryProfileUpdate.userErrors.length) throw new Error(JSON.stringify(r.deliveryProfileUpdate.userErrors));
console.log("Sweden shipping zone written: Normal 65 kr, Normal 0 kr from 470 kr, Express 99 kr.");
