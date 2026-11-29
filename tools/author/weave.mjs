#!/usr/bin/env node
// weave.mjs — compile a journey's words file into its spec JSON, deterministically.
// Plan 09 (BACK OF HOUSE), task 2.
//
//   node tools/author/weave.mjs <id>            weave words → platform/journeys/<id>.json
//   node tools/author/weave.mjs --extract <id>  (re)generate the words file FROM the JSON
//   node tools/author/weave.mjs --check <id>     verify round-trip; write nothing
//   node tools/author/weave.mjs --extract --all  extract every registered journey
//
// The weaver reads the EXISTING spec as the machinery source of truth and
// overlays only the allowlisted prose paths from the words file (ruling b). It
// then writes the spec in canonical JSON. No model, no network, zero deps.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { extractFields, serializeWords, parseWords, applyWords, canonicalJson } from "./spec-words.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const JOURNEYS = join(ROOT, "platform/journeys");
const WORDS = join(JOURNEYS, "words");

const specPath = (id) => join(JOURNEYS, `${id}.json`);
const wordsPath = (id) => join(WORDS, `${id}.md`);

function readSpec(id) {
  const p = specPath(id);
  if (!existsSync(p)) fail(`no spec at ${rel(p)}`);
  return JSON.parse(readFileSync(p, "utf8"));
}

function allJourneyIds() {
  return readdirSync(JOURNEYS)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .sort();
}

function extract(id) {
  const spec = readSpec(id);
  if (!existsSync(WORDS)) mkdirSync(WORDS, { recursive: true });
  const text = serializeWords(id, extractFields(spec));
  writeFileSync(wordsPath(id), text);
  console.log(`extracted: ${rel(wordsPath(id))} (${text.length} chars)`);
}

function weave(id, { dryRun = false } = {}) {
  const spec = readSpec(id);
  const wp = wordsPath(id);
  if (!existsSync(wp)) fail(`no words file at ${rel(wp)} — run: node tools/author/weave.mjs --extract ${id}`);
  const fields = parseWords(readFileSync(wp, "utf8"));
  const woven = applyWords(spec, fields); // throws on any non-prose or missing field
  const out = canonicalJson(woven);
  if (dryRun) return out;
  writeFileSync(specPath(id), out);
  console.log(`woven: ${rel(specPath(id))} (${out.length} chars)`);
  return out;
}

// round-trip: extract the current spec's words, weave them back, and confirm the
// JSON is byte-identical to what is on disk. This is the determinism guard the
// QA checklist and the golden test both lean on.
function check(id) {
  const onDisk = canonicalJson(readSpec(id));
  const spec = readSpec(id);
  const wordsText = serializeWords(id, extractFields(spec));
  const woven = canonicalJson(applyWords(spec, parseWords(wordsText)));
  if (woven !== onDisk) {
    console.error(`ROUND-TRIP MISMATCH for ${id}: extract→weave does not reproduce the canonical JSON`);
    process.exit(1);
  }
  console.log(`round-trip ok: ${id}`);
}

function rel(p) { return p.replace(ROOT + "/", ""); }
function fail(msg) { console.error(`weave: ${msg}`); process.exit(1); }

// ── CLI ──────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));
const id = positional[0];

if (flags.has("--extract") && flags.has("--all")) {
  for (const j of allJourneyIds()) extract(j);
} else if (flags.has("--extract")) {
  if (!id) fail("usage: weave.mjs --extract <id>");
  extract(id);
} else if (flags.has("--check") && flags.has("--all")) {
  for (const j of allJourneyIds()) check(j);
} else if (flags.has("--check")) {
  if (!id) fail("usage: weave.mjs --check <id>");
  check(id);
} else {
  if (!id) fail("usage: weave.mjs <id>   (or --extract <id> / --check <id> / --extract --all)");
  weave(id);
}
