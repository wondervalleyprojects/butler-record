// The Catalog (plan 23): the gate, the window, the disappearing offer, the
// anonymous final vote, the keepsake of one's own words. Offline, mock stores.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { keyFor } from "./identity.mts";
import { availabilityProblems } from "./availability.mts";
import { getSpec } from "./specs.mts";
import { resolveMember, volumeView, castVote, keepsakeFrom, parseOrder, ballotKey, tallyKey } from "./catalog.mts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const VOLUME = JSON.parse(readFileSync(join(ROOT, "platform/catalog/volume-002.json"), "utf8"));

function memStore(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
  };
}
const ORDER = "NAME: Freetown\nFLAG: a blue field with one open door\nMOTTO: Come as you are\nANTHEM: SKIPPED\nMASCOT: the roadrunner\nDISH: green chile stew\nRIGHTS: shade, water, a second chance\nTHE LAND: creosote and one long table\nTHE LAST BOOK: Always Coming Home";
const member = (name, word, entries = []) => ({ [keyFor(name, word)]: { name, hasWord: Boolean(word), entries, first: "2026-12-01T00:00:00Z", updated: "2026-12-01T00:00:00Z", visits: 1 } });
const at = (iso) => new Date(iso);

// An accelerated copy: same volume, dates in the past and future as needed.
const accelerated = (opens, closes) => ({ ...VOLUME, availability: { opens, closes } });

test("the gate: a stranger is nobody; a kept name (+ word) is a member", async () => {
  const store = memStore(member("ada", "lantern"));
  assert.equal(await resolveMember(store, "", ""), null);
  assert.equal(await resolveMember(store, "ada", "wrong"), null);
  assert.equal(await resolveMember(store, "nobody", ""), null);
  const who = await resolveMember(store, "  Ada ", "LANTERN");
  assert.equal(who.key, keyFor("ada", "lantern"));
});

test("before the open: only the volume's name and dates — no entries, no vote", async () => {
  const view = await volumeView(VOLUME, at("2026-12-01T12:00:00Z"), memStore());
  assert.equal(view.state, "before");
  assert.equal(view.opens, "2026-12-21");
  for (const k of ["entries", "vote", "cause", "questionnaire", "closing", "tally"]) assert.ok(!(k in view), k);
});

test("while open: the entries, the vote, the questionnaire, days left", async () => {
  const view = await volumeView(VOLUME, at("2026-12-21T20:00:00Z"), memStore());
  assert.equal(view.state, "open");
  assert.equal(view.entries.length, VOLUME.entries.length);
  assert.equal(view.questionnaire, "catalog-002");
  assert.equal(view.days_left, 30);
  assert.equal(view.vote.voted, false);
  assert.ok(!("tally" in view), "the tally stays hidden while the vote is open");
});

test("the offer disappears: an accelerated volume opens, serves its entries, closes, then serves ONLY the closing post", async () => {
  const v = accelerated("2026-01-01", "2026-01-31");
  const store = memStore();
  const open = await volumeView(v, at("2026-01-15T20:00:00Z"), store);
  assert.equal(open.state, "open");
  assert.ok(open.entries.length > 0);
  const closed = await volumeView(v, at("2026-02-01T20:00:00Z"), store);
  assert.equal(closed.state, "closed");
  assert.deepEqual(Object.keys(closed).sort(), ["closes", "closing", "id", "opens", "season", "state", "title", "tally", "volume", "vote"].sort());
  assert.ok(!("entries" in closed) && !("cause" in closed) && !("questionnaire" in closed));
  assert.equal(closed.closing.title, VOLUME.closing.title);
});

test("the vote: one per member, final, counted only while open", async () => {
  const store = memStore();
  const v = VOLUME;
  const during = at("2026-12-25T20:00:00Z");
  assert.equal((await castVote(store, v, "k1", "pool", at("2026-12-01T00:00:00Z"))).status, 409);
  assert.equal((await castVote(store, v, "k1", "pool", at("2027-02-01T00:00:00Z"))).status, 409);
  assert.equal((await castVote(store, v, "k1", "nonsense", during)).status, 400);
  assert.equal((await castVote(store, v, "k1", "pool", during)).body.status, "counted");
  assert.equal((await castVote(store, v, "k1", "quiet", during)).body.status, "already-voted");
  assert.equal((await castVote(store, v, "k2", "pool", during)).body.status, "counted");
  assert.equal((await castVote(store, v, "k3", "room", during)).body.status, "counted");
  assert.deepEqual(await store.get(tallyKey(v.id)), { pool: 2, room: 1 });
  const view = await volumeView(v, during, store, "k1");
  assert.equal(view.vote.voted, true);
  const closed = await volumeView(v, at("2027-02-01T20:00:00Z"), store);
  assert.deepEqual(closed.tally, { pool: 2, room: 1, quiet: 0 });
});

