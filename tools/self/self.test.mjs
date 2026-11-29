// THE SELF ENGINE'S TESTS — plan 13, task 6.
//
// Two jobs. The ordinary one: the scaffold, the daybook, the ritual, and the
// chore do what they say. The load-bearing one: plan 13's QA checklist is
// EXECUTED here rather than eyeballed once — the network fence, the one model
// seam, the keyless path, the once-a-day bound, and the no-grading law are all
// assertions that fail the suite if a later session quietly breaks them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { scaffold } from "./scaffold.mjs";
import {
  ESTATE_FILES,
  isEstate,
  inside,
  readDaybook,
  appendEntry,
  archiveStat,
  todayISO,
  daysBetween,
  daysAgo,
} from "./estate.mjs";
import * as ritual from "./ritual.mjs";
import * as notice from "./notice.mjs";
import * as model from "./model.mjs";
import { ingest } from "./ingest.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// The fixtures below run against FIXED dates. The scaffold stamps its own line
// with `now`, so leaving that argument off would let the machine's wall clock
// write a line into the daybook every test then has to reason around — and a
// suite whose fixture changes at midnight passes by day and fails at night.
// That is not hypothetical: it is how the recency bug of 2026-09-07 hid for a
// month. The clock is an input here, like any other.
const SCAFFOLD_NOW = new Date("2026-08-01T10:00:00");

function tmpEstate(name = "Test Person", { now = SCAFFOLD_NOW } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "self-engine-"));
  const root = join(dir, "estate");
  const result = scaffold(root, name, { git: false, now });
  assert.equal(result.ok, true, result.reason);
  return { root, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Walk an estate, returning every file's repo-relative path. */
function walk(dir, base = dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(p.slice(base.length + 1));
  }
  return out;
}

// ═══ THE SCAFFOLD ═══════════════════════════════════════════════════════════

