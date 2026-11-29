#!/usr/bin/env node
// THE DEPLOY REHEARSAL — plan 11 tasks 1–2, run DRY, as many times as you like.
//
//     node tools/deploy/rehearse.mjs
//
// It stages the payload exactly as STAGING_SET.txt dictates and then attacks it
// with every check that does NOT require Netlify: contamination, secrets, import
// resolution, the golden prompt, every JSON family, and the page↔endpoint wiring.
// **It never deploys, never calls Netlify, never touches the network, and never
// writes anywhere but a scratch directory.** Credits burned: zero.
//
// Why this exists: the July 6 deploy nearly shipped a broken function bundle
// because the staging set was missing `platform/` and `package.json` — caught
// only because a human looked that day. The deploy after it carries five plans
// instead of two, on a shared credit pool, with one shot in the window. A
// rehearsal that can run twenty times before the window is cheaper than a
// mistake that can only be found once.
//
// What it CANNOT prove (stated here so nobody mistakes a green run for a
// guarantee): the real Netlify bundler (`zip-it-and-ship-it`) and the live
// probes. Those need the deploy window itself — plan 11 tasks 2b–4.
//
// Exit 0 = every check passed. Exit 1 = at least one finding; the deploy stops.

import { readdirSync, readFileSync, existsSync, statSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../..");
const MANIFEST = join(HERE, "STAGING_SET.txt");

const findings = [];
const finding = (check, detail) => findings.push({ check, detail });
const ok = (msg) => console.log(`  ✔ ${msg}`);
const bad = (msg) => console.log(`  ✖ ${msg}`);

// Directories that must NEVER reach a deploy (the "never deploy from the Butler
// root" law — resources_delivered alone would kill the upload).
const FORBIDDEN = ["resources_delivered", "operations", "corpus", "tools", "plans", "charter"];

console.log(`\nDEPLOY REHEARSAL — dry, no network, no Netlify, zero credits\n${"─".repeat(64)}`);

// ── 1. STAGE, exactly per the manifest ──────────────────────────────────────
const staged = join(tmpdir(), `wvusa-staged-${Date.now()}`);
const paths = readFileSync(MANIFEST, "utf8")
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));

console.log(`\n1. STAGING (${paths.length} manifest entries → ${staged})`);
mkdirSync(staged, { recursive: true });
for (const p of paths) {
  const src = join(REPO, p);
  if (!existsSync(src)) {
    finding("staging", `manifest lists '${p}' but it does not exist in the repo`);
    bad(`${p} — MISSING FROM REPO`);
    continue;
  }
  const dest = join(staged, p);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
}
const allFiles = walk(staged);
ok(`${allFiles.length} files staged`);

// ── 2. CONTAMINATION ────────────────────────────────────────────────────────
console.log(`\n2. CONTAMINATION (the payload must be ONLY what ships)`);
for (const f of FORBIDDEN) {
  const hits = allFiles.filter((p) => relative(staged, p).split("/").includes(f));
  if (hits.length) {
    finding("contamination", `${f}/ reached the payload (${hits.length} files)`);
    bad(`${f}/ present — ${hits.length} files`);
  }
}
if (!findings.some((f) => f.check === "contamination")) ok(`none of ${FORBIDDEN.join(", ")} present`);

// ── 3. SECRETS ──────────────────────────────────────────────────────────────
console.log(`\n3. SECRETS (the key lives in a Netlify env var, never in a file)`);
const SECRET = /sk-ant-[A-Za-z0-9]|["'][A-Za-z0-9_\-]{32,}["']\s*;?\s*\/\/\s*key|API_KEY\s*=\s*["'][^"'{]/;
let secretHits = 0;
for (const f of allFiles.filter((p) => /\.(mts|mjs|js|html|json|toml)$/.test(p))) {
  const src = readFileSync(f, "utf8");
  if (SECRET.test(src)) { secretHits++; finding("secrets", `possible literal secret in ${relative(staged, f)}`); bad(relative(staged, f)); }
}
if (!secretHits) ok("no literal keys or tokens found");

// ── 4. IMPORT RESOLUTION (what actually breaks a bundle) ────────────────────
console.log(`\n4. IMPORTS (every import must resolve inside the payload)`);
const pkg = JSON.parse(readFileSync(join(staged, "package.json"), "utf8"));
const deps = new Set(Object.keys(pkg.dependencies ?? {}));
const builtins = new Set(builtinModules);
const IMPORT_RE = /import\s+(?:type\s+)?[\s\S]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;
const code = allFiles.filter((p) => /\.(mts|mjs)$/.test(p) && !p.includes(".test."));
let unresolved = 0, jsonOk = 0;
for (const f of code) {
  for (const m of readFileSync(f, "utf8").matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2];
    if (!spec) continue;
    if (spec.startsWith(".")) {
      // TypeScript convention: a .mts module is imported as .mjs. Accept either.
      const target = resolve(dirname(f), spec);
      const alt = target.replace(/\.mjs$/, ".mts").replace(/\.js$/, ".ts");
      if (existsSync(target)) { if (spec.endsWith(".json")) jsonOk++; }
      else if (existsSync(alt)) { /* the .mjs→.mts convention, proven in production July 6 */ }
      else { unresolved++; finding("imports", `${relative(staged, f)} → ${spec} (not in payload)`); bad(`${relative(staged, f)} → ${spec}`); }
    } else if (!spec.startsWith("node:") && !builtins.has(spec.split("/")[0])) {
      const base = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
      const typeOnly = /import\s+type\s/.test(m[0]);
      if (!deps.has(base) && !typeOnly) { unresolved++; finding("imports", `${relative(staged, f)} needs '${base}', not in package.json`); bad(`${base} not declared`); }
    }
  }
}
if (!unresolved) ok(`${code.length} modules scanned, all imports resolve (${jsonOk} JSON imports — the family that broke July 6)`);

