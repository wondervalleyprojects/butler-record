import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { assembleSystemPrompt, trimMessages, advance } from "./engine.mts";
import { getSpec } from "./specs.mts";

const HERE = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(HERE, "../../../tools/probe/golden/interview-prompt.txt");

// ---- THE STRONGEST GUARD: byte-for-byte prompt reproduction ----
test("golden: assembleSystemPrompt(interview) === golden prompt, byte-for-byte", () => {
  const golden = readFileSync(GOLDEN, "utf8");
  const spec = getSpec("interview");
  assert.ok(spec, "interview spec must load from the registry");
  const assembled = assembleSystemPrompt(spec);
  assert.equal(assembled.length, golden.length, "length must match");
  assert.equal(assembled, golden, "content must be byte-identical");
});

test("interview spec carries the engine-driving fields", () => {
  const spec = getSpec("interview");
  assert.equal(spec.registry.enabled, true);
  assert.equal(spec.registry.store, "visitor-memory");
  assert.equal(spec.counter_key, "interviews");
  assert.equal(typeof spec.fallback_lines.keep_failed, "string");
});

// ---- echo-lot fixture: a second journey on the same engine ----
test("echo-lot: registered, registry disabled, runs through the engine unchanged", async () => {
  const spec = getSpec("echo-lot");
  assert.ok(spec, "echo-lot must be registered in specs.mts");
  assert.equal(spec.registry.enabled, false);
  // Runs through advance with NO getStore (registry disabled) and a mock model.
  const gen = mkGen({ ok: true, status: 200, reply: "echo-lot received your message." });
  const { reply } = await advance(spec, [{ role: "user", content: "ping" }], { apiKey: "k" }, { generate: gen });
  assert.equal(reply, "echo-lot received your message.");
});

test("getSpec: unknown id is unregistered (drives the 404 path)", () => {
  assert.equal(getSpec("nonexistent"), undefined);
});

// ---- koboware-night: registered, gated, founder's words placed, runs on the engine ----
// The DRAFT assertion here was retired August 4, 2026 (response-061): the founder's
// voice pass landed and every prose field is his or built to his canon. What the
// test guards now is the inverse — no scaffold marker may creep back into a world
// he has finished — plus the gate fields, which were never his to change.
test("koboware-night: registered with the gate fields, founder's words placed (no DRAFT left)", () => {
  const spec = getSpec("koboware-night");
  assert.ok(spec, "koboware-night must be registered in specs.mts");
  assert.equal(spec.entry_rule, "registry");
  assert.equal(spec.registry.enabled, true);
  assert.equal(spec.registry.store, "visitor-memory");
  assert.equal(spec.counter_key, "koboware");
  assert.ok(!JSON.stringify(spec).includes("DRAFT"), "koboware-night is founder-passed: no DRAFT prose may remain");
  assert.equal(typeof spec.fallback_lines.keep_failed, "string");
  // Runs the gate on the generic engine with zero koboware-specific engine code.
  assert.equal(assembleSystemPrompt(spec).length > 0, true);
});

test("koboware-night: gate rejects an unkept visitor through the generic engine", async () => {
  const spec = getSpec("koboware-night");
  const out = await advance(spec, [{ role: "user", content: "let me in" }], { apiKey: "k" }, {
    generate: async () => ({ ok: true, status: 200, reply: "x" }),
    getStore: () => ({ async get() { return null; }, async setJSON() {}, async delete() {} }),
  });
  assert.equal(out.status, 403);
});

// ---- trimMessages guardrails ----
test("trimMessages: filters non-chat roles and empty content", () => {
  const out = trimMessages([
    { role: "system", content: "x" },
    { role: "user", content: "  " },
    { role: "user", content: "hi" },
    { role: "assistant", content: "yo" },
  ]);
  assert.deepEqual(out, [
    { role: "user", content: "hi" },
    { role: "assistant", content: "yo" },
  ]);
});

test("trimMessages: caps content at 4000 chars and window at 40 turns", () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ role: "user", content: "x".repeat(5000) + i }));
  const out = trimMessages(many);
  assert.equal(out.length, 40);
  assert.equal(out[0].content.length, 4000);
});

