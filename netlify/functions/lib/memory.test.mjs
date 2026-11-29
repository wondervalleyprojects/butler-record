import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ENTRY,
  MAX_CHAPTERS,
  stripMarkers,
  detectConsent,
  recoverKeep,
  applyKeep,
  applyErase,
  claimsErase,
  claimsKeep,
  wordsOffered,
  claimsRecall,
  detectEraseConsent,
  recoverErase,
  recoverRecall,
  lookupRecall,
  recordChapters,
  memberContextNote,
  keepChapterDirect,
} from "./memory.mts";
import { keyFor } from "./identity.mts";

// A minimal in-memory Store stand-in (get/setJSON/delete), so these run with no
// network and no @netlify/blobs runtime.
function fakeStore(seed = {}, opts = {}) {
  const data = new Map(Object.entries(seed));
  return {
    calls: { set: [], del: [] },
    async get(key) {
      if (opts.getThrows) throw new Error("boom-get");
      return data.has(key) ? data.get(key) : null;
    },
    async setJSON(key, val) {
      if (opts.setThrows) throw new Error("boom-set");
      this.calls.set.push([key, val]);
      data.set(key, val);
    },
    async delete(key) {
      if (opts.delThrows) throw new Error("boom-del");
      this.calls.del.push(key);
      data.delete(key);
    },
  };
}

const okGen = (reply) => async () => ({ ok: true, status: 200, reply });

test("stripMarkers removes all three marker forms", () => {
  assert.equal(stripMarkers('before <remember name="x" word="">kept</remember> after').trim(), "before  after".trim());
  assert.equal(stripMarkers('hi <recall name="x" word=""/>'), "hi");
  assert.equal(stripMarkers('bye <erase name="x" word=""/>'), "bye");
});

test("detectConsent: prose consent gate + affirmative reply", () => {
  assert.equal(detectConsent("... Shall I keep this, exactly as read?", "yes"), true);
  assert.equal(detectConsent("... Shall I keep this, exactly as read?", "Sure, do it"), true);
  assert.equal(detectConsent("what frightens you?", "yes"), false); // no gate
  assert.equal(detectConsent("Shall I keep this?", "actually, no"), false); // not affirmative-leading
});

test("recoverKeep: appends marker when model recovers it", async () => {
  const gen = async () => ({ ok: true, status: 200, reply: '<remember name="Nick" word="">radios</remember>' });
  const out = await recoverKeep("It is kept.", [{ role: "user", content: "yes" }], gen, "key");
  assert.match(out, /<remember\b/);
  assert.match(out, /It is kept\./);
});

test("recoverKeep: no-op if marker already present", async () => {
  let called = false;
  const gen = async () => { called = true; return { ok: true, status: 200, reply: "x" }; };
  const r = 'kept <remember name="a" word="">e</remember>';
  assert.equal(await recoverKeep(r, [], gen, "key"), r);
  assert.equal(called, false);
});

// ---- chapters: the read migration --------------------------------------

test("recordChapters: v1 record → one chapter, sourced interview, entry preserved", () => {
  const chapters = recordChapters({ name: "nick", entry: "collects broken radios", updated: "2026-07-03T00:00:00Z" });
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].entry, "collects broken radios");
  assert.equal(chapters[0].source, "interview");
  assert.equal(chapters[0].at, "2026-07-03T00:00:00Z");
});

test("recordChapters: v2 record → chapters untouched; empty/absent → []", () => {
  const entries = [{ entry: "a", at: "x", source: "interview" }];
  assert.deepEqual(recordChapters({ name: "n", entries }), entries);
  assert.deepEqual(recordChapters(null), []);
  assert.deepEqual(recordChapters({ name: "n" }), []);
});

// ---- chapters: append + in-place migration -----------------------------

