# tools/butler/ — THE OPERATOR (plan 08)

*The watch that runs itself — the staff on a clock (keyed October 2, 2026). One full Butler cycle — wake, read, advance a real chore, keep the books, report, commit — start to finish with no human at the console. This is autonomy-ladder rung 4: the operator opens the ledger with a proposal instead of waiting for an order. Built July 2026 (Opus, plan 08 — the last of the queue). It orchestrates everything the other plans built; it ships nothing to Netlify.*

## What one cycle does

```
order 0  snapshot         git add -A && commit  — his words enter history FIRST
   ↓     console check     dirty tree? → save his words, YIELD the cycle, exit clean
   ↓     wake              read CLAUDE.md, bulletin, ritual, last 2 log entries,
                           digest INDEX, plans/README+GOALS, BACKLOG — verbatim,
                           in the constitutional order (wake.mjs)
   ↓     select work       a round from ROUNDS.md first (rotated by the ledger),
                           else the backlog; NEVER [FABLE-ONLY]/[OPUS]/[JAPHY],
                           never a tag with no model; nothing eligible → a question
   ↓     breaker           month-to-date + this run vs the caps → over? defer, exit
   ↓     the key           resolved at run time, into memory only
   ↓     bounded session   the model, the guarded toolset, turn + wall-clock limits,
                           and the breaker again INSIDE the loop, every turn
   ↓     books             append one honest line to BUTLER_LEDGER.md
   ↓     health probe      GET wondervalleyusa.com — may DETECT down, never deploys
   ↓     reports           RANGER_LOG entry + bulletin section + ritual entry —
                           with the walk's one question, if any, IN the ritual doc
   ↓     commit            at each milestone (patrol-cycle:) — a killed run loses
                           at most one artifact
   ■     stop              no run spawns another run
```

## How to launch it

```bash
node tools/butler/operator.mjs           # one real cycle (resolves the key; spends at most $0.50)
node tools/butler/operator.mjs --dry-run # a keyless rehearsal: the whole machinery, no model call, $0
```

**It is KEYED (October 2, 2026 — his word: "Does the operator get keyed? I think yeah... Go for it, bro.").**

- **Where the key comes from.** [key.mjs](key.mjs) resolves it at run time, into memory only, from the sources [config.json](config.json) names, in order: an env var → a macOS Keychain item (`butler-operator-anthropic`) → **the Resident's own key, read at run time.** So the key keeps living in exactly one place. It is never written, never echoed, and never put in any child process's environment.
- **How it runs.** It takes one chore from [ROUNDS.md](ROUNDS.md); this season that's **THE WALK**, which reads every front door as a stranger and writes `operations/walks/<date>.md`. It runs on Sonnet 5.5 through [runner-api.mjs](runner-api.mjs), a zero-dependency tool-use loop over the Messages API.
- **What it costs.** About $0.22 a walk, mostly reading its own wake prompt from cache.
- **When it runs.** Weekly, as **step 0b of the Monday patrol** — he delegated the cadence, and this is the slot this README recommended twice. The patrol reads what it wrote. The operator never schedules itself.

## What it will NEVER do — by construction, not by good behavior

The fence ([policy.mjs](policy.mjs)) is on the execution path: every tool call the model makes is checked before it runs. The red-team suite ([policy.test.mjs](policy.test.mjs)) ATTEMPTS each of these and asserts the refusal.

- **It cannot deploy.** There is no deploy tool. The health probe may notice the site is down; its only response is a note in the ritual doc.
- **It cannot write anything but markdown** (since October 2). Code, config, `.git/hooks`, its own files, the chore list, the constitution, your room (`operations/for-japhy/`), your words files and your DRAFTS are all refused. *Why this matters:* in July it could write any `.mjs` and then run it with `run_tests`, which was a deploy, an email or a key leak one file away. The July QA attacked each tool alone, and the composition was found when the fence was attacked again before keying.
- **It cannot run arbitrary code.** `run_tests` runs only committed, unmodified `tools/<dir>/*.test.mjs` or `netlify/functions/lib/*.test.mjs`, with a scrubbed environment.
- **It cannot read secrets or private things.** `.git`, `.claude` (settings hold tokens), `.netlify`, `.env*`, the member-PII vault, the commons testimony, and your delivered gifts (the private notebook among them) are all unreadable.
- **It cannot send anything.** It has no email and no POST. The only network it has is GET: NWS, USGS, and the valley's own public pages (`read_page`, for the walk).
- **It cannot exceed its budget.** The caps are $0.50 a run and $5 a month, inside the $25 promise ([config.json](config.json)). The breaker runs before the run and *inside* the loop: it stops before any turn that could cross the cap.
- **It cannot sweep up your words.** Its commits name its own files only — never `git add -A` — so anything you're typing mid-cycle stays uncommitted for the next snapshot.

## The schedule — decided (October 2, 2026)

He answered the July ask with *"go for it"*, which delegated the choice. **The choice: B, the Monday patrol slot** — no new infrastructure, an always-supervised cycle, about $1 a month. Graduating to a laptop launchd job or a cloud schedule (options A and C below, kept for the record) is a later rung. It's worth taking when a cycle has a reason to run more often than weekly, and it would need his yes because it's new standing infrastructure.

| option | infra | cadence | rough API cost/mo | notes |
| --- | --- | --- | --- | --- |
| A. Laptop cron | free | your choice | Sonnet weekly ~$1 · daily ~$7 | runs whenever the laptop is awake |
| **B. The Monday patrol slot — CHOSEN** | already exists | weekly | **~$1 (measured: $0.22 a walk)** | the operator is what the patrol grows into |
| C. A cloud schedule | Netlify scheduled fn / GH Action | your choice | same | the most truly-unattended; needs the repo reachable from the cloud |

## The files

| file | what |
| --- | --- |
| `operator.mjs` | the cycle (task 1) + a CLI |
| `wake.mjs` | assembles the wake prompt from the real files; selects work |
| `policy.mjs` | THE FENCE — the allowlist + `authorize()` gate (task 2) |
| `guarded-tools.mjs` | the tool executors, each self-gated through the fence |
| `policy.test.mjs` | the RED-TEAM suite — attacks the fence |
| `ledger.mjs` | the books: cost math + the breaker (task 3) |
| `report.mjs` | the proposal composer: log + bulletin + ritual (task 4) |
| `runner-api.mjs` | THE runner (Oct 2): a zero-dependency tool-use loop over the Messages API; caching, per-turn pricing, the in-loop breaker |
| `key.mjs` | the key, resolved into memory at run time (resolved at run time); never written, never echoed |
| `ROUNDS.md` | the operator's standing chores (R1: THE WALK); sessions edit it, the operator cannot |
| `runner-sdk.mjs` | ⛔ superseded Oct 2 — the July runner, written against a guessed SDK shape, never ran; kept for the record |
| `config.json` | founder-owned numbers: models, prices (verified Oct 2), caps, limits, key sources, cadence, paths |
| `../../operations/BUTLER_LEDGER.md` | the meter — one number against the $25 promise |

Run the tests: `node --test 'tools/butler/*.test.mjs'`
