#!/usr/bin/env node
// validate.mjs — check every journey and kit spec before it can drift the live
// product. Plan 09 (BACK OF HOUSE), task 1.
//
//   node tools/author/validate.mjs            validate the repo's specs
//   node tools/author/validate.mjs <path...>  validate specific files (for fixtures)
//
// A minimal, dependency-free checker — NOT a full JSON-Schema engine. It checks
// the required keys/types/enums the schema declares, plus lint rules the schema
// cannot express (the full fallback set, consent-gate ⇒ registry, id==filename,
// registration, reachability) and a DRAFT audit. Exit code is nonzero if any
// ERROR is found; WARNINGS and the DRAFT census never fail the run (DRAFT is a
// first-class state — ruling f).

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, basename } from "node:path";
import { availabilityProblems } from "../../netlify/functions/lib/availability.mts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const JOURNEYS = join(ROOT, "platform/journeys");
const KITS = join(ROOT, "platform/kits");
const SPECS_MTS = join(ROOT, "netlify/functions/lib/specs.mts");

const REQUIRED_FALLBACKS = ["no_key", "rate_limited", "error", "registry_slow", "empty_reply"];
const ADVANCE_KEYS = {
  on_reply: "boolean",
  on_return_visit: "boolean",
  after_hours: "number",
  on_group_quorum: "number",
  on_real_event: "string",
};

const specsRegistry = existsSync(SPECS_MTS) ? readFileSync(SPECS_MTS, "utf8") : "";

// ── journey validation ───────────────────────────────────────────────────────
export function validateJourney(spec, filename) {
  const errors = [];
  const warnings = [];
  const req = (c, m) => { if (!c) errors.push(m); };

  const id = spec.id;
  req(typeof id === "string" && id.length > 0, `id: required non-empty string`);
  req(typeof spec.title === "string", `title: required string`);
  req(["solo", "group"].includes(spec.mode), `mode: must be "solo" or "group" (got ${JSON.stringify(spec.mode)})`);
  if ("voice" in spec) req(typeof spec.voice === "string", `voice: must be a string`);
  if (spec.mode === "group") req(typeof spec.space_id === "string", `mode=group requires space_id`);

  // id must equal filename
  const stem = basename(filename).replace(/\.json$/, "");
  req(id === stem, `id "${id}" must match filename "${stem}"`);

  // beats
  // The availability window (plan 23): optional; when present it must be well-formed.
  for (const p of availabilityProblems(spec.availability)) errors.push(p);

  req(Array.isArray(spec.beats) && spec.beats.length >= 2, `beats: array with at least 2 entries`);
  const beats = Array.isArray(spec.beats) ? spec.beats : [];
  const beatIds = new Set();
  let anyConsentGate = false;
  beats.forEach((b, i) => {
    const at = `beats[${i}]`;
    req(typeof b.id === "string" && b.id.length > 0, `${at}.id: required non-empty string`);
    if (typeof b.id === "string") {
      req(!beatIds.has(b.id), `${at}.id: duplicate beat id "${b.id}"`);
      beatIds.add(b.id);
    }
    req(typeof b.meaning === "string" && b.meaning.trim().length > 0, `${at}.meaning: required non-empty string`);
    req(typeof b.surface_prompt === "string" && b.surface_prompt.trim().length > 0, `${at}.surface_prompt: required non-empty string`);
    req(b.advance && typeof b.advance === "object" && !Array.isArray(b.advance), `${at}.advance: required object`);
    if (b.advance && typeof b.advance === "object") {
      const triggers = Object.keys(b.advance);
      // Reachability (the ChoiceScript "Randomtest" spirit, scoped to this
      // linear engine): every NON-final beat must have a trigger, or the member
      // gets stuck and later beats are unreachable. The final beat is allowed to
      // be terminal (empty advance) — that is the end of the journey.
      const isFinal = i === beats.length - 1;
      if (!isFinal) req(triggers.length > 0, `${at}.advance: mid-journey beat needs at least one trigger (else it is a dead end and later beats are unreachable)`);
      for (const k of triggers) {
        if (!(k in ADVANCE_KEYS)) { warnings.push(`${at}.advance.${k}: unknown trigger key`); continue; }
        req(typeof b.advance[k] === ADVANCE_KEYS[k], `${at}.advance.${k}: must be ${ADVANCE_KEYS[k]}`);
      }
    }
    if (b.consent_gate === true) anyConsentGate = true;
    if ("consent_gate" in b) req(typeof b.consent_gate === "boolean", `${at}.consent_gate: must be boolean`);
    if ("estrangement" in b) req(typeof b.estrangement === "boolean", `${at}.estrangement: must be boolean`);
  });

  // fallback_lines — the full set, plus keep_failed when anything is gated
  const fb = spec.fallback_lines || {};
  req(typeof fb === "object", `fallback_lines: required object`);
  for (const k of REQUIRED_FALLBACKS) {
    req(typeof fb[k] === "string" && fb[k].length > 0, `fallback_lines.${k}: required (in-voice failure line)`);
  }
  if (anyConsentGate) {
    req(typeof fb.keep_failed === "string" && fb.keep_failed.length > 0,
      `fallback_lines.keep_failed: required because a beat has consent_gate`);
    // A consent gate is meaningless without SOME consented-storage path. Member
    // journeys use the engine registry; anonymous threaded journeys (the
    // encounter's SEAM RULING) carry the keep off-model via threads + /api/keep.
    // Either satisfies the gate; neither present is a real bug.
    const hasRegistry = spec.registry && spec.registry.enabled === true;
    const hasThreads = spec.threads && spec.threads.enabled === true;
    req(hasRegistry || hasThreads,
      `a beat has consent_gate but there is no consented-storage path: set registry.enabled (member journeys) or threads.enabled (anonymous/threaded journeys)`);
  }

  // registration in the engine's registry
  if (typeof id === "string" && specsRegistry && !specsRegistry.includes(`${id}.json`)) {
    warnings.push(`not imported in netlify/functions/lib/specs.mts — this world is orphaned (the engine can't route to it)`);
  }

  return { errors, warnings, drafts: draftCensus(spec) };
}

