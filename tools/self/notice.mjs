#!/usr/bin/env node
// THE NOTICING CHORE — plan 13, task 4. Bounded, in plain sight, off by default.
//
//     node tools/self/notice.mjs ~/MyEstate            # one observation, no model, no spend
//     node tools/self/notice.mjs ~/MyEstate --dry-run  # show it, write nothing
//     node tools/self/notice.mjs ~/MyEstate --speak    # let the engine phrase it (your key)
//
// It reads your daybook and your archive's counts, finds AT MOST ONE pattern
// worth mentioning, and appends it to your daybook labeled as an observation
// with the exact lines it was drawn from. Then it stops.
//
// THE LAW THIS CHORE IS BUILT TO (plan 13's LOG, from the evidence on
// self-tracking: about two thirds of people abandon it inside ninety days, and
// the reason is being told what they are failing at):
//
//   · An observation is offered WITH A POSSIBILITY. Never a metric with a
//     judgment attached. "You wrote about the same thing three times; there may
//     be something in it" — not "you only wrote three times."
//   · It never grades, never scores, never mentions streaks or consistency, and
//     never remarks on silence. There is deliberately NO pattern in this file
//     that fires on you not writing. That absence is the design.
//   · Its success is more of your life happening away from this software. It is
//     not a companion and does not pretend to be one.
//
// THE FENCE, at personal scale (plan 08's rules, one human's worth):
//   · reads NOTHING outside the estate — every path goes through estate.mjs;
//   · writes ONLY the daybook, and only by appending;
//   · runs ONCE A DAY — the second run today refuses, and the bound is read
//     from the daybook itself, not from a hidden state file;
//   · runs ONLY when invoked; it schedules nothing and never will;
//   · the model is OFF unless you pass --speak, and even then it receives
//     arithmetic only — counts, dates, one word — never your sentences, and it
//     is capped hard at NOTICE_MAX_TOKENS below.
//
// This file names no provider and makes no network call.

import { pathToFileURL as __pathToFileURL } from "node:url";
import { realpathSync as __realpathSync } from "node:fs";
import {
  requireEstate,
  readDaybook,
  readManifest,
  appendEntry,
  todayISO,
  nowHHMM,
  daysAgo,
} from "./estate.mjs";
import * as engineSeam from "./model.mjs";

// ── THE ARITHMETIC, in the open. Every threshold this chore uses, named. ─────
export const WINDOW_DAYS = 14;      // how far back a pattern may look
export const WORD_WINDOW_DAYS = 21; // the returning-word window
export const LATE_MIN = 3;          // late lines needed before it's worth saying
export const WORD_MIN = 3;          // days a word must recur across
export const DAYPART_MIN = 5;       // lines needed before a time-of-day shape means anything
export const DAYPART_SHARE = 0.7;   // and the share of them that must fall in one part
export const NOTICE_MAX_TOKENS = 200; // the hard cap on one --speak run
export const OBSERVATION_TAG = "OBSERVATION";

// Lines the ESTATE wrote about itself — the ingest provenance stamp, and this
// chore's own past observations. They are excluded from every pattern, because
// a chore that counts its own vocabulary will always find one: "archive" turns
// up on every day an ingest ran, and reporting that back as a word the PERSON
// keeps reaching for is a claim about them built out of our own sentences.
//
// SCAFFOLD is here for the same reason and was missed until 2026-09-07: the
// scaffold stamps its own line at the real moment the estate is made, so an
// estate made after 11pm handed the late-hours pattern a late line that no
// person wrote. "3 of your 3 lines went down after 11pm" where one of the three
// is our own sentence is precisely the claim this list exists to prevent.
export const TOOL_WRITTEN = Object.freeze([OBSERVATION_TAG, "INGEST", "SCAFFOLD"]);
const isToolWritten = (text) => TOOL_WRITTEN.some((tag) => text.startsWith(tag));

const STOPWORDS = new Set(
  ("about after again against because been before being between both could didn't doing during each " +
    "every from have having here into just like made make more most much must never only other over " +
    "should some still such than that their them then there these they thing think this those through " +
    "today tomorrow under until very want went were what when where which while with would your yourself " +
    "really something anything nothing everything")
    .split(/\s+/)
);

const label = (d) => d.slice(0, 10);

/** THE ONE RECENCY TEST. Every window in this file goes through here, so the
 *  windows cannot drift apart and a future-dated line cannot slip into one of
 *  them. `daysAgo` is null for anything not strictly in the past, and null is
 *  never inside a window — see the note on daysAgo in estate.mjs. */
const within = (entry, today, days) => {
  const d = daysAgo(entry.date, today);
  return d !== null && d <= days;
};

// ─────────────────────────────────────────────────────────────────────────────
// THE PATTERNS. Each returns null or {kind, strength, summary, possibility,
// evidence:[{line, when}], arithmetic}. `arithmetic` is the sentence that shows
// the work — it is printed and written, never hidden.
// ─────────────────────────────────────────────────────────────────────────────