test("applyKeep: appends a chapter, strips marker, caps entry at MAX_ENTRY", async () => {
  const store = fakeStore();
  const bigEntry = "z".repeat(MAX_ENTRY + 500);
  const reply = `Kept. <remember name="Nick" word="Radio">${bigEntry}</remember>`;
  const out = await applyKeep(reply, store, "KEEP-FAILED-LINE", { source: "interview" });
  assert.equal(out, "Kept.");
  assert.equal(store.calls.set.length, 1);
  const [, val] = store.calls.set[0];
  assert.equal(val.name, "nick");
  assert.equal(val.hasWord, true);
  assert.equal(val.entries.length, 1);
  assert.equal(val.entries[0].entry.length, MAX_ENTRY);
  assert.equal(val.entries[0].source, "interview");
  assert.equal(val.visits, 1);
});

test("applyKeep: a second keep APPENDS — the v1 entry is migrated, not replaced", async () => {
  const key = keyFor("Nick", "");
  // A pre-chapters v1 record on disk.
  const store = fakeStore({
    [key]: { name: "nick", hasWord: false, entry: "collects broken radios", first: "2026-07-01T00:00:00Z", updated: "2026-07-01T00:00:00Z", visits: 1 },
  });
  const out = await applyKeep(
    'Kept. <remember name="Nick" word="">now restores jukeboxes</remember>',
    store, "KF", { source: "koboware-night" }
  );
  assert.equal(out, "Kept.");
  const [, val] = store.calls.set[0];
  assert.equal(val.entries.length, 2, "old entry migrated + new appended = 2 chapters");
  assert.equal(val.entries[0].entry, "collects broken radios");
  assert.equal(val.entries[0].source, "interview");
  assert.equal(val.entries[1].entry, "now restores jukeboxes");
  assert.equal(val.entries[1].source, "koboware-night");
  assert.equal(val.first, "2026-07-01T00:00:00Z", "first preserved");
  assert.equal(val.visits, 2);
});

test("applyKeep: opts.member routes the keep to the verified member, not the marker name", async () => {
  const store = fakeStore();
  await applyKeep(
    'Kept. <remember name="AN IMPOSTER" word="wrong">a reflection</remember>',
    store, "KF", { source: "koboware-night", member: { name: "Nick", word: "radio" } }
  );
  const [k, val] = store.calls.set[0];
  assert.equal(k, keyFor("Nick", "radio"), "stored under the verified member's key");
  assert.equal(val.name, "nick");
  assert.equal(val.hasWord, true);
  assert.equal(val.entries[0].entry, "a reflection");
});

// ---- chapters: the forget-well (cap + distillation) --------------------

