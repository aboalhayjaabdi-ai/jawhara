// Cleans up the collections ("Produktserier") in the THIRD Shopify store (store3): keeps only the
// collections a discount scopes to, under random 8-character titles and handles, and deletes the
// rest. The logic and its full description are in lib/shopify/store3-collection-scrub.ts.
//
// Dry run by default; --write applies. Idempotent.
//
// Usage: npx tsx scripts/store3-shopify/scrub-collections.ts [--write]
import { store3GraphQL, STORE3_DOMAIN } from "./client.ts";
import { supabaseService } from "../../lib/supabase/service-client.ts";
import { scrubStore3Collections } from "../../lib/shopify/store3-collection-scrub.ts";

const write = process.argv.includes("--write");
console.log(`store3: ${STORE3_DOMAIN}${write ? "" : "  (dry run, nothing is changed; add --write to apply)"}`);
const report = await scrubStore3Collections(store3GraphQL, supabaseService, write);
console.log(JSON.stringify(report, null, 2));
if (report.stopped) process.exit(1);
