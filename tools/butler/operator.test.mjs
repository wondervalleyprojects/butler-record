// THE OPERATOR CORE, tested — plan 08, task 1. The SDK and the working tree are
// BOTH mocked: the wake prompt is proven to carry the real files' contents in the
// constitutional order; the run stops at its limits; the console-sovereign and
// budget-breaker paths defer without a model call; the no-key path keeps honest
// books and writes all three reports.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

import { runCycle } from "./operator.mjs";
import { assembleWakePrompt, selectWork, selectRound, parseRounds } from "./wake.mjs";
import { loadConfig } from "./ledger.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// A config whose ledger writes to a throwaway temp file (never the real books).
function testConfig(overrides = {}) {
  const c = structuredClone(loadConfig(ROOT));
  c.paths.ledger = join(mkdtempSync(join(tmpdir(), "butler-op-")), "LEDGER.md");
  return { ...c, ...overrides };
}

// Mock adapters.
function mocks({ dirty = false, runnerResult } = {}) {
  const commits = [];
  const writes = [];
  const runnerCalls = [];
  const git = {
    statusPorcelain: () => (dirty ? " M some-file" : ""),
    snapshot: () => true,
    commit: (_root, message) => commits.push(message),
  };
  const writer = { apply: (_root, r) => writes.push(r) };
  const runner = async (args) => {
    runnerCalls.push(args);
    return runnerResult ?? { ok: false, noKey: true, text: "", usage: { inputTokens: 0, outputTokens: 0 }, turns: 0, milestones: [] };
  };
  const fetchImpl = async () => ({ status: 200, ok: true, text: async () => "<html>ok</html>" });
  return { git, writer, runner, fetchImpl, commits, writes, runnerCalls };
}

const clock = () => Date.parse("2026-07-20T12:00:00Z");

// ── the wake prompt is assembled from the REAL files (no paraphrase) ─────────

test("wake prompt carries real file contents in the constitutional order", () => {
  const prompt = assembleWakePrompt({ root: ROOT, config: loadConfig(ROOT) });
  // A line unique to CLAUDE.md, one to the backlog — proof the real bytes flow.
  assert.ok(prompt.includes("first ranger of Wonder Valley"), "constitution text present");
  assert.ok(prompt.includes("THE BACKLOG — the strict queue"), "backlog text present");
  // Order: constitution before bulletin before log before backlog.
  const iConst = prompt.indexOf("THE CONSTITUTION");
  const iBull = prompt.indexOf("THE BULLETIN");
  const iLog = prompt.indexOf("THE LOG — last two");
  const iBack = prompt.indexOf("THE BACKLOG — operations/BACKLOG.md");
  assert.ok(iConst < iBull && iBull < iLog && iLog < iBack, "constitutional order preserved");
});

// ── the work selector never picks [FABLE-ONLY] ───────────────────────────────

test("selectWork skips a FABLE-ONLY top item and reports it skipped", () => {
  const backlog = [
    "## QUEUE",
    "1. [FABLE-ONLY] **A vision item only the big model may write**",
    "2. [HAIKU-OK] **A grunt item anyone can run**",
  ].join("\n");
  const w = selectWork(backlog);
  assert.equal(w.picked.id, "2", "picked the HAIKU-OK item");
  assert.ok(w.skipped.includes("1"), "the FABLE-ONLY item is recorded as skipped");
});

test("selectWork with only FABLE-ONLY work → writes a question (ruling d)", () => {
  const backlog = "1. [FABLE-ONLY] **only vision work here**";
  const w = selectWork(backlog);
  assert.equal(w.picked, null);
  assert.match(w.reason, /founder question/);
});

// ── console sovereign: a dirty tree defers, snapshots, calls NO model ────────

test("console-sovereign: uncommitted work at start defers without a model call", async () => {
  const m = mocks({ dirty: true });
  const r = await runCycle({ root: ROOT, clock, config: testConfig(), git: m.git, writer: m.writer, runner: m.runner, fetchImpl: m.fetchImpl, apiKey: "" });
  assert.equal(r.status, "deferred");
  assert.match(r.reason, /console-sovereign/);
  assert.equal(m.runnerCalls.length, 0, "the model was never called");
  assert.ok(m.commits.some((c) => c.includes("console sovereign")), "a deferral commit was made");
  assert.equal(m.writes.length, 0, "no reports written on a pure deferral");
});

// ── budget breaker: at-cap defers, exits clean, no model call ────────────────