// ── kit validation (lighter — kits are a different, prose-nested shape) ──────
export function validateKit(kit, filename) {
  const errors = [];
  const req = (c, m) => { if (!c) errors.push(m); };
  const stem = basename(filename).replace(/\.json$/, "");
  req(typeof kit.id === "string" && kit.id.length > 0, `id: required non-empty string`);
  req(typeof kit.title === "string", `title: required string`);
  req(kit.id === stem, `id "${kit.id}" must match filename "${stem}"`);
  return { errors, warnings: [], drafts: draftCensus(kit) };
}

// ── DRAFT census — count prose that is still a scaffold (ruling f) ───────────
// CHANGED 2026-09-25 on the founder's instruction: the scaffold marker no longer
// lives INSIDE the prose, because a visitor was reading "DRAFT — awaiting the
// founder's voice pass" on a live page. The state is now a machine flag —
// voice_pass: { pending, fields[] } — so the census still knows exactly which
// prose awaits his hand while no visitor ever sees the word. In-prose DRAFT is
// still counted, for any spec written before the change or by hand since.
export function draftCensus(obj) {
  const hits = [];
  if (obj?.voice_pass?.pending && Array.isArray(obj.voice_pass.fields)) {
    hits.push(...obj.voice_pass.fields);
  }
  const walk = (node, path) => {
    if (typeof node === "string") {
      // `draft` and `voice_pass` are the spec's own internal notes — never rendered.
      if (node.includes("DRAFT") && !/(^|\.)draft$/.test(path) && !path.startsWith("voice_pass")) hits.push(path);
    } else if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, `${path}[${i}]`));
    } else if (node && typeof node === "object") {
      for (const k of Object.keys(node)) walk(node[k], path ? `${path}.${k}` : k);
    }
  };
  walk(obj, "");
  return hits;
}

// ── run ──────────────────────────────────────────────────────────────────────
function listJson(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json") && !f.endsWith(".schema.json")).map((f) => join(dir, f));
}

function main() {
  const argPaths = process.argv.slice(2);
  let targets;
  if (argPaths.length) {
    targets = argPaths.map((p) => ({ path: p, kind: p.includes("/kits/") ? "kit" : "journey" }));
  } else {
    targets = [
      ...listJson(JOURNEYS).map((p) => ({ path: p, kind: "journey" })),
      ...listJson(KITS).map((p) => ({ path: p, kind: "kit" })),
    ];
  }

  let totalErrors = 0;
  const rel = (p) => p.replace(ROOT + "/", "");
  console.log(`validating ${targets.length} spec(s)\n`);

  for (const { path, kind } of targets) {
    let spec;
    try {
      spec = JSON.parse(readFileSync(path, "utf8"));
    } catch (e) {
      console.log(`✗ ${rel(path)} — NOT VALID JSON: ${e.message}`);
      totalErrors++;
      continue;
    }
    const { errors, warnings, drafts } = kind === "kit" ? validateKit(spec, path) : validateJourney(spec, path);
    totalErrors += errors.length;

    const mark = errors.length ? "✗" : "✓";
    const draftNote = drafts.length ? ` · ${drafts.length} DRAFT field${drafts.length === 1 ? "" : "s"}` : "";
    console.log(`${mark} ${rel(path)} [${kind}]${draftNote}`);
    for (const e of errors) console.log(`    ERROR   ${e}`);
    for (const w of warnings) console.log(`    warning ${w}`);
    if (drafts.length) console.log(`    draft   ${drafts.join(", ")}`);
  }

  console.log("");
  if (totalErrors) {
    console.log(`FAIL — ${totalErrors} error(s)`);
    process.exit(1);
  }
  console.log(`OK — ${targets.length} spec(s), 0 errors`);
}

if (import.meta.main) main();
