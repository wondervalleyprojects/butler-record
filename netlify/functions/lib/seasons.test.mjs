import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialState,
  evaluate,
  runTick,
  registerParty,
  addTrack,
  addTestimony,
  reconcileBurns,
  publicView,
  isHost,
  partySpaceId,
} from "./seasons.mts";

// A minimal blob-store mock (same shape spaces.test uses): get/setJSON/delete +
// list({prefix}). The season modules never touch the runtime @netlify/blobs.
function fakeStore() {
  const data = new Map();
  return {
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async setJSON(k, v) {
      data.set(k, v);
    },
    async delete(k) {
      data.delete(k);
    },
    async list({ prefix } = {}) {
      return { blobs: [...data.keys()].filter((k) => (prefix ? k.startsWith(prefix) : true)).map((k) => ({ key: k })) };
    },
    _data: data,
  };
}

// A tiny five-beat season with mixed triggers: dates AND participation counts,
// proving the machinery is placeless (nothing about pools or dinosaurs here).
const spec = {
  id: "test-season",
  title: "TEST",
  mode: "season",
  hq_space_id: "test-hq",
  seed_tracks: [{ title: "seed", artist: "seed" }],
  beats: [
    { id: "announce", label: "A", advance: { source: "date", op: ">=", value: "2026-11-01" } },
    { id: "enlist", label: "B", advance: { source: "party_count", op: ">=", value: 3 } },
    { id: "prepare", label: "C", advance: { source: "contribution_count", op: ">=", value: 2 } },
    { id: "night", label: "D", advance: { source: "date", op: ">=", value: "2027-05-30" } },
    { id: "record", label: "E" },
  ],
};

test("initialState: starts at the first beat, empty, open", () => {
  const s = initialState(spec, "2026-10-01");
  assert.equal(s.beat, "announce");
  assert.equal(s.closed, false);
  assert.deepEqual(s.roster, []);
});

test("evaluate: a DATE beat fires only on/after its date", () => {
  const s = initialState(spec, "2026-10-01");
  // before the date: no advance
  let r = evaluate(spec, s, { now: "2026-10-31", party_count: 0, contribution_count: 0 });
  assert.equal(r.advancedInto, null);
  assert.equal(r.state.beat, "announce");
  // on the date: advances into enlist
  r = evaluate(spec, s, { now: "2026-11-01", party_count: 0, contribution_count: 0 });
  assert.equal(r.advancedInto.id, "enlist");
  assert.equal(r.state.beat, "enlist");
});

test("evaluate: a COUNT beat fires only at/above threshold", () => {
  const s = { ...initialState(spec, "2027-01-01"), beat: "enlist" };
  let r = evaluate(spec, s, { now: "2027-01-01", party_count: 2, contribution_count: 0 });
  assert.equal(r.advancedInto, null, "2 parties < 3");
  r = evaluate(spec, s, { now: "2027-01-01", party_count: 3, contribution_count: 0 });
  assert.equal(r.advancedInto.id, "prepare", "3 parties trips it");
});

test("evaluate: entering the LAST beat closes the season", () => {
  const s = { ...initialState(spec, "2027-05-30"), beat: "night" };
  const r = evaluate(spec, s, { now: "2027-05-30", party_count: 3, contribution_count: 2 });
  assert.equal(r.advancedInto.id, "record");
  assert.equal(r.state.closed, true, "the record beat is terminal → closed");
});

test("evaluate: a closed season never advances again", () => {
  const s = { ...initialState(spec, "2027-06-01"), beat: "record", closed: true };
  const r = evaluate(spec, s, { now: "2030-01-01", party_count: 999, contribution_count: 999 });
  assert.equal(r.advancedInto, null);
  assert.equal(r.state.beat, "record");
});

test("evaluate: advances AT MOST one beat per call", () => {
  // both the date AND the count for later beats are satisfied, but one call = one step
  const s = initialState(spec, "2030-01-01");
  const r = evaluate(spec, s, { now: "2030-01-01", party_count: 99, contribution_count: 99 });
  assert.equal(r.state.beat, "enlist", "only one hop, announce → enlist");
});