test("scaffold: writes a complete estate", () => {
  const { root, cleanup } = tmpEstate("Marisol");
  try {
    for (const f of ESTATE_FILES) {
      assert.ok(statSync(join(root, f)).isFile(), `${f} must exist`);
    }
    assert.ok(isEstate(root));
    assert.match(readFileSync(join(root, "CONSTITUTION.md"), "utf8"), /^# Marisol$/m);
    assert.match(readFileSync(join(root, "DAYBOOK.md"), "utf8"), /DAYBOOK — Marisol/);
  } finally {
    cleanup();
  }
});

test("scaffold: refuses to overwrite an existing estate, and changes NOTHING", () => {
  const { root, cleanup } = tmpEstate();
  try {
    // The person's own edit, which a second run must not touch.
    const mine = "\n- 08:30 — my own line, written by hand.\n";
    writeFileSync(join(root, "DAYBOOK.md"), readFileSync(join(root, "DAYBOOK.md"), "utf8") + mine);
    const before = walk(root).map((f) => [f, readFileSync(join(root, f), "utf8")]);

    const second = scaffold(root, "Someone Else", { git: false });
    assert.equal(second.ok, false);
    assert.match(second.reason, /already an estate/);
    assert.deepEqual(second.created, [], "a refusal creates nothing");

    const after = walk(root).map((f) => [f, readFileSync(join(root, f), "utf8")]);
    assert.deepEqual(after, before, "every byte must be exactly as it was");
  } finally {
    cleanup();
  }
});

test("scaffold: refuses a non-empty directory that is not an estate", () => {
  const dir = mkdtempSync(join(tmpdir(), "self-engine-"));
  try {
    const target = join(dir, "documents");
    mkdirSync(target);
    writeFileSync(join(target, "taxes.txt"), "important");
    const result = scaffold(target, "Nope", { git: false });
    assert.equal(result.ok, false);
    assert.match(result.reason, /not empty/);
    assert.equal(readFileSync(join(target, "taxes.txt"), "utf8"), "important");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scaffold: the estate is entirely plain text — no binaries, no dotfiles but .gitignore", () => {
  const { root, cleanup } = tmpEstate();
  try {
    const files = walk(root);
    const dotfiles = files.filter((f) => f.split("/").some((seg) => seg.startsWith(".")));
    assert.deepEqual(dotfiles, [".gitignore"], "the only dotfile is .gitignore");

    for (const f of files) {
      assert.match(f, /\.(md|json)$|^\.gitignore$/, `${f} must be markdown, json, or the gitignore`);
      const buf = readFileSync(join(root, f));
      assert.ok(!buf.includes(0), `${f} must contain no NUL bytes (plain text only)`);
      // Round-trips as UTF-8 — openable in any text editor ever written.
      assert.equal(Buffer.from(buf.toString("utf8"), "utf8").equals(buf), true, `${f} must be valid UTF-8`);
    }
  } finally {
    cleanup();
  }
});

// ═══ THE FENCE ══════════════════════════════════════════════════════════════

test("fence: no path may escape the estate, in any direction", () => {
  const { root, cleanup } = tmpEstate();
  try {
    assert.ok(inside(root, "DAYBOOK.md").startsWith(root));
    for (const escape of ["../secrets.txt", "../../etc/passwd", "/etc/passwd", "rituals/../../out.md"]) {
      assert.throws(() => inside(root, escape), /FENCE/, `${escape} must be refused`);
    }
  } finally {
    cleanup();
  }
});

// ═══ THE DAYBOOK ════════════════════════════════════════════════════════════

test("daybook: appends, never rewrites, and reports citable line numbers", () => {
  const { root, cleanup } = tmpEstate();
  try {
    const before = readFileSync(join(root, "DAYBOOK.md"), "utf8");
    const line = appendEntry(root, "walked before it got hot", { date: "2026-08-13", time: "07:12" });

    const after = readFileSync(join(root, "DAYBOOK.md"), "utf8");
    assert.ok(after.startsWith(before), "existing bytes must be untouched — append only");

    const db = readDaybook(root);
    const entry = db.entries.find((e) => e.line === line);
    assert.equal(entry.text, "walked before it got hot");
    assert.equal(entry.time, "07:12");
    assert.equal(db.lines[line - 1], "- 07:12 — walked before it got hot");
  } finally {
    cleanup();
  }
});

test("daybook: indented evidence lines are never mistaken for the person's entries", () => {
  const { root, cleanup } = tmpEstate();
  try {
    const before = readDaybook(root).entries.length;
    appendEntry(root, "OBSERVATION — something", { date: "2026-08-13", time: "09:00", sub: ["evidence: DAYBOOK.md:4"] });
    const db = readDaybook(root);
    assert.equal(db.entries.length, before + 1, "the sub-line is not an entry");
    assert.match(db.lines[db.entries[db.entries.length - 1].line], /^ {2}- evidence:/, "it sits indented beneath");
  } finally {
    cleanup();
  }
});

test("daybook: the template's EXAMPLE lines are never read as the person's own", () => {
  const { root, cleanup } = tmpEstate();
  try {
    // The scaffolded daybook teaches the format with a fenced example holding
    // two plausible entries. If the parser reads them, the ritual quotes a
    // fixture back to the person and the chore cites it as evidence — a false
    // claim wearing the costume of arithmetic. It must see only the real line.
    const raw = readFileSync(join(root, "DAYBOOK.md"), "utf8");
    assert.match(raw, /```[\s\S]*walked before it got hot[\s\S]*```/, "the example is in the file");

    const db = readDaybook(root);
    assert.equal(db.entries.length, 1, "only the scaffold's own line is a real entry");
    assert.match(db.entries[0].text, /estate scaffolded/);
    for (const e of db.entries) {
      assert.doesNotMatch(e.text, /walked before it got hot|still up, still reading/);
    }
  } finally {
    cleanup();
  }
});

test("archiveStat: honest when empty, arithmetic when not", () => {
  assert.match(archiveStat(null), /empty/);
  const stat = archiveStat({
    total_docs: 412,
    source_platform: "instagram",
    media_files: 388,
    date_range: ["2014-03-02T00:00:00+00:00", "2024-11-19T00:00:00+00:00"],
  });
  assert.match(stat, /412 items/);
  assert.match(stat, /2014-03-02 to 2024-11-19/);
});

// ═══ THE RITUAL ═════════════════════════════════════════════════════════════

test("ritual: runs keyless, cleanly, with no stack trace and exit 0", async () => {
  const { root, cleanup } = tmpEstate("Marisol");
  const saved = process.env[model.PROVIDER.key_env];
  delete process.env[model.PROVIDER.key_env];
  try {
    appendEntry(root, "still up, still reading", { date: "2026-08-12", time: "23:40" });
    const lines = [];
    const code = await ritual.run(root, { now: new Date("2026-08-13T08:00:00"), out: (s) => lines.push(s) });
    const text = lines.join("\n");

    assert.equal(code, 0, "the ritual never dies for lack of a key");
    assert.equal(model.keyPresent(), false);
    assert.match(text, /MORNING/);
    assert.match(text, /still up, still reading/, "reads the last line back");
    assert.match(text, /DAYBOOK\.md:\d+/, "and cites where it read it");
    assert.match(text, /One question for today/);
    assert.doesNotMatch(text, /Error|error:|at .*\(.*:\d+:\d+\)/, "no stack trace, no error wording");
  } finally {
    if (saved !== undefined) process.env[model.PROVIDER.key_env] = saved;
    cleanup();
  }
});

test("ritual: reads back the last line BEFORE today, and rotates the question by date", () => {
  const { root, cleanup } = tmpEstate();
  try {
    appendEntry(root, "yesterday's line", { date: "2026-08-12", time: "20:00" });
    appendEntry(root, "already written today", { date: "2026-08-13", time: "06:00" });

    const ctx = ritual.gather(root, { now: new Date("2026-08-13T08:00:00") });
    assert.equal(ctx.last.text, "yesterday's line");
    assert.equal(ctx.daysSince, 1);

    // Same day, same question. Different day, the rotation moves.
    const again = ritual.gather(root, { now: new Date("2026-08-13T19:00:00") });
    assert.equal(again.question, ctx.question);
    const tomorrow = ritual.gather(root, { now: new Date("2026-08-14T08:00:00") });
    assert.notEqual(tomorrow.question, ctx.question);
  } finally {
    cleanup();
  }
});

test("ritual: --note appends the person's own words and says where", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    const lines = [];
    const code = await ritual.run(root, { note: "answered the question by hand", out: (s) => lines.push(s) });
    assert.equal(code, 0);
    assert.match(lines.join("\n"), /DAYBOOK\.md:\d+/);
    assert.match(readFileSync(join(root, "DAYBOOK.md"), "utf8"), /answered the question by hand/);
  } finally {
    cleanup();
  }
});

