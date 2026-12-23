import test from "node:test";
import assert from "node:assert/strict";
import { signedHeaders } from "../../lib/betalkontroll/signature";

// Samma fasta värde kontrolleras i betalsystemets egna tester, så de två sidorna inte kan glida isär.
test("signaturen följer det avtalade formatet", () => {
  const h = signedHeaders("nyckel", '{"action":"status"}', "1700000000000", "nonce-12345678901234567890");
  assert.equal(h["x-bk-signature"], "05840245a8b32d19eb4bde1f525e383ed8a4d859ac8c92daa5baa2955c85ff74");
});
