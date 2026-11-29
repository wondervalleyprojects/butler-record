import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  runTick,
  getSeasonState,
  saveSeasonState,
  registerParty,
  addTrack,
  addTestimony,
  publicView,
  reconcileBurns,
} from "./seasons.mts";
import { processRegistration } from "./registration.mts";
import { keyFor } from "./identity.mts";

// THE ACCELERATED SEASON (plan 04, task 6). One fixture, dates in the recent
// past and count thresholds tiny, driven ANNOUNCE→RECORD across simulated tick
// days — proving the whole event runs on the machinery alone, no model, no
// deploy, no calendar wait. Three probe backyards register, contribute, and
// testify; the public page tells the story without leaking one private field.

const ecoTable = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../platform/ecosystems.json", import.meta.url)), "utf8")
);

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

// A five-beat season whose gates are already in the past / trivially small.
const SEASON = {
  id: "accel",
  title: "TEST — accelerated",
  mode: "season",
  hq_space_id: "accel-hq",
  seed_tracks: [{ title: "seed", artist: "seed" }],
  beats: [
    { id: "announce", advance: { source: "date", op: ">=", value: "2020-01-02" } },
    { id: "enlist", advance: { source: "party_count", op: ">=", value: 3 } },
    { id: "prepare", advance: { source: "contribution_count", op: ">=", value: 3 } },
    { id: "night", advance: { source: "date", op: ">=", value: "2020-01-06" } },
    { id: "record" },
  ],
};

test("ACCELERATED SEASON: ANNOUNCE → RECORD across simulated tick days", async () => {
  const states = fakeStore();
  const visitor = fakeStore();
  const spaces = fakeStore();
  const counters = fakeStore();

  // three test backyards — all registry members
  const hosts = [
    { name: "Ada", word: "sequoia", city: "Wonder Valley", show: true },
    { name: "Bem", word: "juniper", city: "Joshua Tree", show: true },
    { name: "A Stranger", word: "", city: "Berlin", show: false }, // Berlin is off-map → they must pick an ecosystem
  ];
  for (const h of hosts) await visitor.setJSON(keyFor(h.name, h.word), { name: h.name.toLowerCase() });

  // Day 1: the tick fires ANNOUNCE's date → we land in ENLIST.
  let r = await runTick({ statesStore: states, spec: SEASON, seasonId: SEASON.id, now: "2020-01-02" });
  assert.equal(r.beat, "enlist", "announce date → enlist");

  // During ENLIST, three parties register through the real registration path.
  for (const h of hosts) {
    const reg = await processRegistration({
      visitorStore: visitor, statesStore: states, spacesStore: spaces, countersStore: counters,
      spec: SEASON, ecoTable,
      input: {
        name: h.name, word: h.word, location: h.city, show_city: h.show,
        // the off-map stranger picks an ecosystem explicitly (allowed by ruling)
        ecosystem_id: h.city === "Berlin" ? "morongo-basin" : undefined,
      },
      now: "2020-01-03T12:00:00Z",
    });
    assert.equal(reg.body.status, "registered", `${h.name} registered`);
  }
  let state = await getSeasonState(states, SEASON.id, SEASON, "2020-01-03");
  assert.equal(state.roster.length, 3, "three backyards");

  // Day 2: the tick sees party_count ≥ 3 → PREPARE (the kit unlocks).
  r = await runTick({ statesStore: states, spec: SEASON, seasonId: SEASON.id, now: "2020-01-04" });
  assert.equal(r.beat, "prepare", "three parties → prepare");

  // During PREPARE, each party contributes one track (idempotent per party).
  state = await getSeasonState(states, SEASON.id, SEASON, "2020-01-04");
  for (const [i, h] of hosts.entries()) {
    const sp = state.roster.find((x) => x.host_id === keyFor(h.name, h.word)).space_id;
    state = addTrack(state, sp, { title: `Track ${i + 1}`, artist: h.name }).state;
    // a second try adds nothing
    state = addTrack(state, sp, { title: "dup", artist: "dup" }).state;
  }
  await saveSeasonState(states, state);
  assert.equal(state.setlist.length, 3, "one track per party, dups rejected");

  // Day 3: contribution_count ≥ 3 → THE NIGHT.
  r = await runTick({ statesStore: states, spec: SEASON, seasonId: SEASON.id, now: "2020-01-05" });
  assert.equal(r.beat, "night", "three tracks → the night");

  // Day 4: the night date passes → THE RECORD (season closes).
  r = await runTick({ statesStore: states, spec: SEASON, seasonId: SEASON.id, now: "2020-01-06" });
  assert.equal(r.beat, "record", "night date → the record");
  state = await getSeasonState(states, SEASON.id, SEASON, "2020-01-06");
  assert.equal(state.closed, true, "the record closes the season");

  // At THE RECORD, each party testifies (consent carried from registration).
  for (const h of hosts) {
    const entry = state.roster.find((x) => x.host_id === keyFor(h.name, h.word));
    state = addTestimony(state, entry.space_id, `${h.name} electrified a block`, {
      show_city: entry.show_city, city: entry.city, ecosystem_id: entry.ecosystem_id,
    });
  }
  await saveSeasonState(states, state);
  assert.equal(state.testimony.length, 3);

  // A bulletin was composed at every advance (announce is the start; four hops).
  assert.equal(state.bulletins.length, 4, "one bulletin per advance: enlist,prepare,night,record");
  for (const b of state.bulletins) {
    assert.doesNotMatch(b.body, /DRAFT/, "no-key ⇒ a plain fallback, never a scaffold marker on the public record");
    assert.equal(b.fallback, true, "no-key ⇒ every bulletin flagged as a fallback");
  }

  // THE PUBLIC RECORD PAGE tells the whole story and leaks nothing private.
  const view = publicView(SEASON, state);
  const jsonStr = JSON.stringify(view);
  assert.equal(view.party_count, 3);
  assert.ok(view.cities.includes("Wonder Valley") && view.cities.includes("Joshua Tree"), "consented cities show");
  assert.ok(view.cities.includes("a backyard, somewhere"), "the unconsented host is anonymized");
  assert.ok(!jsonStr.includes("Berlin"), "the unconsented city NEVER appears");
  assert.ok(Array.isArray(view.setlist) && view.setlist.length === 3, "the finished setlist is public post-close");
  assert.ok(Array.isArray(view.testimony) && view.testimony.length === 3, "testimony is public post-close (by consent)");
  // absolutely no member-identifying field crosses the boundary
  for (const secret of [keyFor("Ada", "sequoia"), keyFor("Bem", "juniper"), keyFor("A Stranger", ""), "sequoia", "juniper"]) {
    assert.ok(!jsonStr.includes(secret), `no leak of ${secret.slice(0, 12)}`);
  }
});

