import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { validateJourney, validateKit, draftCensus } from "./validate.mjs";
import { extractFields, serializeWords, parseWords, applyWords, canonicalJson } from "./spec-words.mjs";
import { buildSkeleton } from "./new.mjs";
import { advance } from "../../netlify/functions/lib/engine.mts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const JOURNEYS = join(ROOT, "platform/journeys");
const GOLDEN = join(ROOT, "tools/probe/golden/interview-prompt.txt");

const readSpec = (id) => JSON.parse(readFileSync(join(JOURNEYS, `${id}.json`), "utf8"));
const journeyIds = () =>
  readdirSync(JOURNEYS).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));

// A minimal spec that passes every rule — the base each failing fixture mutates.
const goodSpec = () => ({
  id: "good",
  title: "Good — a valid fixture",
  mode: "solo",
  voice: "plain",
  registry: { enabled: false },
  counter_key: "good",
  fallback_lines: {
    no_key: "no key", rate_limited: "slow down", error: "error",
    registry_slow: "registry slow", empty_reply: "say again",
  },
  system_sections: ["one", "two"],
  beats: [
    { id: "a", meaning: "m1", surface_prompt: "s1", advance: { on_reply: true } },
    { id: "b", meaning: "m2", surface_prompt: "s2", advance: {} }, // final beat may be terminal
  ],
  completion: { altitude_reset: false },
});

// ═══ TASK 1 — the validator ═══════════════════════════════════════════════════

test("validator: a valid spec passes with zero errors", () => {
  const { errors } = validateJourney(goodSpec(), "good.json");
  assert.deepEqual(errors, [], `unexpected errors: ${errors.join("; ")}`);
});

test("validator: the repo as-committed has zero errors across every journey", () => {
  for (const id of journeyIds()) {
    const { errors } = validateJourney(readSpec(id), `${id}.json`);
    assert.deepEqual(errors, [], `${id}: ${errors.join("; ")}`);
  }
});

// Each lint rule has a fixture that trips exactly it.
const trips = (mutate, rx) => {
  const spec = goodSpec();
  mutate(spec);
  const { errors } = validateJourney(spec, "good.json");
  assert.ok(errors.length > 0, "expected at least one error");
  assert.ok(errors.some((e) => rx.test(e)), `expected an error matching ${rx}; got: ${errors.join(" | ")}`);
};

test("validator lint: missing required key (beats)", () => trips((s) => delete s.beats, /beats/));
test("validator lint: fewer than 2 beats", () => trips((s) => { s.beats = [s.beats[0]]; }, /at least 2/));
test("validator lint: bad mode enum", () => trips((s) => { s.mode = "duet"; }, /mode/));
test("validator lint: group without space_id", () => trips((s) => { s.mode = "group"; }, /space_id/));
test("validator lint: id must match filename", () => trips((s) => { s.id = "mismatch"; }, /match filename/));
test("validator lint: beat missing meaning", () => trips((s) => { delete s.beats[0].meaning; }, /meaning/));
test("validator lint: beat missing surface_prompt", () => trips((s) => { delete s.beats[0].surface_prompt; }, /surface_prompt/));
test("validator lint: mid-journey dead end (empty advance on non-final beat)", () =>
  trips((s) => { s.beats[0].advance = {}; }, /dead end/));
test("validator lint: missing a required fallback line", () =>
  trips((s) => { delete s.fallback_lines.registry_slow; }, /registry_slow/));
test("validator lint: consent_gate requires keep_failed", () =>
  trips((s) => { s.beats[0].consent_gate = true; s.registry = { enabled: true, store: "x" }; }, /keep_failed/));
test("validator lint: consent_gate requires a consented-storage path", () =>
  trips((s) => {
    s.beats[0].consent_gate = true;
    s.fallback_lines.keep_failed = "kept-failed";
    s.registry = { enabled: false };
  }, /consented-storage path/));

test("validator: consent_gate satisfied by threads.enabled (the encounter's seam)", () => {
  const s = goodSpec();
  s.beats[0].consent_gate = true;
  s.fallback_lines.keep_failed = "kept-failed";
  s.registry = { enabled: false };
  s.threads = { enabled: true };
  const { errors } = validateJourney(s, "good.json");
  assert.deepEqual(errors, [], `threads path should satisfy the gate: ${errors.join("; ")}`);
});

