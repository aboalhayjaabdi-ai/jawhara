// Moves the THIRD store's catalog between sales channels (publications), e.g. onto the Headless
// storefront the site's cart uses, and later off the public Online Store.
//
// Only products that are published somewhere already are touched (drafts and products the source
// store keeps off every channel stay unpublished). Dry run by default.
//
// Usage:
//   npx tsx scripts/store3-shopify/set-publications.ts --add="Storefront name" [--remove="Online Store"] [--write]
import { store3GraphQL as gql } from "./client.ts";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const addName = arg("add");
const removeName = arg("remove");
const write = process.argv.includes("--write");
if (!addName && !removeName) throw new Error('usage: set-publications.ts --add="Name" [--remove="Name"] [--write]');

const pubs: { id: string; name: string }[] = (await gql(`{ publications(first:50){ nodes { id name } } }`)).publications.nodes;
const byName = (n: string) => {
  const p = pubs.find((x) => x.name === n);
  if (!p) throw new Error(`No publication "${n}". Have: ${pubs.map((x) => x.name).join(", ")}`);
  return p.id;
};
const addId = addName ? byName(addName) : null;
const removeId = removeName ? byName(removeName) : null;

const products: { id: string; handle: string; pubs: Set<string> }[] = [];
for (let after: string | null = null; ; ) {
  const r: any = await gql(
    `query($a:String){ products(first:100, after:$a){ pageInfo { hasNextPage endCursor } nodes { id handle resourcePublicationsV2(first:20){ nodes { isPublished publication { id } } } } } }`,
    { a: after },
  );
  for (const n of r.products.nodes)
    products.push({ id: n.id, handle: n.handle, pubs: new Set(n.resourcePublicationsV2.nodes.filter((x: any) => x.isPublished).map((x: any) => x.publication.id)) });
  if (!r.products.pageInfo.hasNextPage) break;
  after = r.products.pageInfo.endCursor;
}

const live = products.filter((p) => p.pubs.size > 0);
const toAdd = addId ? live.filter((p) => !p.pubs.has(addId)) : [];
const toRemove = removeId ? live.filter((p) => p.pubs.has(removeId)) : [];
// Never leave a product that was live with no channel at all: removal needs the add target first.
if (removeId && !addId) {
  const orphan = toRemove.filter((p) => p.pubs.size === 1);
  if (orphan.length) throw new Error(`${orphan.length} products would end up on no channel; pass --add too.`);
}
console.log(`Products: ${products.length}, published somewhere: ${live.length}. Add to "${addName ?? "-"}": ${toAdd.length}. Remove from "${removeName ?? "-"}": ${toRemove.length}.`);
if (!write) {
  console.log("Dry run. Pass --write to apply.");
  process.exit(0);
}

let failed = 0;
for (const [i, p] of toAdd.entries()) {
  const r = await gql(`mutation($id:ID!,$input:[PublicationInput!]!){ publishablePublish(id:$id,input:$input){ userErrors { message } } }`, { id: p.id, input: [{ publicationId: addId }] });
  if (r.publishablePublish.userErrors.length) { failed++; console.log(`add ${p.handle}: ${JSON.stringify(r.publishablePublish.userErrors)}`); }
  if ((i + 1) % 50 === 0) console.log(`  added ${i + 1}/${toAdd.length}`);
}
for (const [i, p] of toRemove.entries()) {
  const r = await gql(`mutation($id:ID!,$input:[PublicationInput!]!){ publishableUnpublish(id:$id,input:$input){ userErrors { message } } }`, { id: p.id, input: [{ publicationId: removeId }] });
  if (r.publishableUnpublish.userErrors.length) { failed++; console.log(`remove ${p.handle}: ${JSON.stringify(r.publishableUnpublish.userErrors)}`); }
  if ((i + 1) % 50 === 0) console.log(`  removed ${i + 1}/${toRemove.length}`);
}
console.log(`Done. ${failed} failed.`);
if (failed) process.exitCode = 1;
