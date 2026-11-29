#!/usr/bin/env node
// make_space.mjs — the steward's hand (plan 03, task 1).
//
// There is NO self-serve space creation in this phase: a space is created by a
// human running this script, deliberately, against a small JSON input. The pilot
// space is made this way and no other. Self-serve
// space creation is Ring-2's exit, not this plan's.
//
// USAGE (run at pilot time, NOT during the deploy freeze):
//   NETLIFY_SITE_ID=[site id]-... NETLIFY_API_TOKEN=*** \
//     node tools/spaces/make_space.mjs tools/spaces/pilot-pair.json
//
// INPUT JSON:
//   {
//     "space":   { "id","kind","name","charter","entry_rule" },
//     "members": [ { "name","word"?, "role"? }  |  { "member_id","name","role"? } ]
//   }
//
// Members must already be kept in the registry (visitor-memory) — this script
// only records who belongs to the space, keyed by the SAME sha256(name:word) the
// registry keys on. Words are secret; if you would rather not put a member's word
// in a file, pass their precomputed "member_id" and a "name" for display instead.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";

// keyFor — MUST stay byte-identical to netlify/functions/lib/identity.mts. The
// algorithm is sacred (the emoji bug cost real trust); do not "improve" it here.
function keyFor(name, word) {
  const raw = (x) => (x || "").toLowerCase().replace(/\s+/g, " ").trim();
  return createHash("sha256").update(raw(name) + ":" + raw(word)).digest("hex");
}

function fail(msg) {
  console.error("make_space: " + msg);
  process.exit(1);
}

const inputPath = process.argv[2];
if (!inputPath) fail("usage: node tools/spaces/make_space.mjs <input.json>");

const siteID = process.env.NETLIFY_SITE_ID;
const token = process.env.NETLIFY_API_TOKEN || process.env.NETLIFY_AUTH_TOKEN;
if (!siteID || !token) fail("set NETLIFY_SITE_ID and NETLIFY_API_TOKEN (or NETLIFY_AUTH_TOKEN)");

let input;
try {
  input = JSON.parse(readFileSync(inputPath, "utf8"));
} catch (e) {
  fail("could not read/parse " + inputPath + ": " + e.message);
}

const s = input.space || {};
for (const f of ["id", "kind", "name", "charter", "entry_rule"]) {
  if (typeof s[f] !== "string" || !s[f]) fail(`space.${f} is required`);
}
if (!Array.isArray(input.members) || input.members.length === 0) fail("members[] is required");

const now = new Date().toISOString();
const space = {
  id: s.id,
  kind: s.kind,
  name: s.name,
  charter: s.charter,
  entry_rule: s.entry_rule,
  created_at: now,
};

// member_id → { name, role, joined_at }
const membership = {};
for (const m of input.members) {
  const id = m.member_id || (m.name ? keyFor(m.name, m.word ?? "") : null);
  if (!id) fail("each member needs a name (and optional word) or a precomputed member_id");
  if (!m.name) fail("each member needs a display name (for who-the-court-waits-for)");
  membership[id] = { name: m.name, role: m.role || "member", joined_at: now };
}

const spaces = getStore({ name: "spaces", siteID, token, consistency: "strong" });
await spaces.setJSON(`space/${space.id}`, space);
await spaces.setJSON(`members/${space.id}`, membership);

console.log(`make_space: wrote space "${space.id}" (${space.name}) with ${Object.keys(membership).length} member(s):`);
for (const [id, m] of Object.entries(membership)) {
  console.log(`  • ${m.name} — ${m.role} — ${id.slice(0, 12)}…`);
}
console.log("done. the space is real; the feed opens when the first post is filed.");