test("ritual: the paper path never grades, never mentions streaks or silence", () => {
  const { root, cleanup } = tmpEstate();
  try {
    // A long silence: a strict-parent design would remark on it here.
    appendEntry(root, "a line from a while back", { date: "2026-05-01", time: "10:00" });
    const text = ritual.paper(ritual.gather(root, { now: new Date("2026-08-13T08:00:00") }));
    assert.doesNotMatch(text, /streak|consistent|consistency|discipline|behind|missed|haven't|days since|keep it up/i);
  } finally {
    cleanup();
  }
});

test("ritual: the spec ships every fallback line the engine can ask for", () => {
  const { root, cleanup } = tmpEstate();
  try {
    const spec = JSON.parse(readFileSync(join(root, "rituals", "morning.json"), "utf8"));
    for (const k of ["no_key", "rate_limited", "error", "registry_slow", "empty_reply", "keep_failed"]) {
      assert.equal(typeof spec.fallback_lines[k], "string", `fallback_lines.${k} must exist`);
      assert.ok(spec.fallback_lines[k].length > 10, `fallback_lines.${k} must say something`);
    }
    assert.equal(spec.registry.enabled, false, "a personal ritual keeps nothing anywhere");
    assert.ok(spec.system_sections.length >= 5);
  } finally {
    cleanup();
  }
});

test("ritual: the engine is imported from the valley's own file, never copied", async () => {
  const src = readFileSync(join(HERE, "ritual.mjs"), "utf8");
  assert.match(src, /engine\.mts/, "it must reference the real engine file");
  assert.doesNotMatch(src, /function advance\s*\(/, "it must not define its own advance()");
  // And that import must actually resolve to the real engine.
  const engine = await import(join(HERE, "..", "..", "netlify", "functions", "lib", "engine.mts"));
  assert.equal(typeof engine.advance, "function");
  assert.equal(typeof engine.assembleSystemPrompt, "function");
});

test("ritual: the spoken path speaks through the engine, and falls to paper when it can't", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    appendEntry(root, "a line to read back", { date: "2026-08-12", time: "21:00" });
    const ctx = ritual.gather(root, { now: new Date("2026-08-13T08:00:00") });

    // A stub engine: the same signature model.mjs produces, so this proves the
    // seam is injectable and that no provider is baked into the ritual.
    const spoken = await ritual.speak(ctx, {
      key: "test-key",
      generate: async (key, system, messages) => {
        assert.equal(key, "test-key");
        assert.match(system, /reading light/, "the spec's own system sections are used");
        assert.match(messages[0].content, /a line to read back/);
        assert.doesNotMatch(messages[0].content, /test-key/);
        return { ok: true, status: 200, reply: "You wrote about reading late. Your archive is empty. What's worth a line today?" };
      },
    });
    assert.equal(spoken.ok, true);
    assert.match(spoken.reply, /worth a line today/);

    const dead = await ritual.speak(ctx, {
      key: "test-key",
      generate: async () => ({ ok: false, status: 500, reply: "" }),
    });
    assert.equal(dead.ok, false, "a dead engine falls back rather than throwing");
  } finally {
    cleanup();
  }
});