test("ruling e, inspected: no stored value links a person to a choice", async () => {
  const store = memStore();
  const k = keyFor("ada", "lantern");
  await castVote(store, VOLUME, k, "room", at("2026-12-25T20:00:00Z"));
  for (const [key, value] of store.m) {
    const flat = key + JSON.stringify(value);
    assert.ok(!flat.includes(k), "no member key anywhere in the catalog store");
    assert.ok(!flat.includes("ada") && !flat.includes("lantern"), "no name or word anywhere");
    if (key.startsWith("ballot/")) assert.deepEqual(value, { voted: true }, "a ballot says that, never what");
    if (key.startsWith("tally/")) assert.ok(Object.values(value).every((n) => typeof n === "number"), "a tally holds counts only");
  }
  assert.equal(ballotKey(VOLUME.id, k), ballotKey(VOLUME.id, k), "deterministic, so a second vote is caught");
  assert.notEqual(ballotKey(VOLUME.id, k), ballotKey("volume-003", k), "and scoped per volume");
});

test("the keepsake: only this member's own order, the latest one, skipped lines left out", () => {
  const record = { entries: [
    { entry: "something from the interview", at: "2026-07-01T00:00:00Z", source: "interview" },
    { entry: "NAME: Firsttown", at: "2026-12-22T00:00:00Z", source: "catalog-002" },
    { entry: ORDER, at: "2026-12-23T00:00:00Z", source: "catalog-002" },
  ] };
  const k = keepsakeFrom(record, VOLUME);
  assert.equal(k.at, "2026-12-23T00:00:00Z");
  assert.equal(k.cards.length, 8, "nine lines, one skipped");
  assert.deepEqual(k.cards[0], { label: "NAME", answer: "Freetown" });
  assert.ok(!k.cards.some((c) => c.label === "ANTHEM"));
  assert.equal(keepsakeFrom({ entries: [{ entry: "x", at: "t", source: "interview" }] }, VOLUME), null);
  assert.equal(keepsakeFrom(null, VOLUME), null);
});

test("an order line without a known label is kept as a card, never dropped", () => {
  assert.deepEqual(parseOrder("A FREE COUNTRY\nNAME: Here"), [{ label: "", answer: "A FREE COUNTRY" }, { label: "NAME", answer: "Here" }]);
});

test("the volume spec is well-formed and wired", () => {
  assert.deepEqual(availabilityProblems(VOLUME.availability), []);
  const q = getSpec(VOLUME.questionnaire);
  assert.ok(q, "the questionnaire is registered in specs.mts");
  assert.deepEqual(q.availability, VOLUME.availability, "the form and the volume share one window");
  assert.equal(q.entry_rule, "registry");
  assert.equal(q.registry.enabled, true);
  const ids = VOLUME.vote.options.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(VOLUME.cause === null || (VOLUME.cause.name && /^https:\/\//.test(VOLUME.cause.url)));
  const doors = JSON.parse(readFileSync(join(ROOT, "platform/doorways.json"), "utf8")).doorways;
  assert.ok(doors.some((d) => d.id === VOLUME.door && ["seed", "live"].includes(d.status)), "the invitation's door is honored");
});

test("ruling c, grepped: no money-handling code in anything the Catalog ships", () => {
  const files = [join(HERE, "catalog.mts"), join(HERE, "../catalog.mts"), join(ROOT, "platform/catalog/volume-002.json")];
  for (const f of files) {
    const src = readFileSync(f, "utf8").toLowerCase();
    for (const w of ["payment", "checkout", "stripe", "paypal", "price", "amount", "charge"]) {
      assert.ok(!new RegExp(`\\b${w}`).test(src.replace(/no money|money, ever|no cart, no checkout and no price/g, "")), `${f} mentions "${w}"`);
    }
  }
});

test("ruling b, grepped: the catalog pages are noindex and linked from no public page", () => {
  const site = join(ROOT, "site");
  const pages = readdirSync(site).filter((f) => f.endsWith(".html"));
  for (const f of ["catalog.html", "catalog-keepsake.html"]) {
    assert.ok(pages.includes(f), `${f} exists`);
    assert.match(readFileSync(join(site, f), "utf8"), /<meta name="robots" content="noindex,\s*nofollow">/);
  }
  for (const f of pages.filter((p) => !p.startsWith("catalog"))) {
    assert.doesNotMatch(readFileSync(join(site, f), "utf8"), /catalog(-keepsake)?\.html|\/catalog\b/, `${f} must not link the Catalog`);
  }
});

test("deploy law: the volume's JSON is in the staging manifest", () => {
  const manifest = readFileSync(join(ROOT, "tools/deploy/STAGING_SET.txt"), "utf8");
  assert.match(manifest, /^platform\/catalog\/$/m);
});
