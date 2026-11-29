#!/usr/bin/env node
// tools/probe/residue.mjs — find (and, by the founder's own hand, burn) probe
// identities left in the live registry.
//
// Why it exists (October 2, 2026 truth audit): the registry was recorded as 11
// records after the September 22 burn. On October 2 it held 26 — fourteen of
// them "Probe …" identities minted by the September 25 production probes and
// never burned, despite the September 22 lesson ("residue burn belongs in the
// same session"). Some carry fixed name+word pairs written in probe.mjs, so once
// this repo is public (December, plan 12) any surviving one is a public key to
// member-gated pages. The burn is a release precondition.
//
// Every probe identity starts with "Probe " (probe.mjs names them so). Nothing
// else is ever touched, and no non-probe record is ever printed — those are
// people.
//
//   node tools/probe/residue.mjs          list: counts + the probe names (ours)
//   node tools/probe/residue.mjs --burn   delete ONLY "Probe …" records, verify
//                                         each by reading it back, recount
//
// --burn is the founder's hands. Deleting production records is his act, not
// Butler's; Butler runs the listing and hands him the count.
//
// Reads and deletes through his logged-in Netlify CLI (no token in this file).

import { execFileSync } from "node:child_process";
import { realpathSync as __realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL as __pathToFileURL } from "node:url";

// The blobs commands don't take --site; they use the site this repo is linked
// to (.netlify/state.json), so run from the root.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const STORE = "visitor-memory";

export const isProbeName = (name) => typeof name === "string" && /^probe\s/i.test(name.trim());

function cli(args, { json = false } = {}) {
  const out = execFileSync("npx", ["--yes", "netlify-cli", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 16 * 1024 * 1024,
  });
  return json ? JSON.parse(out) : out;
}

function listKeys() {
  return cli(["blobs:list", STORE, "--json"], { json: true }).blobs.map((b) => b.key);
}

// The CLI exits non-zero when a key does not exist, so a successful burn's own
// read-back used to crash this tool after its first delete (November 25, 2026:
// one record burned, thirteen left, and a stack trace). A missing key is null.
function getRecord(key) {
  let raw;
  try { raw = cli(["blobs:get", STORE, key]).trim(); } catch { return null; }
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return { unparseable: true }; }
}

export function classify(records) {
  const probes = [];
  let people = 0;
  for (const [key, rec] of records) {
    if (rec && isProbeName(rec.name)) probes.push({ key, name: rec.name, first: (rec.first || "").slice(0, 10) });
    else people += 1;
  }
  return { probes, people };
}

function main(argv) {
  const burn = argv.includes("--burn");
  const keys = listKeys();
  const records = keys.map((k) => [k, getRecord(k)]);
  const { probes, people } = classify(records);
  console.log(`${STORE}: ${keys.length} records · ${probes.length} probe residue · ${people} other (never printed)`);
  for (const p of probes) console.log(`  ${p.first}  ${p.name}  (${p.key.slice(0, 8)})`);
  if (!burn) {
    if (probes.length) console.log("\nTo burn them (your hands): node tools/probe/residue.mjs --burn");
    return probes.length ? 1 : 0;
  }
  let burned = 0;
  for (const p of probes) {
    cli(["blobs:delete", STORE, p.key]);
    const after = getRecord(p.key);
    if (after === null) burned += 1;
    else console.log(`  ✖ ${p.name} still reads back — not burned`);
  }
  // the read-back can fail for other reasons, so the list is the proof: no probe
  // key may still be in it
  const left = new Set(listKeys());
  const survivors = probes.filter((p) => left.has(p.key));
  for (const p of survivors) console.log(`  ✖ ${p.name} is still in the registry`);
  const remaining = left.size;
  console.log(`\nburned ${burned}/${probes.length} · ${remaining} records remain (expected ${keys.length - probes.length})`);
  return survivors.length === 0 && remaining === keys.length - probes.length ? 0 : 1;
}

const invokedDirectly = (() => {
  try {
    return import.meta.url === __pathToFileURL(__realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (invokedDirectly) process.exit(main(process.argv.slice(2)));
