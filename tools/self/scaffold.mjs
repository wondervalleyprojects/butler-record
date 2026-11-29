#!/usr/bin/env node
// THE SCAFFOLD — plan 13, task 1. One command makes a personal estate.
//
//     node tools/self/scaffold.mjs ~/MyEstate "Their Name"
//
// What it writes: a constitution with the blanks left in, an append-only
// daybook, an empty archive waiting for a move-in, the morning ritual's words
// in plain JSON, the airlock doc, a .gitignore, and — if git is on the machine —
// a repository with one commit in it, so the estate has history from minute one.
//
// Modelless. No network. Stdlib only. Every file it writes is plain text the
// person can read, edit, and delete with tools they already have.
//
// LAYERS, NEVER ERASURE — even theirs. This command REFUSES to write into a
// directory that already holds an estate, or into any non-empty directory it
// does not recognize. Running it twice changes nothing: the second run reads the
// estate, reports what is there, and exits without touching a byte.

import { pathToFileURL as __pathToFileURL } from "node:url";
import { realpathSync as __realpathSync } from "node:fs";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { ESTATE_FILES, ESTATE_MARKER, isEstate, todayISO, nowHHMM } from "./estate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATES = join(HERE, "templates");

/** Read a template and fill its {{TOKENS}}. The only templating there is. */
function render(name, vars) {
  let s = readFileSync(join(TEMPLATES, name), "utf8");
  for (const [k, v] of Object.entries(vars)) {
    s = s.split(`{{${k}}}`).join(v);
  }
  return s;
}

function dirIsEmpty(dir) {
  try {
    return readdirSync(dir).length === 0;
  } catch {
    return true;
  }
}

/**
 * Build an estate at `dir` for `name`.
 * Returns {ok, created:[], reason} — never throws for the refusal cases, so the
 * tests and the CLI read the same result.
 */
export function scaffold(dir, name, { git = true, now = new Date() } = {}) {
  const root = resolve(dir);
  const person = (name ?? "").trim() || "This estate";

  // ── the refusals, before anything is written ──────────────────────────────
  if (isEstate(root)) {
    return {
      ok: false,
      created: [],
      reason: `${root} is already an estate — refusing to overwrite it.\n` +
        `  Nothing was changed. Your files are exactly as you left them.\n` +
        `  (An estate is layered, never erased: to start fresh, move the old one aside yourself.)`,
    };
  }
  if (existsSync(root)) {
    if (!statSync(root).isDirectory()) {
      return { ok: false, created: [], reason: `${root} exists and is not a directory — refusing.` };
    }
    if (!dirIsEmpty(root)) {
      return {
        ok: false,
        created: [],
        reason: `${root} is not empty and is not an estate (no ${ESTATE_MARKER}) — refusing to write into it.\n` +
          `  Nothing was changed. Pick an empty or new directory.`,
      };
    }
  }

  const vars = { NAME: person, DATE: todayISO(now), TIME: nowHHMM(now) };
  const created = [];
  const put = (rel, contents) => {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents, "utf8");
    created.push(rel);
  };

  mkdirSync(root, { recursive: true });
  put("CONSTITUTION.md", render("CONSTITUTION.md", vars));
  put("DAYBOOK.md", render("DAYBOOK.md", vars));
  put("SELF.md", render("SELF.md", vars));
  put(join("rituals", "morning.json"), render("morning.json", vars));
  put(join("archive", "README.md"), render("archive-README.md", vars));
  put(".gitignore", render("gitignore.txt", vars));

  const repo = git ? initRepo(root) : { ok: false, note: "skipped" };
  return { ok: true, created, root, repo, reason: "" };
}

/** git init + one commit, if git exists. Entirely optional: an estate without
 *  git is a perfectly good estate, so every failure here is non-fatal and
 *  reported honestly rather than swallowed. */
function initRepo(root) {
  const run = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const version = spawnSync("git", ["--version"], { encoding: "utf8" });
  if (version.status !== 0) {
    return { ok: false, note: "git is not installed — no repository made (the estate works fine without one)" };
  }
  if (existsSync(join(root, ".git"))) {
    return { ok: false, note: "a git repository already exists here — left alone" };
  }
  if (run("init", "-q").status !== 0) {
    return { ok: false, note: "git init failed — the estate is written; you can run git init yourself later" };
  }
  run("add", "-A");
  const commit = run("commit", "-q", "-m", "estate: scaffolded");
  if (commit.status !== 0) {
    return {
      ok: true,
      note: "repository made, but the first commit failed (git usually wants a user.name and user.email first) — run: git add -A && git commit -m 'estate: scaffolded'",
    };
  }
  return { ok: true, note: "repository made, first commit written" };
}

// ── the CLI ──────────────────────────────────────────────────────────────────

function main(argv) {
  const args = argv.filter((a) => a !== "--no-git");
  const git = !argv.includes("--no-git");
  const [dir, ...nameParts] = args;

  if (!dir || dir === "--help" || dir === "-h") {
    console.log(
      `the self engine — scaffold a personal estate\n\n` +
        `  node tools/self/scaffold.mjs <directory> "Their Name"\n\n` +
        `Writes a constitution, a daybook, an empty archive, the morning ritual,\n` +
        `and an airlock doc. Refuses to overwrite anything. Makes no network call.\n\n` +
        `  --no-git   don't make a git repository\n`
    );
    return dir ? 0 : 1;
  }

  const result = scaffold(dir, nameParts.join(" "), { git });
  if (!result.ok) {
    console.error(`\n  ${result.reason}\n`);
    return 1;
  }

  console.log(`\n  estate written: ${result.root}\n`);
  for (const f of result.created) console.log(`    ${f}`);
  console.log(`\n  ${result.repo.note}\n`);
  console.log(`  Next, in whatever order suits you:\n`);
  console.log(`    open CONSTITUTION.md and fill in the blanks — they are the point`);
  console.log(`    read SELF.md once, and run the grep line in it to check we're telling the truth`);
  console.log(`    node tools/self/ritual.mjs ${dir}          # the morning ritual, works with no key`);
  console.log(`    node tools/self/ingest.mjs ${dir} <export> # move your own exports in\n`);
  return 0;
}

// Run as a CLI only when invoked directly — compared as REAL file URLs. The
// estate's path has a space in it and is also reached through a
// symlink, and the old `file://${argv[1]}` comparison
// matched neither: from the drive reorganization of Sept 26 until Oct 2, 2026
// this CLI silently did nothing and exited 0. Found by actually running it.
const invokedDirectly = (() => {
  try {
    return import.meta.url === __pathToFileURL(__realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (invokedDirectly) {
  process.exit(main(process.argv.slice(2)));
}

export { ESTATE_FILES };
