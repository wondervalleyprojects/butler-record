import { test } from "node:test";
import assert from "node:assert/strict";
import {
  collectTestimony,
  attribution,
  dawnCandidates,
  pickDawn,
  dawnLine,
  commonsPublicView,
  exportable,
  exportRows,
  memberSlug,
  loadFlags,
  setFlag,
  burnFlags,
  selectDawnTestimony,
} from "./commons-bridge.mts";

// A minimal in-memory Store with prefix-aware list(), matching @netlify/blobs.
function fakeStore(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    async get(key) {
      return data.has(key) ? data.get(key) : null;
    },
    async setJSON(key, val) {
      data.set(key, val);
    },
    async delete(key) {
      data.delete(key);
    },
    async list({ prefix = "" } = {}) {
      return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

// Three tellers, one with a mix of an interview chapter + two commons testimonies.
function records() {
  return [
    {
      key: "hashROWAN",
      record: {
        name: "rowan",
        entries: [
          { entry: "found this place in '72", at: "2026-07-01T00:00:00Z", source: "interview" },
          {
            entry: "the well up on Juniper Lane went dry in '89",
            at: "2026-07-02T00:00:00Z",
            source: "commons",
            cite_as: "name",
            dawn: true,
            how_known: "thirty years on Juniper Lane",
          },
        ],
      },
    },
    {
      key: "hashANON",
      record: {
        name: "jo",
        entries: [
          {
            entry: "the Sunfair parade came right down the wash",
            at: "2026-07-03T00:00:00Z",
            source: "commons",
            cite_as: "neighbor",
            dawn: true,
            how_known: "homesteader's kid",
          },
        ],
      },
    },
    {
      key: "hashPRIV",
      record: {
        name: "kit",
        entries: [
          {
            entry: "a private family thing about the old cabin",
            at: "2026-07-04T00:00:00Z",
            source: "commons",
            cite_as: "private",
            dawn: false,
            how_known: "weekender",
          },
        ],
      },
    },
  ];
}

test("collectTestimony: pulls only commons chapters, with flags; interview chapters ignored", () => {
  const t = collectTestimony(records());
  assert.equal(t.length, 3);
  assert.ok(t.every((x) => x.entry && x.cite_as));
  assert.equal(t.find((x) => x.memberKey === "hashROWAN").how_known, "thirty years on Juniper Lane");
  // the interview chapter did not become a testimony
  assert.equal(t.some((x) => x.entry.includes("found this place")), false);
});

test("attribution: name → name, neighbor → 'a neighbor', private → null", () => {
  const t = collectTestimony(records());
  const byKey = (k) => t.find((x) => x.memberKey === k);
  assert.equal(attribution(byKey("hashROWAN")), "rowan");
  assert.equal(attribution(byKey("hashANON")), "a neighbor");
  assert.equal(attribution(byKey("hashPRIV")), null);
});

test("dawnCandidates + pickDawn: dawn && cleared && !spoken && !private; newest wins", () => {
  const t = collectTestimony(records());
  const cleared = new Set(t.map((x) => x.id)); // clear everything
  // nothing spoken yet
  const cands = dawnCandidates(t, cleared, new Set());
  // rowan (dawn) + jo (dawn); kit is private → excluded even though we cleared it
  assert.equal(cands.length, 2);
  assert.equal(cands.some((x) => x.cite_as === "private"), false);
  // newest unspoken is jo (07-03) over rowan (07-02)
  assert.equal(pickDawn(cands).memberKey, "hashANON");
  // mark jo spoken → rowan is next
  const spoken = new Set([cands.find((x) => x.memberKey === "hashANON").id]);
  const next = pickDawn(dawnCandidates(t, cleared, spoken));
  assert.equal(next.memberKey, "hashROWAN");
});

test("dawnCandidates: an UNCLEARED testimony never surfaces", () => {
  const t = collectTestimony(records());
  assert.equal(dawnCandidates(t, new Set(), new Set()).length, 0);
});

test("dawnLine: framed as testimony, attributed", () => {
  const t = collectTestimony(records());
  const rowan = t.find((x) => x.memberKey === "hashROWAN");
  assert.equal(dawnLine(rowan), "As rowan tells it: the well up on Juniper Lane went dry in '89");
  const jo = t.find((x) => x.memberKey === "hashANON");
  assert.match(dawnLine(jo), /^As a neighbor tells it:/);
});

test("commonsPublicView: count is all testimony; bodies only for cleared+citeable; private/uncleared leak nothing", () => {
  const t = collectTestimony(records());
  // clear rowan + kit(private) only. jo stays uncleared.
  const cleared = new Set([
    t.find((x) => x.memberKey === "hashROWAN").id,
    t.find((x) => x.memberKey === "hashPRIV").id,
  ]);
  const view = commonsPublicView(t, cleared, ["no one has told us about the Sunfair years"]);
  assert.equal(view.kept, 3); // honest count of everything kept
  // only rowan shows a body — jo uncleared, kit private
  assert.equal(view.excerpts.length, 1);
  assert.equal(view.excerpts[0].attribution, "rowan");
  assert.equal(view.gaps.length, 1);
  // the private teller's words and the uncleared teller's words appear NOWHERE
  const blob = JSON.stringify(view);
  assert.equal(blob.includes("private family thing"), false);
  assert.equal(blob.includes("Sunfair parade"), false);
  assert.equal(blob.includes("hash"), false); // no memberKey
  assert.equal(blob.includes("jo"), false); // no neighbor name
});

test("exportable + exportRows: private excluded; provenance stamped; attribution redacted", () => {
  const t = collectTestimony(records());
  assert.equal(exportable(t).length, 2); // rowan + jo, not kit(private)
  const rows = exportRows(t);
  assert.equal(rows.length, 2);
  const jo = rows.find((r) => r.attribution === "a neighbor");
  assert.equal(jo.cite_as, "neighbor");
  assert.equal(jo.how_known, "homesteader's kid");
  // the neighbor's real name never rides along
  assert.equal(JSON.stringify(rows).includes("\"jo\""), false);
  // stable filename ingredients
  assert.match(rows[0].date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(rows[0].slug.length > 0 && rows[0].n >= 1);
});

test("memberSlug: non-identifying, stable, safe for a path", () => {
  assert.equal(memberSlug("hashROWAN"), "hashROWA");
  assert.match(memberSlug("a/b c!"), /^[a-z0-9]+$/i);
});

test("selectDawnTestimony: picks a cleared dawn testimony, returns its framed line + id", async () => {
  const members = fakeStore(Object.fromEntries(records().map((r) => [r.key, r.record])));
  const t = collectTestimony(records());
  const commons = fakeStore();
  // clear both dawn testimonies (rowan + jo); kit is private and never eligible
  for (const x of t) await setFlag(commons, "cleared", x.id);
  const picked = await selectDawnTestimony(members, commons);
  assert.ok(picked);
  // newest cleared dawn testimony is jo (07-03), attributed "a neighbor"
  assert.match(picked.line, /^As a neighbor tells it:/);
  assert.ok(picked.id.startsWith("hashANON/"));
});

test("selectDawnTestimony: null when nothing is cleared (uncleared never speaks)", async () => {
  const members = fakeStore(Object.fromEntries(records().map((r) => [r.key, r.record])));
  const commons = fakeStore(); // no clearances
  assert.equal(await selectDawnTestimony(members, commons), null);
});

test("selectDawnTestimony: a spoken testimony is not chosen again; the day it runs out → null", async () => {
  const members = fakeStore(Object.fromEntries(records().map((r) => [r.key, r.record])));
  const t = collectTestimony(records());
  const commons = fakeStore();
  for (const x of t) await setFlag(commons, "cleared", x.id);
  const first = await selectDawnTestimony(members, commons);
  await setFlag(commons, "spoken", first.id); // the composer marks it spoken
  const second = await selectDawnTestimony(members, commons);
  assert.notEqual(second.id, first.id); // a different neighbor the next dawn
  await setFlag(commons, "spoken", second.id);
  assert.equal(await selectDawnTestimony(members, commons), null); // both spoken → nothing new
});

test("flags + burnFlags: cleared/spoken round-trip; burn sweeps by member prefix", async () => {
  const store = fakeStore();
  await setFlag(store, "cleared", "hashROWAN/2026-07-02T00:00:00Z");
  await setFlag(store, "spoken", "hashROWAN/2026-07-02T00:00:00Z");
  await setFlag(store, "cleared", "hashANON/2026-07-03T00:00:00Z");
  assert.deepEqual([...(await loadFlags(store, "cleared"))].sort(), [
    "hashANON/2026-07-03T00:00:00Z",
    "hashROWAN/2026-07-02T00:00:00Z",
  ]);
  const n = await burnFlags(store, "hashROWAN");
  assert.equal(n, 2); // one cleared + one spoken for rowan
  // rowan gone, anon untouched
  assert.deepEqual([...(await loadFlags(store, "cleared"))], ["hashANON/2026-07-03T00:00:00Z"]);
  assert.equal((await loadFlags(store, "spoken")).size, 0);
});