// ═══ THE NOTICING CHORE ═════════════════════════════════════════════════════

function withLateNights(root) {
  appendEntry(root, "still up, still reading", { date: "2026-08-09", time: "23:40" });
  appendEntry(root, "couldn't sleep", { date: "2026-08-11", time: "00:12" });
  appendEntry(root, "late again, finished the chapter", { date: "2026-08-12", time: "23:55" });
}

test("notice: appends exactly ONE labeled observation, citing its evidence lines", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    withLateNights(root);
    const lines = [];
    const code = await notice.run(root, { now: new Date("2026-08-13T09:14:00"), out: (s) => lines.push(s) });
    assert.equal(code, 0);

    const db = readDaybook(root);
    const obs = db.entries.filter((e) => e.text.startsWith(notice.OBSERVATION_TAG));
    assert.equal(obs.length, 1, "exactly one observation");

    const text = readFileSync(join(root, "DAYBOOK.md"), "utf8");
    assert.match(text, /OBSERVATION — .*after 11pm/);
    assert.match(text, /- evidence: DAYBOOK\.md:\d+ \(2026-08-09\)/, "it cites the lines it drew from");
    assert.match(text, /- arithmetic: counted: entries timestamped 23:00–03:59/, "and shows its arithmetic");

    // The cited lines must be REAL lines holding what the claim says they hold.
    const cited = [...text.matchAll(/DAYBOOK\.md:(\d+)/g)].map((m) => Number(m[1]));
    assert.ok(cited.length >= 3);
    for (const n of cited) {
      const raw = db.lines[n - 1] ?? "";
      const hour = Number((/^-\s+(\d{2}):/.exec(raw) ?? [])[1]);
      assert.ok(hour >= 23 || hour < 4, `cited line ${n} must actually be a late line, got: ${raw}`);
    }
  } finally {
    cleanup();
  }
});