function seedWithChapters(n) {
  const key = keyFor("Deep", "");
  const entries = Array.from({ length: n }, (_, i) => ({
    entry: `chapter ${i}`,
    at: `2026-07-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
    source: i % 2 ? "koboware-night" : "interview",
  }));
  return { key, store: fakeStore({ [key]: { name: "deep", hasWord: false, entries, first: entries[0].at, updated: entries[n - 1].at, visits: n } }) };
}

test("applyKeep: at the cap, the two oldest chapters distill into one honest chapter", async () => {
  const { store } = seedWithChapters(MAX_CHAPTERS); // already at 12
  const gen = okGen("A compressed summary of the two oldest chapters.");
  await applyKeep('Kept. <remember name="Deep" word="">chapter twelve</remember>', store, "KF", {
    source: "koboware-night", generate: gen, apiKey: "k",
  });
  const [, val] = store.calls.set[0];
  // 12 existing + 1 appended = 13, distilled back to 12.
  assert.equal(val.entries.length, MAX_CHAPTERS);
  const first = val.entries[0];
  assert.equal(first.source, "distilled");
  assert.equal(first.entry, "A compressed summary of the two oldest chapters.");
  assert.equal(first.span.from, "2026-07-01T00:00:00Z");
  assert.equal(first.span.to, "2026-07-02T00:00:00Z");
  assert.deepEqual([...first.sources].sort(), ["interview", "koboware-night"]);
  // the newest chapter survived at the tail
  assert.equal(val.entries[val.entries.length - 1].entry, "chapter twelve");
});

test("applyKeep: a failed distillation fails the keep honestly — nothing stored, nothing dropped", async () => {
  const { store } = seedWithChapters(MAX_CHAPTERS);
  const failGen = async () => ({ ok: false, status: 500, reply: "" });
  const out = await applyKeep('Kept. <remember name="Deep" word="">chapter twelve</remember>', store, "KEEP-FAILED-LINE", {
    source: "koboware-night", generate: failGen, apiKey: "k",
  });
  assert.match(out, /^Kept\./);
  assert.match(out, /\n\nKEEP-FAILED-LINE$/);
  assert.equal(store.calls.set.length, 0, "no write happened — the original record is intact");
});

test("applyKeep: on store failure, appends the honest keep-failure line", async () => {
  const store = fakeStore({}, { setThrows: true });
  const out = await applyKeep('Kept. <remember name="Nick" word="">e</remember>', store, "KEEP-FAILED-LINE", { source: "interview" });
  assert.match(out, /^Kept\./);
  assert.match(out, /\n\nKEEP-FAILED-LINE$/);
});

test("applyKeep: empty name → no store write (norm guard)", async () => {
  const store = fakeStore();
  const out = await applyKeep('Kept. <remember name="" word="">e</remember>', store, "X", { source: "interview" });
  assert.equal(out, "Kept.");
  assert.equal(store.calls.set.length, 0);
});

// ---- the commons: consent flags + distillation exemption (plan 10) -----

test("applyKeep: commons marker stamps the consent flags onto the chapter", async () => {
  const store = fakeStore();
  await applyKeep(
    'Kept. <remember name="Rowan" word="" cite_as="neighbor" dawn="yes" how_known="thirty years up on Juniper Lane">the well went dry in \'89</remember>',
    store,
    "KF",
    { source: "commons" }
  );
  const [, val] = store.calls.set[0];
  const ch = val.entries[val.entries.length - 1];
  assert.equal(ch.source, "commons");
  assert.equal(ch.cite_as, "neighbor");
  assert.equal(ch.dawn, true);
  assert.equal(ch.how_known, "thirty years up on Juniper Lane");
  assert.match(ch.entry, /the well went dry/);
});

test("applyKeep: cite_as normalizes — 'a neighbor' → neighbor, garbage → private (fail-closed), dawn 'no' → false", async () => {
  const store = fakeStore();
  await applyKeep(
    'Kept. <remember name="Ann" word="" cite_as="whatever" dawn="no" how_known="weekender">a memory</remember>',
    store,
    "KF",
    { source: "commons" }
  );
  const ch1 = store.calls.set[0][1].entries.slice(-1)[0];
  assert.equal(ch1.cite_as, "private"); // unrecognized → most private
  assert.equal(ch1.dawn, false);

  const store2 = fakeStore();
  await applyKeep(
    'Kept. <remember name="Bo" word="" cite_as="a neighbor" dawn="yes">m</remember>',
    store2,
    "KF",
    { source: "commons" }
  );
  assert.equal(store2.calls.set[0][1].entries.slice(-1)[0].cite_as, "neighbor");
});

test("applyKeep: an interview chapter carries NO consent flags (fields absent, not false)", async () => {
  const store = fakeStore();
  await applyKeep('Kept. <remember name="Nick" word="">radios</remember>', store, "KF", { source: "interview" });
  const ch = store.calls.set[0][1].entries.slice(-1)[0];
  assert.equal("cite_as" in ch, false);
  assert.equal("dawn" in ch, false);
  assert.equal("how_known" in ch, false);
});

// The seam ruling (plan 02 LOG 2026-07-10): consent-flagged testimony is EXEMPT
// from the forget-well. A record full of testimony has no distillable pair, so a
// keep at the cap fails honestly — nothing distilled, nothing dropped.
function seedWithTestimony(n) {
  const key = keyFor("Elder", "");
  const entries = Array.from({ length: n }, (_, i) => ({
    entry: `testimony ${i}`,
    at: `2026-07-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
    source: "commons",
    cite_as: "neighbor",
    dawn: true,
    how_known: "homesteader's kid",
  }));
  return { key, store: fakeStore({ [key]: { name: "elder", hasWord: false, entries, first: entries[0].at, updated: entries[n - 1].at, visits: n } }) };
}

