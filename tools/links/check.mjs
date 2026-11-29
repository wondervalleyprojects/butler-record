#!/usr/bin/env node
// tools/links/check.mjs — does every link in the docs he reads actually work?
//
// Born October 2, 2026 (response-068). For three months the founder read the
// ritual doc in Obsidian and saw raw markdown where links should have been —
// "you are still not properly linking to files." The links were written
// correctly. The fault was line 900: a research report pasted on July 6 carried
// a raw <system-reminder> tag, and Obsidian's editor reads an unclosed tag as the
// start of an HTML block that never ends. Every link, bold and italic in the
// 1,250 lines below it rendered as plain text. "Every file is a link" was obeyed
// in writing and broken in reading. Presence is not firing: this tool reads the
// docs the way the renderer does, so a session can't claim links it didn't check.
//
// Errors (exit 1):
//   TAG      a raw <tag> outside code, not closed on its own line. In Obsidian's
//            editor it switches off formatting for the rest of the document.
//            Fix: wrap it in backticks, or escape it as \<tag>.
//   FENCE    an unclosed ``` or ~~~ code fence — the rest of the doc is code.
//   COMMENT  an unclosed %% or <!-- comment — the rest of the doc is hidden.
//   SPACE    a link whose path contains a raw space — it is not a link at all.
//            Fix: write %20 for each space, or wrap the path in <angle brackets>.
//   BROKEN   a relative link whose target does not exist, resolved from the
//            linking file's own folder — the rule GitHub, VS Code, Claude's file
//            pane and Obsidian all agree on.
// Warnings (never fail):
//   TICKS    a paragraph with an odd number of backticks.
//
// Usage:
//   node tools/links/check.mjs              the living docs (everything but the
//                                           archive, the corpus raw layer, his
//                                           delivered gifts, private files)
//   node tools/links/check.mjs --all        also the archive
//   node tools/links/check.mjs FILE...      just these files
//   --quiet                                 print only the summary line
//
// Modelless, offline, read-only. It never edits a file; it tells you which line.

import { readFileSync, readdirSync, existsSync, statSync, realpathSync as __realpathSync } from "node:fs";
import { join, dirname, relative, resolve, basename, extname } from "node:path";
import { fileURLToPath, pathToFileURL as __pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "../..");

// Never walked: machinery, private material, his gifts, other checkouts.
const SKIP_ALWAYS = [
  "node_modules", ".git", ".claude", ".obsidian", ".netlify",
  "corpus/raw", "operations/resources_delivered", "operations/private",
];
const SKIP_UNLESS_ALL = ["operations/archive"];

// Elements that never open a block in an HTML tokenizer.
const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "keygen",
  "link", "meta", "param", "source", "track", "wbr",
]);

// ---------------------------------------------------------------------------
// Walking

export function listMarkdown(root = ROOT, { all = false } = {}) {
  const skip = all ? SKIP_ALWAYS : [...SKIP_ALWAYS, ...SKIP_UNLESS_ALL];
  const out = [];
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, ent.name);
      const rel = relative(root, abs).split("\\").join("/");
      if (skip.some((s) => rel === s || rel.startsWith(s + "/"))) continue;
      if (ent.isDirectory()) walk(abs);
      else if (ent.isFile() && extname(ent.name).toLowerCase() === ".md") out.push(abs);
    }
  };
  walk(root);
  return out.sort();
}

// ---------------------------------------------------------------------------
// Line-level helpers