test("notice: refuses to run twice in one day, and the bound lives in the daybook itself", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    withLateNights(root);
    const now = new Date("2026-08-13T09:14:00");
    await notice.run(root, { now, out: () => {} });
    const afterFirst = readFileSync(join(root, "DAYBOOK.md"), "utf8");

    const lines = [];
    const code = await notice.run(root, { now: new Date("2026-08-13T21:00:00"), out: (s) => lines.push(s) });
    assert.equal(code, 0);
    assert.match(lines.join("\n"), /already written today/);
    assert.equal(readFileSync(join(root, "DAYBOOK.md"), "utf8"), afterFirst, "the second run writes nothing");

    // No hidden state: the bound is visible in the file, and nowhere else.
    const files = walk(root).filter((f) => f.split("/").some((s) => s.startsWith(".")));
    assert.deepEqual(files, [".gitignore"], "no state dotfile appeared");

    // A new day is allowed again.
    const tomorrow = await notice.run(root, { now: new Date("2026-08-14T09:00:00"), out: () => {} });
    assert.equal(tomorrow, 0);
    assert.equal(
      readDaybook(root).entries.filter((e) => e.text.startsWith(notice.OBSERVATION_TAG)).length,
      2
    );
  } finally {
    cleanup();
  }
});

test("notice: writes NOTHING when no pattern clears its thresholds", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    appendEntry(root, "one quiet line", { date: "2026-08-12", time: "14:00" });
    const before = readFileSync(join(root, "DAYBOOK.md"), "utf8");
    const lines = [];
    await notice.run(root, { now: new Date("2026-08-13T09:00:00"), out: (s) => lines.push(s) });
    assert.match(lines.join("\n"), /rose above the thresholds/);
    assert.equal(readFileSync(join(root, "DAYBOOK.md"), "utf8"), before, "no invented insight");
  } finally {
    cleanup();
  }
});

test("notice: --dry-run shows the observation and writes nothing", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    withLateNights(root);
    const before = readFileSync(join(root, "DAYBOOK.md"), "utf8");
    const lines = [];
    await notice.run(root, { dryRun: true, now: new Date("2026-08-13T09:00:00"), out: (s) => lines.push(s) });
    assert.match(lines.join("\n"), /OBSERVATION/);
    assert.equal(readFileSync(join(root, "DAYBOOK.md"), "utf8"), before);
  } finally {
    cleanup();
  }
});

test("notice: an observation is offered with a possibility, never a metric with a judgment", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    withLateNights(root);
    const finding = notice.findOne(readDaybook(root), "2026-08-13");
    const text = notice.phrase(finding);
    assert.ok(finding.possibility.length > 0, "every finding must carry a possibility");
    assert.match(text, /;\s.*may/, "the possibility is offered, not asserted");
    assert.doesNotMatch(
      text,
      /should|must|need to|try to|streak|consistent|consistency|discipline|failed|behind|goal|score|habit/i
    );
  } finally {
    cleanup();
  }
});

test("notice: never counts words the estate wrote itself", () => {
  const { root, cleanup } = tmpEstate();
  try {
    // The ingest stamp says "archive" every time it runs. If those lines are in
    // the corpus, the chore discovers that this person keeps writing "archive"
    // — an observation about them assembled entirely from our own sentences.
    for (const d of ["2026-08-07", "2026-08-09", "2026-08-11"]) {
      appendEntry(root, `INGEST — Your archive holds 8 items from instagram.`, { date: d, time: "12:00" });
    }
    assert.equal(notice.findOne(readDaybook(root), "2026-08-13"), null, "tool lines are not evidence");

    // Her own hand, same word: that one counts.
    for (const d of ["2026-08-07", "2026-08-09", "2026-08-11"]) {
      appendEntry(root, `back in the archive`, { date: d, time: "12:30" }); // only "archive" is long enough to count
    }
    const found = notice.findOne(readDaybook(root), "2026-08-13");
    assert.equal(found.kind, "returning-word");
    assert.match(found.summary, /"archive"/);
    assert.equal(found.evidence.length, 3, "three lines, all hers");
  } finally {
    cleanup();
  }
});

