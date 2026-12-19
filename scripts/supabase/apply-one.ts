import { readFileSync } from "node:fs";
import { runSql } from "./db.ts";

// Applies ONE migration file (path given as the first argument) through the Supabase Management
// API -- for additive migrations that should go out on their own, without re-running every file.
const file = process.argv[2];
if (!file) throw new Error("Usage: tsx scripts/supabase/apply-one.ts supabase/migrations/<file>.sql");
await runSql(readFileSync(file, "utf8"));
console.log(`✓ ${file}`);
