import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { processRegistration } from "./registration.mts";
import { keyFor } from "./identity.mts";
import { getSeasonState, saveSeasonState, initialState } from "./seasons.mts";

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

const spec = {
  id: "test-season",
  title: "TEST",
  mode: "season",
  hq_space_id: "test-hq",
  beats: [
    { id: "announce", advance: { source: "date", op: ">=", value: "2026-11-01" } },
    { id: "enlist", advance: { source: "date", op: ">=", value: "2027-04-01" } },
    { id: "prepare" },
  ],
};

function stores() {
  return { visitorStore: fakeStore(), statesStore: fakeStore(), spacesStore: fakeStore(), countersStore: fakeStore() };
}

// A registered member of the registry (visitor-memory holds their record).
async function seedMember(s, name, word) {
  await s.visitorStore.setJSON(keyFor(name, word), { name });
}
async function seedBeat(s, beat) {
  const st = initialState(spec, "2027-01-01");
  st.beat = beat;
  await saveSeasonState(s.statesStore, st);
}

test("a STRANGER (no registry record) is 403'd to the Resident", async () => {
  const s = stores();
  await seedBeat(s, "enlist");
  const r = await processRegistration({
    ...s, spec, ecoTable,
    input: { name: "Nobody", word: "", location: "Joshua Tree", show_city: true },
    now: "2027-01-15T00:00:00Z",
  });
  assert.equal(r.status, 403);
  assert.equal(r.body.status, "no-key");
  assert.equal(r.body.door, "resident.html");
});

test("a member OUTSIDE the ENLIST window is refused honestly (no space)", async () => {
  const s = stores();
  await seedMember(s, "Ada", "sequoia");
  await seedBeat(s, "announce"); // before enlist
  const r = await processRegistration({
    ...s, spec, ecoTable,
    input: { name: "Ada", word: "sequoia", location: "Joshua Tree", show_city: true },
    now: "2026-10-15T00:00:00Z",
  });
  assert.equal(r.status, 409);
  assert.equal(r.body.status, "not-enlisting");
  assert.equal(s.spacesStore._data.size, 0, "no party space created");
});

test("a member in ENLIST registers: space created, ecosystem told, city on roster", async () => {
  const s = stores();
  await seedMember(s, "Ada", "sequoia");
  await seedBeat(s, "enlist");
  const r = await processRegistration({
    ...s, spec, ecoTable,
    input: { name: "Ada", word: "sequoia", location: "Joshua Tree", show_city: true, party_name: "Ada's Backyard" },
    now: "2027-01-15T00:00:00Z",
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "registered");
  assert.equal(r.body.ecosystem.ecosystem_id, "morongo-basin");
  assert.match(r.body.ecosystem.unit, /Mojave Desert > Morongo Basin.* > joshua tree/);
  // the space exists with the host as keeper
  const space = await s.spacesStore.get(`space/${r.body.space_id}`);
  assert.equal(space.kind, "party");
  const members = await s.spacesStore.get(`members/${r.body.space_id}`);
  assert.equal(Object.values(members)[0].role, "keeper");
  // consented city is on the roster
  const st = await getSeasonState(s.statesStore, spec.id, spec, "2027-01-15");
  assert.equal(st.roster[0].city, "Joshua Tree");
  assert.equal(st.roster[0].show_city, true);
});

test("re-registration is idempotent — one party per host, regardless of beat", async () => {
  const s = stores();
  await seedMember(s, "Ada", "sequoia");
  await seedBeat(s, "enlist");
  const first = await processRegistration({
    ...s, spec, ecoTable,
    input: { name: "Ada", word: "sequoia", location: "Joshua Tree", show_city: true },
    now: "2027-01-15T00:00:00Z",
  });
  // advance past enlist, then re-register — must still succeed idempotently
  const st = await getSeasonState(s.statesStore, spec.id, spec, "2027-05-01");
  st.beat = "prepare";
  await saveSeasonState(s.statesStore, st);
  const again = await processRegistration({
    ...s, spec, ecoTable,
    input: { name: "Ada", word: "sequoia", location: "Joshua Tree", show_city: true },
    now: "2027-05-01T00:00:00Z",
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.status, "already-registered");
  assert.equal(again.body.space_id, first.body.space_id);
  const s2 = await getSeasonState(s.statesStore, spec.id, spec, "2027-05-01");
  assert.equal(s2.roster.length, 1, "still one party");
});

test("an OFF-MAP location gets the graceful no + counter increment + NO space", async () => {
  const s = stores();
  await seedMember(s, "Björk", "glacier");
  await seedBeat(s, "enlist");
  const r = await processRegistration({
    ...s, spec, ecoTable,
    input: { name: "Björk", word: "glacier", location: "Reykjavik, Iceland", show_city: true },
    now: "2027-01-15T00:00:00Z",
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "not-this-time");
  assert.equal(s.spacesStore._data.size, 0, "NO party space for an off-map host");
  // the refusal was counted, aggregate and keyed by region
  const count = await s.countersStore.get("refusals/test-season/reykjavik-iceland");
  assert.equal(count, 1);
  // the season roster stays empty
  const st = await getSeasonState(s.statesStore, spec.id, spec, "2027-01-15");
  assert.equal(st.roster.length, 0);
});

test("an unconsented city never lands anywhere the public can read it", async () => {
  const s = stores();
  await seedMember(s, "Grace", "compiler");
  await seedBeat(s, "enlist");
  const r = await processRegistration({
    ...s, spec, ecoTable,
    input: { name: "Grace", word: "compiler", location: "Burbank", show_city: false },
    now: "2027-01-15T00:00:00Z",
  });
  assert.equal(r.body.status, "registered");
  const st = await getSeasonState(s.statesStore, spec.id, spec, "2027-01-15");
  // city is stored (the host may later consent) but show_city is false — the
  // publicView contract (tested in seasons.test) anonymizes it to "somewhere".
  assert.equal(st.roster[0].show_city, false);
});
