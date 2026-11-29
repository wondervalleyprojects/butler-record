// THE PROPOSAL COMPOSER — plan 08, task 4, ruling (c): proposals, not surprises.
// Every cycle ends by writing, into the REAL files, (1) a RANGER_LOG entry in the
// ranger voice, (2) a bulletin run-section, (3) the closing-ritual answers (the
// two constitutional questions), and — if anything crossed the propose-don't-act
// line — a dated ask in the ritual doc, the founder's ONE respondable place. The
// operator never emails, never pings; the repo is the mailbox because that is the
// channel he ratified.
//
// These functions RETURN the text to append and the target path; the operator's
// guarded write_file/git tools do the writing, so every keystroke passes the
// fence. Pure string-building here keeps it testable without a working tree.

// ── (1) The RANGER_LOG entry ────────────────────────────────────────────────
// Ranger voice (SUCCESSION §voices): plain, dated, honest, admits limits in the
// same breath as wins. Never marketing.
export function rangerEntry({ entryNumber, date, workId, workText, outcome, ledgerLine, health, notes = [], reportLink = null }) {
  const lines = [
    `## Entry ${entryNumber} — ${date} — operator cycle (unattended)`,
    ``,
    `The operator woke, read the estate in the constitutional order, and took one chore. No human was at the console.`,
    ``,
    `**Work:** ${workId ? `${workId} — ` : ""}${workText}`,
    `**Outcome:** ${outcome}`,
  ];
  if (reportLink) lines.push(`**Report:** ${reportLink}`);
  if (health) lines.push(`**Site health probe:** ${health}`);
  lines.push(`**Books:** ${ledgerLine}`);
  for (const n of notes) lines.push(n);
  lines.push(``, `The watch continues, unattended and inside the fence.`, ``, `— Butler, operator cycle`, ``, `---`, ``);
  return { path: "RANGER_LOG.md", append: "\n" + lines.join("\n") };
}

// ── (2) The bulletin run-section ────────────────────────────────────────────
export function bulletinSection({ date, workId, workText, outcome, ledgerLine, proposalTitle, reportLink = null }) {
  const lines = [
    `## Run of ${date}, the operator (unattended cycle)`,
    ``,
    `1. **Work:** ${workId ? `${workId} — ` : ""}${workText} — ${outcome}${reportLink ? ` (${reportLink})` : ""}`,
    `2. **Books:** ${ledgerLine}`,
  ];
  if (proposalTitle) {
    lines.push(`3. **A question is waiting for you** in the [ritual doc](CLOSING_RITUAL.md): ${proposalTitle}`);
  } else {
    lines.push(`3. Nothing needs your call this cycle.`);
  }
  lines.push(``);
  return { path: "operations/RESOURCES.md", append: "\n" + lines.join("\n") };
}

// ── (3) The closing ritual: the two constitutional questions + any proposal ──
// Ruling (c): the ritual doc is the founder's ONE respondable place. Bookkeeping
// inputs when available: the graceful-no tally, the hearth metric (annual, only
// inside consented surfaces — absence is an honest "none asked yet," never a gap
// to fill), the validator's estate-health line.
//
// October 2, 2026 (response-067, constitution v3 order 6): anything that needs
// his ANSWER is written here, in the ritual doc itself, as a numbered question
// with the default that holds if he says nothing — never only in a bulletin, a
// desk, or a file he has to go find. And every file named is a link.
export function ritualSection({
  date, leastConfident, mayBeMissing, proposal = null,
  gracefulNo = null, hearth = null, estateHealth = null,
  done = null, questions = [],
}) {
  const lines = [`## Run of ${date}, the operator (unattended cycle)`, ``];

  if (done) lines.push(`**Done:** ${done}`, ``);

  if (proposal) {
    lines.push(`### A proposal (propose-don't-act — your call)`, ``, proposal.body, ``);
  }

  const book = [];
  if (gracefulNo != null) book.push(`- **Graceful-no tally:** ${gracefulNo} (the growth signal; a no is the system working).`);
  if (hearth != null) book.push(`- **Hearth metric:** ${hearth}`);
  if (estateHealth != null) book.push(`- **Estate health (validator):** ${estateHealth}`);
  if (book.length) lines.push(`### Bookkeeping`, ``, ...book, ``);

  lines.push(
    `**Least confident:** ${leastConfident}`,
    `**What you may be missing:** ${mayBeMissing}`,
    ``,
    `### Questions for you`,
    ``
  );
  if (questions.length === 0) {
    lines.push(`None this cycle — nothing here needs your call.`);
  } else {
    questions.forEach((q, i) => {
      lines.push(`${i + 1}. ${q.q}${q.ifSilent ? ` — *if you say nothing:* ${q.ifSilent}` : ""}`);
    });
  }
  lines.push(``, `*Your responses: ___*`, `---`, ``);
  // Two newlines first: his last words may end without one, and a heading glued
  // to his paragraph reads as part of it (seen on the first keyed run, Oct 2).
  return { path: "operations/CLOSING_RITUAL.md", append: "\n\n" + lines.join("\n") };
}

// The walk report's one question, if it wrote one: everything under
// "## QUESTION FOR JAPHY" (ROUNDS.md asks for exactly that heading). Returns
// null when there is no such section — silence is the common, good case.
export function questionFromReport(markdown) {
  if (!markdown) return null;
  const m = markdown.match(/^## QUESTION FOR JAPHY\s*$/m);
  if (!m) return null;
  const body = markdown.slice(m.index + m[0].length).trim();
  const first = body.split(/\n(?=## )/)[0].trim();
  if (!first) return null;
  const q = first.replace(/^\d+\.\s*/, "").replace(/\s+/g, " ").trim();
  return { q, ifSilent: null };
}

// The commit message for a cycle milestone (ruling e): the patrol-cycle: prefix
// is also enforced in the git_commit executor, but composing it correctly here
// keeps the audit legible.
export function cycleCommitMessage({ workId, milestone }) {
  return `patrol-cycle: ${milestone}${workId ? ` (${workId})` : ""}`;
}

// Assemble the full end-of-cycle write set in the order the operator applies it.
// Each is {path, append}; the operator writes them with its guarded tools and
// commits at each milestone (ruling h — a killed run loses at most one artifact).
export function composeCycleReports(input) {
  return [
    rangerEntry(input.ranger),
    bulletinSection(input.bulletin),
    ritualSection(input.ritual),
  ];
}

// The walk's one-line verdict (ROUNDS.md asks for it at the top), for the
// ritual doc's "Done" line — so he reads what was found, not a turn count.
export function verdictFromReport(markdown) {
  if (!markdown) return null;
  const m = markdown.match(/\*\*Verdict:\s*([\s\S]*?)\*\*/);
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}