test("budget breaker: month already at cap → deferred, no model call", async () => {
  const cfg = testConfig();
  cfg.caps.monthly_usd = 0; // already at/over the cap for any projected run
  const m = mocks();
  const r = await runCycle({ root: ROOT, clock, config: cfg, git: m.git, writer: m.writer, runner: m.runner, fetchImpl: m.fetchImpl, apiKey: "" });
  assert.equal(r.status, "deferred");
  assert.match(r.reason, /budget/);
  assert.equal(m.runnerCalls.length, 0, "the model was never called at the cap");
});

// ── the run is BOUNDED: the runner receives the turn + wall-clock limits ─────

test("the bounded session receives the configured turn and wall-clock limits", async () => {
  const m = mocks();
  const cfg = testConfig();
  await runCycle({ root: ROOT, clock, config: cfg, git: m.git, writer: m.writer, runner: m.runner, fetchImpl: m.fetchImpl, apiKey: "test-key" });
  assert.equal(m.runnerCalls.length, 1);
  assert.equal(m.runnerCalls[0].limits.max_turns, cfg.limits.max_turns);
  assert.equal(m.runnerCalls[0].limits.wall_clock_ms, cfg.limits.wall_clock_ms);
  // The session is handed the guarded toolset and nothing else.
  assert.deepEqual(Object.keys(m.runnerCalls[0].tools).sort(),
    ["fetch_feed", "git_add", "git_commit", "list_dir", "read_file", "read_page", "run_tests", "write_file"]);
  // Keyed rung: the runner gets real tool definitions, the price, and the per-run cap.
  assert.deepEqual(m.runnerCalls[0].toolDefs.map((d) => d.name).sort(), Object.keys(m.runnerCalls[0].tools).sort());
  assert.equal(m.runnerCalls[0].budgetUsd, cfg.caps.per_run_usd);
  assert.ok(m.runnerCalls[0].price, "the model's price row travels with it");
});

// ── the no-key path: honest books ($0), all three reports, milestone commits ─

test("no-key cycle keeps $0 books, writes all three reports, commits at milestones", async () => {
  const m = mocks({ runnerResult: { ok: false, noKey: true, text: "", usage: { inputTokens: 0, outputTokens: 0 }, turns: 0, milestones: [] } });
  const r = await runCycle({ root: ROOT, clock, config: testConfig(), git: m.git, writer: m.writer, runner: m.runner, fetchImpl: m.fetchImpl, apiKey: "" });
  assert.equal(r.cost, 0, "no key → no spend");
  assert.match(r.outcome, /no API key/);
  assert.equal(m.writes.length, 3, "log + bulletin + ritual");
  assert.deepEqual(m.writes.map((w) => w.path),
    ["RANGER_LOG.md", "operations/RESOURCES.md", "operations/CLOSING_RITUAL.md"]);
  assert.ok(m.commits.every((c) => c.startsWith("patrol-cycle:")), "every commit is a patrol-cycle: milestone");
  assert.ok(r.health.startsWith("200"), "the GET-only health probe ran");
});

// ── a keyed run computes real cost from usage ────────────────────────────────

test("a keyed run prices the cycle from token usage", async () => {
  const cfg = testConfig();
  const m = mocks({ runnerResult: { ok: true, text: "did the chore", usage: { inputTokens: 100_000, outputTokens: 20_000 }, turns: 3, milestones: [] } });
  const r = await runCycle({ root: ROOT, clock, config: cfg, git: m.git, writer: m.writer, runner: m.runner, fetchImpl: m.fetchImpl, apiKey: "test-key" });
  assert.ok(r.cost > 0, "a real run costs something");
  assert.equal(m.writes.length, 3);
});

// ── THE KEYED RUNG (October 2, 2026) ─────────────────────────────────────────

const ROUNDS = [
  "| id | chore | tag | what done looks like |",
  "| --- | --- | --- | --- |",
  "| R1 | THE WALK | SONNET | a walk file |",
  "| R2 | THE TESTS | HAIKU-OK | a test note |",
  "",
  "## R1 — THE WALK",
  "Walk the valley.",
  "",
  "## R2 — THE TESTS",
  "Run the tests.",
].join("\n");

test("rounds: parsed from the real file shape, instructions read verbatim", () => {
  const r = parseRounds(ROUNDS);
  assert.deepEqual(r.map((x) => [x.id, x.tag]), [["R1", "SONNET"], ["R2", "HAIKU-OK"]]);
  assert.equal(r[0].instructions, "Walk the valley.");
  // The real ROUNDS.md parses and leads with THE WALK.
  const real = parseRounds(readFileSync(join(ROOT, "tools/butler/ROUNDS.md"), "utf8"));
  assert.equal(real[0].id, "R1");
  assert.match(real[0].instructions, /read_page/);
});

