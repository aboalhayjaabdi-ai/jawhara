import "./env";
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSimilarEmail, normalizeName, phoneKey, editDistance } from "@/lib/email/inbox/order-match";

test("a typo in the address counts as the same customer", () => {
  assert.equal(isSimilarEmail("m-a-z@hotmail.no", "m-a-@hotmail.no"), true);
  assert.equal(isSimilarEmail("annaandersson@gmail.com", "annaanderson@gmail.com"), true);
  assert.equal(isSimilarEmail("anna.svensson@gmail.com", "anna.svensson@gmial.com"), true);
});

test("different people are not matched on the address", () => {
  assert.equal(isSimilarEmail("anna@gmail.com", "anni@gmail.com"), false); // too short to tell
  assert.equal(isSimilarEmail("annaandersson@gmail.com", "annaandersson@hotmail.se"), false);
  assert.equal(isSimilarEmail("sara.ali@gmail.com", "omar.ali@gmail.com"), false);
});

test("names compare without case or accents", () => {
  assert.equal(normalizeName("  ZAHRA   Alghorawi "), "zahra alghorawi");
  assert.equal(normalizeName("Åsa Öberg"), "asa oberg");
});

test("phone numbers compare on their last nine digits", () => {
  assert.equal(phoneKey("+46 70-123 45 67"), phoneKey("0701234567"));
  assert.equal(phoneKey("123"), null);
  assert.equal(editDistance("kitten", "sitting"), 3);
});
