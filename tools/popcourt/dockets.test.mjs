import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Structural validation of every docket JSON against docket.schema.json — no ajv,
// no dependencies (boring stack is the strategy). Checks required fields, types,
// the evidence `side` enum, and that the canonical ("public's ruling") outcome id
// actually exists among the outcomes. Plan 03, task 3.

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = join(HERE, "../../platform/dockets");
const schema = JSON.parse(readFileSync(join(DIR, "docket.schema.json"), "utf8"));
const REQUIRED = schema.required;

const files = readdirSync(DIR).filter(
  (f) => f.endsWith(".json") && f !== "docket.schema.json" && f !== "index.json"
);

test("there is at least one docket", () => {
  assert.ok(files.length >= 1, "expected docket JSONs in platform/dockets/");
});

for (const file of files) {
  test(`docket ${file} validates structurally`, () => {
    const d = JSON.parse(readFileSync(join(DIR, file), "utf8"));

    for (const f of REQUIRED) assert.ok(f in d, `missing required field "${f}"`);

    assert.equal(typeof d.premise, "string");
    assert.equal(typeof d.coreQuestion, "string");
    assert.ok(Array.isArray(d.evidence) && d.evidence.length > 0, "evidence[] non-empty");
    assert.ok(Array.isArray(d.outcomes) && d.outcomes.length > 0, "outcomes[] non-empty");
    assert.ok(Array.isArray(d.valuesInTension));
    assert.ok(Array.isArray(d.draftedArguments.prosecutor), "drafted prosecutor args");
    assert.ok(Array.isArray(d.draftedArguments.defense), "drafted defense args");

    for (const e of d.evidence) {
      assert.ok(["prosecution", "defense", "neutral"].includes(e.side), `evidence side enum: ${e.side}`);
      assert.equal(typeof e.title, "string");
      assert.equal(typeof e.body, "string");
    }

    // the public's ruling must point at a real outcome
    const ids = new Set(d.outcomes.map((o) => o.id));
    assert.ok(ids.has(d.canonicalVerdictId), `canonicalVerdictId "${d.canonicalVerdictId}" is a real outcome`);

    // the slug matches the filename (dockets are addressed by slug)
    assert.equal(file, d.slug + ".json", "filename matches slug");
  });
}

// A spot-check that transcription preserved the known seeded case, so a silent
// content drift in the converter would fail here (plan QA: content matches source).
test("soft-launch-situation transcription is faithful to the PopCourt MVP", () => {
  const d = JSON.parse(readFileSync(join(DIR, "soft-launch-situation.json"), "utf8"));
  assert.equal(d.title, "The Soft Launch Situation");
  assert.equal(d.evidence.length, 5, "five evidence cards, as in cases.ts");
  assert.equal(d.canonicalVerdictId, "technically-innocent-socially-liable");
  assert.equal(d.canonicalVerdictHeadline, "Technically private. Socially suspicious.");
});