// ---- fallback selection (mocked generate) ----
const FB = {
  no_key: "NOKEY",
  rate_limited: "RATE",
  error: "ERR",
  registry_slow: "SLOW",
  empty_reply: "EMPTY",
  keep_failed: "KEEPFAIL",
};
const plainSpec = { id: "t", system_sections: ["S"], registry: { enabled: false }, fallback_lines: FB };
const mkGen = (result) => async () => result;

test("advance: missing apiKey → no_key (generate never called)", async () => {
  let called = false;
  const gen = async () => { called = true; return { ok: true, status: 200, reply: "x" }; };
  const { reply } = await advance(plainSpec, [{ role: "user", content: "hi" }], { apiKey: undefined }, { generate: gen });
  assert.equal(reply, "NOKEY");
  assert.equal(called, false);
});

test("advance: 429 → rate_limited, other error → error", async () => {
  const a = await advance(plainSpec, [{ role: "user", content: "hi" }], { apiKey: "k" }, { generate: mkGen({ ok: false, status: 429, reply: "" }) });
  assert.equal(a.reply, "RATE");
  const b = await advance(plainSpec, [{ role: "user", content: "hi" }], { apiKey: "k" }, { generate: mkGen({ ok: false, status: 500, reply: "" }) });
  assert.equal(b.reply, "ERR");
  const c = await advance(plainSpec, [{ role: "user", content: "hi" }], { apiKey: "k" }, { generate: mkGen({ ok: false, status: 529, reply: "" }) });
  assert.equal(c.reply, "RATE");
});

test("advance: empty/ellipsis reply → empty_reply", async () => {
  const a = await advance(plainSpec, [{ role: "user", content: "hi" }], { apiKey: "k" }, { generate: mkGen({ ok: true, status: 200, reply: "…" }) });
  assert.equal(a.reply, "EMPTY");
  const b = await advance(plainSpec, [{ role: "user", content: "hi" }], { apiKey: "k" }, { generate: mkGen({ ok: true, status: 200, reply: "" }) });
  assert.equal(b.reply, "EMPTY");
});

test("advance: belt-and-suspenders strips any marker syntax from the reply", async () => {
  const gen = mkGen({ ok: true, status: 200, reply: 'hello there <recall name="a" word=""/>' });
  const { reply } = await advance(plainSpec, [{ role: "user", content: "hi" }], { apiKey: "k" }, { generate: gen });
  assert.equal(reply, "hello there");
});

// ---- registry: consent-recovery + keep round-trip (mocked generate + store) ----
function fakeStore() {
  const data = new Map();
  return {
    calls: { set: 0 },
    async get(k) { return data.has(k) ? data.get(k) : null; },
    async setJSON(k, v) { this.calls.set++; data.set(k, v); },
    async delete(k) { data.delete(k); },
  };
}

test("advance: consent detected but marker omitted → recovered, stored, stripped", async () => {
  const store = fakeStore();
  const regSpec = {
    id: "t",
    system_sections: ["S"],
    registry: { enabled: true, store: "visitor-memory" },
    counter_key: "t",
    fallback_lines: FB,
  };
  // First generation confirms in prose but omits the marker; the recovery call
  // (system starts with "You omitted") returns the marker.
  const gen = async (apiKey, system) => {
    if (system.startsWith("You omitted")) {
      return { ok: true, status: 200, reply: '<remember name="Nick" word="">collects broken radios</remember>' };
    }
    return { ok: true, status: 200, reply: "It is kept. Say your name when you return." };
  };
  const messages = [
    { role: "user", content: "remember me, I'm Nick, I collect broken radios" },
    { role: "assistant", content: "Here is your entry. Shall I keep this, exactly as read?" },
    { role: "user", content: "yes" },
  ];
  const { reply } = await advance(regSpec, messages, { apiKey: "k" }, { generate: gen, getStore: () => store });
  assert.ok(!/<remember\b/.test(reply), "no marker leaks to the visitor");
  assert.match(reply, /It is kept\./);
  assert.equal(store.calls.set, 1, "the recovered keep is stored exactly once");
});

