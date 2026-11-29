#!/usr/bin/env node
// tools/release/stage.mjs — build the public form, locally, and nothing more.
//
// Plan 12, task 5's first half. The public form is a FRESH repo with no history
// (ruled, response-042): every git-tracked file EXCEPT the paths that never go
// public, copied into a scratch directory with its structure intact and no .git.
// Anything git-ignored never enters, because only tracked files are copied.
//
// Redaction happens HERE, on the way out, from a private rules file — the estate's
// own documents are never edited to make them public (layers, never erasure).
// Without the rules file it refuses to run.
//
// It does not init a repo, push, publish, or touch the network. The button is his.
//
// Usage:
//   node tools/release/stage.mjs --out <dir>      <dir> must be outside the repo
//   --force                                       allow a non-empty <dir> (files
//                                                 are overwritten, never deleted)
// Then: node tools/release/redact_scan.mjs --root <dir>

import { existsSync, readdirSync, mkdirSync, copyFileSync, lstatSync, realpathSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { EXCLUDED_PATHS, excludedBy } from "./redact_scan.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "../..");

// Resolve through symlinks even when the tail of the path does not exist yet.
function realish(p) {
  let cur = resolve(p);
  const tail = [];
  while (!existsSync(cur)) {
    tail.unshift(cur.slice(dirname(cur).length + 1));
    const up = dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return join(realpathSync(cur), ...tail);
}

const inside = (child, parent) => {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

// ---------------------------------------------------------------------------
// HELD BACK from the first public form — by path, and said out loud. These are
// not secrets; they are things that go public only after the founder has read
// their redacted form himself (November 25, 2026). RELEASE.md names this wall.
export const HELD_BACK = [".obsidian", ".claude"]; // the rest of the held-back list is in the private rules file
// exceptions to HELD_BACK: the constitution links its own earlier versions
export const KEPT = [/^operations\/archive\/CLAUDE-v\d[^/]*\.md$/];

// In the public form the release page IS the front page; the estate's own README
// (written for the steward, July 2026) comes along under another name.
export const PUBLIC_RENAMES = { "README.md": "ESTATE_README.md", "RELEASE.md": "README.md" };

// THE FIRST PUBLIC LAYER IS AN ALLOWLIST (November 25, 2026, after the privacy
// read): the record and the code, and nothing else. A path is public only if it
// is named here; everything not named stays private without anyone having to
// remember to hold it. Later layers (the plans, the corpus, the working room)
// are added here one at a time, each after its own full read by eye.
export const PUBLIC_SET = [
  "RELEASE.md", "LICENSE", "LICENSE-WRITING.md",
  "CLAUDE.md", "SUCCESSION.md", "RANGER_LOG.md",
  "charter", "steward-template",
  "site", "netlify", "netlify.toml", "package.json", ".gitignore",
  "platform", "tools",
  "operations/BUTLER_LEDGER.md", "operations/walks",
];
export const inPublicSet = (rel) => PUBLIC_SET.some((p) => rel === p || rel.startsWith(p + "/"));

export function heldBackBy(rel, extra = []) {
  if (!inPublicSet(rel)) return "(not in the first public layer)";
  if (KEPT.some((re) => re.test(rel))) return null;
  return [...HELD_BACK, ...extra].find((p) => rel === p || rel.startsWith(p + "/")) ? "(held back)" : null;
}

const TEXT_EXT = new Set([".md", ".mjs", ".mts", ".js", ".ts", ".json", ".html", ".htm", ".txt", ".toml", ".py", ".css", ".svg", ".yml", ".yaml", ".sh", ".csv", ""]);
const extOf = (rel) => { const b = rel.slice(rel.lastIndexOf("/") + 1); const i = b.lastIndexOf("."); return i <= 0 ? "" : b.slice(i).toLowerCase(); };

// The private rules: operations/private/release-rules.json (git-ignored).
//   renames:       { "from/path": "to/path" }            a file whose NAME carries an identifier
//   excludePaths:  ["path", …]                           private-only exclusions
//   substitutions: [{ re, flags?, to, files? }]          applied in order to every staged text file
//                                                        (files: a regex on the staged path, optional)
//   cuts:          [{ file, from, to, replace }]         passage-level: from the first line containing
//                                                        `from` through the first later line containing `to`
export function loadRules(file) {
  const raw = JSON.parse(readFileSync(file, "utf8"));
  return {
    renames: raw.renames || {},
    excludePaths: raw.excludePaths || [],
    substitutions: (raw.substitutions || []).map((r) => ({ re: new RegExp(r.re, r.flags ?? "g"), to: r.to, files: r.files ? new RegExp(r.files) : null })),
    cuts: raw.cuts || [],
    passages: raw.passages || [],
    holdBack: raw.holdBack || [],
  };
}

export function applyCuts(text, rel, cuts) {
  const applied = [];
  for (const c of cuts) {
    if (c.file !== rel) continue;
    const lines = text.split("\n");
    const a = lines.findIndex((l) => l.includes(c.from));
    if (a < 0) { applied.push({ ...c, ok: false }); continue; }
    let b = c.to ? lines.findIndex((l, i) => i >= a && l.includes(c.to)) : a;
    if (b < 0) { applied.push({ ...c, ok: false }); continue; }
    lines.splice(a, b - a + 1, ...(c.replace ? [c.replace] : []));
    text = lines.join("\n");
    applied.push({ ...c, ok: true });
  }
  return { text, applied };
}

// Passage cuts by phrase: { file, has, scope: "sentence" | "paragraph", replace? }.
// The sentence (or the whole line) containing `has` is removed. Every rule must
// land, or staging reports it: a cut that silently misses is a leak.
export function applyPassages(text, rel, passages) {
  const misses = [];
  for (const p of passages) {
    if (p.file !== rel) continue;
    const lines = text.split("\n");
    let hit = false;
    const norm = (x) => x.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
    const has = norm(p.has);
    for (let i = 0; i < lines.length; i++) {
      let guard = 0;
      while (norm(lines[i]).includes(has) && guard++ < 20) {
        hit = true;
        const mark = p.replace ?? "*[Withheld in the public form.]*";
        if (p.scope === "paragraph") { const lead = lines[i].match(/^\s*(?:[-*]\s+|\d+\.\s+)?/); lines[i] = (lead ? lead[0] : "") + mark; break; }
        const L = lines[i], at = norm(L).indexOf(has);
        // sentence start: just after the last sentence end before the phrase
        let a = 0;
        for (const end of [". ", "! ", "? ", ".** ", ".* ", '." ', ".” ", ".) "]) {
          const k = L.lastIndexOf(end, at);
          if (k >= 0 && k + end.length > a) a = k + end.length;
        }
        if (a === 0) { const lead = L.match(/^\s*(?:[-*]\s+|\d+\.\s+)?/); a = lead ? lead[0].length : 0; }
        const tail = L.slice(at + has.length);
        const m = tail.match(/[.!?](?:["”*)\]]*)(?=\s|$)/);
        const b = m ? at + has.length + m.index + m[0].length : L.length;
        lines[i] = L.slice(0, a) + mark + L.slice(b);
      }
    }
    if (!hit) misses.push(`${p.file}: "${p.has.slice(0, 24)}…"`);
    text = lines.join("\n");
  }
  return { text, misses };
}

export function applySubs(text, rel, subs) {
  for (const s of subs) {
    if (s.files && !s.files.test(rel)) continue;
    text = text.replace(s.re, s.to);
  }
  return text;
}

// A link into a place that did not come along is turned back into its words.
// Only relative links in markdown are touched; http(s), mailto and #anchors stay.
export function delink(text, rel, exists) {
  let n = 0;
  const dir = dirname(rel);
  const out = text.replace(/(!?)\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\(([^()\s]+(?:\([^()]*\)[^()\s]*)*)\)/g, (m, bang, label, href) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(href)) return m;
    let target = href.split("#")[0].split("?")[0];
    if (!target) return m;
    try { target = decodeURIComponent(target); } catch {}
    const resolved = target.startsWith("/") ? target.slice(1) : join(dir, target).split("\\").join("/");
    if (!resolved.startsWith("..") && exists(resolved)) return m;
    n++;
    return bang ? "" : label;
  });
  return { text: out, delinked: n };
}

// JPEG: drop every APPn (but APP0/JFIF) and COM segment before the scan data —
// that is where EXIF, GPS, XMP and maker notes live. Pixels are untouched.
export function stripJpegMeta(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return { buf, dropped: 0 };
  const parts = [buf.subarray(0, 2)];
  let i = 2, dropped = 0;
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    if (marker === 0xda) break;                       // start of scan: the rest is image
    const len = buf.readUInt16BE(i + 2);
    const seg = buf.subarray(i, i + 2 + len);
    const isApp = marker >= 0xe1 && marker <= 0xef;
    if (isApp || marker === 0xfe) dropped++; else parts.push(seg);
    i += 2 + len;
  }
  parts.push(buf.subarray(i));
  return { buf: Buffer.concat(parts), dropped };
}
// PNG: drop the text and EXIF chunks.
export function stripPngMeta(buf) {
  const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) return { buf, dropped: 0 };
  const parts = [SIG];
  let i = 8, dropped = 0;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    const chunk = buf.subarray(i, i + 12 + len);
    if (["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(type)) dropped++; else parts.push(chunk);
    i += 12 + len;
  }
  return { buf: Buffer.concat(parts), dropped };
}

export function stage({ root = ROOT, out, force = false, rulesFile = join(ROOT, "operations/private/release-rules.json") } = {}) {
  if (!out) throw new Error("--out <dir> is required");
  const realRoot = realpathSync(root);
  const realOut = realish(out);
  if (inside(realOut, realRoot)) throw new Error("refusing: --out is inside the repo (the public form is staged OUTSIDE the estate)");
  if (inside(realRoot, realOut)) throw new Error("refusing: --out contains the repo");
  if (existsSync(realOut) && readdirSync(realOut).length && !force) {
    throw new Error("refusing: --out exists and is not empty (pass --force to stage over it)");
  }
  const r = spawnSync("git", ["-C", realRoot, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error("git ls-files failed — stage.mjs copies TRACKED files only");
  const tracked = r.stdout.split("\0").filter(Boolean).sort();

  if (!existsSync(rulesFile)) throw new Error(`refusing: no rules file at ${rulesFile} — the public form is never staged unredacted`);
  const rules = loadRules(rulesFile);

  const excluded = Object.fromEntries([...EXCLUDED_PATHS, "(held back)", "(not in the first public layer)", "(private rule)"].map((p) => [p, 0]));
  const skipped = { missing: 0, symlink: 0 };
  const plan = [];                                   // [{ rel, dest }]
  for (const rel of tracked) {
    const rule = excludedBy(rel) || heldBackBy(rel, rules.holdBack) ||
      (rules.excludePaths.some((p) => rel === p || rel.startsWith(p + "/")) ? "(private rule)" : null);
    if (rule) { excluded[rule]++; continue; }
    let st;
    try { st = lstatSync(join(realRoot, rel)); } catch { skipped.missing++; continue; }
    // a symlink could point behind the wall; it is counted, never followed
    if (st.isSymbolicLink()) { skipped.symlink++; continue; }
    if (!st.isFile()) { skipped.missing++; continue; }
    plan.push({ rel, dest: rules.renames[rel] || PUBLIC_RENAMES[rel] || rel });
  }
  const destSet = new Set(plan.map((p) => p.dest));
  const dirSet = new Set();
  for (const d of destSet) { let cur = dirname(d); while (cur && cur !== ".") { dirSet.add(cur); cur = dirname(cur); } }
  const exists = (p) => { const q = p.replace(/\/+$/, ""); return q === "" || q === "." || destSet.has(q) || dirSet.has(q); };

  let staged = 0, delinked = 0, metaStripped = 0;
  const passageMisses = [];
  const cutsApplied = [];
  for (const { rel, dest } of plan) {
    const src = join(realRoot, rel);
    const out2 = join(realOut, dest);
    mkdirSync(dirname(out2), { recursive: true });
    const ext = extOf(rel);
    const buf = readFileSync(src);
    if (ext === ".jpg" || ext === ".jpeg") {
      const r2 = stripJpegMeta(buf); if (r2.dropped) metaStripped++;
      writeFileSync(out2, r2.buf);
    } else if (ext === ".png") {
      const r2 = stripPngMeta(buf); if (r2.dropped) metaStripped++;
      writeFileSync(out2, r2.buf);
    } else if (TEXT_EXT.has(ext) && !buf.subarray(0, 8192).includes(0)) {
      let text = buf.toString("utf8");
      const c = applyCuts(text, rel, rules.cuts); text = c.text; cutsApplied.push(...c.applied);
      const pz = applyPassages(text, rel, rules.passages); text = pz.text; passageMisses.push(...pz.misses);
      text = applySubs(text, dest, rules.substitutions);
      if (ext === ".md") { const d = delink(text, dest, exists); text = d.text; delinked += d.delinked; }
      writeFileSync(out2, text);
    } else {
      copyFileSync(src, out2);
    }
    staged++;
  }
  const cutsMissed = [
    ...passageMisses,
    ...rules.passages.filter((c) => !plan.some((p) => p.rel === c.file)).map((c) => c.file + " (passage: file not staged)"),
    ...cutsApplied.filter((c) => !c.ok).map((c) => c.file),
    ...rules.cuts.filter((c) => !plan.some((p) => p.rel === c.file)).map((c) => c.file + " (not staged)"),
  ];
  mkdirSync(realOut, { recursive: true });
  return { out: realOut, tracked: tracked.length, staged, excluded, skipped, delinked, metaStripped, cuts: cutsApplied.filter((c) => c.ok).length, cutsMissed };
}

function main(argv) {
  const opt = { force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") opt.out = argv[++i];
    else if (a === "--force") opt.force = true;
    else { console.error(`unknown argument: ${a}`); return 2; }
  }
  let res;
  try { res = stage(opt); } catch (e) { console.error(e.message); return 2; }
  const totalExcluded = Object.values(res.excluded).reduce((a, b) => a + b, 0);
  console.log(`staged ${res.staged} of ${res.tracked} tracked files → ${res.out}`);
  console.log(`excluded by path: ${totalExcluded}`);
  for (const [rule, n] of Object.entries(res.excluded)) if (n) console.log(`  ${String(n).padStart(6)}  ${rule}`);
  console.log(`skipped: ${res.skipped.missing} missing on disk · ${res.skipped.symlink} symlinks`);
  console.log(`redaction: ${res.cuts} passage cuts applied · ${res.delinked} links into private places turned back into words · ${res.metaStripped} images stripped of metadata`);
  if (res.cutsMissed.length) console.log(`  CUTS THAT DID NOT LAND (fix the rules): ${res.cutsMissed.join(", ")}`);
  console.log("no repo initialized, nothing pushed, no network. Next: node tools/release/redact_scan.mjs --root <that dir>");
  return 0;
}

const invokedDirectly = (() => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (invokedDirectly) process.exitCode = main(process.argv.slice(2));
