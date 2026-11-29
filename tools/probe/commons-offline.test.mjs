import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { applyKeep, applyErase } from "../../netlify/functions/lib/memory.mts";
import { keyFor } from "../../netlify/functions/lib/identity.mts";
import {
  collectTestimony,
  loadRecords,
  exportRows,
  commonsPublicView,
  selectDawnTestimony,
  loadFlags,
  setFlag,
  burnFlags,
} from "../../netlify/functions/lib/commons-bridge.mts";

// THE COMMONS, PROVEN END TO END, DETERMINISTICALLY (plan 10, task 6). The live
// "a neighbor tells the valley what they know" run against a real model is P16 in
// probe.mjs, deferred to the founder's window (the words are DRAFT until his voice
// pass). This test guarantees everything that run depends on WITHOUT the model:
// a commons keep lands consent-flagged, exports stamped to the corpus, is spoken
// once at a simulated dawn attributed per its flag, appears on the public page
// only when cleared and never identifying, and BURNS to zero everywhere. It uses
// the real applyKeep/applyErase and the real bridge, and reads the shipped spec,
// so it can never drift from what deploys.

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const SPEC = JSON.parse(readFileSync(join(ROOT, "platform/journeys/commons.json"), "utf8"));
const TRANSMIT = readFileSync(join(ROOT, "netlify/functions/lib/transmit.mts"), "utf8");

// A fake blob Store with prefix-aware list(), get/setJSON/delete — enough for the
// registry (members) and the commons moderation store.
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

// ---- the shipped spec: the contract the live run rides on ---------------

test("spec: registry-gated, DRAFT everywhere, consent gate on the keeping beat", () => {
  assert.equal(SPEC.entry_rule, "registry");
  assert.equal(SPEC.registry?.enabled, true);
  assert.equal(SPEC.registry?.store, "visitor-memory");
// CONVENTION CHANGED 2026-09-25 (founder): the scaffold marker left the prose
// — a visitor was reading it on a live page — and became a machine flag,
// voice_pass: { pending, fields[] }. The guard is the same in spirit: this world
// is NOT yet in his voice, and the flag must say so.
  assert.ok(SPEC.voice_pass?.pending, "the commons still speaks in Butler's voice — flagged, not printed");
  assert.ok(SPEC.voice_pass.fields.filter((f) => f.startsWith("system_sections")).length > 0, "its sections are listed as pending");
  assert.ok(!/DRAFT/.test(SPEC.title), "no marker in a title a neighbor can read");
  const keeping = SPEC.beats.find((b) => b.id === "keeping");
  assert.equal(keeping.consent_gate, true);
  assert.deepEqual(SPEC.beats.map((b) => b.id), ["knowing", "grounding", "provenance", "keeping"]);
});

test("spec: the marker instruction teaches the consent flags, verbatim", () => {
  const keeping = SPEC.system_sections.find((s) => s.includes("<remember"));
  assert.ok(keeping, "a section carries the marker instruction");
  for (const flag of ["cite_as", "dawn", "how_known"]) {
    assert.ok(keeping.includes(flag), `marker teaches ${flag}`);
  }
  // the three legal cite_as values are named
  assert.ok(/name\|neighbor\|private/.test(keeping));
});

// ---- the factual layer stays sacrosanct (ruling b) ----------------------

test("transmit: the model never sees testimony, and body is stored untouched (byte-compat)", () => {
  // The testimony is selected AFTER the model has composed the factual body
  // (the first match of selectDawnTestimony is the import; the call is the last).
  const bodyAt = TRANSMIT.indexOf("const body =");
  const selectAt = TRANSMIT.lastIndexOf("selectDawnTestimony(");
  assert.ok(bodyAt > 0 && selectAt > bodyAt, "testimony is picked after the body is final");
  // ...body is assigned exactly once (never rewritten with testimony)...
  assert.equal((TRANSMIT.match(/const body =/g) || []).length, 1);
  assert.equal(/body\s*=\s*body\s*\+|body\s*\+=/.test(TRANSMIT), false, "body is never concatenated with testimony");
  // ...testimony rides in its OWN field, added only when present, so a no-
  // testimony transmission is byte-identical to a pre-commons one...
  assert.match(TRANSMIT, /\.\.\.\(testimony \? \{ testimony \} : \{\}\)/);
  // ...and the model's user message is built from the real data only — the
  // testimony string is not among the composer's inputs.
  const composerCall = TRANSMIT.slice(TRANSMIT.indexOf("messages: [{"), TRANSMIT.indexOf("Compose today's transmission"));
  assert.equal(composerCall.includes("testimony"), false, "the composer prompt carries no testimony");
});

// ---- the full cascade, on the real machinery ---------------------------

