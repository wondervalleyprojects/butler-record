// THE BOOKS, tested — plan 08, task 3. Cost math against known token counts;
// the breaker trips exactly at the cap; the ledger never rewrites old lines.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadConfig, computeCost, monthToDate, checkBreaker,
  ensureLedger, appendEntry, monthToDateLine,
} from "./ledger.mjs";

const config = loadConfig();

const HAIKU = config.models["HAIKU-OK"];

test("cost math: known token counts against the price table", () => {
  // Haiku $1/$5 per Mtok: 1,000,000 in + 200,000 out = $1.00 + $1.00
  const c = computeCost({ model: HAIKU, inputTokens: 1_000_000, outputTokens: 200_000 }, config);
  const price = config.prices_usd_per_mtok[HAIKU];
  const expected = 1 * price.input + 0.2 * price.output;
  assert.equal(c, Math.round(expected * 1e6) / 1e6);
  assert.equal(c, 2, "verified Oct 2, 2026: Haiku 4.5 is $1 in / $5 out per million");
});

test("cost math: cache reads and writes are priced at their own rates (Oct 2026)", () => {
  // 1M input of which 600k cache reads and 300k cache writes, 100k uncached; 0 out.
  const c = computeCost({ model: HAIKU, inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 600_000, cacheWriteTokens: 300_000 }, config);
  // 0.1M*$1 + 0.3M*$1.25 + 0.6M*$0.10 = 0.1 + 0.375 + 0.06
  assert.equal(c, 0.535);
  const flat = computeCost({ model: HAIKU, inputTokens: 1_000_000, outputTokens: 0 }, config);
  assert.ok(c < flat, "a mostly-cached prompt costs less than the same tokens uncached");
});

test("cost math: an unknown model throws (never silently priced at zero)", () => {
  assert.throws(() => computeCost({ model: "claude-mystery", inputTokens: 1, outputTokens: 1 }, config), /no price/);
});

test("monthToDate sums only the matching month's lines", () => {
  const ledger = [
    "| date | model | work item | tok in | tok out | cost |",
    "| --- | --- | --- | --- | --- | --- |",
    "| 2026-07-05 | claude-haiku-4-5 | a | 100 | 50 | $0.100000 |",
    "| 2026-07-20 | claude-haiku-4-5 | b | 100 | 50 | $0.250000 |",
    "| 2026-08-01 | claude-sonnet-5 | c | 100 | 50 | $9.990000 |",
  ].join("\n");
  assert.equal(monthToDate(ledger, "2026-07"), 0.35);
  assert.equal(monthToDate(ledger, "2026-08"), 9.99);
  assert.equal(monthToDate(ledger, "2026-09"), 0);
});

test("breaker: trips exactly at the per-run cap, not a cent before", () => {
  const cap = config.caps.per_run_usd;
  assert.equal(checkBreaker({ projectedCost: cap, monthToDate: 0 }, config).proceed, true, "at the cap proceeds");
  assert.equal(checkBreaker({ projectedCost: cap + 0.000001, monthToDate: 0 }, config).proceed, false, "over the cap defers");
});

test("breaker: trips when this run WOULD cross the monthly cap", () => {
  const monthly = config.caps.monthly_usd;
  const proceed = checkBreaker({ projectedCost: 0.1, monthToDate: monthly - 0.1 }, config);
  assert.equal(proceed.proceed, true, "exactly reaching the monthly cap is allowed");
  const defer = checkBreaker({ projectedCost: 0.1001, monthToDate: monthly - 0.1 }, config);
  assert.equal(defer.proceed, false, "crossing the monthly cap defers");
  assert.match(defer.reason, /monthly cap/);
});

test("ledger is append-only: old lines are byte-identical after a new append", () => {
  const dir = mkdtempSync(join(tmpdir(), "butler-ledger-"));
  const path = join(dir, "LEDGER.md");
  ensureLedger(path);
  const first = appendEntry(path, {
    date: "2026-07-20", model: HAIKU,
    work: "1a transmissions verification", inputTokens: 1200, outputTokens: 300, cost: 0.0027,
  });
  const afterFirst = readFileSync(path, "utf8");
  appendEntry(path, {
    date: "2026-07-21", model: HAIKU,
    work: "deferred: budget", inputTokens: 0, outputTokens: 0, cost: 0,
  });
  const afterSecond = readFileSync(path, "utf8");

  assert.ok(afterSecond.startsWith(afterFirst), "every prior byte is preserved — nothing rewritten");
  assert.ok(afterSecond.includes(first.trim()), "the first entry survives verbatim");
  assert.ok(afterSecond.trim().endsWith("| 0 | 0 | $0.000000 |"), "the deferral is the last line");
});

test("a pipe or newline in the work string can't break the table", () => {
  const dir = mkdtempSync(join(tmpdir(), "butler-ledger-"));
  const path = join(dir, "LEDGER.md");
  const line = appendEntry(path, {
    date: "2026-07-20", model: "claude-sonnet-5",
    work: "advance | plan\n07", inputTokens: 10, outputTokens: 10, cost: 0.00018,
  });
  assert.equal((line.match(/\|/g) || []).length, 7, "exactly the table's own pipes, none injected");
});

test("the month-to-date line states one number against the $25 promise", () => {
  const ledger = "| 2026-07-20 | claude-haiku-4-5 | a | 100 | 50 | $0.250000 |\n";
  const line = monthToDateLine(ledger, "2026-07", config);
  assert.match(line, /\$0\.2500 of the \$25 promise/);
});