/** Lines written between 23:00 and 04:00 — and the
 *  only body-clock pattern here. Stated as hours, never as a health verdict. */
function lateHours(entries, today) {
  const recent = entries.filter((e) => within(e, today, WINDOW_DAYS));
  const late = recent.filter((e) => {
    const h = Number(e.time.slice(0, 2));
    return h >= 23 || h < 4;
  });
  if (late.length < LATE_MIN) return null;
  return {
    kind: "late-hours",
    strength: late.length,
    summary: `${late.length} of the ${recent.length} lines you've written in the last ${WINDOW_DAYS} days went down after 11pm`,
    possibility: `there may be a good reason for it, or it may be worth one line about how the next morning went`,
    evidence: late.map((e) => ({ line: e.line, when: `${e.date} ${e.time}` })),
    arithmetic: `counted: entries timestamped 23:00–03:59 within ${WINDOW_DAYS} days of ${today}`,
  };
}

/** A word you keep reaching for. The archive kit's "top words" trick, scoped to
 *  what you've written lately, and reported as a return rather than a habit. */
function returningWord(entries, today) {
  const recent = entries.filter((e) => within(e, today, WORD_WINDOW_DAYS));
  const byWord = new Map();
  for (const e of recent) {
    const seen = new Set();
    for (const raw of e.text.toLowerCase().split(/[^a-z']+/)) {
      const w = raw.replace(/^'+|'+$/g, "");
      if (w.length < 5 || STOPWORDS.has(w) || seen.has(w)) continue;
      seen.add(w);
      if (!byWord.has(w)) byWord.set(w, []);
      byWord.get(w).push(e);
    }
  }
  let best = null;
  for (const [word, hits] of byWord) {
    const days = new Set(hits.map((h) => h.date));
    if (days.size < WORD_MIN) continue;
    if (!best || days.size > best.days) best = { word, hits, days: days.size };
  }
  if (!best) return null;
  return {
    kind: "returning-word",
    strength: best.days,
    summary: `the word "${best.word}" has turned up on ${best.days} different days in the last ${WORD_WINDOW_DAYS}`,
    possibility: `it may be nothing, or it may be the thing you're actually writing about`,
    evidence: best.hits.slice(0, 5).map((e) => ({ line: e.line, when: `${e.date} ${e.time}` })),
    arithmetic: `counted: distinct days containing "${best.word}" (words under 5 letters and common words ignored)`,
  };
}

/** When your lines land. Neutral shape, no verdict: some people keep mornings,
 *  some keep nights, and neither is better. */
function dayPart(entries, today) {
  const recent = entries.filter((e) => within(e, today, WINDOW_DAYS));
  if (recent.length < DAYPART_MIN) return null;
  const part = (t) => {
    const h = Number(t.slice(0, 2));
    if (h < 12) return "morning";
    if (h < 18) return "afternoon";
    return "evening";
  };
  const counts = new Map();
  for (const e of recent) counts.set(part(e.time), (counts.get(part(e.time)) ?? 0) + 1);
  const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const share = n / recent.length;
  if (share < DAYPART_SHARE) return null;
  return {
    kind: "day-part",
    strength: n,
    summary: `${n} of your last ${recent.length} lines were written in the ${top}`,
    possibility: `that's just when your day has room in it — worth knowing when you next wonder why an evening got away from you`,
    evidence: recent
      .filter((e) => part(e.time) === top)
      .slice(0, 4)
      .map((e) => ({ line: e.line, when: `${e.date} ${e.time}` })),
    arithmetic: `counted: entries within ${WINDOW_DAYS} days of ${today}, bucketed by hour (morning <12:00, afternoon <18:00, evening ≥18:00)`,
  };
}

const PATTERNS = [lateHours, returningWord, dayPart];

/** Run every pattern, return the strongest ONE, or null. One observation is the
 *  whole product; a list of findings is a report card, which is the thing this
 *  chore exists not to be. */
export function findOne(daybook, today) {
  const entries = daybook.entries.filter((e) => !isToolWritten(e.text));
  const found = PATTERNS.map((p) => p(entries, today)).filter(Boolean);
  if (!found.length) return null;
  found.sort((a, b) => b.strength - a.strength);
  return found[0];
}

/** Already observed today? Read from the daybook itself — no state file, no
 *  dotfile, nothing the person can't see. */
export function observedToday(daybook, today) {
  return daybook.entries.some((e) => e.date === today && e.text.startsWith(OBSERVATION_TAG));
}

/** The deterministic phrasing. Used unless --speak, and used as the written
 *  record either way if the engine declines. */
export function phrase(finding) {
  return `${OBSERVATION_TAG} — ${finding.summary}; ${finding.possibility}.`;
}

/** The evidence block, written under the observation. This is the "no black
 *  box" clause as a data structure: the claim, then the lines it came from. */
export function evidenceLines(finding, { spokenBy = null } = {}) {
  const cites = finding.evidence.map((e) => `DAYBOOK.md:${e.line} (${label(e.when)})`).join(" · ");
  const lines = [
    `evidence: ${cites}`,
    `arithmetic: ${finding.arithmetic}`,
  ];
  if (spokenBy) lines.push(`phrasing: written by an engine from the counts above; the counts are this chore's own`);
  return lines;
}

// ─────────────────────────────────────────────────────────────────────────────
// The optional spoken phrasing. The engine receives the ARITHMETIC ONLY — the
// counts, the dates, at most one word — never the text of what you wrote. It
// cannot introduce a fact, because it is not given any.
// ─────────────────────────────────────────────────────────────────────────────
async function speakPhrase(finding, { key, generate }) {
  const system = [
    "You phrase a single observation for someone's private daybook, from counts they computed themselves.",
    "Write ONE sentence, under 35 words: what was counted, then a possibility offered gently. No greeting, no sign-off, no second sentence.",
    "You are forbidden to grade, score, praise, encourage, or advise. Never mention consistency, streaks, discipline, habits, or how much or little they write.",
    "You have no facts beyond the line given to you. Do not invent a detail, a mood, a cause, or a memory. If the count is thin, say less.",
    "Do not address them as a friend and do not refer to yourself. This is a note in a file, not a conversation.",
  ].join("\n\n");
  const user = `counted: ${finding.summary}\na possibility worth leaving open: ${finding.possibility}`;

  const out = await generate(key, system, [{ role: "user", content: user }]);
  const reply = (out?.reply ?? "").trim().split("\n")[0].trim();
  if (!out?.ok || reply.length < 10) return null;
  return `${OBSERVATION_TAG} — ${reply}`;
}

// ─────────────────────────────────────────────────────────────────────────────

export async function run(estateDir, { speak = false, dryRun = false, now = new Date(), out = console.log } = {}) {
  const estate = requireEstate(estateDir);
  const today = todayISO(now);
  const daybook = readDaybook(estate);

  if (observedToday(daybook, today)) {
    out(`\n  An observation was already written today. One a day is the whole allowance.\n`);
    return 0;
  }

  const finding = findOne(daybook, today);
  if (!finding) {
    // Nothing rose above the thresholds. Say so and write NOTHING — a chore that
    // must produce an insight every time it runs will start inventing them.
    out(`\n  Nothing in your daybook rose above the thresholds today. Nothing written.\n`);
    out(`  (Thresholds, so you can judge them yourself: ${LATE_MIN} late lines in ${WINDOW_DAYS} days ·`);
    out(`   a word on ${WORD_MIN} days in ${WORD_WINDOW_DAYS} · ${Math.round(DAYPART_SHARE * 100)}% of ${DAYPART_MIN}+ lines in one part of the day.)\n`);
    return 0;
  }

  let text = phrase(finding);
  let spokenBy = null;
  if (speak) {
    if (!engineSeam.keyPresent()) {
      out(`\n  --speak was asked for, but no engine is configured. Using the plain phrasing.`);
    } else {
      const spoken = await speakPhrase(finding, {
        key: engineSeam.key(),
        generate: engineSeam.makeGenerate({ maxTokens: NOTICE_MAX_TOKENS }),
      });
      if (spoken) {
        text = spoken;
        spokenBy = true;
      } else {
        out(`\n  The engine didn't answer. Using the plain phrasing.`);
      }
    }
  }

  const sub = evidenceLines(finding, { spokenBy });

  if (dryRun) {
    out(`\n  ${text}`);
    for (const s of sub) out(`    - ${s}`);
    out(`\n  (--dry-run: nothing was written to your daybook.)\n`);
    return 0;
  }

  const line = appendEntry(estate, text, { date: today, time: nowHHMM(now), sub });
  out(`\n  ${text}`);
  for (const s of sub) out(`    - ${s}`);
  out(`\n  written to DAYBOOK.md:${line}. Delete the line if you don't want it — it's your book.\n`);
  return 0;
}

// ── the CLI ──────────────────────────────────────────────────────────────────

async function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const estateDir = argv.find((a) => !a.startsWith("--"));

  if (!estateDir || flags.has("--help")) {
    console.log(
      `the noticing chore — one observation, drawn from your own lines\n\n` +
        `  node tools/self/notice.mjs <estate>\n\n` +
        `  --dry-run   show the observation, write nothing\n` +
        `  --speak     let a configured engine phrase it (your key; counts only, never your text)\n\n` +
        `Once a day at most. Appends one labeled observation with the exact daybook\n` +
        `lines it came from. Never grades you. Schedules nothing.\n`
    );
    return estateDir ? 0 : 1;
  }

  try {
    return await run(estateDir, { speak: flags.has("--speak"), dryRun: flags.has("--dry-run") });
  } catch (e) {
    console.error(`\n  ${e.message}\n`);
    return 1;
  }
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
  process.exit(await main(process.argv.slice(2)));
}