// ── 5. THE GOLDEN PROMPT, from the STAGED copy ──────────────────────────────
console.log(`\n5. GOLDEN PROMPT (did the journey JSON really make it in?)`);
try {
  const { assembleSystemPrompt } = await import(join(staged, "netlify/functions/lib/engine.mts"));
  const { getSpec, specs } = await import(join(staged, "netlify/functions/lib/specs.mts"));
  const golden = readFileSync(join(REPO, "tools/probe/golden/interview-prompt.txt"), "utf8");
  const assembled = assembleSystemPrompt(getSpec("interview"));
  if (assembled === golden) ok(`byte-identical to the live prompt (${assembled.length} chars)`);
  else { finding("golden", `the staged interview prompt DRIFTED from the golden (${assembled.length} vs ${golden.length} chars)`); bad("DRIFTED from golden"); }

  // Read the registry itself (October 2, 2026): this list was hardcoded at seven,
  // so a journey added later (catalog-002) would never have been checked here.
  const ids = Object.keys(specs ?? {});
  const missing = ids.filter((id) => !getSpec(id) || !Array.isArray(getSpec(id).system_sections));
  if (missing.length) { finding("specs", `specs do not load from the payload: ${missing.join(", ")}`); bad(`missing specs: ${missing.join(", ")}`); }
  else ok(`all ${ids.length} registered journeys load from the staged JSON`);
} catch (e) {
  finding("golden", `could not load the staged engine: ${e.message}`);
  bad(`engine load failed: ${e.message}`);
}

// ── 6. EVERY JSON PARSES ────────────────────────────────────────────────────
console.log(`\n6. JSON FAMILIES`);
const jsons = allFiles.filter((p) => p.endsWith(".json"));
let unparseable = 0;
for (const j of jsons) {
  try { JSON.parse(readFileSync(j, "utf8")); }
  catch (e) { unparseable++; finding("json", `${relative(staged, j)}: ${e.message}`); bad(`${relative(staged, j)} — ${e.message}`); }
}
if (!unparseable) ok(`${jsons.length} JSON files, all parse`);

// ── 7. PAGE ↔ ENDPOINT WIRING ───────────────────────────────────────────────
console.log(`\n7. WIRING (no page may call an endpoint no function serves)`);
const endpoints = [];
for (const f of readdirSync(join(staged, "netlify/functions")).filter((f) => f.endsWith(".mts"))) {
  // A function may serve one path or several (path: ["/a/:id", "/a/:id/:action"]).
  for (const m of readFileSync(join(staged, "netlify/functions", f), "utf8").matchAll(/path:\s*(\[[^\]]*\]|"[^"]+")/g)) {
    for (const q of m[1].matchAll(/"([^"]+)"/g)) endpoints.push({ path: q[1], file: f });
  }
}
const toRe = (p) => new RegExp("^" + p.replace(/:[a-zA-Z]+/g, "[^/]+") + "$");
let unserved = 0;
for (const page of readdirSync(join(staged, "site")).filter((f) => f.endsWith(".html"))) {
  const src = readFileSync(join(staged, "site", page), "utf8");
  for (const m of src.matchAll(/["'`](\/api\/[a-zA-Z0-9/_${}.\-]*)["'`+]/g)) {
    let call = m[1].replace(/\$\{[^}]*\}/g, "x").replace(/\/+$/, "");
    // A concatenated URL ('/api/season/'+ID+'/public') is a PREFIX in the source;
    // treat a prefix that matches the start of a declared route as served.
    const served = endpoints.some((e) => toRe(e.path).test(call) || e.path.startsWith(call));
    if (!served) { unserved++; finding("wiring", `${page} calls ${call}, no function declares it`); bad(`${page} → ${call}`); }
  }
}
if (!unserved) ok(`${endpoints.length} endpoints declared; every page call is served`);

// ── CLOSE ───────────────────────────────────────────────────────────────────
console.log(`\n${"─".repeat(64)}`);
if (findings.length === 0) {
  console.log(`REHEARSAL CLEAN — the payload is internally consistent.\n`);
  console.log(`Still unproven until the window (plan 11 tasks 2b–4):`);
  console.log(`  · the real bundler: npx zip-it-and-ship-it against the staged dir`);
  console.log(`  · the draft deploy + probes P1–P11 against the draft URL`);
  console.log(`  · production probes + burning the probe residue from the registry`);
  console.log(`  · the founder's Netlify credit % (preflight wants it recorded)\n`);
} else {
  console.log(`${findings.length} FINDING(S) — plan 11 says STOP at any red:\n`);
  for (const f of findings) console.log(`  [${f.check}] ${f.detail}`);
  console.log();
}
rmSync(staged, { recursive: true, force: true });
process.exit(findings.length ? 1 : 0);

function walk(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
