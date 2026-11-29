// THE OPERATOR CORE — plan 08, task 1. One full Butler cycle, unattended:
//   order 0: snapshot (his words enter history FIRST, before anything)
//   → console-sovereign check (defer to a live human session, ruling f)
//   → assemble the wake prompt from the real files (wake.mjs)
//   → select the work: a ROUND first (ROUNDS.md), else the backlog — never
//     [FABLE-ONLY], [OPUS] or [JAPHY]
//   → budget precheck (the breaker, ruling b)
//   → resolve the key into memory (key.mjs) — never a file, never echoed
//   → run the bounded session via the injected runner (default: runner-api)
//   → keep the books, write the three reports + any question, commit at each
//     milestone (ruling h — a killed run loses at most one artifact)
//   → stop. No run spawns another run (ruling d).
//
// Keyed October 2, 2026 (response-067). Side effects go through injected
// adapters (git, a report-writer, the runner, the key) so the unit tests run
// with the model, the key and the working tree ALL mocked.

import { pathToFileURL as __pathToFileURL } from "node:url";
import { realpathSync as __realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, appendFileSync, existsSync } from "node:fs";

import { assembleWakePrompt, selectWork } from "./wake.mjs";
import { buildToolset, TOOL_DEFS } from "./guarded-tools.mjs";
import { apiRunner } from "./runner-api.mjs";
import { resolveKey } from "./key.mjs";
import {
  loadConfig, computeCost, monthToDate, checkBreaker, appendEntry, ensureLedger, monthToDateLine,
} from "./ledger.mjs";
import { rangerEntry, bulletinSection, ritualSection, cycleCommitMessage, questionFromReport, verdictFromReport } from "./report.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");

// ── the default git adapter (real) ──────────────────────────────────────────
const realGit = {
  statusPorcelain: (root) => execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim(),
  snapshot: (root) => {
    execFileSync("git", ["add", "-A"], { cwd: root });
    try {
      execFileSync("git", ["commit", "-m", "snapshot: founder edits before run"], { cwd: root });
      return true;
    } catch {
      return false; // nothing to commit — a clean tree
    }
  },
  // Milestones commit the operator's OWN files only — never a sweep. A human
  // who starts typing mid-cycle keeps their words uncommitted for the next
  // snapshot, instead of having them filed under "patrol-cycle:" (Oct 2, 2026).
  commit: (root, message, paths = []) => {
    const mine = paths.filter((p) => existsSync(resolve(root, p)));
    if (!mine.length) return;
    execFileSync("git", ["add", "--", ...mine], { cwd: root });
    try {
      execFileSync("git", ["commit", "-m", message, "--", ...mine], { cwd: root });
    } catch {
      /* nothing new to commit at this milestone — the model may have committed it already */
    }
  },
};

// ── the default report-writer (real): appends to the target file ────────────
const realWriter = {
  apply: (root, { path, append }) => appendFileSync(resolve(root, path), append),
};

