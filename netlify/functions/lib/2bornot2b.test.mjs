import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { advance } from "./engine.mts";
import { getSpec } from "./specs.mts";

// TASK 3 (plan 07): the proof doorway. Concept the founder's, machinery ours — it
// runs on the generic engine with ZERO engine edits, hard-capped (session + daily)
// so an open, unauthenticated door can never run away with the metered key.

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const PAGE = readFileSync(join(ROOT, "site/2bornot2b.html"), "utf8");

// A per-name store set (so we can seed/inspect the daily counter).
function mkStores(seed = {}) {
  const stores = {};
  const make = (init) => {
    const data = new Map(Object.entries(init ?? {}));
    return {
      calls: { set: 0 },
      async get(k) { return data.has(k) ? data.get(k) : null; },
      async setJSON(k, v) { this.calls.set++; data.set(k, v); },
      async delete(k) { data.delete(k); },
      _data: data,
    };
  };
  const getStore = ({ name }) => (stores[name] ??= make(seed[name]));
  return { getStore, stores };
}

const today = () => new Date().toISOString().slice(0, 10);

test("spec: registered, open, registry-disabled, hard-capped, DRAFT-declared", () => {
  const spec = getSpec("2bornot2b");
  assert.ok(spec, "2bornot2b must be registered in specs.mts");
  assert.equal(spec.entry_rule, "open");
  assert.equal(spec.registry.enabled, false);
  assert.equal(spec.counter_key, "2bornot2b");
  assert.equal(typeof spec.caps.session_turns, "number");
  assert.equal(typeof spec.caps.daily, "number");
// CONVENTION CHANGED 2026-09-25 (founder): the scaffold marker left the prose
// — a visitor was reading it on a live page — and became a machine flag,
// voice_pass: { pending, fields[] }. The guard is the same in spirit: this world
// is NOT yet in his voice, and the flag must say so.
  assert.ok(spec.voice_pass?.pending, "2bornot2b still awaits his voice — the flag must say so");
  assert.ok(!/DRAFT/.test(spec.title), "and the marker must never sit in a title a visitor can read");
  // The finale signal is documented for the page and instructed in the prompt.
  assert.ok(spec.system_sections.some((s) => s.includes("[[FIN]]")), "the finale signal is in the prompt");
});

test("engine runs it with ZERO engine edits (a generic solo run returns the model reply)", async () => {
  const spec = getSpec("2bornot2b");
  const { getStore } = mkStores();
  const gen = async () => ({ ok: true, status: 200, reply: "What are the two doors?" });
  const { reply } = await advance(spec, [{ role: "user", content: "I can't decide" }], { apiKey: "k" }, { generate: gen, getStore });
  assert.equal(reply, "What are the two doors?");
});

test("cap: past the per-session turn cap, refuse WITHOUT a model call", async () => {
  const spec = getSpec("2bornot2b");
  const { getStore } = mkStores();
  let called = false;
  const gen = async () => { called = true; return { ok: true, status: 200, reply: "x" }; };
  // session_turns is 8 → nine user turns must be refused.
  const msgs = [];
  for (let i = 0; i < 9; i++) {
    msgs.push({ role: "user", content: "turn " + i });
    msgs.push({ role: "assistant", content: "ok " + i });
  }
  msgs.pop(); // end on a user turn (9 user turns total)
  const { reply } = await advance(spec, msgs, { apiKey: "k" }, { generate: gen, getStore });
  assert.equal(reply, spec.fallback_lines.rate_limited);
  assert.equal(called, false, "no model call once the session cap is exceeded");
});

test("cap: exactly at the session cap still runs (boundary is >, not >=)", async () => {
  const spec = getSpec("2bornot2b");
  const { getStore } = mkStores();
  const gen = async () => ({ ok: true, status: 200, reply: "still going" });
  const msgs = [];
  for (let i = 0; i < spec.caps.session_turns; i++) {
    msgs.push({ role: "user", content: "u" + i });
    if (i < spec.caps.session_turns - 1) msgs.push({ role: "assistant", content: "a" + i });
  }
  const { reply } = await advance(spec, msgs, { apiKey: "k" }, { generate: gen, getStore });
  assert.equal(reply, "still going");
});

test("cap: at the daily ceiling, a NEW conversation is refused and the counter is NOT bumped", async () => {
  const spec = getSpec("2bornot2b");
  const { getStore, stores } = mkStores({ counters: { [`2bornot2b/${today()}`]: spec.caps.daily } });
  let called = false;
  const gen = async () => { called = true; return { ok: true, status: 200, reply: "x" }; };
  const { reply } = await advance(spec, [{ role: "user", content: "first message" }], { apiKey: "k" }, { generate: gen, getStore });
  assert.equal(reply, spec.fallback_lines.rate_limited);
  assert.equal(called, false, "no model call when the day is full");
  assert.equal(stores.counters._data.get(`2bornot2b/${today()}`), spec.caps.daily, "counter unchanged at the ceiling");
});

test("cap: under the daily ceiling, a new conversation runs and the counter ticks", async () => {
  const spec = getSpec("2bornot2b");
  const { getStore, stores } = mkStores({ counters: { [`2bornot2b/${today()}`]: 3 } });
  const gen = async () => ({ ok: true, status: 200, reply: "welcome" });
  const { reply } = await advance(spec, [{ role: "user", content: "hi" }], { apiKey: "k" }, { generate: gen, getStore });
  assert.equal(reply, "welcome");
  assert.equal(stores.counters._data.get(`2bornot2b/${today()}`), 4, "one new session counted");
});

// ---- the page: posture + self-contained + the finale wiring ----
test("page: noindex + unlinked posture, DRAFT", () => {
  assert.ok(/name="robots"\s+content="noindex"/.test(PAGE), "noindex present");
  assert.ok(/noindex/.test(PAGE), "the page keeps its unlinked, noindex posture");
  assert.ok(!/>[^<]*\bDraft\b[^<]*</i.test(PAGE), "and never shows a draft stamp to a visitor");
});

test("page: self-contained — no trackers, no CDN, and the ONLY external link is the passage into the valley", () => {
  assert.ok(!/googletagmanager|gtag\(/.test(PAGE), "no analytics");
  assert.ok(!/<script[^>]+src=/.test(PAGE), "no external scripts");
  assert.ok(!/<link[^>]+href=/.test(PAGE), "no external stylesheets/fonts");
  assert.ok(!/https?:\/\//.test(PAGE), "no absolute http(s) URLs (the passage is a same-origin path)");
  // The passage link is the finale door into the interview, carrying provenance.
  assert.ok(/href="\/resident\.html\?door=2bornot2b"/.test(PAGE), "the passage carries ?door=2bornot2b");
});

test("page: posts to the generic journey endpoint and handles the [[FIN]] finale signal", () => {
  assert.ok(/fetch\('\/api\/journey\/2bornot2b\/advance'/.test(PAGE), "posts to the generic endpoint");
  assert.ok(/\[\[FIN\]\]/.test(PAGE), "the page recognizes the finale signal");
  // The passage element is hidden by default and only revealed at the finale.
  assert.ok(/#passage\s*\{[^}]*display:\s*none/.test(PAGE), "passage hidden until the finale");
});
