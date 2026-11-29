import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getDocket, defaultDocket, listDockets, renderDocketContext, docketSession } from "./dockets.mts";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../platform/dockets");

test("the bundled index.json matches the per-slug docket files exactly", () => {
  const index = JSON.parse(readFileSync(join(DIR, "index.json"), "utf8"));
  const slugs = readdirSync(DIR)
    .filter((f) => f.endsWith(".json") && f !== "index.json" && f !== "docket.schema.json")
    .map((f) => f.replace(/\.json$/, ""));
  assert.equal(Object.keys(index).length, slugs.length, "index has one entry per docket file");
  for (const s of slugs) {
    const file = JSON.parse(readFileSync(join(DIR, s + ".json"), "utf8"));
    assert.deepEqual(index[s], file, `index[${s}] equals ${s}.json`);
  }
});

test("getDocket / defaultDocket / listDockets", () => {
  assert.ok(listDockets().length >= 1);
  assert.equal(getDocket("nope"), null);
  assert.equal(getDocket(undefined), null);
  const d = getDocket("soft-launch-situation");
  assert.ok(d, "known docket loads");
  assert.equal(d.title, "The Soft Launch Situation");
  const def = defaultDocket();
  assert.ok(def && def.slug, "a default docket always exists");
});

test("renderDocketContext carries the case, evidence, drafted args, and the PUBLIC'S RULING as a starting point", () => {
  const d = getDocket("soft-launch-situation");
  const ctx = renderDocketContext(d);
  assert.match(ctx, /SESSION CONTEXT/);
  assert.match(ctx, /The Soft Launch Situation/);
  assert.match(ctx, /THE QUESTION BEFORE THE COURT/);
  assert.match(ctx, /THE PUBLIC'S RULING/);
  assert.match(ctx, /NOT the answer/, "the public's ruling is framed as a starting point");
  // every evidence card appears
  for (const e of d.evidence) assert.ok(ctx.includes(e.body), "evidence body present: " + e.title);
});

test("docketSession is the opaque data mirrored into the filed post", () => {
  const d = getDocket("birthday-dinner-disaster");
  const s = docketSession(d);
  assert.equal(s.docket_id, "birthday-dinner-disaster");
  assert.equal(s.public_ruling_id, d.canonicalVerdictId);
});
