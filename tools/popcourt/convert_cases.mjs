#!/usr/bin/env node
// convert_cases.mjs — transcribe the PopCourt MVP cases into dockets (plan 03, task 3).
//
// Reads `data/cases.ts` from a SCRATCHPAD clone of the PopCourt MVP (never vendored
// into this estate) and emits platform/dockets/<slug>.json, one per case. This is
// TRANSCRIPTION, not invention: the case data is copied verbatim, only reshaped
// from a TS module into JSON. Run once, commit the JSON; re-running is idempotent
// (identical bytes for unchanged input). Adding a case upstream + re-running is
// the ONLY way new dockets appear — dockets are content, zero code.
//
// USAGE:
//   node tools/popcourt/convert_cases.mjs [path/to/the PopCourt MVP/data/cases.ts]
//   (defaults to $POPCOURT_CASES or the scratchpad clone path)

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "../../platform/dockets");

const casesPath =
  process.argv[2] ||
  process.env.POPCOURT_CASES ||
  join(HERE, "./cases.ts");

function fail(msg) {
  console.error("convert_cases: " + msg);
  process.exit(1);
}

let src;
try {
  src = readFileSync(casesPath, "utf8");
} catch (e) {
  fail("could not read cases.ts at " + casesPath + " — pass the path or set POPCOURT_CASES.\n  " + e.message);
}

// Extract the array literal between `export const cases...= [` and the trailing
// helper `export const getCaseById`. cases.ts is a pure data module — string,
// array and object literals only, no interpolation or expressions — so the
// isolated literal evaluates safely as plain JS.
const start = src.indexOf("[", src.indexOf("export const cases"));
const end = src.indexOf("export const getCaseById");
if (start < 0 || end < 0) fail("could not locate the `cases` array literal in cases.ts");
let literal = src.slice(start, end).trim();
if (literal.endsWith(";")) literal = literal.slice(0, -1).trim();

let cases;
try {
  // eslint-disable-next-line no-new-func
  cases = Function('"use strict"; return (' + literal + ");")();
} catch (e) {
  fail("could not evaluate the cases literal (unexpected TS syntax?): " + e.message);
}
if (!Array.isArray(cases) || cases.length === 0) fail("no cases found");

const REQUIRED = [
  "id", "slug", "title", "subtitle", "category", "premise", "coreQuestion",
  "valuesInTension", "tags", "evidence", "outcomes", "draftedArguments",
  "spectatorReactions", "canonicalVerdictId", "canonicalVerdictClass",
  "canonicalVerdictHeadline", "canonicalVerdictRationale", "sentence",
];

mkdirSync(OUT_DIR, { recursive: true });

// Deterministic key order for stable, idempotent output.
function ordered(c) {
  const o = {};
  for (const k of REQUIRED) o[k] = c[k];
  return o;
}

let wrote = 0;
const slugs = new Set();
const index = {}; // slug → docket, the bundled artifact dockets.mts imports
for (const c of cases) {
  for (const f of REQUIRED) {
    if (!(f in c)) fail(`case ${c.id ?? "?"} is missing required field "${f}"`);
  }
  if (slugs.has(c.slug)) fail("duplicate slug: " + c.slug);
  slugs.add(c.slug);
  const o = ordered(c);
  writeFileSync(join(OUT_DIR, c.slug + ".json"), JSON.stringify(o, null, 2) + "\n");
  index[c.slug] = o;
  wrote++;
}

// index.json — every docket in one file, slugs sorted for stable/idempotent
// bytes. This is the ONE static import the runtime uses (bundler-safe, like the
// journey specs); the per-slug files stay the human-readable source of record.
// Because the converter regenerates it, adding a docket is still zero edits
// outside platform/dockets/.
const sortedIndex = {};
for (const s of [...slugs].sort()) sortedIndex[s] = index[s];
writeFileSync(join(OUT_DIR, "index.json"), JSON.stringify(sortedIndex, null, 2) + "\n");

// Report any orphan docket JSONs (present in the dir but not in this run's input)
// so a shrinking upstream is noticed, never silently left behind.
const onDisk = readdirSync(OUT_DIR).filter(
  (f) => f.endsWith(".json") && f !== "docket.schema.json" && f !== "index.json"
);
const orphans = onDisk.filter((f) => !slugs.has(f.replace(/\.json$/, "")));

console.log(`convert_cases: wrote ${wrote} docket(s) to platform/dockets/`);
for (const s of [...slugs].sort()) console.log("  • " + s + ".json");
if (orphans.length) console.log("  ! orphan docket JSON(s) not in this input: " + orphans.join(", "));