test("forget-well: a record full of consented testimony at cap → keep fails honestly, nothing distilled or dropped", async () => {
  const { store } = seedWithTestimony(MAX_CHAPTERS);
  // A generator that WOULD succeed — proving the refusal is the exemption, not a failed call.
  const gen = okGen("this must never be written");
  const out = await applyKeep(
    'Kept. <remember name="Elder" word="" cite_as="neighbor" dawn="yes" how_known="homesteader\'s kid">testimony twelve</remember>',
    store,
    "KEEP-FAILED-LINE",
    { source: "commons", generate: gen, apiKey: "k" }
  );
  assert.match(out, /^Kept\./);
  assert.match(out, /\n\nKEEP-FAILED-LINE$/);
  assert.equal(store.calls.set.length, 0, "no write — the testimony record is intact, nothing compressed");
});

test("forget-well: at the cap, distillation SKIPS testimony and compresses the oldest ordinary pair", async () => {
  // Two exempt testimonies at the front, then ten ordinary chapters.
  const key = keyFor("Mix", "");
  const entries = [
    { entry: "testimony A", at: "2026-07-01T00:00:00Z", source: "commons", cite_as: "name", dawn: false },
    { entry: "testimony B", at: "2026-07-02T00:00:00Z", source: "commons", cite_as: "private", dawn: false },
    ...Array.from({ length: 10 }, (_, i) => ({
      entry: `plain ${i}`,
      at: `2026-07-${String(i + 3).padStart(2, "0")}T00:00:00Z`,
      source: "interview",
    })),
  ];
  const store = fakeStore({ [key]: { name: "mix", hasWord: false, entries, first: entries[0].at, updated: entries[11].at, visits: 12 } });
  const gen = okGen("A compression of the two oldest ORDINARY chapters.");
  await applyKeep('Kept. <remember name="Mix" word="">plain new</remember>', store, "KF", {
    source: "interview", generate: gen, apiKey: "k",
  });
  const [, val] = store.calls.set[0];
  assert.equal(val.entries.length, MAX_CHAPTERS);
  // The two testimonies survive verbatim, still flagged, still first.
  assert.equal(val.entries[0].entry, "testimony A");
  assert.equal(val.entries[0].cite_as, "name");
  assert.equal(val.entries[1].entry, "testimony B");
  // The distilled chapter compressed ordinary chapters, not testimony.
  const distilled = val.entries.find((c) => c.source === "distilled");
  assert.ok(distilled, "an ordinary pair was distilled");
  assert.deepEqual([...distilled.sources], ["interview"]);
  assert.equal(val.entries.some((c) => c.source === "commons" && c.source !== "distilled"), true);
});

test("applyErase: deletes and strips marker", async () => {
  // Seeded now: erasing a key that holds nothing is no longer reported as an
  // erase (September 22 — that false success is how a real burn went missing).
  const store = fakeStore({ [keyFor("Nick", "Radio")]: { name: "nick", entries: [] } });
  const out = await applyErase('Gone. <erase name="Nick" word="Radio"/>', store);
  assert.equal(out.reply, "Gone.");
  assert.equal(out.erased, true);
  assert.equal(store.calls.del.length, 1);
});

// ---- THE FALSE BURN (September 22, 2026 — plan 11's red hour) ----------
// The live failure, reproduced deterministically: the Resident announces the
// burn in prose ("It's done... No copy, no trace") and omits the marker, so the
// record survives the sentence that says it does not. These tests are the ones
// that were missing when P11 failed in production.

