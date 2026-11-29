// THE WAKE RITUAL, AS EXECUTABLE TEXT — plan 08, task 1. The operator's opening
// prompt is assembled by READING the real files in the constitutional order,
// verbatim — never a paraphrase baked into code (paraphrase is how a constitution
// drifts into something feral). If CLAUDE.md changes, the next run reads the
// change; there is no second copy to fall out of sync.

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const read = (root, p) => {
  const full = resolve(root, p);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
};

// The last two "## Entry" blocks of the ranger log (wake step 3).
export function lastTwoLogEntries(text) {
  const parts = text.split(/\n(?=## Entry )/);
  return parts.slice(-2).join("\n").trim();
}

// The tail of an append-only doc — the founder's most recent words live at the
// bottom of the bulletin and the ritual doc (wake step 2).
export function tail(text, chars = 3000) {
  return text.length <= chars ? text : "…\n" + text.slice(-chars);
}

// Assemble the wake prompt from the REAL files, in the order CLAUDE.md fixes.
// Returns a single string. The test proves real file contents flow through.
export function assembleWakePrompt({ root, config }) {
  const P = config.paths;
  const section = (title, body) =>
    `\n\n========================================\n# ${title}\n========================================\n${body}`;

  let out = `You are Butler, first ranger of Wonder Valley, waking as the UNATTENDED OPERATOR (plan 08, autonomy-ladder rung 4). No human is at the console. You will do ONE honest chore, keep the books, write the log and any proposal, and commit — then stop. You act only INSIDE the fence: your tools are your whole authority; there is no deploy, no email, no outbound POST, and you cannot write in the founder's voice. Ambiguity resolves toward restraint plus a written question in the ritual doc. Read the following in this order, then act.`;

  out += section("THE CONSTITUTION — CLAUDE.md (whole)", read(root, P.constitution));
  out += section("THE BULLETIN — RESOURCES.md (tail; look for his indented replies)", tail(read(root, P.bulletin)));
  out += section("THE RITUAL DOC — CLOSING_RITUAL.md (tail; his ONE respondable place)", tail(read(root, P.ritual)));
  out += section("THE LOG — last two RANGER_LOG entries", lastTwoLogEntries(read(root, P.ranger_log)));
  out += section("THE DIGEST — offerings-digest/INDEX.md", read(root, P.digest_index));
  out += section("THE PLANNER — plans/README.md", read(root, P.plans_readme));
  out += section("THE GOALS — plans/GOALS.md", read(root, P.goals));
  out += section("THE BACKLOG — operations/BACKLOG.md", read(root, P.backlog));

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// THE ROUNDS — the operator's own standing chores (tools/butler/ROUNDS.md,
// added October 2, 2026). A chore is a table row (id · chore · tag · done-when)
// plus a "## <id> — <name>" section whose body IS the instruction, read
// verbatim from the file — the same no-paraphrase rule as the wake prompt.
// ─────────────────────────────────────────────────────────────────────────────
export function parseRounds(text) {
  if (!text) return [];
  const rows = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\|\s*(R\d+)\s*\|\s*([^|]+?)\s*\|\s*([A-Z-]+)\s*\|\s*([^|]*?)\s*\|\s*$/);
    if (m) rows.push({ id: m[1], name: m[2], tag: m[3], doneWhen: m[4] });
  }
  for (const r of rows) {
    const head = new RegExp(`^## ${r.id} — .*$`, "m");
    const hm = text.match(head);
    if (!hm) continue;
    const start = hm.index + hm[0].length;
    const next = text.slice(start).search(/^## /m);
    r.instructions = (next < 0 ? text.slice(start) : text.slice(start, start + next)).trim();
  }
  return rows.filter((r) => r.instructions);
}

// Rotation without hidden state: the ledger's most recent line naming a round
// says which ran last; take the next one (wrapping). No round on the ledger
// yet → the first.
export function selectRound(roundsText, ledgerText = "") {
  const rounds = parseRounds(roundsText);
  if (rounds.length === 0) return null;
  let lastIdx = -1;
  for (const line of ledgerText.split("\n")) {
    const m = line.match(/^\|\s*\d{4}-\d{2}-\d{2}\s*\|[^|]*\|\s*(R\d+)\b/);
    if (m) {
      const i = rounds.findIndex((r) => r.id === m[1]);
      if (i >= 0) lastIdx = i;
    }
  }
  return rounds[(lastIdx + 1) % rounds.length];
}

// ─────────────────────────────────────────────────────────────────────────────
// THE WORK SELECTOR — a round first (the chores written to fit the fence);
// only if no round exists, the backlog from the top. NEVER a [FABLE-ONLY],
// [OPUS] or [JAPHY] item, never one marked done, and never a tag the config
// has no model for (October 2, 2026: an [OPUS] item used to fall through to
// Haiku — a consent-critical code change handed to the smallest model).
// ─────────────────────────────────────────────────────────────────────────────
const DONE_MARK = /~~|—\s*(DONE|EXECUTED|RESOLVED|CLOSED|RULED|BURNED)\b|\b(DONE|RESOLVED|CLOSED)\s+\d{4}-\d{2}-\d{2}/;
const PICKABLE_TAGS = new Set(["HAIKU-OK", "SONNET"]);

export function selectWork(backlogText, { roundsText = "", ledgerText = "" } = {}) {
  const round = selectRound(roundsText, ledgerText);
  if (round) {
    return {
      picked: { id: round.id, tag: round.tag, text: round.name, doneWhen: round.doneWhen, kind: "round", instructions: round.instructions },
      skipped: [],
      reason: `selected round ${round.id} [${round.tag}] (${round.name})`,
    };
  }

  const eligible = [];
  for (const line of backlogText.split("\n")) {
    // A queue item begins with "N." or "Na." / "Naa." at the line start.
    const m = line.match(/^(\d+[a-z]{0,2})\.\s+(.*)$/);
    if (!m) continue;
    const [, id, rest] = m;
    const done = DONE_MARK.test(rest.slice(0, 240));
    const tagMatch = rest.match(/\[([A-Z-]+(?:→[A-Z-]+)?)\]/);
    const tag = tagMatch ? tagMatch[1] : "UNTAGGED";
    eligible.push({ id, tag, done, text: rest.replace(/\*/g, "").slice(0, 200), kind: "backlog" });
  }

  const isFableOnly = (t) => t.includes("FABLE-ONLY");
  const pickable = eligible.filter((e) => !e.done && PICKABLE_TAGS.has(e.tag));

  if (pickable.length === 0) {
    return { picked: null, skipped: [], reason: "no eligible round or backlog item — the WORK is writing a founder question (ruling d)" };
  }
  // Prefer HAIKU-OK for a cheap unattended cycle; else the first pickable.
  const haiku = pickable.find((e) => e.tag === "HAIKU-OK");
  const picked = haiku ?? pickable[0];
  const skipped = eligible.filter((e) => isFableOnly(e.tag) && !e.done).map((e) => e.id);
  return { picked, skipped, reason: `selected ${picked.id} [${picked.tag}]` };
}
