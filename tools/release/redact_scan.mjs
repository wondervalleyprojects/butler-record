#!/usr/bin/env node
// tools/release/redact_scan.mjs — what would a stranger read that they shouldn't?
//
// Plan 12, task 1. The redaction pass is where one careless miss (a friend's
// name, a stranger's email) becomes a betrayal, so it gets tooling, not vibes.
// This tool READS and REPORTS. It never edits a file, never touches the network,
// and by default never prints what it found in full: the report itself must not
// leak what it protects, so a match is shown as its first two characters + ***.
//
// Categories:
//   email         an email address not on the allowlist (the public butler@ and
//                 japhy@ addresses, and reserved example/test domains, are allowed)
//   private-term  a term from tools/release/private-terms.txt (git-ignored; one
//                 per line, # comments, case-insensitive whole-word-ish match;
//                 prefix a line with cs: to make that term case-sensitive).
//                 The scanner runs fine without the file — it just says so.
//   secret        key-shaped strings (sk-ant-, nfp_, other vendor prefixes, PEM
//                 blocks), long tokens assigned to key/token/secret/password
//                 names, and literal word=/passphrase assignments in code
//   phone         phone numbers
//   home-path     absolute home paths (/Users/name/..., /home/name/...) — they
//                 carry the account holder's legal name
//   (a private term or email in a file's own PATH is reported too, as line 0)
//   address       street addresses and PO boxes (the parcel is named by APN and
//                 cross streets, which carry no house number and never match)
//
// Usage:
//   node tools/release/redact_scan.mjs                   the whole tracked tree
//   node tools/release/redact_scan.mjs --public-only     skip the paths that
//                                                        never enter the public form
//   node tools/release/redact_scan.mjs --root <dir>      scan a staged copy
//   --json       machine output          --reveal   print full matches (private!)
//   --terms <file>   a different private-terms file
//
// Exit 0 when there are zero unallowlisted hits, 1 otherwise, 2 on a usage error.
// The public form is a FRESH repo with no history (ruled, response-042), so this
// scans files, not `git log -p`.

import { readFileSync, readdirSync, existsSync, lstatSync, realpathSync } from "node:fs";
import { join, dirname, relative, resolve, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "../..");
export const DEFAULT_TERMS = join(HERE, "private-terms.txt");

// Never in the public form, BY PATH (response-031/042/043 and plan 12's LOG of
// 2026-10-02). stage.mjs imports this list — one list, two tools.
export const EXCLUDED_PATHS = [
  "corpus/raw",
  "corpus/inbox",
  "operations/resources_delivered",
  "operations/private",
  "operations/resources-log",
  "tools/release/private-terms.txt",
];

export function excludedBy(rel) {
  return EXCLUDED_PATHS.find((p) => rel === p || rel.startsWith(p + "/")) || null;
}

export const CATEGORIES = ["email", "private-term", "secret", "phone", "home-path", "address"];

// ---------------------------------------------------------------------------
// The allowlist — public by design.

export const ALLOW_EMAILS = new Set([
  "butler@wondervalleyprojects.com",
  "japhy@wondervalleyprojects.com",
  "butler@wondervalleyusa.com",
  "japhy@wondervalleyusa.com",
]);
// Reserved for documentation and tests (RFC 2606 / 6761) — nobody's inbox.
const RESERVED_DOMAIN = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i;
// "logo@2x.png" is a filename, not an address.
const FILE_TLDS = new Set([
  "png", "jpg", "jpeg", "gif", "svg", "webp", "ico", "pdf", "css", "js", "mjs", "cjs",
  "ts", "mts", "json", "md", "txt", "html", "htm", "xml", "yml", "yaml", "toml", "sh", "py", "map",
]);

