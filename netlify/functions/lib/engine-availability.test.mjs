// The availability window in the engine (plan 23, task 2): a journey offered for
// a limited time refuses outside it — before the gate and before any model call —
// and a journey without a window behaves exactly as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { advance, advanceGroup, assembleSystemPrompt } from "./engine.mts";
import { getSpec } from "./specs.mts";

const HERE = dirname(fileURLToPath(import.meta.url));

const countingGen = () => {
  const calls = [];
  const fn = async (...args) => {
    calls.push(args);
    return { ok: true, status: 200, reply: "the model spoke" };
  };
  fn.calls = calls;
  return fn;
};

const base = {
  id: "window-fixture",
  fallback_lines: { no_key: "nk", rate_limited: "rl", error: "er", registry_slow: "rs", empty_reply: "em", keep_failed: "kf" },
  system_sections: ["You are a fixture."],
  availability: { opens: "2026-12-21", closes: "2027-01-20" },
};
const at = (iso) => () => new Date(iso);
const msgs = [{ role: "user", content: "hello" }];

test("before the window: the honest default, and the model is never called", async () => {
  const gen = countingGen();
  const out = await advance(base, msgs, { apiKey: "k" }, { generate: gen, now: at("2026-12-21T07:59:59Z") });
  assert.equal(out.reply, "This is not open yet. It opens on its own date.");
  assert.equal(gen.calls.length, 0);
});

test("inside the window: the journey runs", async () => {
  const gen = countingGen();
  const out = await advance(base, msgs, { apiKey: "k" }, { generate: gen, now: at("2026-12-21T08:00:00Z") });
  assert.equal(out.reply, "the model spoke");
  assert.equal(gen.calls.length, 1);
});

test("at the close: refused with the closing line, and the model is never called", async () => {
  const gen = countingGen();
  const out = await advance(base, msgs, { apiKey: "k" }, { generate: gen, now: at("2027-01-20T08:00:00Z") });
  assert.match(out.reply, /^This has closed/);
  assert.match(out.reply, /Anything you chose to keep is still yours/);
  assert.equal(gen.calls.length, 0);
});

test("a spec may say the window lines in its own voice", async () => {
  const voiced = { ...base, fallback_lines: { ...base.fallback_lines, not_open: "Not yet, friend.", closed: "Gone, as promised." } };
  assert.equal((await advance(voiced, msgs, { apiKey: "k" }, { generate: countingGen(), now: at("2026-01-01T00:00:00Z") })).reply, "Not yet, friend.");
  assert.equal((await advance(voiced, msgs, { apiKey: "k" }, { generate: countingGen(), now: at("2027-02-01T00:00:00Z") })).reply, "Gone, as promised.");
});

test("the window refuses BEFORE the registry gate — a closed volume never looks anyone up", async () => {
  let lookups = 0;
  const gated = { ...base, entry_rule: "registry", registry: { enabled: true, store: "visitor-memory" } };
  const getStore = () => ({ async get() { lookups++; return null; }, async setJSON() {}, async delete() {} });
  const out = await advance(gated, msgs, { apiKey: "k", name: "someone", word: "w" }, { generate: countingGen(), getStore, now: at("2027-03-01T00:00:00Z") });
  assert.match(out.reply, /^This has closed/);
  assert.equal(out.status, undefined);
  assert.equal(lookups, 0);
});

test("no window = unchanged: a spec without availability runs at any date", async () => {
  const { availability, ...open } = base;
  for (const iso of ["1999-01-01T00:00:00Z", "2099-12-31T23:00:00Z"]) {
    const gen = countingGen();
    const out = await advance(open, msgs, { apiKey: "k" }, { generate: gen, now: at(iso) });
    assert.equal(out.reply, "the model spoke");
  }
});

test("the group engine honors the window too", async () => {
  const group = { ...base, mode: "group", beats: [{ id: "a", meaning: "m", surface_prompt: "s", advance: {} }, { id: "b", meaning: "m", surface_prompt: "s", advance: {} }] };
  const gen = countingGen();
  const out = await advanceGroup(group, "hi", { apiKey: "k" }, { generate: gen, getStore: () => ({}), now: at("2027-02-01T00:00:00Z") });
  assert.match(out.reply, /^This has closed/);
  assert.equal(gen.calls.length, 0);
});

test("the interview carries no window, and its golden prompt is byte-identical", () => {
  const spec = getSpec("interview");
  assert.equal(spec.availability, undefined);
  const golden = readFileSync(join(HERE, "../../../tools/probe/golden/interview-prompt.txt"), "utf8");
  assert.equal(assembleSystemPrompt(spec), golden);
});

test("the engine stays story-free: no catalog vocabulary in engine code (comments exempt)", () => {
  const src = readFileSync(join(HERE, "engine.mts"), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  for (const word of ["catalog", "volume", "keepsake"]) {
    assert.ok(!code.toLowerCase().includes(word), `engine code must not know the word "${word}"`);
  }
});