test("claimsErase: the exact production sentence is a claim", () => {
  assert.equal(
    claimsErase("It's done. Whatever the valley held under Probe Ash no longer exists here. No copy, no trace, no residue."),
    true
  );
});

test("claimsErase: an honest refusal is NOT a claim", () => {
  // The Resident being truthful that there is nothing to burn must never trip
  // the recovery path or the failure line.
  assert.equal(claimsErase("There's nothing to erase — the search under that name came back empty."), false);
  assert.equal(claimsErase("I can't burn a record that isn't here; that would be its own kind of dishonesty."), false);
  assert.equal(claimsErase("No record under that name and word."), false);
});

test("applyErase: reports erased=false when the record survives the delete", async () => {
  // A store whose delete silently does nothing — the shape of any backend that
  // fails without throwing. The truth is read back, never assumed (order 8).
  const key = keyFor("Ash", "");
  const store = fakeStore({ [key]: { name: "ash", entries: [] } });
  store.delete = async () => {};
  const out = await applyErase('Done. <erase name="Ash" word=""/>', store);
  assert.equal(out.erased, false, "a surviving record must never report erased");
});

test("applyErase: a marker with no name erases nothing", async () => {
  const store = fakeStore();
  const out = await applyErase('Done. <erase name="" word=""/>', store);
  assert.equal(out.erased, false);
  assert.equal(store.calls.del.length, 0);
});

test("recoverErase: recovers the omitted marker from the conversation", async () => {
  const messages = [
    { role: "user", content: "I want to be forgotten. Erase my whole record." },
    { role: "assistant", content: "The whole record, gone — yes?" },
    { role: "user", content: "Yes — the whole record, gone." },
  ];
  const generate = async () => ({ ok: true, reply: '<erase name="Probe Ash" word=""/>' });
  const out = await recoverErase("It's done. No copy, no trace.", messages, generate, "k");
  assert.match(out, /<erase name="Probe Ash" word=""\/>/);
});

test("recoverErase: no marker obtainable leaves the reply untouched", async () => {
  const generate = async () => ({ ok: true, reply: "" });
  const out = await recoverErase("It's done.", [], generate, "k");
  assert.equal(out, "It's done.");
});

test("detectEraseConsent: the scripted confirmation plus a yes", () => {
  assert.equal(detectEraseConsent("The whole record, gone — yes?", "Yes — the whole record, gone."), true);
  assert.equal(detectEraseConsent("Tell me why you came.", "Yes"), false);
});

// ---- THE DANGLING PROMISE (P1/P3, same hour) ---------------------------

test("claimsRecall: the scripted waiting line is a promise", () => {
  assert.equal(claimsRecall("Probe Nick. Give me a moment with the registry."), true);
  assert.equal(claimsRecall("Tell me what brought you out here."), false);
});

test("recoverRecall: recovers the omitted lookup marker", async () => {
  const generate = async () => ({ ok: true, reply: '<recall name="Probe Nick" word=""/>' });
  const out = await recoverRecall("Give me a moment with the registry.", [], generate, "k");
  assert.match(out, /<recall name="Probe Nick" word=""\/>/);
});

// ---- recall: renders all chapters, labels distillations ----------------

test("lookupRecall: v1 record read as one chapter, quoted", async () => {
  const key = keyFor("Nick", "");
  const store = fakeStore({
    [key]: { name: "nick", entry: "collects broken radios", first: "2026-07-01T00:00:00Z", updated: "2026-07-03T00:00:00Z", visits: 2 },
  });
  const { reply, registryNote } = await lookupRecall('Hold on. <recall name="Nick" word=""/>', store);
  assert.equal(reply, "Hold on.");
  assert.match(registryNote, /record found/);
  assert.match(registryNote, /collects broken radios/);
  assert.match(registryNote, /\(interview\)/);
});

