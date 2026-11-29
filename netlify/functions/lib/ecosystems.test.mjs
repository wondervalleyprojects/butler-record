import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { matchEcosystem, ecosystemProfile, refusalKey } from "./ecosystems.mts";

// Load the REAL table so the test guards the shipped data, not a fixture.
const data = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../platform/ecosystems.json", import.meta.url)), "utf8")
);

test("every shipped row has the required shape + one checkable fact", () => {
  assert.ok(Array.isArray(data.table) && data.table.length === 8, "eight SoCal rows");
  for (const e of data.table) {
    for (const f of ["id", "anchor_name", "macro", "meso", "fact"]) {
      assert.ok(typeof e[f] === "string" && e[f].length, `${e.id}.${f}`);
    }
    assert.ok(Array.isArray(e.cities) && e.cities.length, `${e.id} has cities`);
    assert.ok(typeof e.fact === "string" && e.fact.length > 0, "every ecosystem carries a fact");
  }
});

test("each anchor city maps to its expected ecosystem", () => {
  const cases = [
    ["Joshua Tree, CA", "morongo-basin"],
    ["Wonder Valley", "morongo-basin"],
    ["Long Beach", "la-river"],
    ["Burbank", "la-river"],
    ["Malibu", "santa-monica-bay"],
    ["Riverside", "santa-ana-river"],
    ["Lancaster", "antelope-valley"],
    ["Big Bear", "mountain-headwaters"],
    ["Idyllwild", "peninsular-ranges"],
    ["Azusa", "san-gabriel-river"],
  ];
  for (const [loc, expected] of cases) {
    const e = matchEcosystem(data, loc);
    assert.ok(e, `expected a match for ${loc}`);
    assert.equal(e.id, expected, `${loc} → ${expected}`);
  }
});

test("an explicit pick wins over the typed location", () => {
  const e = matchEcosystem(data, "somewhere ambiguous", "morongo-basin");
  assert.equal(e.id, "morongo-basin");
});

test("a location off the map returns null (the graceful no)", () => {
  assert.equal(matchEcosystem(data, "Reykjavik, Iceland"), null);
  assert.equal(matchEcosystem(data, "Tokyo"), null);
  assert.equal(matchEcosystem(data, ""), null);
});

test("ecosystemProfile: three rungs, micro is the host's own community", () => {
  const e = matchEcosystem(data, "Joshua Tree");
  const p = ecosystemProfile(e, "Joshua Tree");
  assert.equal(p.macro, "Mojave Desert");
  assert.equal(p.meso, "Morongo Basin (closed groundwater)");
  assert.equal(p.micro, "joshua tree");
  assert.match(p.unit, /Mojave Desert > Morongo Basin.* > joshua tree/);
  assert.match(p.fact, /endorheic|stays in the ground/i);
});

test("refusalKey: an aggregate slug, never identifying", () => {
  assert.equal(refusalKey("Reykjavik, Iceland"), "reykjavik-iceland");
  assert.equal(refusalKey("  Tokyo  "), "tokyo");
  assert.equal(refusalKey(""), "unknown");
});