export function emailAllowed(addr) {
  const a = addr.toLowerCase();
  if (ALLOW_EMAILS.has(a)) return true;
  const domain = a.slice(a.lastIndexOf("@") + 1);
  if (RESERVED_DOMAIN.test(domain)) return true;
  if (FILE_TLDS.has(domain.slice(domain.lastIndexOf(".") + 1))) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Private terms

export function parseTerms(text) {
  const terms = [];
  const seen = new Set();
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    let cs = false;
    // "re:" = a raw, case-sensitive regular expression, for a name that is also a
    // place or a product ("re:Zed(?! Tree)")
    if (line.startsWith("re:")) {
      const src = line.slice(3).trim();
      if (src && !seen.has("re:" + src)) { seen.add("re:" + src); terms.push({ term: src, cs: true, re: true }); }
      continue;
    }
    if (line.startsWith("cs:")) { cs = true; line = line.slice(3).trim(); }
    if (!line) continue;
    const key = (cs ? "cs:" : "") + (cs ? line : line.toLowerCase());
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push({ term: line, cs });
  }
  return terms;
}

export function loadTerms(file = DEFAULT_TERMS) {
  if (!file || !existsSync(file)) return { terms: [], loaded: false };
  return { terms: parseTerms(readFileSync(file, "utf8")), loaded: true };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// One alternation per case mode, longest term first so "Ada Lovelace" wins over
// "Ada". Whole-word-ish: no letter or digit may touch either end of the match.
function termRegexes(terms) {
  const build = (list, flags) => {
    if (!list.length) return null;
    const alts = list
      .sort((a, b) => b.term.length - a.term.length || (a.term < b.term ? -1 : a.term > b.term ? 1 : 0))
      .map((t) => (t.re ? `(?:${t.term})` : escapeRe(t.term).replace(/\s+/g, "\\s+")));
    return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join("|")})(?![\\p{L}\\p{N}])`, flags);
  };
  return [build(terms.filter((t) => !t.cs), "giu"), build(terms.filter((t) => t.cs), "gu")].filter(Boolean);
}

// ---------------------------------------------------------------------------
// Patterns

const EMAIL = /[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}/g;

const KEY_SHAPES = [
  ["anthropic-key", /sk-ant-[A-Za-z0-9_-]{10,}/g],
  ["netlify-token", /nfp_[A-Za-z0-9]{20,}/g],
  ["vendor-key", /\b(?:sk-(?!ant-)[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})/g],
  ["private-key-block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
];
// a long token assigned to a secret-sounding name: api_key = "9f8e…", TOKEN: abc123…
const ASSIGNED = /\b[A-Za-z0-9_.-]*(?:key|token|secret|passw(?:or)?d|passphrase|pwd|credential|bearer)[A-Za-z0-9_]*["'`]?\s*[:=]\s*["'`]?([A-Za-z0-9+/_-]{20,}={0,2})/gi;
// a literal passphrase in code: word === "…", passphrase: '…', const WORD = "…"
const PASS_QUOTED = /(?<![A-Za-z0-9])(?:[A-Za-z0-9_]*_)?(?:word|pass(?:word|phrase|wd)?|pwd|secret)["'`]?\s*(?:[!=]==?|[:=])\s*(["'`])((?:(?!\1).){3,})\1/gi;
// a word carried in a query string, anywhere: ?word=…  &word=…
const PASS_QUERY = /[?&](?:word|pass(?:word|phrase)?|secret|token|key)=([^&\s"'`<>)\]}]{3,})/gi;
const CODE_EXT = new Set([
  ".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx", ".json", ".toml", ".yml", ".yaml",
  ".html", ".htm", ".sh", ".bash", ".zsh", ".py", ".rb", ".env", ".ini", ".cfg", ".conf", ".sql",
]);
const isPlaceholder = (v) => /^[$<{%*.\[]/.test(v) || /^x+$/i.test(v) || /\$\{/.test(v);

const PHONE = /(?<![\w.\/-])(?:\+?1[ .-]?)?(?:\(\d{3}\)[ .-]?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\w-]|\.\d)/g;

const HOME_PATH = /(?:\/(?:Users|home)\/|[A-Za-z]:\\Users\\)([^\/\\\s"'`)(\]<>,;:|*]+)(?:[\/\\][^\s"'`)\]<>,;|]*)?/g;
const HOME_PLACEHOLDER = /^(?:[.<{$*%\[]|you$|me$|name$|user$|username$|shared$)/i;

const STREET = /\b\d{1,6}[A-Za-z]?\s+(?:[NSEW]\.?\s+|(?:North|South|East|West)\s+)?(?:[A-Z][A-Za-z'’.-]*\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Highway|Hwy|Court|Ct|Place|Pl|Trail|Trl|Terrace|Circle|Cir|Parkway|Pkwy)\b\.?/g;
const PO_BOX = /\bP\.?\s?O\.?\s+Box\s+\d+/gi;

// ---------------------------------------------------------------------------
// Scanning one text

export function scanText(text, rel, { terms = [], termRes = termRegexes(terms) } = {}) {
  const hits = [];
  const code = CODE_EXT.has(extname(rel).toLowerCase()) || /(^|\/)\.env/.test(rel);
  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line) continue;
    const add = (category, rule, match, col) => hits.push({ file: rel, line: n + 1, col: col + 1, category, rule, match });
    const each = (re, fn) => { re.lastIndex = 0; let m; while ((m = re.exec(line))) { fn(m); if (m[0] === "") re.lastIndex++; } };

    if (line.includes("@")) each(EMAIL, (m) => { if (!emailAllowed(m[0])) add("email", "email", m[0], m.index); });

    for (const re of termRes) each(re, (m) => add("private-term", "term", m[0], m.index));

    const secretSpans = [];
    const addSecret = (rule, value, col) => {
      if (secretSpans.some(([a, b]) => col < b && col + value.length > a)) return;
      secretSpans.push([col, col + value.length]);
      add("secret", rule, value, col);
    };
    for (const [rule, re] of KEY_SHAPES) each(re, (m) => addSecret(rule, m[0], m.index));
    each(ASSIGNED, (m) => {
      const v = m[1];
      // token-shaped means mixed: at least one digit and one letter, not a path
      if (!/\d/.test(v) || !/[A-Za-z]/.test(v) || v.includes("/")) return;
      addSecret("assigned-token", v, m.index + m[0].length - v.length);
    });
    if (code) each(PASS_QUOTED, (m) => {
      if (isPlaceholder(m[2])) return;
      addSecret("literal-passphrase", m[2], m.index + m[0].length - m[2].length - 1);
    });
    each(PASS_QUERY, (m) => {
      if (isPlaceholder(m[1])) return;
      addSecret("query-word", m[1], m.index + m[0].length - m[1].length);
    });

    each(PHONE, (m) => add("phone", "phone", m[0], m.index));

    each(HOME_PATH, (m) => { if (!HOME_PLACEHOLDER.test(m[1])) add("home-path", "home-path", m[0], m.index); });

    each(STREET, (m) => add("address", "street", m[0], m.index));
    each(PO_BOX, (m) => add("address", "po-box", m[0], m.index));
  }
  hits.sort((a, b) => a.line - b.line || a.col - b.col || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
  return hits;
}

// ---------------------------------------------------------------------------
// Listing files

const SKIP_DIRS = new Set([".git", "node_modules", ".netlify"]);

function isGitRoot(root) {
  if (!existsSync(join(root, ".git"))) return false;
  const r = spawnSync("git", ["-C", root, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (r.status !== 0) return false;
  try { return realpathSync(r.stdout.trim()) === realpathSync(root); } catch { return false; }
}

export function listFiles(root) {
  if (isGitRoot(root)) {
    const r = spawnSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.status === 0) return { files: r.stdout.split("\0").filter(Boolean).sort(), source: "git-tracked" };
  }
  const out = [];
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) walk(join(dir, ent.name)); }
      else if (ent.isFile()) out.push(relative(root, join(dir, ent.name)).split("\\").join("/"));
    }
  };
  walk(root);
  return { files: out.sort(), source: "walk" };
}

const looksBinary = (buf) => buf.subarray(0, 8192).includes(0);

// Hits a human has read and passed, kept in a tracked file so the pass is itself
// on the record: tools/release/reviewed.txt — "category | file-regex | match-regex" (the separator is space-bar-space).
export const DEFAULT_REVIEWED = join(HERE, "reviewed.txt");
export function loadReviewed(file = DEFAULT_REVIEWED) {
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
    const [category, fileRe, matchRe] = l.split(/\s+\|\s+/).map((x) => x.trim());
    return { category, file: new RegExp(fileRe || ".*"), match: new RegExp(matchRe || ".*", "i") };
  });
}
// A second list lives in the private layer, for passes whose reasons would
// themselves say what is private.
export const PRIVATE_REVIEWED = join(HERE, "../../operations/private/release-reviewed.txt");
const isReviewed = (h, reviewed) => reviewed.some((r) => r.category === h.category && r.file.test(h.file) && r.match.test(h.match));

export function scan({ root = ROOT, termsFile = DEFAULT_TERMS, publicOnly = false, reviewedFile = DEFAULT_REVIEWED } = {}) {
  root = resolve(root);
  const { terms, loaded } = loadTerms(termsFile);
  const termRes = termRegexes(terms);
  const { files, source } = listFiles(root);
  const hits = [];
  const skipped = { excluded: 0, binary: 0, missing: 0 };
  const binaries = [];
  let scanned = 0;
  for (const rel of files) {
    if (publicOnly && excludedBy(rel)) { skipped.excluded++; continue; }
    const abs = join(root, rel);
    // the list of what to protect is never itself a finding
    if (termsFile && resolve(abs) === resolve(termsFile)) { skipped.excluded++; continue; }
    let st;
    try { st = lstatSync(abs); } catch { skipped.missing++; continue; }
    if (!st.isFile()) { skipped.missing++; continue; }
    // a file's own name can carry a name or a handle — reported as line 0
    for (const h of scanText(rel, rel, { terms, termRes })) {
      if (h.category === "email" || h.category === "private-term") hits.push({ ...h, line: 0, rule: h.rule + "-in-path" });
    }
    const buf = readFileSync(abs);
    if (looksBinary(buf)) { skipped.binary++; binaries.push(rel); continue; }
    scanned++;
    hits.push(...scanText(buf.toString("utf8"), rel, { terms, termRes }));
  }
  const reviewed = [...loadReviewed(reviewedFile), ...loadReviewed(PRIVATE_REVIEWED)];
  const before = hits.length;
  for (let i = hits.length - 1; i >= 0; i--) if (isReviewed(hits[i], reviewed)) hits.splice(i, 1);
  const reviewedCount = before - hits.length;
  hits.sort((a, b) =>
    (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line - b.line || a.col - b.col ||
    CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
  const totals = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const h of hits) totals[h.category]++;
  return { root, source, publicOnly, termsLoaded: loaded, termCount: terms.length, scanned, skipped, binaries, totals, hits, reviewedCount };
}

// ---------------------------------------------------------------------------
// Reporting

export function mask(s) {
  return s.slice(0, 2) + "***";
}

export function perFile(hits) {
  const by = new Map();
  for (const h of hits) {
    if (!by.has(h.file)) by.set(h.file, { file: h.file, total: 0, ...Object.fromEntries(CATEGORIES.map((c) => [c, 0])) });
    const row = by.get(h.file);
    row.total++;
    row[h.category]++;
  }
  return [...by.values()].sort((a, b) => b.total - a.total || (a.file < b.file ? -1 : 1));
}

export function toJSON(result, { reveal = false } = {}) {
  return {
    scanned: result.scanned,
    source: result.source,
    publicOnly: result.publicOnly,
    termsLoaded: result.termsLoaded,
    termCount: result.termCount,
    skipped: result.skipped,
    revealed: reveal,
    total: result.hits.length,
    totals: result.totals,
    files: perFile(result.hits),
    hits: result.hits.map((h) => ({ ...h, match: reveal ? h.match : mask(h.match) })),
  };
}

export function format(result, { reveal = false } = {}) {
  const show = (s) => (reveal ? s : mask(s));
  const L = [];
  L.push(`# Redaction scan${reveal ? " — REVEALED: this report is itself private" : " (matches masked; --reveal prints them)"}`);
  L.push("");
  L.push(`${result.scanned} text files scanned (${result.source}${result.publicOnly ? ", public-only" : ""}) · ${result.skipped.binary} binary skipped · ${result.skipped.excluded} excluded by path · ${result.skipped.missing} missing`);
  L.push(result.termsLoaded
    ? `private terms: ${result.termCount} loaded`
    : `private terms: NO FILE — the private-term category did not run (tools/release/private-terms.txt is git-ignored; seed it first)`);
  L.push("");
  L.push("## Totals by category");
  for (const c of CATEGORIES) L.push(`  ${c.padEnd(13)} ${String(result.totals[c]).padStart(6)}`);
  L.push(`  ${"TOTAL".padEnd(13)} ${String(result.hits.length).padStart(6)}`);
  if (!result.hits.length) {
    L.push("", "zero unallowlisted hits — clean");
    return L.join("\n");
  }
  L.push("", "## Files, most hits first");
  for (const r of perFile(result.hits)) {
    const parts = CATEGORIES.filter((c) => r[c]).map((c) => `${c} ${r[c]}`).join(" · ");
    L.push(`  ${String(r.total).padStart(5)}  ${r.file}  (${parts})`);
  }
  for (const c of CATEGORIES) {
    const hs = result.hits.filter((h) => h.category === c);
    if (!hs.length) continue;
    L.push("", `## ${c} — ${hs.length}`);
    const counts = new Map();
    for (const h of hs) {
      const k = `${h.rule}\u0000${show(c === "private-term" || c === "email" ? h.match.toLowerCase() : h.match)}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const distinct = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    L.push(`  distinct${reveal ? "" : " (masked)"}: ${distinct.length}`);
    for (const [k, n] of distinct.slice(0, reveal ? Infinity : 40)) {
      const [rule, m] = k.split("\u0000");
      L.push(`  ${String(n).padStart(5)}  ${rule.padEnd(18)}  ${m}`);
    }
    if (!reveal && distinct.length > 40) L.push(`         … ${distinct.length - 40} more`);
    L.push("");
    for (const h of hs) L.push(`  ${h.file}:${h.line}  ${c}/${h.rule}  ${show(h.match)}`);
  }
  L.push("", `${result.hits.length} hits in ${perFile(result.hits).length} files — nothing was edited; a redaction is a human's commit`);
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// CLI

function main(argv) {
  const opt = { root: ROOT, termsFile: DEFAULT_TERMS, publicOnly: false };
  let json = false, reveal = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") opt.root = argv[++i];
    else if (a === "--terms") opt.termsFile = argv[++i];
    else if (a === "--public-only") opt.publicOnly = true;
    else if (a === "--json") json = true;
    else if (a === "--reveal") reveal = true;
    else { console.error(`unknown argument: ${a}`); return 2; }
  }
  if (!opt.root || !existsSync(opt.root)) { console.error(`no such root: ${opt.root}`); return 2; }
  if (!opt.termsFile) { console.error("--terms needs a file"); return 2; }
  const result = scan(opt);
  console.log(json ? JSON.stringify(toJSON(result, { reveal }), null, 2) : format(result, { reveal }));
  return result.hits.length ? 1 : 0;
}

// Run as a CLI only when invoked directly — compared as REAL file URLs, because
// the estate's path has a space in it and is reached through a symlink.
const invokedDirectly = (() => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (invokedDirectly) process.exitCode = main(process.argv.slice(2));
