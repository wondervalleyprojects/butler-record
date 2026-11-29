// THE BOOKS — plan 08, task 3, ruling (b). Money has a meter with a breaker,
// and the meter is the founder's whole picture: one number he can read against
// the $25/month promise.
//
// operations/BUTLER_LEDGER.md is APPEND-ONLY. Every run adds one line; old lines
// are never rewritten (the diff is the audit, ruling e). At either cap the
// operator DEFERS — it can never decide its budget is worth exceeding.

import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");

export function loadConfig(root = ROOT) {
  return JSON.parse(readFileSync(resolve(root, "tools/butler/config.json"), "utf8"));
}

// Cost of one run, in dollars, from token counts and the config's price table.
// `inputTokens` is ALL input (uncached + cache writes + cache reads); when the
// cache split is known it is priced at its own rates — writes at 1.25x input,
// reads at 0.1x, or the config's explicit numbers (October 2, 2026: the keyed
// runner caches the wake prompt, so most input is billed as cheap reads).
export function computeCost({ model, inputTokens, outputTokens, cacheWriteTokens = 0, cacheReadTokens = 0 }, config) {
  const price = config.prices_usd_per_mtok[model];
  if (!price) throw new Error(`no price for model '${model}' — add it to config (verify against current pricing)`);
  const writeP = price.cache_write_5m ?? price.input * 1.25;
  const readP = price.cache_read ?? price.input * 0.1;
  const uncached = Math.max(0, inputTokens - cacheWriteTokens - cacheReadTokens);
  const cost = (uncached * price.input + cacheWriteTokens * writeP + cacheReadTokens * readP + outputTokens * price.output) / 1e6;
  return Math.round(cost * 1e6) / 1e6; // round to the micro-dollar; never lie about fractions
}

// Sum this calendar month's spend already on the ledger (YYYY-MM prefix match
// on the entry date). The ledger's data lines start with "| ".
export function monthToDate(ledgerText, yyyymm) {
  let total = 0;
  for (const line of ledgerText.split("\n")) {
    const m = line.match(/^\|\s*(\d{4}-\d{2})-\d{2}\s*\|.*\|\s*\$([0-9.]+)\s*\|\s*$/);
    if (m && m[1] === yyyymm) total += parseFloat(m[2]);
  }
  return Math.round(total * 1e6) / 1e6;
}

// THE BREAKER. Given the projected/actual cost of a run and the month-to-date
// already spent, decide: proceed, or defer. A projected cost over the per-run
// cap, or a month-to-date that WOULD cross the monthly cap, trips it.
export function checkBreaker({ projectedCost, monthToDate: mtd }, config) {
  const { per_run_usd, monthly_usd } = config.caps;
  if (projectedCost > per_run_usd) {
    return { proceed: false, reason: `per-run cap: projected $${projectedCost.toFixed(4)} > $${per_run_usd} cap` };
  }
  if (mtd + projectedCost > monthly_usd) {
    return { proceed: false, reason: `monthly cap: month-to-date $${mtd.toFixed(4)} + projected $${projectedCost.toFixed(4)} > $${monthly_usd} cap` };
  }
  return { proceed: true, reason: "" };
}

const LEDGER_HEADER = `# BUTLER LEDGER — the operator's meter (plan 08, ruling b)

*Append-only. Every unattended cycle writes ONE line: date, model, work item, tokens in/out, cost at config prices. Month-to-date is stated against the \\$25/month promise that also runs the Resident. Old lines are NEVER rewritten — the diff is the audit. At the cap the operator defers (a \\$0.000000 "deferred: budget" line) and exits clean; it cannot decide its budget is worth exceeding.*

*Prices live in [tools/butler/config.json](../tools/butler/config.json) with a verify-before-changing note; the caps are the founder's numbers.*

| date | model | work item | tok in | tok out | cost |
| --- | --- | --- | --- | --- | --- |
`;

export function ensureLedger(path) {
  if (!existsSync(path)) writeFileSync(path, LEDGER_HEADER);
}

// Append one honest run line. `cost` is a number; work/model are strings;
// deferrals pass tokens 0/0 and a "deferred: ..." work string with cost 0.
export function appendEntry(path, { date, model, work, inputTokens, outputTokens, cost }) {
  ensureLedger(path);
  const safe = (s) => String(s).replace(/\|/g, "/").replace(/\n/g, " ").trim();
  const line = `| ${date} | ${safe(model)} | ${safe(work)} | ${inputTokens} | ${outputTokens} | $${cost.toFixed(6)} |\n`;
  appendFileSync(path, line);
  return line;
}

// The founder's whole picture, as one line: month-to-date vs the promise.
export function monthToDateLine(ledgerText, yyyymm, config) {
  const mtd = monthToDate(ledgerText, yyyymm);
  const promise = config.caps.budget_promise_usd;
  return `Operator spend ${yyyymm}: $${mtd.toFixed(4)} of the $${promise} promise (operator cap $${config.caps.monthly_usd}).`;
}