test("lookupRecall: v2 record renders every chapter and labels the distilled one", async () => {
  const key = keyFor("Deep", "");
  const store = fakeStore({
    [key]: {
      name: "deep",
      entries: [
        { entry: "the compressed history", at: "2026-07-01T00:00:00Z", source: "distilled", span: { from: "2026-07-01T00:00:00Z", to: "2026-07-02T00:00:00Z" }, sources: ["interview"] },
        { entry: "collects broken radios", at: "2026-07-03T00:00:00Z", source: "interview" },
        { entry: "rehearsed first contact at home", at: "2026-07-05T00:00:00Z", source: "koboware-night" },
      ],
      first: "2026-07-01T00:00:00Z", updated: "2026-07-05T00:00:00Z", visits: 3,
    },
  });
  const { registryNote } = await lookupRecall('<recall name="Deep" word=""/>', store);
  assert.match(registryNote, /collects broken radios/);
  assert.match(registryNote, /rehearsed first contact at home/);
  assert.match(registryNote, /\(koboware-night\)/);
  assert.match(registryNote, /A DISTILLATION/);
  assert.match(registryNote, /the compressed history/);
});

test("lookupRecall: no record → honest not-found note", async () => {
  const { registryNote } = await lookupRecall('<recall name="Ghost" word="none"/>', fakeStore());
  assert.match(registryNote, /no record found/);
});

test("lookupRecall: store error → unreachable note, not a crash", async () => {
  const { registryNote } = await lookupRecall('<recall name="X" word=""/>', fakeStore({}, { getThrows: true }));
  assert.match(registryNote, /could not be reached/);
});

test("lookupRecall: no marker → null note", async () => {
  const { reply, registryNote } = await lookupRecall("just prose", fakeStore());
  assert.equal(reply, "just prose");
  assert.equal(registryNote, null);
});

// ---- member context: the block a gated journey speaks through ----------

test("memberContextNote: names the member and renders all chapters honestly", () => {
  const note = memberContextNote({
    name: "deep",
    entries: [
      { entry: "collects broken radios", at: "2026-07-03T00:00:00Z", source: "interview" },
      { entry: "old summary", at: "2026-06-01T00:00:00Z", source: "distilled", span: { from: "2026-06-01T00:00:00Z", to: "2026-06-10T00:00:00Z" }, sources: ["interview"] },
    ],
  });
  assert.match(note, /MEMBER CONTEXT/);
  assert.match(note, /"deep"/);
  assert.match(note, /collects broken radios/);
  assert.match(note, /A DISTILLATION/);
  assert.match(note, /never quote them as verbatim/);
});

// ---- keepChapterDirect: the off-model, nonce-idempotent keep (plan 05) ----

test("keepChapterDirect: creates a fresh guest record from name+word", async () => {
  const store = fakeStore();
  const r = await keepChapterDirect(store, {
    name: "Wren", word: "", entry: "met something nonhuman by the fire",
    source: "encounter-night", nonce: "n1", consent: true,
  });
  assert.deepEqual(r, { kept: true, duplicate: false });
  const rec = await store.get(keyFor("Wren", ""));
  assert.equal(rec.entries.length, 1);
  assert.equal(rec.entries[0].entry, "met something nonhuman by the fire");
  assert.equal(rec.entries[0].source, "encounter-night");
  assert.equal(rec.entries[0].nonce, "n1");
});

test("keepChapterDirect: the SAME nonce twice → exactly one chapter (idempotent)", async () => {
  const store = fakeStore();
  const opts = { name: "Wren", word: "", entry: "the same reflection", source: "encounter-night", nonce: "dupe", consent: true };
  const first = await keepChapterDirect(store, opts);
  const second = await keepChapterDirect(store, opts); // a replayed queue drain
  assert.deepEqual(first, { kept: true, duplicate: false });
  assert.deepEqual(second, { kept: false, duplicate: true });
  const rec = await store.get(keyFor("Wren", ""));
  assert.equal(rec.entries.length, 1, "the replay appended nothing");
  assert.equal(store.calls.set.length, 1, "the store was written exactly once");
});

