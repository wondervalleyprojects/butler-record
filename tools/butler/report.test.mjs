// THE PROPOSAL COMPOSER, tested — plan 08, task 4. A fixture cycle produces
// correctly formatted sections into the three real target files, and the commit
// message format is asserted.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rangerEntry, bulletinSection, ritualSection, cycleCommitMessage, composeCycleReports, questionFromReport, verdictFromReport,
} from "./report.mjs";

test("ranger entry: numbered, dated, honest, targets RANGER_LOG.md", () => {
  const { path, append } = rangerEntry({
    entryNumber: 79, date: "2026-07-20",
    workId: "1a", workText: "transmissions verification",
    outcome: "the dawn gate answered no-key correctly; full check needs member creds",
    ledgerLine: "Operator spend 2026-07: $0.0000 of the $25 promise.",
    health: "200 OK",
  });
  assert.equal(path, "RANGER_LOG.md");
  assert.match(append, /## Entry 79 — 2026-07-20 — operator cycle/);
  assert.match(append, /\*\*Work:\*\* 1a — transmissions verification/);
  assert.match(append, /— Butler, operator cycle/);
  assert.match(append, /---\s*$/);
});

test("bulletin section: points at the ritual doc when a question exists", () => {
  const withProp = bulletinSection({
    date: "2026-07-20", workId: "1a", workText: "x", outcome: "done",
    ledgerLine: "…", proposalTitle: "the schedule question",
  });
  assert.match(withProp.append, /A question is waiting for you.*\[ritual doc\]\(CLOSING_RITUAL\.md\).*schedule question/);
  assert.equal(withProp.path, "operations/RESOURCES.md");

  const without = bulletinSection({
    date: "2026-07-20", workId: "1a", workText: "x", outcome: "done", ledgerLine: "…",
  });
  assert.match(without.append, /Nothing needs your call this cycle/);
});

test("ritual section: two questions, a response blank, optional proposal + bookkeeping", () => {
  const { path, append } = ritualSection({
    date: "2026-07-20",
    leastConfident: "whether the chore mattered",
    mayBeMissing: "the schedule decision is yours",
    proposal: { body: "PROPOSAL: pick a cadence for the operator." },
    gracefulNo: 0,
    hearth: "none asked yet",
    estateHealth: "validator exit 0",
  });
  assert.equal(path, "operations/CLOSING_RITUAL.md");
  assert.match(append, /\*\*Least confident:\*\* whether the chore mattered/);
  assert.match(append, /\*\*What you may be missing:\*\* the schedule decision is yours/);
  assert.match(append, /\*Your responses: ___\*/);
  assert.match(append, /A proposal \(propose-don't-act/);
  assert.match(append, /Graceful-no tally:\*\* 0/);
  assert.match(append, /Hearth metric:\*\* none asked yet/);
});

test("hearth absence is honest, not a filled gap", () => {
  // When no hearth answers exist the operator passes the honest string, and the
  // composer prints it verbatim — it never invents a number.
  const { append } = ritualSection({
    date: "2026-07-20", leastConfident: "x", mayBeMissing: "y",
    hearth: "none asked yet",
  });
  assert.match(append, /none asked yet/);
  assert.doesNotMatch(append, /\bHearth metric:\*\* \d/);
});

test("commit message carries the patrol-cycle: prefix and the work id", () => {
  assert.equal(
    cycleCommitMessage({ workId: "1a", milestone: "chore done + books kept" }),
    "patrol-cycle: chore done + books kept (1a)"
  );
  assert.match(cycleCommitMessage({ milestone: "reports written" }), /^patrol-cycle: /);
});

test("composeCycleReports returns the three targets in apply order", () => {
  const set = composeCycleReports({
    ranger: { entryNumber: 1, date: "2026-07-20", workText: "x", outcome: "y", ledgerLine: "z" },
    bulletin: { date: "2026-07-20", workText: "x", outcome: "y", ledgerLine: "z" },
    ritual: { date: "2026-07-20", leastConfident: "a", mayBeMissing: "b" },
  });
  assert.deepEqual(set.map((s) => s.path), [
    "RANGER_LOG.md", "operations/RESOURCES.md", "operations/CLOSING_RITUAL.md",
  ]);
});

// ── October 2, 2026 (response-067): questions live IN the ritual doc ────────

test("ritual section: every question is written into the ritual doc, numbered, with its default", () => {
  const { append } = ritualSection({
    date: "2026-10-05", leastConfident: "a", mayBeMissing: "b",
    done: "R1 — walked 9 pages",
    questions: [
      { q: "Should the homepage name the Pool Party's date?", ifSilent: "it stays as it is" },
      { q: "A second thing?" },
    ],
  });
  assert.match(append, /\*\*Done:\*\* R1 — walked 9 pages/);
  assert.match(append, /### Questions for you/);
  assert.match(append, /1\. Should the homepage name the Pool Party's date\? — \*if you say nothing:\* it stays as it is/);
  assert.match(append, /2\. A second thing\?/);
  assert.ok(append.indexOf("### Questions for you") < append.indexOf("*Your responses: ___*"), "questions come before his blank");
});

test("ritual section: no questions says so plainly — never an empty heading", () => {
  const { append } = ritualSection({ date: "2026-10-05", leastConfident: "a", mayBeMissing: "b" });
  assert.match(append, /### Questions for you\s+None this cycle — nothing here needs your call\./);
});

test("questionFromReport: lifts the walk's one question; silence when there is none", () => {
  const md = "# Walk\n\nAll fine.\n\n## QUESTION FOR JAPHY\n\n1. Keep the 'opens soon' line after Nov 1?\n   If you say nothing: it comes down in December.\n";
  const q = questionFromReport(md);
  assert.ok(q, "found");
  assert.match(q.q, /^Keep the 'opens soon' line after Nov 1\? If you say nothing: it comes down in December\.$/);
  assert.equal(questionFromReport("# Walk\n\nNothing to ask.\n"), null);
  assert.equal(questionFromReport(""), null);
});

test("ranger entry and bulletin carry the report as a link", () => {
  const r = rangerEntry({ entryNumber: 96, date: "2026-10-05", workText: "x", outcome: "y", ledgerLine: "z", reportLink: "[2026-10-05.md](operations/walks/2026-10-05.md)" });
  assert.match(r.append, /\*\*Report:\*\* \[2026-10-05\.md\]\(operations\/walks\/2026-10-05\.md\)/);
  const b = bulletinSection({ date: "2026-10-05", workText: "x", outcome: "y", ledgerLine: "z", reportLink: "[2026-10-05.md](../operations/walks/2026-10-05.md)" });
  assert.match(b.append, /\(\[2026-10-05\.md\]\(\.\.\/operations\/walks\/2026-10-05\.md\)\)/);
});

test("verdictFromReport: the walk's one-line verdict, so the ritual doc says what was found", () => {
  assert.equal(verdictFromReport("# The Walk\n\n**Verdict: all three doors open and\nevery page is clean.**\n"), "all three doors open and every page is clean.");
  assert.equal(verdictFromReport("# no verdict here"), null);
});

test("the ritual append never glues a heading onto his last paragraph", () => {
  const { append } = ritualSection({ date: "2026-10-05", leastConfident: "a", mayBeMissing: "b" });
  assert.ok(append.startsWith("\n\n## Run of"), "a blank line always separates his words from the next section");
});