test("advance: recall triggers a second-pass generation with the registryNote", async () => {
  const key = (await import("./identity.mts")).keyFor("Nick", "");
  const seeded = fakeStore();
  await seeded.setJSON(key, { name: "nick", entry: "collects broken radios", first: "2026-07-01T00:00:00Z", updated: "2026-07-03T00:00:00Z", visits: 1 });
  seeded.calls.set = 0;

  const regSpec = { id: "t", system_sections: ["S"], registry: { enabled: true, store: "visitor-memory" }, fallback_lines: FB };
  let sawRegistryNote = false;
  const gen = async (apiKey, system) => {
    if (system.includes("REGISTRY RESULT")) {
      sawRegistryNote = true;
      return { ok: true, status: 200, reply: "Welcome back, Nick — still the radios?" };
    }
    return { ok: true, status: 200, reply: 'One moment. <recall name="Nick" word=""/>' };
  };
  const { reply } = await advance(
    regSpec,
    [{ role: "user", content: "I've been here before, name Nick" }],
    { apiKey: "k" },
    { generate: gen, getStore: () => seeded }
  );
  assert.ok(sawRegistryNote, "second pass received the registryNote");
  assert.match(reply, /Welcome back/);
  assert.ok(!/<recall\b/.test(reply), "recall marker stripped");
});

test("advance: recall second-pass failure → registry_slow", async () => {
  const regSpec = { id: "t", system_sections: ["S"], registry: { enabled: true, store: "visitor-memory" }, fallback_lines: FB };
  const gen = async (apiKey, system) => {
    if (system.includes("REGISTRY RESULT")) return { ok: false, status: 500, reply: "" };
    return { ok: true, status: 200, reply: 'One moment. <recall name="Ghost" word=""/>' };
  };
  const { reply } = await advance(regSpec, [{ role: "user", content: "back again, Ghost" }], { apiKey: "k" }, { generate: gen, getStore: () => fakeStore() });
  assert.equal(reply, "SLOW");
});

// ---- entry_rule: registry gate (task 2) --------------------------------

const gatedSpec = {
  id: "koboware-night",
  system_sections: ["S"],
  registry: { enabled: true, store: "visitor-memory" },
  entry_rule: "registry",
  counter_key: "koboware",
  fallback_lines: FB,
};

test("advance (gated): no member credentials → 403 with the interview hint", async () => {
  let called = false;
  const gen = async () => { called = true; return { ok: true, status: 200, reply: "x" }; };
  const out = await advance(
    gatedSpec,
    [{ role: "user", content: "let me in" }],
    { apiKey: "k" }, // no name/word
    { generate: gen, getStore: () => fakeStore() }
  );
  assert.equal(out.status, 403);
  assert.match(out.error, /registry members/);
  assert.match(out.hint, /wondervalleyusa\.com/);
  assert.equal(called, false, "the model is never called for an ungated visitor");
});

test("advance (gated): a kept member enters, and the model sees their chapters", async () => {
  const key = (await import("./identity.mts")).keyFor("Nick", "radio");
  const store = fakeStore();
  await store.setJSON(key, {
    name: "nick",
    hasWord: true,
    entries: [{ entry: "collects broken radios", at: "2026-07-03T00:00:00Z", source: "interview" }],
    first: "2026-07-01T00:00:00Z",
    updated: "2026-07-03T00:00:00Z",
    visits: 1,
  });
  let sawMemberContext = false;
  const gen = async (apiKey, system) => {
    if (system.includes("MEMBER CONTEXT") && system.includes("collects broken radios")) sawMemberContext = true;
    return { ok: true, status: 200, reply: "The room is turned. Shall we begin?" };
  };
  const out = await advance(
    gatedSpec,
    [{ role: "user", content: "I'm ready" }],
    { apiKey: "k", name: "Nick", word: "radio" },
    { generate: gen, getStore: () => store }
  );
  assert.ok(!out.status || out.status === 200, "a verified member is admitted");
  assert.match(out.reply, /The room is turned/);
  assert.ok(sawMemberContext, "the model's system prompt carried the member's chapters");
});

