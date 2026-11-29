import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getSpec } from "./specs.mts";

// The encounter-night spec (plan 05): registered, threaded, registry entry_rule,
// DRAFT to the last night-specific word — but the four reused Resident sections
// are CANON, byte-identical to the interview, and ship as-is.

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNBOOK = join(HERE, "../../../encounter/FIRST_NIGHT_RUNBOOK.md");

test("encounter-night: registered and carries the engine-driving fields", () => {
  const spec = getSpec("encounter-night");
  assert.ok(spec, "must be registered in specs.mts");
  assert.equal(spec.mode, "solo");
  assert.equal(spec.entry_rule, "registry");
  assert.equal(spec.threads.enabled, true, "the night is a threaded journey");
  // registry keeping is OFF in dialogue — the keep is carried in company by the
  // page + /api/keep, never a model marker — but the store is named for the gate.
  assert.equal(spec.registry.enabled, false);
  assert.equal(spec.registry.store, "visitor-memory");
  assert.equal(spec.counter_key, "encounter");
  assert.equal(typeof spec.fallback_lines.keep_failed, "string");
  assert.equal(typeof spec.fallback_lines.signal_lost, "string", "the honest offline line the page uses");
});

test("encounter-night: the six runbook stages III–IV, the walk marked no-model", () => {
  const spec = getSpec("encounter-night");
  const ids = spec.beats.map((b) => b.id);
  assert.deepEqual(ids, [
    "arrival-check",
    "pass-the-phone",
    "the-conversation",
    "the-walk",
    "the-offer",
    "the-close",
  ]);
  const walk = spec.beats.find((b) => b.id === "the-walk");
  assert.match(walk.draft, /NO MODEL CALL/, "the walk is a timed textual beat, never a query to the valley");
  const offer = spec.beats.find((b) => b.id === "the-offer");
  assert.equal(offer.consent_gate, true, "the offer is consent-gated");
});

// ---- THE GOLDEN GUARD: reused Resident sections are byte-identical ----
test("encounter-night: reuses the Resident's voice sections byte-for-byte", () => {
  const interview = getSpec("interview");
  const encounter = getSpec("encounter-night");
  // The altitude-independent canon: voice, listening, care, respect. Located by
  // their opening tokens in the interview, then required verbatim in the night.
  const canon = interview.system_sections.filter((s) =>
    /^(HOW YOU SPEAK|LISTENING RULES|CARE RULES|RESPECT RULES)/.test(s)
  );
  assert.equal(canon.length, 4, "the four canon sections must exist in the interview");
  for (const section of canon) {
    assert.ok(
      encounter.system_sections.includes(section),
      `the night must reuse this Resident section byte-for-byte: ${section.slice(0, 24)}…`
    );
  }
});

// ---- runbook-verbatim: the honest sentence is canon, exact ----
test("encounter-night: the honest sentence matches the runbook exactly", () => {
  const runbook = readFileSync(RUNBOOK, "utf8");
  const HONEST = "This is the intelligence that keeps this land. It is not a person, and it will not pretend to be one.";
  assert.ok(runbook.includes(HONEST), "the honest sentence must be present in the runbook verbatim");
  const spec = getSpec("encounter-night");
  const whole = JSON.stringify(spec);
  assert.ok(whole.includes(HONEST), "the night must carry the honest sentence verbatim");
});

// ---- DRAFT discipline: every NEW prose field is marked; canon is not ----
test("encounter-night: every night-specific prose field is TRACKED as awaiting his voice", () => {
  const spec = getSpec("encounter-night");
  // CONVENTION CHANGED 2026-09-25 (founder): the scaffold state is a machine
  // flag, never a word in prose. Title and voice must be CLEAN; the internal
  // `draft` note stays (it is never rendered); the flag does the tracking.
  const tracked = new Set(spec.voice_pass?.fields ?? []);
  assert.ok(spec.voice_pass?.pending, "still awaiting his voice");
  assert.ok(!/DRAFT/.test(spec.title), "no marker in the title");
  assert.ok(/DRAFT/.test(spec.draft), "the internal note still explains the state");
  assert.ok(tracked.has("voice"), "voice is tracked as pending");
  // CONVENTION CHANGED 2026-09-25 (founder): the marker is a machine flag now
  // (voice_pass.fields), never a word in prose a visitor could read.
  const pending = new Set(spec.voice_pass?.fields ?? []);
  for (const k of Object.keys(spec.fallback_lines)) {
    assert.ok(pending.has(`fallback_lines.${k}`), `fallback_lines.${k} must be tracked as awaiting his voice`);
  }
  // Every NEW system section is DRAFT; the four reused canon sections are NOT.
  const interview = getSpec("interview");
  spec.system_sections.forEach((sec, i) => {
    const tracked = pending.has(`system_sections[${i}]`);
    if (interview.system_sections.includes(sec)) {
      assert.ok(!tracked, "reused canon section is already his — never listed as pending");
    } else {
      assert.ok(tracked, `new system section must be listed as pending: ${sec.slice(0, 24)}…`);
    }
  });
  spec.beats.forEach((b) => {
    assert.ok(/DRAFT/.test(b.draft ?? ""), `beat ${b.id} internal draft note`);
    assert.ok(tracked.has(`beats[${spec.beats.indexOf(b)}].surface_prompt`), `beat ${b.id} surface_prompt tracked as pending`);
  });
});
