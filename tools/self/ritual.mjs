#!/usr/bin/env node
// THE MORNING RITUAL — plan 13, task 3. The engine pointed inward.
//
//     node tools/self/ritual.mjs ~/MyEstate
//     node tools/self/ritual.mjs ~/MyEstate --note "slept badly, walked anyway"
//
// It reads your own files, says three small things, and stops.
//
// TWO PATHS, and the one without a model is the DEFAULT — not a degraded mode:
//
//   · PAPER (no key configured): a deterministic read-back. Your last daybook
//     line, quoted with its line number. One counted fact about your archive.
//     One question, for you to answer by hand. No model, no network, works with
//     the wifi off. This is the ordinary way it runs.
//   · SPOKEN (a key in your own environment): the SAME context goes through the
//     SAME journey engine the valley itself runs on — imported, never copied —
//     and the ritual speaks it back. Your key, your dollars, your call.
//
// The ritual NEVER dies for lack of a key, a network, a model, or an engine
// file. Every failure lands on paper and exits 0, because a ritual that breaks
// when a vendor breaks was never yours.
//
// THE CONSENT RULE, structurally: it runs when you invoke it and never
// otherwise. It schedules nothing. It ends by ending — the last line printed is
// the question, and then the process exits. There is no "one more thing" here
// and there is no place to put one.
//
// This file names no provider and makes no network call. The one seam is
// model.mjs; check for yourself with the grep line in SELF.md.

import { pathToFileURL as __pathToFileURL } from "node:url";
import { realpathSync as __realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  requireEstate,
  readDaybook,
  lastEntry,
  readManifest,
  archiveStat,
  readRitualSpec,
  appendEntry,
  estateName,
  todayISO,
  daysAgo,
} from "./estate.mjs";
import * as engineSeam from "./model.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINE = join(HERE, "..", "..", "netlify", "functions", "lib", "engine.mts");

const LONG_DATE = { weekday: "long", year: "numeric", month: "long", day: "numeric" };