test("notice: there is deliberately NO pattern that fires on not writing", () => {
  const src = readFileSync(join(HERE, "notice.mjs"), "utf8");
  const patterns = /const PATTERNS = \[(.*?)\]/s.exec(src)[1];
  assert.match(patterns, /lateHours/);
  assert.doesNotMatch(patterns, /silence|gap|absence|missing|streak/i);

  // And empirically: a daybook with a long silence in it produces no finding
  // about the silence.
  const { root, cleanup } = tmpEstate();
  try {
    appendEntry(root, "a line, then months of nothing", { date: "2026-04-01", time: "12:00" });
    assert.equal(notice.findOne(readDaybook(root), "2026-08-13"), null);
  } finally {
    cleanup();
  }
});

test("notice: the model path is capped, off by default, and never sees the person's sentences", async () => {
  assert.ok(notice.NOTICE_MAX_TOKENS <= 200, "one observation needs a small ceiling");

  const { root, cleanup } = tmpEstate();
  const saved = process.env[model.PROVIDER.key_env];
  process.env[model.PROVIDER.key_env] = "test-key";
  try {
    appendEntry(root, "a very private sentence about my marriage", { date: "2026-08-09", time: "23:40" });
    appendEntry(root, "another private thing entirely", { date: "2026-08-11", time: "00:12" });
    appendEntry(root, "a third confidence", { date: "2026-08-12", time: "23:55" });

    // Default: no --speak, so no call is even possible.
    const before = readFileSync(join(root, "DAYBOOK.md"), "utf8");
    await notice.run(root, { now: new Date("2026-08-13T09:00:00"), dryRun: true, out: () => {} });
    assert.equal(readFileSync(join(root, "DAYBOOK.md"), "utf8"), before);

    // With --speak, the engine may see counts — and must not see the text.
    const finding = notice.findOne(readDaybook(root), "2026-08-13");
    const sent = JSON.stringify({ summary: finding.summary, possibility: finding.possibility });
    for (const secret of ["marriage", "private", "confidence"]) {
      assert.ok(!sent.includes(secret), `"${secret}" must never reach the engine`);
    }
  } finally {
    if (saved === undefined) delete process.env[model.PROVIDER.key_env];
    else process.env[model.PROVIDER.key_env] = saved;
    cleanup();
  }
});

// ═══ THE INGEST WRAPPER ═════════════════════════════════════════════════════

test("ingest: points the kit at THIS estate's archive and keeps what's there", () => {
  const { root, cleanup } = tmpEstate();
  try {
    const fakeExport = join(root, "..", "export.zip");
    writeFileSync(fakeExport, "not really a zip");
    const result = ingest(root, fakeExport, { run: false });
    assert.equal(result.ok, true);
    assert.ok(result.cmd.args.includes("--keep"), "layers, never erasure — --keep is the default");
    assert.ok(!result.cmd.args.includes("--include-dms"), "other people's words stay out by default");
    const outIdx = result.cmd.args.indexOf("-o");
    assert.equal(result.cmd.args[outIdx + 1], join(root, "archive"), "the archive path is fenced to the estate");

    const fresh = ingest(root, fakeExport, { run: false, fresh: true });
    assert.ok(!fresh.cmd.args.includes("--keep"), "--fresh is explicit and opt-in");
  } finally {
    cleanup();
  }
});

test("ingest: contains no parsing code of its own", () => {
  const src = readFileSync(join(HERE, "ingest.mjs"), "utf8");
  assert.doesNotMatch(src, /JSON\.parse|unzip|zipfile|\.jpg|\.mp4/i, "parsing belongs to plan 06's kit");
});

// ═══ THE STANDING GUARDS — plan 13's QA checklist, executed ═════════════════

const SOURCES = readdirSync(HERE)
  .filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"))
  .map((f) => [f, readFileSync(join(HERE, f), "utf8")]);