test("rounds rotate by the ledger alone — no hidden state", () => {
  assert.equal(selectRound(ROUNDS, "").id, "R1", "nothing on the ledger → the first");
  const ledger = "| 2026-10-05 | claude-sonnet-5-5 | R1 — THE WALK (cache read 1 / written 2) | 10 | 10 | $0.100000 |";
  assert.equal(selectRound(ROUNDS, ledger).id, "R2", "after R1 → R2");
  assert.equal(selectRound(ROUNDS, ledger + "\n| 2026-10-12 | claude-haiku-4-5 | R2 — THE TESTS | 1 | 1 | $0.010000 |").id, "R1", "wraps");
});

test("a round outranks the backlog", () => {
  const w = selectWork("2. [HAIKU-OK] **a grunt item**", { roundsText: ROUNDS });
  assert.equal(w.picked.kind, "round");
  assert.equal(w.picked.id, "R1");
});

test("the backlog never hands an [OPUS], [JAPHY] or done item to a small model", () => {
  const backlog = [
    "1s. [OPUS] **THE WORDED BURN — a consent-critical code change**",
    "1x. ~~[JAPHY] **Flip the season?**~~ — **RULED 2026-09-25**",
    "1h. [HAIKU-OK] **drop watch — RESOLVED, did not drop**",
    "1o. [HAIKU-OK] **residuals** (c) ✅ DONE 2026-10-01 patrol",
    "1aa. [SONNET→OPUS] **escalating item**",
    "2b. [HAIKU-OK] **the public-docs hunt**",
  ].join("\n");
  const w = selectWork(backlog);
  assert.equal(w.picked.id, "2b", "the only honest pick");
});

test("a selected tag with no model is a deferral, never a silent downgrade", async () => {
  const cfg = testConfig();
  cfg.models = { "HAIKU-OK": "claude-haiku-4-5", "FABLE-ONLY": null }; // SONNET unmapped; the real R1 is SONNET
  const m = mocks();
  const r = await runCycle({ root: ROOT, clock, config: cfg, git: m.git, writer: m.writer, runner: m.runner, fetchImpl: m.fetchImpl, apiKey: "test-key" });
  assert.equal(r.status, "deferred");
  assert.match(r.reason, /no model configured/);
  assert.equal(m.runnerCalls.length, 0);
});

test("the key is resolved only when none was given, and only its SOURCE is reported", async () => {
  const m = mocks();
  let asked = null;
  const keyResolver = (opts) => { asked = opts.sources; return { key: null, source: null, tried: ["env", "keychain", "netlify-vault"] }; };
  const r = await runCycle({ root: ROOT, clock, config: testConfig(), git: m.git, writer: m.writer, runner: m.runner, fetchImpl: m.fetchImpl, keyResolver });
  assert.deepEqual(asked, ["env", "keychain", "netlify-vault"], "the founder's configured order");
  assert.equal(m.runnerCalls[0].apiKey, "", "no key found → the runner gets none");
  assert.match(r.outcome, /no API key/);
});

// An isolated estate in a temp dir, so the walk report and the ritual doc can be
// written for real without touching the repo.
function tempEstate() {
  const root = mkdtempSync(join(tmpdir(), "butler-estate-"));
  for (const d of ["operations", "operations/walks", "tools/butler", "plans", "operations/offerings-digest"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "CLAUDE.md"), "# constitution\nfirst ranger of Wonder Valley\n");
  writeFileSync(join(root, "RANGER_LOG.md"), "## Entry 95 — x\n");
  writeFileSync(join(root, "operations/BACKLOG.md"), "# THE BACKLOG — the strict queue\n");
  writeFileSync(join(root, "operations/RESOURCES.md"), "# bulletin\n");
  writeFileSync(join(root, "operations/CLOSING_RITUAL.md"), "# ritual\n");
  writeFileSync(join(root, "tools/butler/ROUNDS.md"), ROUNDS);
  const cfg = structuredClone(loadConfig(ROOT));
  cfg.paths.ledger = "operations/BUTLER_LEDGER.md";
  return { root, cfg };
}

