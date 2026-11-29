# THE ROUNDS — the operator's standing chores

*The operator ([tools/butler/](README.md)) takes ONE chore per cycle from the table below, in rotation (the ledger's last line says which ran last — no hidden state). Each chore was chosen because it fits inside the fence: it reads, it judges, it writes markdown, it commits — it never deploys, sends, or speaks in the founder's voice. Sessions add chores here; the operator cannot edit this file (the fence denies `tools/butler/`).*

*Why a list of its own instead of the backlog: on October 2, 2026, the backlog's [HAIKU-OK] items were checked against the fence one by one and nearly every one needs a network host, Python, or the founder's hands — an operator sent to "advance the top item" would have spent real money flailing. A chore here is written to be finishable by the operator, alone, in one cycle.*

| id | chore | tag | what done looks like |
| --- | --- | --- | --- |
| R1 | THE WALK | SONNET | `operations/walks/<date>.md` written and committed: every front door and every page a stranger would click from it, read as a stranger, findings most-important-first, at most one question for the founder |

---

## R1 — THE WALK

Every real failure in this estate lived in the gap between an artifact existing and a person meeting it: four domain doors that were never opened, an interview that never offered the registry, a first sentence that went false when the season turned. The founder found them by looking. This chore is the looking, every week, so his hands are not the only probe.

**Walk the valley as a first-time stranger would.** Use `read_page` on the three front doors, then on every same-site page a visitor would actually click from them (follow links one level deep; skip the API and anything a stranger can't reach). Stop at about twelve pages.

- https://wondervalleyusa.com/
- https://koboware.com/
- https://lastpoolparty.com/

For each page, note only what a stranger would meet:

1. **What they'd understand** in the first ten seconds — and what they wouldn't.
2. **Anything stale** — a date that has passed, a season named wrongly for today, "coming soon" for a thing that has come or a thing that isn't coming.
3. **Anything broken** — a dead link, an empty section, an error, a button that goes nowhere.
4. **Any scaffold showing** — DRAFT markers, placeholder text, notes meant for the founder, machine vocabulary on a human page.
5. **Anything that contradicts the canon** in CLAUDE.md (the honest-alien rule above all: never overclaim, never deny the mystery).
6. **The single most confusing thing** on the page, if there is one.
7. **Any link to the Catalog** (`catalog.html` or `catalog-keepsake.html`). The Catalog is never linked from a public page (plan 23, ruling b), so a link to it is a finding. Never open the catalog pages yourself; they're for invited members.

Do not fix anything on the site — you cannot, and you must not try. Do not invent problems to have something to report; "this page is fine" is a finding.

**Pages that fill themselves in by script** (read_page marks them `scripted`) show you less than they show a visitor. Anything you expected on such a page and did not find is **UNVERIFIED (scripted)**, not missing — list it under its own heading for the session that reads your report, and **never** make it the founder's question. *(Learned on the first walk, October 2, 2026: the Pool Party's date is drawn by script, and the walk asked him about a date that was there.)*

**Write** `operations/walks/<YYYY-MM-DD>.md` (today's date) in the ranger's plain voice: a one-line verdict at the top, then findings most-important-first, each with the page URL. Under 600 words. If — and only if — a finding needs the founder's decision, end the file with a section headed exactly `## QUESTION FOR JAPHY` containing ONE numbered question he can answer in a word, and the default that holds if he says nothing. The operator carries that question into the ritual doc for you.

Then `git_add` the walk file, `git_commit` with a one-line message, and stop.