test("validator: DRAFT census counts and lists prose scaffolds", () => {
  const s = goodSpec();
  s.title = "DRAFT: title";
  s.system_sections = ["DRAFT: one", "done"];
  const hits = draftCensus(s);
  assert.ok(hits.includes("title"));
  assert.ok(hits.includes("system_sections[0]"));
  assert.ok(!hits.includes("system_sections[1]"));
});

test("validator: kit checks id/title/filename", () => {
  const { errors } = validateKit({ id: "k", title: "K" }, "k.json");
  assert.deepEqual(errors, []);
  const bad = validateKit({ id: "k", title: "K" }, "other.json");
  assert.ok(bad.errors.some((e) => /match filename/.test(e)));
});

// ═══ TASK 2 — the weaver ══════════════════════════════════════════════════════

test("golden: interview words → weave → system_sections join === golden, byte-for-byte", () => {
  const golden = readFileSync(GOLDEN, "utf8");
  const spec = readSpec("interview");
  // extract → serialize → parse → apply — the full pipeline, then join.
  const words = serializeWords("interview", extractFields(spec));
  const woven = applyWords(spec, parseWords(words));
  const assembled = woven.system_sections.join("\n\n");
  assert.equal(assembled.length, golden.length, "length must match");
  assert.equal(assembled, golden, "content must be byte-identical");
});

test("round-trip: every live journey is byte-identical after extract→weave", () => {
  for (const id of journeyIds()) {
    const spec = readSpec(id);
    const onDisk = canonicalJson(spec);
    const words = serializeWords(id, extractFields(spec));
    const woven = canonicalJson(applyWords(spec, parseWords(words)));
    assert.equal(woven, onDisk, `${id} did not round-trip byte-identically`);
  }
});

test("weaver rejects a words file naming a machinery field (entry_rule)", () => {
  const spec = readSpec("koboware-night");
  const words = serializeWords("koboware-night", extractFields(spec)) + `\n## entry_rule\nopen\n`;
  assert.throws(() => applyWords(spec, parseWords(words)), /no prose slot|machinery/i);
});

test("weaver rejects a words file missing a prose slot", () => {
  const spec = readSpec("echo-lot");
  const fields = extractFields(spec).slice(0, -1); // drop the last prose slot
  assert.throws(() => applyWords(spec, parseWords(serializeWords("echo-lot", fields))), /missing prose slot/i);
});

test("words encoding survives tricky prose (newlines, dashes, numbered lists)", () => {
  const spec = {
    ...goodSpec(),
    system_sections: ["line one\n- a dash line\n1. a numbered line\nend", "plain"],
  };
  const round = applyWords(spec, parseWords(serializeWords("good", extractFields(spec))));
  assert.equal(round.system_sections[0], spec.system_sections[0]);
});

// ═══ TASK 3 — the scaffold ════════════════════════════════════════════════════

test("scaffold: a new world validates, weaves round-trip, and advances on the engine", async () => {
  const spec = buildSkeleton("toy-fixture", "solo", "open");

  // validates (only the orphaned-registry warning, which is not an error)
  const { errors } = validateJourney(spec, "toy-fixture.json");
  assert.deepEqual(errors, [], `scaffold should validate: ${errors.join("; ")}`);

  // weaves round-trip with zero hand-edited JSON
  const woven = applyWords(spec, parseWords(serializeWords("toy-fixture", extractFields(spec))));
  assert.equal(canonicalJson(woven), canonicalJson(spec));

  // runs through the generic engine with a mocked model and zero engine edits
  const gen = async () => ({ ok: true, status: 200, reply: "toy-fixture received your message." });
  const { reply } = await advance(spec, [{ role: "user", content: "ping" }], { apiKey: "k" }, { generate: gen });
  assert.equal(reply, "toy-fixture received your message.");
});

test("scaffold: registry entry sets the gate machinery", () => {
  const gated = buildSkeleton("toy-gated", "solo", "registry");
  assert.equal(gated.entry_rule, "registry");
  assert.equal(gated.registry.enabled, true);
  const open = buildSkeleton("toy-open", "solo", "open");
  assert.equal("entry_rule" in open, false);
  assert.equal(open.registry.enabled, false);
});
