// Tests for tools/probe/residue.mjs — offline; the CLI paths are not exercised.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isProbeName, classify } from "./residue.mjs";

test("only names that start with 'Probe ' are residue", () => {
  for (const n of ["Probe Nick", "Probe Firekeeper mf3k2", "probe sol x1", "  Probe Home"]) assert.ok(isProbeName(n), n);
  for (const n of ["Nick", "Probably Me", "Probed", "A Probe Nick", "", null, undefined]) assert.ok(!isProbeName(n), String(n));
});

test("classify never returns a non-probe record's name", () => {
  const { probes, people } = classify([
    ["a".repeat(64), { name: "Probe Gate", first: "2026-09-25T00:00:00Z" }],
    ["b".repeat(64), { name: "A Real Person", first: "2026-09-23T00:00:00Z" }],
    ["c".repeat(64), null],
  ]);
  assert.equal(probes.length, 1);
  assert.equal(probes[0].name, "Probe Gate");
  assert.equal(people, 2);
  assert.ok(!JSON.stringify(probes).includes("A Real Person"));
});