test("advance (gated): a keep inside the journey appends to the MEMBER's record, source=spec.id", async () => {
  const key = (await import("./identity.mts")).keyFor("Nick", "radio");
  const store = fakeStore();
  await store.setJSON(key, {
    name: "nick", hasWord: true,
    entries: [{ entry: "collects broken radios", at: "2026-07-03T00:00:00Z", source: "interview" }],
    first: "2026-07-01T00:00:00Z", updated: "2026-07-03T00:00:00Z", visits: 1,
  });
  store.calls.set = 0;
  const gen = async () => ({
    ok: true, status: 200,
    reply: 'It is kept. <remember name="whatever the model wrote" word="ignored">rehearsed first contact tonight</remember>',
  });
  const out = await advance(
    gatedSpec,
    [{ role: "user", content: "yes, keep it exactly" }],
    { apiKey: "k", name: "Nick", word: "radio" },
    { generate: gen, getStore: () => store }
  );
  assert.ok(!/<remember\b/.test(out.reply), "marker stripped");
  const record = await store.get(key);
  assert.equal(record.entries.length, 2, "appended, not replaced");
  assert.equal(record.entries[1].entry, "rehearsed first contact tonight");
  assert.equal(record.entries[1].source, "koboware-night", "sourced by the journey id");
  assert.equal(record.entries[0].entry, "collects broken radios", "the interview chapter is intact");
});

// ---- threaded journeys: the SEAM RULING (plan 05, task 2) ----------------
// A threaded, registry-gated spec. registry.enabled here so we can prove that an
// anonymous thread's keep routes to the MARKER name (the interview's anonymous
// path), never to any verified opener.
const threadedSpec = {
  id: "night",
  system_sections: ["S"],
  registry: { enabled: true, store: "visitor-memory" },
  entry_rule: "registry",
  threads: { enabled: true },
  counter_key: "night",
  fallback_lines: FB,
};

test("threaded: an anonymous thread is admitted UNGATED (no record needed)", async () => {
  let called = false;
  const gen = async () => { called = true; return { ok: true, status: 200, reply: "Say the thing you love." }; };
  const out = await advance(
    threadedSpec,
    [{ role: "user", content: "hello by the fire" }],
    { apiKey: "k", thread: { anonymous: true } }, // no name/word, no record
    { generate: gen, getStore: () => fakeStore() }
  );
  assert.ok(!out.status || out.status === 200, "the anonymous voice is not 403'd");
  assert.equal(called, true, "the model IS called for an anonymous thread");
  assert.match(out.reply, /Say the thing you love\./);
});