// A commons keep exactly as the live journey's marker would produce it, routed
// (registry-gated) to the verified member. Returns the members store.
async function tellTheValley(members, member, markerBody, flags) {
  const marker =
    `Kept, in your words. <remember name="${member.name}" word="${member.word}" ` +
    `cite_as="${flags.cite_as}" dawn="${flags.dawn}" how_known="${flags.how_known}">${markerBody}</remember>`;
  return applyKeep(marker, members, "KEEP-FAILED", { source: "commons", member });
}

test("cascade: keep → export → dawn (attributed) → public → burn to zero", async () => {
  const members = fakeStore();
  const commons = fakeStore();
  const rowan = { name: "Rowan", word: "" };
  const jo = { name: "Jo", word: "quartzite" };

  // 1. TWO neighbors tell the valley. Rowan by name + dawn; Jo as a neighbor + dawn.
  await tellTheValley(members, rowan, "the well up on Juniper Lane went dry in '89", {
    cite_as: "name",
    dawn: "yes",
    how_known: "thirty years on Juniper Lane",
  });
  await tellTheValley(members, jo, "the Sunfair parade came right down the wash", {
    cite_as: "neighbor",
    dawn: "yes",
    how_known: "homesteader's kid",
  });
  // A third, PRIVATE, never to leave the record.
  await tellTheValley(members, { name: "Kit", word: "" }, "a family thing about the old cabin", {
    cite_as: "private",
    dawn: "no",
    how_known: "weekender",
  });

  // The keeps landed as consent-flagged chapters.
  const testimony = collectTestimony(await loadRecords(members));
  assert.equal(testimony.length, 3);
  const rowanT = testimony.find((t) => t.name === "rowan");
  assert.equal(rowanT.cite_as, "name");
  assert.equal(rowanT.dawn, true);
  assert.equal(rowanT.how_known, "thirty years on Juniper Lane");

  // 2. EXPORT — private excluded; provenance stamped; the neighbor's real name never rides along.
  const rows = exportRows(testimony);
  assert.equal(rows.length, 2, "rowan + jo export; kit(private) does not");
  assert.equal(JSON.stringify(rows).includes('"jo"'), false, "the neighbor-cited real name is redacted");
  assert.ok(rows.every((r) => r.how_known && r.date && r.slug));

  // 3. A SIMULATED DAWN — nothing speaks until a human clears it.
  assert.equal(await selectDawnTestimony(members, commons), null, "uncleared → silence");
  // The founder/patrol clears rowan + jo (not the private one — it is never eligible anyway).
  await setFlag(commons, "cleared", rowanT.id);
  await setFlag(commons, "cleared", testimony.find((t) => t.name === "jo").id);

  const dawn1 = await selectDawnTestimony(members, commons);
  assert.ok(dawn1, "a cleared testimony surfaces");
  assert.match(dawn1.line, /tells it:/, "framed AS testimony, attributed");
  await setFlag(commons, "spoken", dawn1.id); // the composer marks it spoken

  const dawn2 = await selectDawnTestimony(members, commons);
  assert.notEqual(dawn2.id, dawn1.id, "the next dawn speaks a DIFFERENT neighbor");
  await setFlag(commons, "spoken", dawn2.id);
  assert.equal(await selectDawnTestimony(members, commons), null, "both spoken → nothing new; at most one a day");

  // 4. THE PUBLIC PAGE — count is all kept; bodies only for cleared+citeable; leaks nothing.
  const cleared = await loadFlags(commons, "cleared");
  const view = commonsPublicView(testimony, cleared, ["no one has told us about the Sunfair years"]);
  assert.equal(view.kept, 3);
  assert.equal(view.excerpts.length, 2); // rowan + jo (cleared, citeable); kit private
  const asJson = JSON.stringify(view);
  assert.equal(asJson.includes("family thing"), false, "the private testimony body never appears");
  assert.equal(asJson.includes("hash"), false);
  assert.equal(asJson.includes('"jo"'), false, "no neighbor real name on the public page");

  // 5. BURN — rowan asks to be forgotten. The record goes; the flags sweep.
  await applyErase(`Gone. <erase name="${rowan.name}" word="${rowan.word}"/>`, members);
  await burnFlags(commons, keyFor(rowan.name, rowan.word));

  const afterBurn = collectTestimony(await loadRecords(members));
  assert.equal(afterBurn.some((t) => t.name === "rowan"), false, "rowan' testimony is gone from the record");
  assert.equal(afterBurn.length, 2);
  // rowan no longer exportable, no longer dawn-eligible, no longer public.
  assert.equal(exportRows(afterBurn).some((r) => r.how_known.includes("Juniper Lane")), false);
  const clearedAfter = await loadFlags(commons, "cleared");
  assert.equal([...clearedAfter].some((id) => id.startsWith(keyFor(rowan.name, rowan.word))), false, "rowan' flags swept");
  const publicAfter = commonsPublicView(afterBurn, clearedAfter, []);
  assert.equal(publicAfter.kept, 2);
});