test("QA: the network lives in exactly ONE file", () => {
  for (const [file, src] of SOURCES) {
    const code = src
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join("\n");
    const hits = [...code.matchAll(/\bfetch\s*\(|https?:\/\//g)].map((m) => m[0]);
    if (file === "model.mjs") {
      assert.ok(hits.length > 0, "model.mjs is the seam; it is allowed to reach the network");
    } else {
      assert.deepEqual(hits, [], `${file} must make no network call and hold no endpoint`);
    }
  }
});

test("QA: the exact grep SELF.md prints returns exactly what SELF.md promises", () => {
  // SELF.md hands a stranger a command and tells them what they will see. That
  // sentence is a promise made to someone who has no reason to trust us, so it
  // is checked mechanically rather than remembered: run their grep, and every
  // file that answers must be model.mjs.
  const theirGrep = /fetch\(|https:\/\/|http:\/\//;
  const answering = readdirSync(HERE)
    .filter((f) => f.endsWith(".mjs"))
    .filter((f) => readFileSync(join(HERE, f), "utf8").split("\n").some((l) => theirGrep.test(l)));
  assert.deepEqual(answering, ["model.mjs"], "the promise printed in SELF.md must be literally true");
});

test("QA: exactly ONE file names a provider — swapping engines is editing one file", () => {
  for (const [file, src] of SOURCES) {
    const named = /anthropic|claude|openai|gemini|gpt-|llama/i.test(src);
    if (file === "model.mjs") assert.ok(named, "the seam names its provider plainly");
    else assert.equal(named, false, `${file} must not name a provider, not even in a comment`);
  }
});

test("QA: nothing in tools/self schedules itself or runs unattended", () => {
  for (const [file, src] of SOURCES) {
    assert.doesNotMatch(src, /setInterval|cron|node-schedule|launchd|crontab/i, `${file} must schedule nothing`);
  }
});

test("QA: the estate is never written outside itself — appendEntry is the only writer", () => {
  for (const [file, src] of SOURCES) {
    if (file === "estate.mjs" || file === "scaffold.mjs") continue; // the two that legitimately write
    assert.doesNotMatch(src, /writeFileSync|appendFileSync|rmSync|unlinkSync/, `${file} must write through estate.mjs`);
  }
});

test("QA: SELF.md carries the verify-it-yourself line, and describes the door without opening it", () => {
  const { root, cleanup } = tmpEstate();
  try {
    const self = readFileSync(join(root, "SELF.md"), "utf8");
    assert.match(self, /grep -rn/, "the grep line must be printed for them to run");
    assert.match(self, /only in `model\.mjs`/, "and it must say what they should see");
    assert.match(self, /wondervalleyusa\.com/, "the one door is described");

    // "Described, not opened", tested structurally rather than by vocabulary —
    // this page TALKS about there being nothing to sign up for and no reason to
    // hurry, so a word-blocklist would flag its own honesty. What actually makes
    // a funnel is a clickable, trackable destination, and there is none: the
    // domain appears as bare text, with no link syntax and no parameters
    // anywhere in the file.
    assert.doesNotMatch(self, /utm_|\?ref=|[?&]source=/i, "no tracking parameters");
    assert.doesNotMatch(self, /\]\(\s*http/i, "no markdown link out");
    assert.doesNotMatch(
      self.replace(/```[\s\S]*?```/g, ""), // the verify-it-yourself grep line is not a door
      /https?:\/\//,
      "no URL to click — the door is named, not opened"
    );
    assert.match(self, /works exactly the\s+same forever/, "the alternative stays real");
  } finally {
    cleanup();
  }
});

test("QA: the scaffolded constitution carries the load-bearing sections", () => {
  const { root, cleanup } = tmpEstate();
  try {
    const c = readFileSync(join(root, "CONSTITUTION.md"), "utf8");
    assert.match(c, /## Who this serves/);
    assert.match(c, /## The honesty rule/);
    assert.match(c, /## The consent rule/);
    assert.match(c, /## Custody/);
    // The consent rule, in the founder's own words, verbatim.
    assert.match(c, /it serves you rather than you serving it/);
    assert.match(c, /It needs to gracefully[\s>]+disappear/);
    assert.match(c, /These files are yours\. Nothing leaves without your worded yes\./);
    assert.match(c, /_{10,}/, "the blanks are left in — it is a template, not a finished document");
  } finally {
    cleanup();
  }
});

test("QA: daysBetween is honest about dates", () => {
  assert.equal(daysBetween("2026-08-01", "2026-08-13"), 12);
  assert.equal(daysBetween("2026-08-13", "2026-08-13"), 0);
  assert.equal(daysBetween("nonsense", "2026-08-13"), null);
  assert.equal(typeof todayISO(new Date("2026-08-13T08:00:00")), "string");
});

// ═══ THE CLOCK ══════════════════════════════════════════════════════════════
// Two defects found 2026-09-07, both of which made the suite pass by day and
// fail at night. They are locked here because a bug that only appears after
// 11pm is a bug nobody is awake to see.

test("QA: daysAgo is one-sided — the future is not recent, and neither is nonsense", () => {
  assert.equal(daysAgo("2026-08-01", "2026-08-13"), 12);
  assert.equal(daysAgo("2026-08-13", "2026-08-13"), 0);
  // The whole bug, in one line: daysBetween goes NEGATIVE for a future date,
  // and `negative <= WINDOW` is true forever. daysAgo refuses to answer.
  assert.equal(daysBetween("2026-09-07", "2026-08-13") < 0, true, "the raw difference is signed");
  assert.equal(daysAgo("2026-09-07", "2026-08-13"), null, "a future date is not N days ago");
  // And `null <= WINDOW` is ALSO true, because null coerces to 0.
  assert.equal(daysAgo("nonsense", "2026-08-13"), null);
});

test("notice: a future-dated line is never counted as recent, in any window", async () => {
  const { root, cleanup } = tmpEstate();
  try {
    withLateNights(root);
    // A line dated a month AHEAD of the run's `today`, in the late bracket and
    // carrying a distinctive word — it must reach none of the three windows.
    appendEntry(root, "zzyzx zzyzx zzyzx", { date: "2026-09-13", time: "23:59" });

    const finding = notice.findOne(readDaybook(root), "2026-08-13");
    assert.equal(finding.kind, "late-hours");
    assert.equal(finding.strength, 3, "the three real late lines, not the future one");
    for (const e of finding.evidence) {
      assert.ok(e.when < "2026-08-14", `cited a line from the future: ${e.when}`);
    }
    assert.ok(!finding.summary.includes("zzyzx"));
  } finally {
    cleanup();
  }
});

test("notice: lines the ESTATE wrote about itself are never counted as the person's", async () => {
  const { root, cleanup } = tmpEstate("Test Person", {
    // Scaffolded at 23:30 — a real person making their estate late at night.
    now: new Date("2026-08-10T23:30:00"),
  });
  try {
    const db = readDaybook(root);
    const scaffoldLine = db.entries[0];
    assert.match(scaffoldLine.text, /estate scaffolded/);
    assert.equal(scaffoldLine.time, "23:30", "the fixture really is a late line");

    // Two real late lines: below LATE_MIN, so the only way a finding appears is
    // if our own scaffold sentence got counted as a third.
    appendEntry(root, "still up, still reading", { date: "2026-08-11", time: "23:40" });
    appendEntry(root, "couldn't sleep", { date: "2026-08-12", time: "00:12" });

    const finding = notice.findOne(readDaybook(root), "2026-08-13");
    assert.equal(
      finding,
      null,
      "the scaffold's own line must not make up the numbers in a claim about the person"
    );
  } finally {
    cleanup();
  }
});

// ── THE CLI ACTUALLY RUNS (October 2, 2026) ──────────────────────────────────
// The estate lives at a path with a space in it, reached through a symlink; the
// old main-module guard matched neither, so every self-engine command printed
// nothing and exited 0. This runs the real file as a real process from the real
// path — the only proof a CLI guard can be given.
test("CLI: scaffold run with no arguments prints its usage (it is not silently skipped)", async () => {
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const script = fileURLToPath(new URL("./scaffold.mjs", import.meta.url));
  const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.match(`${r.stdout}${r.stderr}`, /scaffold a personal estate/);
});