test("registerParty: idempotent — one party per host per season", () => {
  let s = initialState(spec, "2027-01-01");
  const host = { id: "hostAAAAAAAAAAAAAAA", name: "Ada" };
  const first = registerParty(spec, s, host, { show_city: true, city: "Joshua Tree" }, { id: "morongo-basin", macro: "Mojave Desert", meso: "Morongo Basin" }, "2027-01-01");
  assert.equal(first.already, false);
  assert.ok(first.space, "a new space is returned to write");
  assert.equal(first.space.kind, "party");
  s = first.state;
  const again = registerParty(spec, s, host, { show_city: true, city: "Joshua Tree" }, null, "2027-01-02");
  assert.equal(again.already, true, "second registration is a no-op");
  assert.equal(again.state.roster.length, 1, "still one party");
  assert.equal(isHost(s, host.id), true);
});

test("addTrack: one track per party, idempotent by space", () => {
  let s = initialState(spec, "2027-01-01");
  const sp = partySpaceId(spec.id, "hostA");
  let r = addTrack(s, sp, { title: "T1", artist: "X" });
  assert.equal(r.already, false);
  s = r.state;
  r = addTrack(s, sp, { title: "T2", artist: "Y" });
  assert.equal(r.already, true, "a party cannot contribute twice");
  assert.equal(s.setlist.length, 1);
});

test("addTestimony: idempotent — resubmission replaces, never doubles", () => {
  let s = initialState(spec, "2027-06-01");
  const sp = "test-season-hostA";
  s = addTestimony(s, sp, "we switched off gas", { show_city: true, city: "Joshua Tree" });
  s = addTestimony(s, sp, "we corrected it", { show_city: true, city: "Joshua Tree" });
  assert.equal(s.testimony.length, 1, "one testimony per party");
  assert.equal(s.testimony[0].body, "we corrected it");
});

test("reconcileBurns: a burned host loses party, track, AND testimony", () => {
  let s = initialState(spec, "2027-06-01");
  // two hosts, each with a party, a track, a testimony
  const a = registerParty(spec, s, { id: "hostA", name: "A" }, { show_city: true, city: "Joshua Tree" }, null, "t");
  s = a.state;
  const b = registerParty(spec, s, { id: "hostB", name: "B" }, { show_city: true, city: "Berlin" }, null, "t");
  s = b.state;
  s = addTrack(s, a.spaceId, { title: "Ta", artist: "A" }).state;
  s = addTrack(s, b.spaceId, { title: "Tb", artist: "B" }).state;
  s = addTestimony(s, a.spaceId, "A did a thing", { show_city: true, city: "Joshua Tree" });
  s = addTestimony(s, b.spaceId, "B did a thing", { show_city: true, city: "Berlin" });

  // hostA is burned (only hostB still exists)
  const after = reconcileBurns(s, new Set(["hostB"]));
  assert.equal(after.roster.length, 1);
  assert.equal(after.roster[0].host_id, "hostB");
  assert.equal(after.setlist.length, 1);
  assert.equal(after.setlist[0].title, "Tb");
  assert.equal(after.testimony.length, 1);
  assert.equal(after.testimony[0].body, "B did a thing");
});

test("publicView: leaks NO private field, ever", () => {
  let s = initialState(spec, "2027-01-01");
  // one consenting host, one NOT consenting to show city
  s = registerParty(spec, s, { id: "SECRET_HOST_HASH_1", name: "Ada Lovelace" }, { show_city: true, city: "Joshua Tree" }, null, "t").state;
  s = registerParty(spec, s, { id: "SECRET_HOST_HASH_2", name: "Grace Hopper" }, { show_city: false, city: "Berlin" }, null, "t").state;

  const view = publicView(spec, s);
  const json = JSON.stringify(view);
  // consented city shows; unconsented becomes "a backyard, somewhere"
  assert.ok(json.includes("Joshua Tree"), "consented city appears");
  assert.ok(!json.includes("Berlin"), "unconsented city NEVER appears");
  assert.ok(view.cities.includes("a backyard, somewhere"), "unconsented host is anonymized");
  // no member-identifying field crosses the boundary
  assert.ok(!json.includes("SECRET_HOST_HASH"), "no host_id");
  assert.ok(!json.includes("Ada Lovelace") && !json.includes("Grace Hopper"), "no names");
  assert.ok(!("roster" in view) && !("testimony" in view), "pre-close: no roster, no testimony");
  assert.equal(view.party_count, 2);
  assert.deepEqual(view.seed_tracks, spec.seed_tracks, "seed tracks are the public teaser");
});