// ─────────────────────────────────────────────────────────────────────────────
// THE CONTEXT — everything the ritual knows, gathered deterministically from
// the person's own files. Both paths use exactly this; the spoken path adds
// nothing to it and cannot see anything else.
// ─────────────────────────────────────────────────────────────────────────────
export function gather(estate, { now = new Date() } = {}) {
  const today = todayISO(now);
  const daybook = readDaybook(estate);
  const manifest = readManifest(estate);
  const spec = readRitualSpec(estate, "morning");

  // The last thing they wrote that ISN'T today — the ritual reads yesterday
  // back, not the line it is standing on.
  const prior = daybook.entries.filter((e) => e.date < today);
  const last = prior.length ? prior[prior.length - 1] : lastEntry(daybook);

  const questions = spec?.ritual?.questions ?? [];
  // Rotation by date, not by random: the same day gives the same question, so
  // two runs in one morning don't shuffle the thing you were thinking about.
  const epochDays = Math.floor(Date.parse(`${today}T00:00:00Z`) / 86400000);
  const question = questions.length ? questions[epochDays % questions.length] : null;

  return {
    today,
    longDate: new Date(`${today}T12:00:00`).toLocaleDateString(undefined, LONG_DATE),
    name: estateName(estate),
    last,
    // daysAgo, not daysBetween: `last` is normally strictly in the past, but the
    // fallback below takes the newest line whatever its date, and a line dated
    // ahead of today would otherwise report a NEGATIVE "days since". Nothing
    // consumes this number yet; it stays null rather than nonsense so that
    // whatever does consume it can't be handed a gap that runs backwards.
    daysSince: last ? daysAgo(last.date, today) : null,
    stat: archiveStat(manifest),
    hasArchive: Boolean(manifest),
    question,
    closing: spec?.ritual?.closing ?? "",
    spec,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// THE PAPER RITUAL — the default. Deterministic, citable, offline.
// ─────────────────────────────────────────────────────────────────────────────
export function paper(ctx) {
  const out = [];
  out.push(`  MORNING — ${ctx.longDate}`);
  if (ctx.name) out.push(`  ${ctx.name}`);
  out.push("");

  if (ctx.last) {
    // No judgment about the gap — the number is stated plainly or not at all.
    // "You haven't written in 9 days" is a metric with a verdict in it; the
    // date is just a fact, and the person can do their own arithmetic.
    out.push(`  The last thing you wrote (DAYBOOK.md:${ctx.last.line}, ${ctx.last.date}):`);
    out.push(`    ${ctx.last.time} — ${ctx.last.text}`);
  } else {
    out.push(`  Your daybook has no dated lines in it yet. That's a fine place to start.`);
  }
  // On a fresh estate the last line IS the ingest line, which already carries
  // the archive's count verbatim. Saying it twice in a six-line ritual is a
  // third of the ritual spent repeating itself.
  if (!(ctx.last && ctx.last.text.includes(ctx.stat))) {
    out.push("");
    out.push(`  ${ctx.stat}`);
  }
  out.push("");

  if (ctx.question) {
    out.push(`  One question for today:`);
    out.push(`    ${ctx.question}`);
    if (ctx.closing) {
      out.push("");
      out.push(`  ${ctx.closing}`);
    }
  }
  return out.join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// THE SPOKEN RITUAL — the same context, through the same engine.
//
// The engine is IMPORTED, never copied: `advance()` from the valley's own
// journey engine, with the model call injected as a dependency so the engine
// never learns whose model answered. If the engine file isn't here, or this
// Node is too old to load it, we say so once and fall to paper — an estate is
// not allowed to depend on either.
// ─────────────────────────────────────────────────────────────────────────────
export async function speak(ctx, { key, generate }) {
  let advance;
  try {
    ({ advance } = await import(ENGINE));
  } catch {
    return { ok: false, why: "the journey engine isn't available here — running on paper instead" };
  }

  const lines = [
    `Today is ${ctx.longDate}.`,
    ctx.last
      ? `The last thing they wrote in their daybook, on ${ctx.last.date} at ${ctx.last.time}: "${ctx.last.text}"`
      : `Their daybook has no dated entries yet.`,
    `One counted fact about their archive: ${ctx.stat}`,
    ctx.question ? `Today's question to ask them, in your own words: ${ctx.question}` : "",
  ].filter(Boolean);

  const outcome = await advance(
    ctx.spec,
    [{ role: "user", content: lines.join("\n") }],
    { apiKey: key },
    { generate }
  );

  const reply = (outcome?.reply ?? "").trim();
  const fallbacks = Object.values(ctx.spec?.fallback_lines ?? {});
  // The engine returns a spec fallback line when it could not generate. That is
  // an honest sentence, but it is not the ritual — so we print it AND the paper.
  if (!reply || fallbacks.includes(reply)) {
    return { ok: false, why: reply || "the engine returned nothing — running on paper instead" };
  }
  return { ok: true, reply };
}

// ─────────────────────────────────────────────────────────────────────────────

export async function run(estateDir, { note = null, now = new Date(), out = console.log } = {}) {
  const estate = requireEstate(estateDir);

  // --note: their answer, in their own hand, appended. The ritual writes to the
  // daybook only when explicitly asked, and only ever appends.
  if (note) {
    const line = appendEntry(estate, note, { date: todayISO(now) });
    out(`\n  written (DAYBOOK.md:${line}):\n    ${note}\n`);
    return 0;
  }

  const ctx = gather(estate, { now });
  const paperText = paper(ctx);

  if (!engineSeam.keyPresent()) {
    out("");
    out(paperText);
    out("");
    return 0;
  }

  const spoken = await speak(ctx, {
    key: engineSeam.key(),
    generate: engineSeam.makeGenerate(),
  });

  out("");
  if (spoken.ok) {
    out(
      spoken.reply
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n")
    );
    out("");
    // Show the arithmetic: what it was allowed to read, and nothing else.
    const read = ctx.last ? `DAYBOOK.md:${ctx.last.line}` : "DAYBOOK.md (no dated lines)";
    out(`  — read from ${read}${ctx.hasArchive ? " and archive/manifest.json" : ""}, and nothing else.`);
    if (ctx.closing) out(`  ${ctx.closing}`);
  } else {
    out(`  ${spoken.why}`);
    out("");
    out(paperText);
  }
  out("");
  return 0;
}

// ── the CLI ──────────────────────────────────────────────────────────────────

async function main(argv) {
  const noteIdx = argv.indexOf("--note");
  const note = noteIdx >= 0 ? argv[noteIdx + 1] ?? null : null;
  const estateDir = argv.find((a) => !a.startsWith("--") && a !== note);

  if (!estateDir || argv.includes("--help") || argv.includes("-h")) {
    console.log(
      `the morning ritual — reads a little of your own record back to you\n\n` +
        `  node tools/self/ritual.mjs <estate>\n` +
        `  node tools/self/ritual.mjs <estate> --note "what you want kept"\n\n` +
        `Runs on paper with no key and no network; speaks if an engine is\n` +
        `configured (see model.mjs). Ends when it's finished. Schedules nothing.\n`
    );
    return estateDir ? 0 : 1;
  }

  try {
    return await run(estateDir, { note });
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
