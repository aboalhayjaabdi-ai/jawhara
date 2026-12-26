import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { negativeTone } from "@/lib/email/claude/policy";

test("negative delivery replies are sent back for a rewrite", () => {
  const bad = [
    "Den uppskattade leveranstiden passerades den 25 december, så paketet är försenat.",
    "Vi ber om ursäkt för att paketet dröjer.",
    "Tyvärr kan vi inte ge något exakt leveransdatum.",
    "Spårningen har inte uppdaterats på några dagar.",
  ];
  for (const r of bad) assert.equal(negativeTone("delivery", r), true, r);
});

test("positive, calm replies pass", () => {
  const good = [
    "Din beställning är skickad och på väg till dig. Paketet har passerat tullen och beräknas komma fram 27–31 december. Tack för ditt tålamod.",
    "Du kan följa paketet här: https://jawhara.se/sparra-mitt-paket",
  ];
  for (const r of good) assert.equal(negativeTone("delivery", r), false, r);
  // Other kinds of cases are not checked (an item that is out of stock may be "tyvärr slut").
  assert.equal(negativeTone("product", "Den är tyvärr slut just nu."), false);
});