test("publicView: full setlist + testimony appear ONLY after close", () => {
  let s = { ...initialState(spec, "2027-06-01"), closed: true };
  s = registerParty(spec, s, { id: "hostA", name: "A" }, { show_city: true, city: "Joshua Tree" }, null, "t").state;
  const sp = "test-season-hostA".length ? s.roster[0].space_id : "";
  s = addTrack(s, sp, { title: "The Track", artist: "The Artist" }).state;
  s = addTestimony(s, sp, "we electrified the block", { show_city: true, city: "Joshua Tree" });
  const view = publicView(spec, s);
  assert.ok(Array.isArray(view.setlist) && view.setlist[0].title === "The Track");
  assert.ok(Array.isArray(view.testimony) && view.testimony[0].body === "we electrified the block");
  // still no host_id even in the record view
  assert.ok(!JSON.stringify(view).includes("hostA"));
});

// ---- runTick: the store-backed orchestration -------------------------------

test("runTick: advances on date, composes ONE bulletin, is idempotent per day", async () => {
  const states = fakeStore();
  const posts = fakeStore();
  let generateCalls = 0;
  const generate = async () => {
    generateCalls++;
    return { ok: true, status: 200, reply: "the DJ speaks" };
  };

  // day the announce date is due
  const r1 = await runTick({ statesStore: states, postsStore: posts, spec, seasonId: spec.id, now: "2026-11-01", generate, apiKey: "k" });
  assert.equal(r1.status, "advanced");
  assert.equal(r1.beat, "enlist");
  assert.equal(generateCalls, 1, "one bulletin composed");

  const stored = await states.get(`season/${spec.id}`);
  assert.equal(stored.beat, "enlist");
  assert.equal(stored.bulletins.length, 1);
  assert.equal(stored.bulletins[0].body, "the DJ speaks");
  // posted to the HQ feed too
  const feedKeys = (await posts.list({ prefix: `post/${spec.hq_space_id}/` })).blobs;
  assert.equal(feedKeys.length, 1);

  // SAME DAY, second run: the dated guard makes it a no-op (no double-advance)
  const r2 = await runTick({ statesStore: states, postsStore: posts, spec, seasonId: spec.id, now: "2026-11-01", generate, apiKey: "k" });
  assert.equal(r2.status, "already-ticked");
  assert.equal(generateCalls, 1, "no second bulletin the same day");
});

test("runTick: no key ⇒ a plain, true fallback bulletin (never 'DRAFT:' — it is public), flagged, still advances", async () => {
  const states = fakeStore();
  const r = await runTick({ statesStore: states, spec, seasonId: spec.id, now: "2026-11-01" });
  assert.equal(r.status, "advanced");
  const stored = await states.get(`season/${spec.id}`);
  assert.doesNotMatch(stored.bulletins[0].body, /DRAFT/, "no scaffold marker on a public surface (Sept 25 ruling)");
  assert.match(stored.bulletins[0].body, /0 backyards registered so far\.$/, "says only what is true");
  assert.equal(stored.bulletins[0].fallback, true, "the patrol can find a fallback by its flag");
});

test("runTick: a FAILED model call also falls back plainly, flagged (the Nov 1 risk)", async () => {
  const states = fakeStore();
  const generate = async () => ({ ok: false, status: 529, reply: "" });
  await runTick({ statesStore: states, spec, seasonId: spec.id, now: "2026-11-01", generate, apiKey: "k" });
  const stored = await states.get(`season/${spec.id}`);
  assert.doesNotMatch(stored.bulletins[0].body, /DRAFT/);
  assert.equal(stored.bulletins[0].fallback, true);
});

test("runTick: reconciles a burned host before evaluating", async () => {
  const states = fakeStore();
  const visitor = fakeStore();
  // seed a state with two hosts, one of whom exists in the registry
  let s = initialState(spec, "2027-01-02");
  s.beat = "enlist";
  s = registerParty(spec, s, { id: "livingHost", name: "L" }, { show_city: false }, null, "t").state;
  s = registerParty(spec, s, { id: "burnedHost", name: "B" }, { show_city: false }, null, "t").state;
  await states.setJSON(`season/${spec.id}`, s);
  await visitor.setJSON("livingHost", { name: "l" }); // only the living host has a record

  const r = await runTick({ statesStore: states, visitorStore: visitor, spec, seasonId: spec.id, now: "2027-01-03" });
  const stored = await states.get(`season/${spec.id}`);
  assert.equal(stored.roster.length, 1, "burned host pruned");
  assert.equal(stored.roster[0].host_id, "livingHost");
  assert.equal(r.status, "no-change", "1 party < 3, no advance this day");
});