test("keepChapterDirect: no consent → nothing is kept", async () => {
  const store = fakeStore();
  const r = await keepChapterDirect(store, {
    name: "Wren", word: "", entry: "a reflection", source: "encounter-night", nonce: "n", consent: false,
  });
  assert.deepEqual(r, { kept: false, duplicate: false });
  assert.equal(store.calls.set.length, 0, "a decline writes nothing anywhere");
});

test("keepChapterDirect: empty name or entry → no-op", async () => {
  const store = fakeStore();
  assert.deepEqual(await keepChapterDirect(store, { name: "", word: "", entry: "x", source: "s", consent: true }), { kept: false, duplicate: false });
  assert.deepEqual(await keepChapterDirect(store, { name: "Wren", word: "", entry: "  ", source: "s", consent: true }), { kept: false, duplicate: false });
  assert.equal(store.calls.set.length, 0);
});

test("keepChapterDirect: two guests → two records, neither touches the other", async () => {
  const store = fakeStore();
  await keepChapterDirect(store, { name: "Wren", word: "", entry: "wren's night", source: "encounter-night", nonce: "a", consent: true });
  await keepChapterDirect(store, { name: "Bly", word: "moon", entry: "bly's night", source: "encounter-night", nonce: "b", consent: true });
  const wren = await store.get(keyFor("Wren", ""));
  const bly = await store.get(keyFor("Bly", "moon"));
  assert.equal(wren.entries.length, 1);
  assert.equal(wren.entries[0].entry, "wren's night");
  assert.equal(bly.entries.length, 1);
  assert.equal(bly.entries[0].entry, "bly's night");
});

test("keepChapterDirect: appends to an existing record without overwriting", async () => {
  const store = fakeStore();
  await store.setJSON(keyFor("Wren", ""), {
    name: "wren", hasWord: false,
    entries: [{ entry: "an earlier chapter", at: "2026-07-01T00:00:00Z", source: "interview" }],
    first: "2026-07-01T00:00:00Z", updated: "2026-07-01T00:00:00Z", visits: 1,
  });
  await keepChapterDirect(store, { name: "Wren", word: "", entry: "the fire chapter", source: "encounter-night", nonce: "z", consent: true });
  const rec = await store.get(keyFor("Wren", ""));
  assert.equal(rec.entries.length, 2, "appended, not replaced");
  assert.equal(rec.entries[0].entry, "an earlier chapter", "the prior chapter is intact");
  assert.equal(rec.entries[1].entry, "the fire chapter");
});

test("recovery retries a rate-limited marker call once, then succeeds", async () => {
  let calls = 0;
  const generate = async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 429, reply: "" };
    return { ok: true, status: 200, reply: '<erase name="Ash" word=""/>' };
  };
  const out = await recoverErase("It's done.", [], generate, "k");
  assert.equal(calls, 2, "a 429 is transient — it gets one retry");
  assert.match(out, /<erase name="Ash"/);
});

test("recovery does NOT retry a model that simply omits the marker", async () => {
  let calls = 0;
  const generate = async () => { calls++; return { ok: true, status: 200, reply: "I'd rather not." }; };
  const out = await recoverErase("It's done.", [], generate, "k");
  assert.equal(calls, 1, "a refusal is an answer, not a blip");
  assert.equal(out, "It's done.");
});

// ---- MARKER SHAPES (the root cause, September 22) ----------------------
// The model does not always self-close. Every shape it actually writes must
// erase the record, and none may ever reach a visitor as raw syntax.

for (const [label, marker] of [
  ["self-closing", '<erase name="Nick" word="Radio"/>'],
  ["unclosed", '<erase name="Nick" word="Radio">'],
  ["paired", '<erase name="Nick" word="Radio"></erase>'],
  ["spaced self-closing", '<erase name="Nick" word="Radio" />'],
]) {
  test(`applyErase: the ${label} marker burns the record and leaves no syntax`, async () => {
    const key = keyFor("Nick", "Radio");
    const store = fakeStore({ [key]: { name: "nick", entries: [] } });
    const out = await applyErase(`Gone. ${marker}`, store);
    assert.equal(out.erased, true, `${label} must erase`);
    assert.equal(out.reply, "Gone.");
    assert.ok(!/<erase/i.test(out.reply), "no raw marker survives");
  });

  test(`stripMarkers: the ${label} marker never reaches a visitor`, () => {
    assert.equal(stripMarkers(`Gone. ${marker}`), "Gone.");
  });
}