test("THE WALK end to end: the report is linked, and its one question lands IN the ritual doc", async () => {
  const { root, cfg } = tempEstate();
  const m = mocks();
  const writes = [];
  const writer = { apply: (_r, w) => writes.push(w) };
  const runner = async (args) => {
    assert.match(args.userGoal, /Walk the valley\./, "the chore's own words are the goal");
    assert.match(args.userGoal, /operations\/walks\/2026-07-20\.md/, "told where to write");
    writeFileSync(join(root, "operations/walks/2026-07-20.md"),
      "# The walk\n\nVerdict: one stale line.\n\n## QUESTION FOR JAPHY\n\n1. Retire 'opens soon' after Nov 1? If you say nothing: it stays until December.\n");
    return { ok: true, text: "walked", usage: { inputTokens: 40000, outputTokens: 2000, cacheReadTokens: 30000, cacheWriteTokens: 9000 }, cost: 0.08, turns: 6, toolCalls: [{ name: "read_page", ok: true, fence: false }], stopReason: "end_turn" };
  };
  const r = await runCycle({ root, clock, config: cfg, git: m.git, writer, runner, fetchImpl: m.fetchImpl, apiKey: "test-key" });
  assert.equal(r.status, "ran");
  assert.equal(r.reportRel, "operations/walks/2026-07-20.md");
  const ritual = writes.find((w) => w.path === "operations/CLOSING_RITUAL.md").append;
  assert.match(ritual, /### Questions for you\s+1\. Retire 'opens soon' after Nov 1\?/);
  assert.match(ritual, /\[2026-07-20\.md\]\(\.\.\/operations\/walks\/2026-07-20\.md\)/, "the report is a link from the ritual doc");
  const log = writes.find((w) => w.path === "RANGER_LOG.md").append;
  assert.match(log, /## Entry 96 — 2026-07-20/);
  assert.match(log, /\*\*Report:\*\* \[2026-07-20\.md\]\(operations\/walks\/2026-07-20\.md\)/);
  const ledger = readFileSync(join(root, "operations/BUTLER_LEDGER.md"), "utf8");
  assert.match(ledger, /\| 2026-07-20 \| claude-sonnet-5-5 \| R1 — THE WALK \(cache read 30000 \/ written 9000\) \| 40000 \| 2000 \| \$0\.080000 \|/);
});

test("a walk with nothing to ask writes 'none this cycle' — the questions block is never missing", async () => {
  const { root, cfg } = tempEstate();
  const m = mocks();
  const writes = [];
  const runner = async () => {
    writeFileSync(join(root, "operations/walks/2026-07-20.md"), "# The walk\n\nVerdict: every page is fine.\n");
    return { ok: true, text: "", usage: { inputTokens: 1, outputTokens: 1 }, cost: 0.01, turns: 2, toolCalls: [], stopReason: "end_turn" };
  };
  await runCycle({ root, clock, config: cfg, git: m.git, writer: { apply: (_r, w) => writes.push(w) }, runner, fetchImpl: m.fetchImpl, apiKey: "test-key" });
  const ritual = writes.find((w) => w.path === "operations/CLOSING_RITUAL.md").append;
  assert.match(ritual, /### Questions for you\s+None this cycle/);
});

test("Obsidian's own workspace churn does not occupy the console; a human edit still does", async () => {
  const m1 = mocks();
  m1.git.statusPorcelain = () => " M .obsidian/workspace.json";
  const r1 = await runCycle({ root: ROOT, clock, config: testConfig(), git: m1.git, writer: m1.writer, runner: m1.runner, fetchImpl: m1.fetchImpl, apiKey: "" });
  assert.notEqual(r1.status, "deferred", "workspace churn alone → the cycle proceeds");
  const m2 = mocks();
  m2.git.statusPorcelain = () => " M .obsidian/workspace.json\n M operations/CLOSING_RITUAL.md";
  const r2 = await runCycle({ root: ROOT, clock, config: testConfig(), git: m2.git, writer: m2.writer, runner: m2.runner, fetchImpl: m2.fetchImpl, apiKey: "" });
  assert.equal(r2.status, "deferred", "his words in the ritual doc → yield to him");
});

// ── THE CLI GUARD (October 2, 2026) ──────────────────────────────────────────
// From Sept 26 (the drive reorganization put a space in the path and a symlink
// in front of it) every CLI guarded by `file://${argv[1]}` silently did nothing.
// Kill the class: no tool may use that comparison again.

test("SOURCE AUDIT: no CLI in tools/ compares import.meta.url to a raw argv path", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const walk = (d) => readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? (n === "node_modules" ? [] : walk(p)) : [p];
  });
  const offenders = walk(join(ROOT, "tools"))
    .filter((p) => p.endsWith(".mjs") && !p.endsWith(".test.mjs"))
    .filter((p) => readFileSync(p, "utf8").includes("import.meta.url === `file://${process.argv[1]}`"));
  assert.deepEqual(offenders, [], "use the realpath + pathToFileURL comparison instead");
});
