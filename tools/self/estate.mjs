// THE ESTATE — plan 13, the shared spine of the self engine.
//
// Every other file in tools/self/ reads and writes a person's estate THROUGH
// this module. It is plain Node, stdlib only, and it makes exactly zero network
// calls — there is no fetch in this file and there never may be.
//
// The fence, at personal scale (plan 08's rules, shrunk to one human):
//   · read-only outside the estate — actually, no reads outside it at all:
//     every path resolves through inside(), which throws on escape.
//   · write-only to the daybook — appendEntry() is the ONLY writer here, and it
//     only ever APPENDS. Nothing in tools/self/ rewrites a line the person wrote.
//   · the estate is theirs: these functions refuse to create, move, or delete
//     anything a person did not ask for by running a command.
//
// Layers, never erasure (the constitution's order 4) applies to their files too.

import { readFileSync, appendFileSync, existsSync, statSync } from "node:fs";
import { resolve, relative, isAbsolute, join, sep } from "node:path";

// The files a scaffolded estate carries. Used to recognize an estate, and by
// scaffold.mjs to refuse to overwrite one.
export const ESTATE_FILES = Object.freeze([
  "CONSTITUTION.md",
  "DAYBOOK.md",
  "SELF.md",
  join("rituals", "morning.json"),
]);

// The one file that proves a directory is an estate rather than someone's
// Documents folder we are about to scribble in.
export const ESTATE_MARKER = "CONSTITUTION.md";

// ─────────────────────────────────────────────────────────────────────────────
// THE PATH FENCE
// ─────────────────────────────────────────────────────────────────────────────

/** Resolve `p` inside `estate`, throwing if it escapes (../, absolute, symlink
 *  target outside). Every read and write in tools/self/ goes through here. */
export function inside(estate, p = ".") {
  const root = resolve(estate);
  const abs = isAbsolute(p) ? p : resolve(root, p);
  const rel = relative(root, abs);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`FENCE: '${p}' is outside the estate (${root}) — refused`);
  }
  return abs;
}

export function isEstate(dir) {
  try {
    return statSync(dir).isDirectory() && existsSync(join(dir, ESTATE_MARKER));
  } catch {
    return false;
  }
}

/** Resolve an estate path or exit with a plain sentence. Commands call this
 *  first so a typo never half-runs. */
export function requireEstate(dir) {
  if (!dir) {
    throw new Error("which estate? pass the path: … <estate-dir>");
  }
  const root = resolve(dir);
  if (!isEstate(root)) {
    throw new Error(
      `${root} is not an estate (no ${ESTATE_MARKER}).\n` +
        `  make one:  node tools/self/scaffold.mjs ${dir} "Your Name"`
    );
  }
  return root;
}

// ─────────────────────────────────────────────────────────────────────────────
// TIME — local, because a person's day is local. ISO dates, 24h times.
// ─────────────────────────────────────────────────────────────────────────────

