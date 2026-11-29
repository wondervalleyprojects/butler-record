import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveActor, requireMember, requireHost, requireBeat } from "./season-access.mts";
import { keyFor } from "./identity.mts";
import { registerParty, saveSeasonState, initialState } from "./seasons.mts";

function fakeStore() {
  const data = new Map();
  return {
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async setJSON(k, v) {
      data.set(k, v);
    },
  };
}

const spec = {
  id: "test-season",
  title: "TEST",
  mode: "season",
  hq_space_id: "test-hq",
  beats: [{ id: "announce" }, { id: "enlist" }, { id: "prepare" }, { id: "record" }],
};

async function withState(beat, roster = []) {
  const visitorStore = fakeStore();
  const statesStore = fakeStore();
  let st = initialState(spec, "2027-01-01");
  st.beat = beat;
  for (const h of roster) {
    await visitorStore.setJSON(keyFor(h.name, h.word), { name: h.name });
    st = registerParty(spec, st, { id: keyFor(h.name, h.word), name: h.name }, { show_city: false }, null, "t").state;
  }
  await saveSeasonState(statesStore, st);
  return { visitorStore, statesStore };
}

test("resolveActor: stranger is neither member nor host", async () => {
  const { visitorStore, statesStore } = await withState("prepare");
  const a = await resolveActor({ visitorStore, statesStore, spec, name: "Nobody", word: "", now: "2027-01-05T00:00:00Z" });
  assert.equal(a.member, false);
  assert.equal(a.host, false);
  assert.ok(requireHost(a), "host gate refuses a stranger");
  assert.equal(requireHost(a).body.status, "no-key");
});

test("resolveActor: a member who is NOT a host is refused the host gate", async () => {
  const { visitorStore, statesStore } = await withState("prepare");
  await visitorStore.setJSON(keyFor("Ada", "sequoia"), { name: "Ada" }); // in registry, not a host
  const a = await resolveActor({ visitorStore, statesStore, spec, name: "Ada", word: "sequoia", now: "2027-01-05T00:00:00Z" });
  assert.equal(a.member, true);
  assert.equal(a.host, false);
  assert.equal(requireMember(a), null, "the member gate lets them through");
  assert.equal(requireHost(a).body.status, "not-a-host", "the host gate does not");
});

test("resolveActor: a registered host clears the host gate", async () => {
  const { visitorStore, statesStore } = await withState("prepare", [{ name: "Ada", word: "sequoia" }]);
  const a = await resolveActor({ visitorStore, statesStore, spec, name: "Ada", word: "sequoia", now: "2027-01-05T00:00:00Z" });
  assert.equal(a.host, true);
  assert.equal(requireHost(a), null);
});

test("requireBeat: the kit window opens at PREPARE, not before", async () => {
  const allowed = ["prepare", "night", "record"];
  const early = await withState("enlist", [{ name: "Ada", word: "sequoia" }]);
  const aEarly = await resolveActor({ ...early, spec, name: "Ada", word: "sequoia", now: "2027-01-05T00:00:00Z" });
  assert.ok(requireBeat(aEarly, allowed, "not yet"), "enlist is too early for the kit");
  assert.equal(requireBeat(aEarly, allowed, "not yet").status, 409);

  const ready = await withState("prepare", [{ name: "Ada", word: "sequoia" }]);
  const aReady = await resolveActor({ ...ready, spec, name: "Ada", word: "sequoia", now: "2027-01-05T00:00:00Z" });
  assert.equal(requireBeat(aReady, allowed, "not yet"), null, "prepare opens the kit");
});

// Fields the founder has personally passed. They leave DRAFT discipline by his
// hand only, one at a time, and the test then guards HIS words instead of the
// marker. August 4, 2026 (response-061): the sunset toast — his edit, "the whole
// sublime, unfinished world", the slogan intact as the planet's synchronization.
const FOUNDER_PASSED = new Set(["toast.body"]);

test("the shipped kit JSON validates: every section present, prose DRAFT except what the founder has passed", () => {
  const kit = JSON.parse(
    readFileSync(fileURLToPath(new URL("../../../platform/kits/last-pool-party.json", import.meta.url)), "utf8")
  );
  for (const key of ["runbook", "invitations", "decorations", "spatial_template", "accessibility", "rain_or_shine", "toast", "lever_card", "license", "pledge", "channel"]) {
    assert.ok(kit[key], `kit missing section: ${key}`);
  }
  // the v2.1 research additions are all here
  assert.ok(kit.accessibility.items.length >= 3, "accessibility checklist");
  assert.ok(kit.rain_or_shine.body, "the party never cancels");
  assert.match(kit.license.body, /charge|sell|sponsor/i, "anti-commercial license");
  // The founder's toast is his, not a scaffold: no DRAFT marker, and the two
  // things that make it his must survive any later edit of this file.
  assert.ok(!/DRAFT/.test(kit.toast.body), "the founder-passed toast carries no DRAFT marker");
  assert.match(kit.toast.body, /sublime, unfinished world/, "his edit stands (was: ridiculous)");
  assert.match(kit.toast.body, /CELEBRATE THE END TIMES!$/, "the slogan is the planet's synchronization — it ends the toast");
  // DRAFT discipline: every other leaf string carries DRAFT until the founder's pass
  // Every prose string that is not his yet must be TRACKED as awaiting his
  // voice — and none of them may carry the marker in the words themselves.
  const pending = new Set(kit.voice_pass?.fields ?? []);
  const untracked = [], leaked = [];
  (function walk(v, path) {
    if (typeof v === "string") {
      if (/DRAFT/.test(v) && !path.startsWith("voice_pass") && path !== "draft") leaked.push(path);
      if (path !== "id" && path !== "draft" && !path.startsWith("voice_pass") && !FOUNDER_PASSED.has(path) && !/party-night\.html/.test(v) && !pending.has(path)) {
        untracked.push(path + " = " + v.slice(0, 40));
      }
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, path + "[" + i + "]"));
    else if (v && typeof v === "object") for (const k of Object.keys(v)) walk(v[k], path ? path + "." + k : k);
  })(kit, "");
  assert.deepEqual(leaked, [], "no scaffold marker may sit in prose a host can read");
  assert.deepEqual(untracked, [], "every un-passed prose field is listed in voice_pass.fields");
});
