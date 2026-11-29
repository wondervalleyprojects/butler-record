import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { advance, assembleSystemPrompt } from "./engine.mts";
import { getSpec } from "./specs.mts";

// TASK 2 (plan 07): door provenance through the interview. The engine is generic —
// it only concatenates a spec-provided acknowledgment when a KNOWN door is present,
// and records the door on the kept chapter as its own field (never overloading
// `source`). These tests assert the golden-diff discipline and the no-keep silence.

const HERE = dirname(fileURLToPath(import.meta.url));
const GOLDEN = readFileSync(join(HERE, "../../../tools/probe/golden/interview-prompt.txt"), "utf8");

// Per-name stores, so we can assert the REGISTRY store is untouched while the
// (separate) counters store still ticks.
function mkStores() {
  const stores = {};
  const make = () => {
    const data = new Map();
    return {
      calls: { set: 0, del: 0 },
      async get(k) { return data.has(k) ? data.get(k) : null; },
      async setJSON(k, v) { this.calls.set++; data.set(k, v); },
      async delete(k) { this.calls.del++; data.delete(k); },
      _data: data,
    };
  };
  const getStore = ({ name }) => (stores[name] ??= make());
  return { getStore, stores };
}

test("golden-diff: a KNOWN door appends ONLY its acknowledgment to the composed prompt", async () => {
  const spec = getSpec("interview");
  const ack = spec.door_acknowledgments["2bornot2b"];
// CONVENTION CHANGED 2026-09-25 (founder): the scaffold marker left the prose
// — a visitor was reading it on a live page — and became a machine flag,
// voice_pass: { pending, fields[] }. The guard is the same in spirit: this world
// is NOT yet in his voice, and the flag must say so.
  assert.ok(ack, "interview must carry an ack for 2bornot2b");
  assert.ok(!/DRAFT/.test(ack), "the ack is model-facing prose — no scaffold marker in it");
  assert.ok(spec.voice_pass?.fields?.some((f) => f.includes("door_acknowledgments")), "and the door acks are tracked as awaiting his voice");

  let captured = null;
  const gen = async (_key, system) => {
    captured ??= system; // the first call is the real generation
    return { ok: true, status: 200, reply: "Noted." };
  };
  const { getStore } = mkStores();
  await advance(spec, [{ role: "user", content: "hello" }], { apiKey: "k", door: "2bornot2b" }, { generate: gen, getStore });

  // The ONLY difference from the golden system prompt is the appended ack section.
  assert.equal(captured, GOLDEN + "\n\n" + ack);
});

test("no door → composed prompt is byte-identical to the golden (the golden holds)", async () => {
  const spec = getSpec("interview");
  let captured = null;
  const gen = async (_key, system) => { captured ??= system; return { ok: true, status: 200, reply: "Noted." }; };
  const { getStore } = mkStores();
  await advance(spec, [{ role: "user", content: "hello" }], { apiKey: "k" }, { generate: gen, getStore });
  assert.equal(captured, GOLDEN);
  assert.equal(captured, assembleSystemPrompt(spec));
});

test("a known door with NO acknowledgment line adds nothing to the prompt", async () => {
  const spec = getSpec("interview");
  assert.equal(spec.door_acknowledgments["koboware"], undefined, "interview has no koboware line by design");
  let captured = null;
  const gen = async (_key, system) => { captured ??= system; return { ok: true, status: 200, reply: "Noted." }; };
  const { getStore } = mkStores();
  await advance(spec, [{ role: "user", content: "hi" }], { apiKey: "k", door: "koboware" }, { generate: gen, getStore });
  assert.equal(captured, GOLDEN); // no line for this door → no addition
});

test("on a keep, the chapter carries `door`; `source` stays the journey id", async () => {
  const spec = getSpec("interview");
  const { getStore, stores } = mkStores();
  // The generation obtains consent and emits the keep marker.
  const gen = async () => ({
    ok: true, status: 200,
    reply: 'It is kept. <remember name="Ada" word="">tends a rooftop garden and fears being forgotten</remember>',
  });
  const { reply } = await advance(
    spec,
    [{ role: "user", content: "yes, keep it" }],
    { apiKey: "k", door: "emoujia" },
    { generate: gen, getStore }
  );
  assert.ok(!/<remember/.test(reply), "marker must be stripped from the visible reply");

  const registry = stores["visitor-memory"];
  assert.equal(registry.calls.set, 1, "exactly one registry write");
  const record = [...registry._data.values()][0];
  const chapter = record.entries[0];
  assert.equal(chapter.source, "interview", "source stays the journey id (plan-02 semantics untouched)");
  assert.equal(chapter.door, "emoujia", "the door lands on its own field");
});

test("no-keep path writes NOTHING to the registry store (door never persisted for a non-member)", async () => {
  const spec = getSpec("interview");
  const { getStore, stores } = mkStores();
  // A plain reply — no consent, no marker. The visitor walks through anonymously.
  const gen = async () => ({ ok: true, status: 200, reply: "How did you find this place?" });
  await advance(
    spec,
    [{ role: "user", content: "just looking around" }],
    { apiKey: "k", door: "2bornot2b" },
    { generate: gen, getStore }
  );
  const registry = stores["visitor-memory"];
  assert.equal(registry.calls.set, 0, "registry store must be untouched on the no-keep path");
  assert.equal(registry.calls.del, 0, "no deletes either");
  // The counter (a different store) may tick — that's the funnel number, no identity.
});