test("ACCELERATED SEASON: the tick is idempotent per simulated day", async () => {
  const states = fakeStore();
  const a = await runTick({ statesStore: states, spec: SEASON, seasonId: SEASON.id, now: "2020-01-02" });
  const b = await runTick({ statesStore: states, spec: SEASON, seasonId: SEASON.id, now: "2020-01-02" });
  assert.equal(a.status, "advanced");
  assert.equal(b.status, "already-ticked", "same day, second run is a no-op");
  const state = await getSeasonState(states, SEASON.id, SEASON, "2020-01-02");
  assert.equal(state.bulletins.length, 1, "no double bulletin");
});

test("ACCELERATED SEASON: burning a host removes party + track + testimony from the record", async () => {
  // stand up a closed season with two hosts fully populated, then burn one.
  let state = { season_id: SEASON.id, beat: "record", advanced_at: "t", closed: true, roster: [], setlist: [], testimony: [], bulletins: [] };
  const a = registerParty(SEASON, state, { id: "hostA", name: "A" }, { show_city: true, city: "Wonder Valley" }, null, "t");
  state = a.state;
  const b = registerParty(SEASON, state, { id: "hostB", name: "B" }, { show_city: true, city: "Joshua Tree" }, null, "t");
  state = b.state;
  state = addTrack(state, a.spaceId, { title: "Ta", artist: "A" }).state;
  state = addTrack(state, b.spaceId, { title: "Tb", artist: "B" }).state;
  state = addTestimony(state, a.spaceId, "A did it", { show_city: true, city: "Wonder Valley" });
  state = addTestimony(state, b.spaceId, "B did it", { show_city: true, city: "Joshua Tree" });

  // hostA burns their registry record → only hostB survives reconciliation
  const after = reconcileBurns(state, new Set(["hostB"]));
  const view = publicView(SEASON, after);
  const jsonStr = JSON.stringify(view);
  assert.equal(view.party_count, 1);
  assert.ok(!jsonStr.includes("Wonder Valley"), "burned host's city is gone");
  assert.ok(!jsonStr.includes("Ta") && !jsonStr.includes("A did it"), "burned host's track + testimony gone");
  assert.ok(jsonStr.includes("Joshua Tree") && jsonStr.includes("Tb") && jsonStr.includes("B did it"), "survivor intact");
});
