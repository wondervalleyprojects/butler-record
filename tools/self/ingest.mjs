#!/usr/bin/env node
// INGEST — plan 13, task 2. The move-in: your own exports into your own estate.
//
//     node tools/self/ingest.mjs ~/MyEstate ~/Downloads/instagram-export.zip
//
// This file contains NO parsing code and never will. All of the work is plan
// 06's archive kit (tools/archive_kit/), run against this estate's archive/
// instead of the valley's corpus. If a format needs new parsing, that is the
// kit's business, not this wrapper's — see tools/archive_kit/README.md.
//
// What this wrapper adds, and all it adds:
//   1. it points the kit at the estate's archive/ and nowhere else (the fence);
//   2. it defaults to KEEPING what is already archived (see below);
//   3. it writes exactly ONE provenance-stamped line to the daybook per run,
//      so the estate's own record says where its memory came from and when.
//
// THE ONE DEVIATION FROM THE KIT'S DEFAULT, stated out loud: `make_archive.py`
// defaults to a FRESH build, which deletes the output directory first. That is
// right for a scratch archive and wrong for a person's estate, where the rule is
// layers, never erasure. So this wrapper passes --keep by default and rebuilds
// only when you explicitly ask with --fresh. The kit is unchanged; the wrapper
// chooses the safer of its two documented modes.
//
// No network call in this file. The kit itself makes none either — it builds
// your archive with the wifi off, which is a thing you can watch it do.

import { pathToFileURL as __pathToFileURL } from "node:url";
import { realpathSync as __realpathSync } from "node:fs";
import { existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { requireEstate, appendEntry, readManifest, archiveStat, inside } from "./estate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const KIT = join(HERE, "..", "archive_kit", "make_archive.py");

/** Find a usable python. The kit needs 3.10+; we report honestly rather than
 *  guessing, because a wrong guess here looks like a broken estate. */
export function findPython() {
  for (const exe of ["python3", "python"]) {
    const probe = spawnSync(exe, ["-c", "import sys; print(sys.version_info[:2])"], { encoding: "utf8" });
    if (probe.status === 0) {
      const m = /\((\d+),\s*(\d+)\)/.exec(probe.stdout ?? "");
      if (m && (Number(m[1]) > 3 || (Number(m[1]) === 3 && Number(m[2]) >= 10))) {
        return { exe, version: `${m[1]}.${m[2]}` };
      }
    }
  }
  return null;
}

export function ingest(estateDir, exportPath, { fresh = false, includeDms = false, run = true } = {}) {
  const estate = requireEstate(estateDir);
  const archive = inside(estate, "archive"); // the fence: nowhere else, ever

  const exp = resolve(exportPath);
  if (!existsSync(exp)) {
    return { ok: false, reason: `no such export: ${exp}` };
  }
  if (!existsSync(KIT)) {
    return {
      ok: false,
      reason: `the archive kit is missing (expected ${KIT}).\n` +
        `  ingest.mjs is a thin wrapper around it — the two ship together.`,
    };
  }

  const py = findPython();
  if (!py) {
    return {
      ok: false,
      reason:
        `Python 3.10 or newer is needed to read an export, and I can't find it.\n` +
        `  It's already on most Macs and Linux machines; on Windows it's a free\n` +
        `  download from python.org. Nothing else in this estate needs it — the\n` +
        `  daybook and the morning ritual work without Python entirely.`,
    };
  }

  const args = [KIT, exp, "-o", archive];
  if (!fresh) args.push("--keep");
  if (includeDms) args.push("--include-dms");

  const cmd = { exe: py.exe, args, cwd: estate };
  if (!run) return { ok: true, cmd, dryRun: true }; // for the tests: no python needed

  const proc = spawnSync(py.exe, args, { cwd: estate, stdio: "inherit" });
  if (proc.status !== 0) {
    return { ok: false, reason: `the archive kit exited with status ${proc.status}. Nothing was written to your daybook.`, cmd };
  }

  // THE PROVENANCE LINE — one per run, in the person's own record. The kit
  // already stamps every doc; this is the estate saying the same thing about
  // itself, in the one file the person actually reads.
  const manifest = readManifest(estate);
  const provenance = manifest?.provenance ?? "an export, ingested by the archive kit";
  const line = appendEntry(
    estate,
    `INGEST — ${archiveStat(manifest)} Source: ${provenance}`
  );

  return { ok: true, cmd, manifest, daybookLine: line };
}

// ── the CLI ──────────────────────────────────────────────────────────────────

function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const [estateDir, exportPath] = argv.filter((a) => !a.startsWith("--"));

  if (!estateDir || !exportPath) {
    console.log(
      `move your own export into your own estate\n\n` +
        `  node tools/self/ingest.mjs <estate> <export.zip>\n\n` +
        `  --fresh         rebuild the archive from scratch (DELETES what's there now)\n` +
        `  --include-dms   include your OWN sent messages (off by default)\n\n` +
        `Runs the archive kit (tools/archive_kit) against this estate's archive/.\n` +
        `No network. Keeps what's already archived unless you ask for --fresh.\n`
    );
    return 1;
  }

  let result;
  try {
    result = ingest(estateDir, exportPath, {
      fresh: flags.has("--fresh"),
      includeDms: flags.has("--include-dms"),
    });
  } catch (e) {
    console.error(`\n  ${e.message}\n`);
    return 1;
  }

  if (!result.ok) {
    console.error(`\n  ${result.reason}\n`);
    return 1;
  }

  console.log(`  daybook: one line written (DAYBOOK.md:${result.daybookLine})`);
  console.log(`  ${archiveStat(result.manifest)}\n`);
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