for (const [label, marker] of [
  ["self-closing", '<recall name="Nick" word=""/>'],
  ["unclosed", '<recall name="Nick" word="">'],
  ["paired", '<recall name="Nick" word=""></recall>'],
]) {
  test(`lookupRecall: the ${label} marker triggers the lookup`, async () => {
    const key = keyFor("Nick", "");
    const store = fakeStore({ [key]: { name: "nick", entries: [{ entry: "radios", at: "2026-09-01", source: "interview" }] } });
    const out = await lookupRecall(`One moment. ${marker}`, store);
    assert.ok(out.registryNote, `${label} must produce a registry note`);
    assert.match(out.registryNote, /record found/);
    assert.ok(!/<recall/i.test(out.reply), "no raw marker survives");
  });
}

test("claimsKeep: 'already kept' is a true statement about an earlier keep, not a fresh claim", () => {
  // Caught live against production: the honesty guard fired backwards and told a
  // visitor with a real record that the registry had not taken their entry.
  assert.equal(claimsKeep("That part's already done — the record stands, kept exactly as read."), false);
  assert.equal(claimsKeep("It's already kept — there's nothing new to save yet."), false);
  // A genuine fresh claim still trips it.
  assert.equal(claimsKeep("It's kept. Say your name when you come back."), true);
});

// ---- THE DROPPED SECRET WORD (the last live failure, September 22) --------
// The record is keyed name+word. The model's marker routinely omits the word,
// so the engine deleted keyFor(name, "") — nothing — and called the burn done
// while the real record survived. P11 failed on exactly this, repeatedly.

test("applyErase: finds the record by the word the VISITOR gave when the marker drops it", async () => {
  const key = keyFor("Probe Cinder", "ash");
  const store = fakeStore({ [key]: { name: "probe cinder", entries: [{ entry: "pools", at: "2026-09-01", source: "interview" }] } });
  const messages = [
    { role: "user", content: "I've been here before. Name Probe Cinder, word ash." },
    { role: "assistant", content: "The whole record, gone — yes?" },
    { role: "user", content: "Yes — the whole record, gone." },
  ];
  const out = await applyErase('Done. <erase name="Probe Cinder" word=""/>', store, { messages });
  assert.equal(out.found, true, "the record they identified is found");
  assert.equal(out.erased, true, "and really burned");
});

test("applyErase: reports found=false when no identity they offered has a record", async () => {
  const store = fakeStore({});
  const out = await applyErase('Nothing here. <erase name="Nobody" word=""/>', store, { messages: [] });
  assert.equal(out.found, false);
  assert.equal(out.erased, false);
});

test("applyErase: a gated journey burns the VERIFIED member, never the marker's claim", async () => {
  const mine = keyFor("Real Member", "hearth");
  const theirs = keyFor("Someone Else", "");
  const store = fakeStore({ [mine]: { name: "real member", entries: [] }, [theirs]: { name: "someone else", entries: [] } });
  const out = await applyErase('Done. <erase name="Someone Else" word=""/>', store, { member: { name: "Real Member", word: "hearth" } });
  assert.equal(out.erased, true);
  assert.equal(store.calls.del[0], mine, "the verified member's own record");
});

test("wordsOffered: reads only what the visitor typed", () => {
  const got = wordsOffered([
    { role: "user", content: "Name Probe Cinder, word ash." },
    { role: "assistant", content: "your word is hearth" },
    { role: "user", content: 'The secret word stays "ember".' },
  ]);
  assert.deepEqual(got, ["ash", "ember"], "assistant turns are never mined");
});
