import test from "node:test";
import assert from "node:assert/strict";
import { isCancelledByPaymentControl } from "../../lib/betalkontroll/cancel-reason";

test("bara orsaken DECLINED hoppar över avbokningsmejlet", () => {
  assert.equal(isCancelledByPaymentControl("DECLINED"), true);
  for (const r of ["CUSTOMER", "FRAUD", "INVENTORY", "OTHER", "STAFF", "", null, undefined, "Kunden ångrade sig"]) assert.equal(isCancelledByPaymentControl(r), false, String(r));
});