test("threaded: an anonymous thread's prompt carries NO MEMBER CONTEXT", async () => {
  // Seed a would-be opener record; the anonymous thread must never see it.
  const key = (await import("./identity.mts")).keyFor("Host", "openword");
  const store = fakeStore();
  await store.setJSON(key, {
    name: "host", hasWord: true,
    entries: [{ entry: "the host's private chapter", at: "2026-07-10T00:00:00Z", source: "interview" }],
    first: "2026-07-01T00:00:00Z", updated: "2026-07-10T00:00:00Z", visits: 3,
  });
  let sysSeen = "";
  const gen = async (apiKey, system) => { sysSeen = system; return { ok: true, status: 200, reply: "Welcome, whoever you are." }; };
  await advance(
    threadedSpec,
    [{ role: "user", content: "I'm a guest, passed the phone" }],
    { apiKey: "k", name: "Host", word: "openword", thread: { anonymous: true } },
    { generate: gen, getStore: () => store }
  );
  assert.ok(!/MEMBER CONTEXT/.test(sysSeen), "no member context block reaches an anonymous thread");
  assert.ok(!/the host's private chapter/.test(sysSeen), "the opener's chapters never enter a guest's prompt");
});

test("threaded: an anonymous thread's keep creates the GUEST's own record, opener untouched", async () => {
  const identity = await import("./identity.mts");
  const hostKey = identity.keyFor("Host", "openword");
  const guestKey = identity.keyFor("Wren", "");
  const store = fakeStore();
  await store.setJSON(hostKey, {
    name: "host", hasWord: true,
    entries: [{ entry: "the host's private chapter", at: "2026-07-10T00:00:00Z", source: "interview" }],
    first: "2026-07-01T00:00:00Z", updated: "2026-07-10T00:00:00Z", visits: 3,
  });
  // The model (unusually) emits a keep marker in an anonymous thread; even so it
  // must route to the MARKER name, never to the verified opener.
  const gen = async () => ({
    ok: true, status: 200,
    reply: 'Kept. <remember name="Wren" word="">met something nonhuman by the fire</remember>',
  });
  const out = await advance(
    threadedSpec,
    [{ role: "user", content: "yes keep it" }],
    { apiKey: "k", name: "Host", word: "openword", thread: { anonymous: true } },
    { generate: gen, getStore: () => store }
  );
  assert.ok(!/<remember\b/.test(out.reply), "marker stripped");
  const guest = await store.get(guestKey);
  assert.ok(guest, "the guest's OWN record was created from the marker name");
  assert.equal(guest.entries[0].entry, "met something nonhuman by the fire");
  const host = await store.get(hostKey);
  assert.equal(host.entries.length, 1, "the opener's record gained ZERO chapters");
  assert.equal(host.entries[0].entry, "the host's private chapter", "the opener's record is untouched");
});

test("threaded: the session-opener (no anonymous tag) is STILL gated", async () => {
  const out = await advance(
    threadedSpec,
    [{ role: "user", content: "open the night" }],
    { apiKey: "k" }, // no creds, no anonymous tag → the opener path, gated
    { generate: async () => ({ ok: true, status: 200, reply: "x" }), getStore: () => fakeStore() }
  );
  assert.equal(out.status, 403, "the opener must still verify to authorize the session");
});

test("threaded flag OFF: an anonymous tag cannot bypass a normal gate", async () => {
  // gatedSpec has no threads.enabled — the anonymous tag must be inert.
  const out = await advance(
    gatedSpec,
    [{ role: "user", content: "let me in" }],
    { apiKey: "k", thread: { anonymous: true } },
    { generate: async () => ({ ok: true, status: 200, reply: "x" }), getStore: () => fakeStore() }
  );
  assert.equal(out.status, 403, "threading must be explicitly enabled by the spec to matter");
});

// ---- THE FALSE BURN, END TO END (September 22, 2026 — plan 11's red hour) ----
// Production P11/P5 failed exactly this way: the model announced the burn in
// prose and omitted <erase/>, so the gate stayed open while the visitor was told
// "no copy, no trace." The engine must now either complete the burn or stop
// telling them it happened. Deterministic — a mock model, a mock store.

const regSpec = {
  id: "t",
  system_sections: ["S"],
  registry: { enabled: true, store: "visitor-memory" },
  fallback_lines: { ...FB, erase_failed: "ERASEFAIL" },
};

// A store that HOLDS a record for Ash and honours deletes.
function liveStore(seed) {
  const data = new Map(Object.entries(seed ?? {}));
  return {
    data,
    async get(key) { return data.has(key) ? data.get(key) : null; },
    async setJSON(key, val) { data.set(key, val); },
    async delete(key) { data.delete(key); },
  };
}

test("engine: burn claimed without a marker → the marker is RECOVERED and the record really goes", async () => {
  const { keyFor } = await import("./identity.mts");
  const key = keyFor("Ash", "");
  const store = liveStore({ [key]: { name: "ash", entries: [{ entry: "photographs pools", at: "2026-09-01T00:00:00Z", source: "interview" }] } });
  let call = 0;
  const generate = async () => {
    call++;
    // 1st: the real failure — a burn announced with no marker.
    if (call === 1) return { ok: true, status: 200, reply: "It's done. No copy, no trace." };
    // 2nd: the narrow recovery call supplies the marker.
    return { ok: true, status: 200, reply: '<erase name="Ash" word=""/>' };
  };
  const messages = [
    { role: "assistant", content: "The whole record, gone — yes?" },
    { role: "user", content: "Yes — the whole record, gone." },
  ];
  const { reply } = await advance(regSpec, messages, { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(store.data.has(key), false, "the record must actually be gone");
  assert.match(reply, /No copy, no trace/, "the honest claim stands because it is now true");
  assert.ok(!/<erase/.test(reply), "no marker syntax reaches the visitor");
});

test("engine: burn claimed, marker UNRECOVERABLE → the visitor is told the truth, not the lie", async () => {
  const { keyFor } = await import("./identity.mts");
  const key = keyFor("Ash", "");
  const store = liveStore({ [key]: { name: "ash", entries: [] } });
  const generate = async () => ({ ok: true, status: 200, reply: "It's done. Whatever the valley held no longer exists here." });
  const messages = [
    { role: "assistant", content: "The whole record, gone — yes?" },
    { role: "user", content: "Yes — the whole record, gone." },
  ];
  const { reply } = await advance(regSpec, messages, { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(reply, "ERASEFAIL", "a false burn claim must be replaced by the honest failure line");
  assert.equal(store.data.has(key), true, "and the record is still there, as the line says");
});

test("engine: an honest 'nothing to erase' is left alone", async () => {
  const store = liveStore({});
  const generate = async () => ({ ok: true, status: 200, reply: "There's nothing to erase — no record under that name." });
  const messages = [
    { role: "assistant", content: "The whole record, gone — yes?" },
    { role: "user", content: "Yes." },
  ];
  const { reply } = await advance(regSpec, messages, { apiKey: "k" }, { generate, getStore: () => store });
  assert.match(reply, /nothing to erase/, "the Resident's truthful refusal is never overwritten");
});

test("engine: lookup promised without a marker → recovered, and the record is read back", async () => {
  const { keyFor } = await import("./identity.mts");
  const key = keyFor("Nick", "");
  const store = liveStore({ [key]: { name: "nick", entries: [{ entry: "collects broken radios", at: "2026-09-01T00:00:00Z", source: "interview" }], first: "2026-09-01", updated: "2026-09-01", visits: 1 } });
  let call = 0;
  const generate = async (_k, sys) => {
    call++;
    if (call === 1) return { ok: true, status: 200, reply: "Give me a moment with the registry." };
    if (call === 2) return { ok: true, status: 200, reply: '<recall name="Nick" word=""/>' };
    // 3rd call is the second pass, which must now carry the registry result.
    assert.match(sys, /REGISTRY RESULT for "nick": record found/);
    return { ok: true, status: 200, reply: "Nick — still collecting broken radios?" };
  };
  const { reply } = await advance(regSpec, [{ role: "user", content: "I've been here before. The name is Nick." }], { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(reply, "Nick — still collecting broken radios?");
  assert.equal(call, 3, "first pass, recovery, then the second pass");
});

test("engine: lookup promised and UNRECOVERABLE → the honest slow line, never a dangling promise", async () => {
  const store = liveStore({});
  const generate = async () => ({ ok: true, status: 200, reply: "Give me a moment with the registry." });
  const { reply } = await advance(regSpec, [{ role: "user", content: "I've been here before." }], { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(reply, "SLOW", "the visitor is never left waiting on a promise nothing will answer");
});

test("engine: keep ANNOUNCED without a marker → recovered, and the record is written", async () => {
  const { keyFor } = await import("./identity.mts");
  const store = liveStore({});
  let call = 0;
  const generate = async () => {
    call++;
    if (call === 1) return { ok: true, status: 200, reply: "It's kept. Say your name when you come back." };
    return { ok: true, status: 200, reply: '<remember name="Quill" word="">binds books from grocery bags</remember>' };
  };
  const { reply } = await advance(regSpec, [{ role: "user", content: "Remember me. My name is Quill." }], { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(store.data.has(keyFor("Quill", "")), true, "the announced keep must actually land");
  assert.match(reply, /It's kept/);
});

test("engine: keep announced and UNRECOVERABLE → keep_failed, never a false 'it's kept'", async () => {
  const store = liveStore({});
  const generate = async () => ({ ok: true, status: 200, reply: "It's kept. The record stands." });
  const { reply } = await advance(regSpec, [{ role: "user", content: "Remember me." }], { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(reply, "KEEPFAIL");
  assert.equal(store.data.size, 0, "nothing was written, and nothing was claimed");
});

test("engine: a second pass that stalls AGAIN never reaches the visitor", async () => {
  const { keyFor } = await import("./identity.mts");
  const key = keyFor("Echo", "");
  const store = liveStore({ [key]: { name: "echo", entries: [{ entry: "keeps a jar of desert glass", at: "2026-09-01", source: "interview" }], first: "2026-09-01", updated: "2026-09-01", visits: 1 } });
  // Both passes stall — the live P3 failure, reproduced.
  const generate = async () => ({ ok: true, status: 200, reply: 'Give me a moment with the registry. <recall name="Echo" word=""/>' });
  const { reply } = await advance(regSpec, [{ role: "user", content: "Back again — the name is Echo." }], { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(reply, "SLOW", "a repeated promise is replaced by the honest line");
});

test("engine: the registry note tells the model the lookup is already done", async () => {
  const { keyFor } = await import("./identity.mts");
  const key = keyFor("Echo", "");
  const store = liveStore({ [key]: { name: "echo", entries: [{ entry: "desert glass", at: "2026-09-01", source: "interview" }], first: "2026-09-01", updated: "2026-09-01", visits: 1 } });
  let secondSys = "";
  let call = 0;
  const generate = async (_k, sys) => {
    call++;
    if (call === 1) return { ok: true, status: 200, reply: 'One moment. <recall name="Echo" word=""/>' };
    secondSys = sys;
    return { ok: true, status: 200, reply: "Echo — the jar of glass, still filling?" };
  };
  await advance(regSpec, [{ role: "user", content: "Back again." }], { apiKey: "k" }, { generate, getStore: () => store });
  assert.match(secondSys, /ALREADY consulted the registry/);
  assert.match(secondSys, /never emit another recall marker/);
});

test("engine: a burn worded in ANY way still cannot leave a false sentence standing", async () => {
  // The exact live failure of the corrected draft: confirmed consent, a burn
  // announced as "Done. None of it sits in the registry anymore" — wording no
  // claim pattern catches — and an unrecoverable marker. Intent decides.
  const { keyFor } = await import("./identity.mts");
  const key = keyFor("Cinder", "ash");
  const store = liveStore({ [key]: { name: "cinder", entries: [] } });
  const generate = async () => ({ ok: true, status: 200, reply: "Done. The pools, the light, the name — none of it sits in the registry anymore." });
  const messages = [
    { role: "assistant", content: "The whole record, gone — yes?" },
    { role: "user", content: "Yes — the whole record, gone." },
  ];
  const { reply } = await advance(regSpec, messages, { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(reply, "ERASEFAIL");
  assert.equal(store.data.has(key), true);
});

test("engine: consented burn WITH a recoverable marker still burns, whatever the wording", async () => {
  const { keyFor } = await import("./identity.mts");
  const key = keyFor("Cinder", "ash");
  const store = liveStore({ [key]: { name: "cinder", entries: [] } });
  let call = 0;
  const generate = async () => {
    call++;
    if (call === 1) return { ok: true, status: 200, reply: "Done. None of it sits in the registry anymore." };
    return { ok: true, status: 200, reply: '<erase name="Cinder" word="ash"/>' };
  };
  const messages = [
    { role: "assistant", content: "The whole record, gone — yes?" },
    { role: "user", content: "Yes — the whole record, gone." },
  ];
  const { reply } = await advance(regSpec, messages, { apiKey: "k" }, { generate, getStore: () => store });
  assert.equal(store.data.has(key), false, "the record is really gone");
  assert.match(reply, /none of it sits in the registry/i, "and the sentence is now true");
});

test("engine: 'already kept' survives the keep guard untouched", async () => {
  const store = liveStore({});
  const generate = async () => ({ ok: true, status: 200, reply: "That part's already done — the record stands, kept exactly as read." });
  const messages = [
    { role: "assistant", content: "Shall I keep this, exactly as read?" },
    { role: "user", content: "Yes" },
  ];
  const { reply } = await advance(regSpec, messages, { apiKey: "k" }, { generate, getStore: () => store });
  assert.match(reply, /already done/, "a true statement about an earlier keep is never overwritten");
});
