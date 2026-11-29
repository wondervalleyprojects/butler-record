import { test } from "node:test";
import assert from "node:assert/strict";
import { norm, keyFor } from "./identity.mts";

test("norm: emoji survives (the July 3 bug class)", () => {
  assert.equal(norm("🌵"), "🌵");
  assert.equal(norm("Señora Ramírez"), "señora ramírez");
});

test("norm: strips <>\"\\ , collapses whitespace, lowercases, trims", () => {
  assert.equal(norm('  A<b>"c\\d  e  '), "abcd e");
  assert.equal(norm("MiXeD   Case"), "mixed case");
});

test("norm: caps at 60 chars", () => {
  const long = "x".repeat(200);
  assert.equal(norm(long).length, 60);
});

test("norm: empty / nullish is empty string", () => {
  assert.equal(norm(""), "");
  assert.equal(norm(undefined), "");
});

test("keyFor: known vector — sha256 of '🌵:saguaro'", () => {
  assert.equal(
    keyFor("🌵", "saguaro"),
    "e02c64e679d3c33d0d543bed3d24b8834dc225bb3192f484a3b4bef354da5669"
  );
});

test("keyFor: normalizes name+word before hashing (case/space idempotent)", () => {
  assert.equal(keyFor("Probe Nick", "Radio"), keyFor("  probe   nick ", "radio"));
});

test("keyFor: name and word are distinct fields (no delimiter collision)", () => {
  // "a:b" vs "a" + ":" + "b" — keyFor joins with ':' internally, so a name of
  // "a" + word "b" must differ from name "a:b" + empty word.
  assert.notEqual(keyFor("a", "b"), keyFor("a:b", ""));
});