// Replace inline code spans with blanks of the same length, so positions survive
// and nothing inside code is mistaken for a tag or a link.
export function blankCode(line) {
  let out = "";
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length) { out += c + line[i + 1]; i += 2; continue; }
    if (c === "`") {
      let run = 1;
      while (line[i + run] === "`") run++;
      // the closing run must be exactly as long as the opening run
      let k = i + run;
      let closeAt = -1;
      while (k < line.length) {
        if (line[k] !== "`") { k++; continue; }
        let r = 1;
        while (line[k + r] === "`") r++;
        if (r === run) { closeAt = k; break; }
        k += r;
      }
      if (closeAt === -1) { out += line.slice(i, i + run); i += run; continue; }
      out += " ".repeat(closeAt + run - i);
      i = closeAt + run;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

// Blank out backslash-escaped characters (\< \[ \( ...) so they read as text.
export function blankEscapes(line) {
  return line.replace(/\\[!-\/:-@\[-`{-~]/g, "  ");
}

// Blank the destinations of inline links — `[x](<a path.md>)` is a valid link,
// and its angle brackets are never read as a tag.
function blankLinkDests(clean) {
  return clean.replace(/\]\((<[^>]*>|[^)]*)\)/g, (m) => "](" + " ".repeat(m.length - 3) + ")");
}

// Raw HTML-like tags that would open a block that never ends.
export function findOpenTags(line) {
  const clean = blankLinkDests(blankEscapes(blankCode(line)));
  const found = [];
  const re = /<([A-Za-z][A-Za-z0-9-]*)(?=[\s/>]|$)([^>]*)(>|$)/g;
  let m;
  while ((m = re.exec(clean))) {
    const name = m[1].toLowerCase();
    const attrs = m[2] || "";
    if (VOID.has(name)) continue;
    if (attrs.trimEnd().endsWith("/")) continue; // self-closing <x/>
    const rest = clean.slice(m.index + m[0].length).toLowerCase();
    if (rest.includes(`</${name}>`) || rest.includes(`</${name} `)) continue;
    found.push({ col: m.index, tag: m[0].length > 60 ? m[0].slice(0, 57) + "…" : m[0], name });
  }
  return found;
}

// Inline links and images: [text](dest) and ![alt](dest). Returns raw dests.
export function findLinks(line) {
  const clean = blankEscapes(blankCode(line));
  const links = [];
  let i = 0;
  while ((i = clean.indexOf("](", i)) !== -1) {
    // make sure there is an opening [ for this ] on the line
    if (clean.lastIndexOf("[", i) === -1) { i += 2; continue; }
    let j = i + 2;
    let dest = "";
    let title = "";
    if (clean[j] === "<") {
      const close = clean.indexOf(">", j);
      if (close === -1) { i += 2; continue; }
      dest = line.slice(j + 1, close);
      const end = clean.indexOf(")", close);
      if (end === -1) { i += 2; continue; }
      links.push({ col: i, dest, angle: true, title: clean.slice(close + 1, end).trim() });
      i = end + 1;
      continue;
    }
    let depth = 1;
    let k = j;
    for (; k < clean.length; k++) {
      const c = clean[k];
      if (c === "(") depth++;
      else if (c === ")") { depth--; if (depth === 0) break; }
    }
    if (k >= clean.length) { i += 2; continue; }
    const inner = line.slice(j, k);
    const m = inner.match(/^(\S*)(\s+([\s\S]*))?$/);
    dest = m ? m[1] : inner;
    title = m && m[3] ? m[3].trim() : "";
    links.push({ col: i, dest, angle: false, title, inner });
    i = k + 1;
  }
  return links;
}

export function findWikilinks(line) {
  const clean = blankEscapes(blankCode(line));
  const out = [];
  const re = /!?\[\[([^\]|#^]*)(?:[#^][^\]|]*)?(?:\|[^\]]*)?\]\]/g;
  let m;
  while ((m = re.exec(clean))) out.push({ col: m.index, target: m[1].trim() });
  return out;
}

const looksLikeTitle = (t) => /^(".*"|'.*'|\(.*\))$/s.test(t);
const isExternal = (d) => /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(d) || d.startsWith("//");

// ---------------------------------------------------------------------------
// The check

export function checkText(text, file, { root = ROOT, basenames = null } = {}) {
  const issues = [];
  const add = (line, kind, msg, level = "error") => issues.push({ file, line, kind, msg, level });
  const lines = text.split(/\r?\n/);

  let fence = null; // { char, len, line }
  let percent = null; // line of an open %% comment
  let html = null; // line of an open <!-- comment
  let para = []; // [lineNo, backtickCount]

  const flushPara = () => {
    const ticks = para.reduce((n, [, c]) => n + c, 0);
    if (ticks % 2 === 1) add(para[0][0], "TICKS", "this paragraph has an odd number of backticks — an inline code span may never close", "warn");
    para = [];
  };

  for (let n = 1; n <= lines.length; n++) {
    const line = lines[n - 1];
    const fm = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fm) {
      const char = fm[1][0];
      if (!fence) { flushPara(); fence = { char, len: fm[1].length, line: n }; continue; }
      if (char === fence.char && fm[1].length >= fence.len && line.trim().replace(new RegExp(`^\\${char}+`), "").trim() === "") {
        fence = null;
        continue;
      }
    }
    if (fence) continue;

    if (line.trim() === "") { flushPara(); continue; }
    // count only backticks left over once real code spans are blanked — a
    // backslash inside a code span is literal (`<>"\` is a whole span)
    para.push([n, (blankEscapes(blankCode(line)).match(/`/g) || []).length]);

    const code = blankEscapes(blankCode(line));

    // Obsidian comments: %% ... %%, possibly across lines
    let idx = 0;
    while ((idx = code.indexOf("%%", idx)) !== -1) {
      percent = percent ? null : n;
      idx += 2;
    }
    // HTML comments
    if (!html && code.includes("<!--") && !code.slice(code.indexOf("<!--")).includes("-->")) html = n;
    else if (html && code.includes("-->")) html = null;
    if (percent || html) continue;

    for (const t of findOpenTags(line)) {
      const closeLine = lines.findIndex((l, k) => k >= n && l.toLowerCase().includes(`</${t.name}>`));
      if (closeLine === -1) {
        add(n, "TAG", `${t.tag} is never closed — in Obsidian's editor every link, bold and italic below this line stops rendering. Wrap it in backticks or write \\<${t.name}.`);
      } else {
        add(n, "TAG", `${t.tag} stays open until line ${closeLine + 1} — formatting is off in between. Wrap it in backticks or write \\<${t.name} unless the HTML is meant.`, "warn");
      }
    }

    for (const l of findLinks(line)) {
      if (!l.angle && l.title && !looksLikeTitle(l.title)) {
        add(n, "SPACE", `(${l.inner}) has a raw space in its path, so it is not a link at all — write %20 for each space or wrap the path in <angle brackets>`);
        continue;
      }
      const dest = l.dest;
      if (!dest || dest.startsWith("#") || isExternal(dest)) continue;
      let path = dest.split("#")[0].split("?")[0];
      try { path = decodeURIComponent(path); } catch { /* keep raw */ }
      if (!path) continue;
      const target = path.startsWith("/") ? join(root, path) : join(dirname(file), path);
      if (!existsSync(target)) {
        add(n, "BROKEN", `(${dest}) points at ${relative(root, target).split("\\").join("/")}, which does not exist`);
      }
    }

    if (basenames) {
      for (const w of findWikilinks(line)) {
        if (!w.target) continue;
        const key = basename(w.target).toLowerCase();
        if (!basenames.has(key) && !basenames.has(key + ".md")) add(n, "BROKEN", `[[${w.target}]] matches no file in the vault`);
      }
    }
  }
  flushPara();

  if (fence) add(fence.line, "FENCE", `a code fence opened here never closes — everything below it renders as code`);
  if (percent) add(percent, "COMMENT", `a %% comment opened here never closes — everything below it is hidden`);
  if (html) add(html, "COMMENT", `an <!-- comment opened here never closes — everything below it is hidden`);
  return issues;
}

export function vaultBasenames(root = ROOT) {
  const names = new Set();
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if ([".git", "node_modules", ".claude"].includes(ent.name)) continue;
      const abs = join(dir, ent.name);
      if (ent.isDirectory()) walk(abs);
      else names.add(ent.name.toLowerCase());
    }
  };
  walk(root);
  return names;
}

export function checkFiles(files, { root = ROOT } = {}) {
  const basenames = vaultBasenames(root);
  const issues = [];
  for (const f of files) {
    const abs = resolve(f);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      issues.push({ file: abs, line: 0, kind: "MISSING", msg: "no such file", level: "error" });
      continue;
    }
    issues.push(...checkText(readFileSync(abs, "utf8"), abs, { root, basenames }));
  }
  return issues;
}

export function format(issues, files, { root = ROOT, quiet = false } = {}) {
  const errors = issues.filter((i) => i.level === "error");
  const warns = issues.filter((i) => i.level !== "error");
  const lines = [];
  if (!quiet) {
    let last = null;
    for (const i of issues) {
      const rel = relative(root, i.file).split("\\").join("/");
      if (rel !== last) { lines.push(rel); last = rel; }
      lines.push(`  ${String(i.line).padStart(5)}  ${i.kind.padEnd(7)}  ${i.msg}`);
    }
    if (issues.length) lines.push("");
  }
  lines.push(`${files.length} files · ${errors.length} errors · ${warns.length} warnings${errors.length ? "" : " — every link renders and resolves"}`);
  return lines.join("\n");
}

function main(argv) {
  const all = argv.includes("--all");
  const quiet = argv.includes("--quiet");
  const named = argv.filter((a) => !a.startsWith("--"));
  const files = named.length ? named.map((f) => resolve(f)) : listMarkdown(ROOT, { all });
  const issues = checkFiles(files);
  console.log(format(issues, files, { quiet }));
  return issues.some((i) => i.level === "error") ? 1 : 0;
}

// Run as a CLI only when invoked directly — compared as REAL file URLs, because
// the estate's path has a space in it and is reached through a symlink (the
// October 2 lesson: five CLIs silently did nothing for a week).
const invokedDirectly = (() => {
  try {
    return import.meta.url === __pathToFileURL(__realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (invokedDirectly) process.exit(main(process.argv.slice(2)));