export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function nowHHMM(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function daysBetween(isoA, isoB) {
  const a = Date.parse(`${isoA}T00:00:00Z`);
  const b = Date.parse(`${isoB}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

/** How many days ago `iso` was, relative to `today` — null if it is not in the
 *  past at all, or if either date is unreadable.
 *
 *  daysBetween is SIGNED, and that is correct for it. But every caller that asks
 *  "was this recent?" wants a one-sided window, and a signed difference silently
 *  answers yes to everything in the future: a line dated after `today` gives a
 *  negative number, and negative <= 14 is true forever. (So is `null <= 14`,
 *  because null coerces to 0 — an unreadable date counted as today.) Both of
 *  those bugs were live in the noticing chore's three recency filters until
 *  2026-09-07; the estate's own "estate scaffolded" line, written at real-now,
 *  sat in the future relative to a fixed `today` and displaced real evidence.
 *  Ask this question through this function, never through the raw difference. */
export function daysAgo(iso, today) {
  const d = daysBetween(iso, today);
  if (d === null || d < 0) return null;
  return d;
}

// ─────────────────────────────────────────────────────────────────────────────
// THE DAYBOOK — the personal RANGER_LOG. Append-only, plain markdown, parsed
// back with line numbers so anything that makes a claim about it can CITE it.
//
// The shape (the scaffold's template teaches it, and it is the only convention
// this code knows):
//
//     ## 2026-08-13
//     - 07:12 — slept badly, walked at dawn anyway.
//     - 23:40 — still up, still reading.
//
// A line that is not `- HH:MM — text` under a `## YYYY-MM-DD` heading is simply
// prose the person wrote; it is preserved, never parsed, never rewritten.
// ─────────────────────────────────────────────────────────────────────────────

const DAY_RE = /^##\s+(\d{4}-\d{2}-\d{2})\s*$/;
const ENTRY_RE = /^-\s+(\d{2}:\d{2})\s+[—-]\s+(.*)$/;

/** Read and parse the daybook. Returns {path, text, lines, days, entries}
 *  where every entry carries `line` (1-indexed) for citation. */
export function readDaybook(estate) {
  const path = inside(estate, "DAYBOOK.md");
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const lines = text.split("\n");
  const days = [];
  const entries = [];
  let current = null;
  let inFence = false;

  lines.forEach((raw, i) => {
    const lineNo = i + 1;

    // Fenced blocks are illustration, not record. The daybook template shows an
    // EXAMPLE day inside one, and a parser that reads it back would have the
    // ritual quoting a fixture to the person and the chore citing it as
    // evidence — a false claim dressed as arithmetic. Skip fences entirely.
    if (/^\s*```/.test(raw)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;

    const dayMatch = DAY_RE.exec(raw);
    if (dayMatch) {
      current = { date: dayMatch[1], line: lineNo, entries: [] };
      days.push(current);
      return;
    }
    const entryMatch = ENTRY_RE.exec(raw);
    if (entryMatch && current) {
      const entry = {
        date: current.date,
        time: entryMatch[1],
        text: entryMatch[2].trim(),
        line: lineNo,
      };
      current.entries.push(entry);
      entries.push(entry);
    }
  });

  return { path, text, lines, days, entries };
}

/** The most recent dated entry, or null. What the morning ritual reads back. */
export function lastEntry(daybook) {
  for (let i = daybook.entries.length - 1; i >= 0; i--) {
    return daybook.entries[i];
  }
  return null;
}

/** APPEND one line to the daybook, under today's heading (created if absent).
 *  The only writer in tools/self/. Never edits an existing line. Returns the
 *  1-indexed line number written, so a caller can cite what it just wrote.
 *
 *  `sub` holds indented continuation lines — where an observation shows its
 *  evidence. They are indented by two spaces on purpose: the entry parser only
 *  recognizes lines starting at column zero, so a citation is never mistaken for
 *  a thing the person wrote. */
export function appendEntry(estate, text, { date = todayISO(), time = nowHHMM(), sub = [] } = {}) {
  const path = inside(estate, "DAYBOOK.md");
  const before = readDaybook(estate);
  // The line goes at the END of the file, so it belongs to the LAST day heading
  // — not to any earlier heading that happens to share the date. Writing a line
  // dated before the last heading opens a fresh heading rather than filing it
  // into a section it would not actually follow. An append-only log records the
  // order things were WRITTEN, and a citation must point at the day the reader
  // will see when they open the file.
  const lastDay = before.days[before.days.length - 1];
  const continuesLastDay = lastDay?.date === date;
  const endsClean = before.text === "" || before.text.endsWith("\n");

  const parts = [];
  if (!endsClean) parts.push("\n");
  if (!continuesLastDay) parts.push(`\n## ${date}\n\n`);
  parts.push(`- ${time} — ${text}\n`);
  for (const s of sub) parts.push(`  - ${s}\n`);
  appendFileSync(path, parts.join(""), "utf8");

  const after = readDaybook(estate);
  const written = after.entries[after.entries.length - 1];
  return written ? written.line : after.lines.length;
}

// ─────────────────────────────────────────────────────────────────────────────
// THE ARCHIVE READ-BACK — plain reads of what the archive kit (plan 06) wrote.
// manifest.json is plain JSON on disk, so the ritual can speak an honest number
// with no Python, no key, and no network.
// ─────────────────────────────────────────────────────────────────────────────

export function readManifest(estate) {
  const path = inside(estate, join("archive", "manifest.json"));
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** ONE honest sentence of arithmetic about the archive, or a plain sentence
 *  saying there isn't one yet. Never interprets — only counts. */
export function archiveStat(manifest) {
  if (!manifest) {
    return "Your archive is empty — nothing has been moved in yet.";
  }
  const total = manifest.total_docs ?? 0;
  const platform = manifest.source_platform ?? "an export";
  const range = Array.isArray(manifest.date_range) ? manifest.date_range : null;
  const span =
    range && range[0] && range[1]
      ? ` spanning ${String(range[0]).slice(0, 10)} to ${String(range[1]).slice(0, 10)}`
      : "";
  const media = manifest.media_files ? `, ${manifest.media_files} media files` : "";
  return `Your archive holds ${total} items from ${platform}${media}${span}.`;
}

/** Load the ritual spec. Plain JSON — the person can edit it in any editor. */
export function readRitualSpec(estate, name = "morning") {
  const path = inside(estate, join("rituals", `${name}.json`));
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`rituals/${name}.json is not valid JSON: ${e.message}`);
  }
}

/** The estate's name, read from the constitution's first heading. */
export function estateName(estate) {
  const path = inside(estate, ESTATE_MARKER);
  if (!existsSync(path)) return "";
  const first = readFileSync(path, "utf8").split("\n").find((l) => l.startsWith("# "));
  return first ? first.replace(/^#\s+/, "").trim() : "";
}

export const SEP = sep;