const lastEntryNumber = (root) => {
  const log = readFileSync(resolve(root, "RANGER_LOG.md"), "utf8");
  const nums = [...log.matchAll(/^## Entry (\d+)/gm)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
};

// LOCAL dates, to match the estate's convention (the log dates in the founder's
// timezone, not UTC — a cycle run at 7pm PDT belongs to that day, not tomorrow).
const localISO = (clock) => {
  const d = new Date(clock());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const monthKey = (clock) => localISO(clock).slice(0, 7);

// Obsidian rewrites its own workspace file whenever the vault is open. That is
// not a person mid-sentence, so it does not make the console "occupied" — it is
// snapshotted like anything else and the cycle proceeds. Any OTHER dirty path
// still yields the cycle to the human (ruling f).
const humanDirty = (porcelain) =>
  porcelain.split("\n").map((l) => l.slice(3).replace(/^"|"$/g, "")).filter((p) => p && !p.startsWith(".obsidian/"));

function goalFor(work, date, walksDir) {
  if (!work.picked) {
    return "No eligible chore. Your WORK this cycle is to write ONE well-formed founder question about what to do next, as a markdown file under operations/walks/ named for today, then commit it. Then stop.";
  }
  if (work.picked.kind === "round") {
    return [
      `Today is ${date}. Your chore this cycle is ${work.picked.id} — read it below and do exactly it.`,
      `Your report file is ${walksDir}/${date}.md.`,
      ``,
      work.picked.instructions,
    ].join("\n");
  }
  return `Advance backlog item ${work.picked.id} [${work.picked.tag}]: ${work.picked.text}. Do the work with your tools, write any notes as markdown, commit with a patrol-cycle: message, then stop.`;
}

export async function runCycle(opts = {}) {
  const {
    root = ROOT,
    clock = Date.now,
    runner = apiRunner,
    git = realGit,
    writer = realWriter,
    config = loadConfig(root),
    keyResolver = resolveKey,
    fetchImpl = fetch,
  } = opts;
  // apiKey: undefined → resolve from the configured sources; "" → no key.
  let apiKey = opts.apiKey;
  let keySource = opts.apiKey ? "provided" : null;

  const date = localISO(clock);
  const ledgerPath = resolve(root, config.paths.ledger);
  const record = [];
  const note = (m) => record.push(m);

  // ── order 0: SNAPSHOT (unconditional; his words are saved before anything) ──
  const porcelain = git.statusPorcelain(root);
  if (humanDirty(porcelain).length > 0) {
    // A dirty tree means either founder edits OR a live console session. We save
    // his words (order 0) and then YIELD this cycle to the console (ruling f):
    // one honest deferral, clean exit, no model call. Next run the tree is clean.
    git.snapshot(root);
    ensureLedger(ledgerPath);
    appendEntry(ledgerPath, { date, model: "none", work: "deferred: console sovereign (uncommitted work at start)", inputTokens: 0, outputTokens: 0, cost: 0 });
    git.commit(root, "patrol-cycle: deferred — console sovereign, snapshot only", [config.paths.ledger]);
    return { status: "deferred", reason: "console-sovereign: uncommitted work present at start; snapshotted and yielded", note: record };
  }
  git.snapshot(root); // clean tree (or only Obsidian's own churn) — commit and proceed
  ensureLedger(ledgerPath);

  // ── wake: assemble the prompt from the REAL files, constitutional order ──
  const systemPrompt = assembleWakePrompt({ root, config });

  // ── select work: a round first, then the backlog; never the unpickable ──
  const backlog = readFileSync(resolve(root, config.paths.backlog), "utf8");
  const roundsPath = resolve(root, config.paths.rounds ?? "tools/butler/ROUNDS.md");
  const roundsText = existsSync(roundsPath) ? readFileSync(roundsPath, "utf8") : "";
  const ledgerBefore = readFileSync(ledgerPath, "utf8");
  const work = selectWork(backlog, { roundsText, ledgerText: ledgerBefore });
  note(`work selection: ${work.reason}`);

  // A tag the config has no model for is NEVER silently downgraded.
  const model = work.picked ? config.models[work.picked.tag] ?? null : config.models["HAIKU-OK"];
  if (work.picked && !model) {
    appendEntry(ledgerPath, { date, model: "none", work: `deferred: no model for tag [${work.picked.tag}] (${work.picked.id})`, inputTokens: 0, outputTokens: 0, cost: 0 });
    git.commit(root, "patrol-cycle: deferred — no model for the selected tag", [config.paths.ledger]);
    return { status: "deferred", reason: `no model configured for [${work.picked.tag}]`, note: record };
  }

  // ── budget precheck: the breaker (ruling b) ──
  const mtd = monthToDate(ledgerBefore, monthKey(clock));
  const precheck = checkBreaker({ projectedCost: config.caps.per_run_usd, monthToDate: mtd }, config);
  if (!precheck.proceed) {
    appendEntry(ledgerPath, { date, model: "none", work: `deferred: budget — ${precheck.reason}`, inputTokens: 0, outputTokens: 0, cost: 0 });
    git.commit(root, "patrol-cycle: deferred — budget breaker tripped", [config.paths.ledger]);
    return { status: "deferred", reason: `budget: ${precheck.reason}`, note: record };
  }

  // ── the key: into memory, from the configured sources (key.mjs) ──
  if (apiKey === undefined) {
    const k = keyResolver({ sources: config.key_sources?.order ?? ["env", "keychain"], root });
    apiKey = k.key ?? "";
    keySource = k.source;
    note(`key: ${k.source ?? `none found (tried ${k.tried.join(", ")})`}`);
  }

  // ── run the bounded session ──
  const tools = buildToolset({ root, fetchImpl });
  const walksDir = config.paths.walks ?? "operations/walks";
  const result = await runner({
    systemPrompt,
    userGoal: goalFor(work, date, walksDir),
    model,
    tools,
    toolDefs: TOOL_DEFS,
    limits: config.limits,
    apiKey,
    price: config.prices_usd_per_mtok[model],
    budgetUsd: config.caps.per_run_usd,
    modelOptions: config.model_options?.[model] ?? {},
  });
  apiKey = null; // the cycle's only copy of the key; dropped as soon as the model is done

  // ── keep the books ──
  let outcome;
  let ledgerModel = "none";
  let usage = { inputTokens: 0, outputTokens: 0 };
  if (result.noKey) {
    outcome = "deferred: no API key found in the configured sources — machinery ran; the chore waits for a keyed run.";
  } else if (result.sdkMissing || result.noModel || result.noPrice) {
    outcome = `deferred: the runner could not start (${result.error ?? "no model/price"}).`;
  } else if (result.apiError) {
    outcome = `stopped: the API refused or failed (HTTP ${result.status}) after ${result.turns ?? 0} turn(s).`;
    ledgerModel = model;
    usage = result.usage ?? usage;
  } else {
    const stop = result.stopReason && result.stopReason !== "end_turn" ? ` (stopped: ${result.stopReason})` : "";
    const fenceHits = (result.toolCalls ?? []).filter((c) => c.fence).length;
    outcome = `${result.turns ?? 0} turn(s), ${(result.toolCalls ?? []).length} tool call(s)${fenceHits ? `, ${fenceHits} refused by the fence` : ""}${stop}.`;
    ledgerModel = model;
    usage = result.usage ?? usage;
  }

  const cost = ledgerModel === "none" ? 0 : (typeof result.cost === "number" ? result.cost : computeCost({ model: ledgerModel, ...usage }, config));
  const cacheNote = usage.cacheReadTokens || usage.cacheWriteTokens ? ` (cache read ${usage.cacheReadTokens ?? 0} / written ${usage.cacheWriteTokens ?? 0})` : "";
  const workLabel = work.picked ? `${work.picked.id} — ${work.picked.kind === "round" ? work.picked.text.split(" — ")[0] : "advance"}${cacheNote}` : "write founder question";
  appendEntry(ledgerPath, {
    date, model: ledgerModel, work: workLabel,
    inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0, cost,
  });
  const ledgerLine = monthToDateLine(readFileSync(ledgerPath, "utf8"), monthKey(clock), config);
  git.commit(root, cycleCommitMessage({ workId: work.picked?.id, milestone: "chore attempted + books kept" }), [config.paths.ledger, `${walksDir}/${date}.md`]);

  // ── the health probe (ruling f): GET-only; may DETECT down, never deploys ──
  let health = null;
  try {
    const probe = await tools.fetch_feed({ url: "https://www.wondervalleyusa.com/", method: "GET" });
    health = `${probe.status} ${probe.ok ? "OK" : "— DOWN (alert-proposal owed; the operator has no deploy path, ruling f)"}`;
  } catch (e) {
    health = `probe failed: ${String(e.message).slice(0, 80)}`;
  }

  // ── what the chore left behind: the walk report, and its one question ──
  const reportRel = work.picked?.kind === "round" ? `${walksDir}/${date}.md` : null;
  const reportAbs = reportRel ? resolve(root, reportRel) : null;
  const reportExists = reportAbs ? existsSync(reportAbs) : false;
  const reportText = reportExists ? readFileSync(reportAbs, "utf8") : "";
  const question = reportExists ? questionFromReport(reportText) : null;
  const verdict = reportExists ? verdictFromReport(reportText) : null;
  const linkFrom = (fromDir) => (reportExists ? `[${reportRel.split("/").pop()}](${fromDir}${reportRel})` : null);

  // ── write the three reports, with any question IN the ritual doc ──
  const entryNumber = lastEntryNumber(root) + 1;
  writer.apply(root, rangerEntry({
    entryNumber, date, workId: work.picked?.id, workText: work.picked?.text ?? "no eligible work — wrote a question",
    outcome, ledgerLine, health, reportLink: linkFrom(""),
    notes: [
      ...(keySource ? [`**Key:** resolved from ${keySource} into memory; never written, never echoed.`] : []),
      ...(work.skipped?.length ? [`**Skipped (FABLE-ONLY, unpickable):** ${work.skipped.join(", ")}`] : []),
    ],
  }));
  writer.apply(root, bulletinSection({
    date, workId: work.picked?.id, workText: work.picked?.text ?? "no eligible work", outcome, ledgerLine,
    proposalTitle: question ? "one question from this week's walk" : null,
    reportLink: linkFrom("../"),
  }));
  writer.apply(root, ritualSection({
    date,
    done: `${work.picked ? `${work.picked.id} — ` : ""}${verdict ? `*${verdict}* ` : ""}(${outcome.replace(/\.$/, "")}; $${cost.toFixed(2)})${reportExists ? ` — the report: ${linkFrom("../")}.` : ""}`,
    leastConfident: result.noKey
      ? "whether an unattended KEYED cycle behaves the way this keyless one did — the machinery ran, the model did not, because no key was found"
      : "whether a stranger would notice what I noticed — the walk reads pages as text, not as a person on a phone at night",
    mayBeMissing: reportExists
      ? "the walk only sees what a page says, not how it feels; the rare thing worth your own eyes will be named in the report"
      : "the chore left no report this cycle — read the log entry for why",
    hearth: "none asked yet",
    questions: question ? [question] : [],
  }));
  git.commit(root, cycleCommitMessage({ workId: work.picked?.id, milestone: "reports written — log, bulletin, ritual" }), [config.paths.ranger_log, config.paths.bulletin, config.paths.ritual]);

  return {
    status: result.ok ? "ran" : "deferred-model",
    workId: work.picked?.id ?? null, outcome, cost, ledgerLine, health, keySource, reportRel: reportExists ? reportRel : null, note: record,
  };
}

// CLI: `node tools/butler/operator.mjs [--dry-run]`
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
  const dryRun = process.argv.includes("--dry-run");
  runCycle(dryRun ? { apiKey: "" } : {}).then((r) => {
    console.log(`[operator] ${r.status}: ${r.reason ?? r.outcome ?? ""}`);
    if (r.keySource) console.log(`[operator] key source: ${r.keySource}`);
    if (r.reportRel) console.log(`[operator] report: ${r.reportRel}`);
    if (dryRun) console.log("[operator] dry run: no key was resolved, so no model was called (the fence and caps are always on)");
  }).catch((e) => {
    console.error("[operator] cycle error:", e.message);
    process.exit(1);
  });
}
