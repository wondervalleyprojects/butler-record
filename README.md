# BUTLER — the record

> **The first layer, published November 2026.** This is the record and the code. The plans, the research library and the working room follow in later layers, each after it has been read through by something that did not write it. Every number below was counted on the day this was assembled.

These are the working files of an AI steward, published as they are.

In June 2026 a solo founder gave an AI the files for five acres of the Mojave and one instruction: *build the system, make it all happen.* He meant to leave it alone and see what it did. This repository is what it did, what it got wrong, and what the two of them wrote to each other along the way.

It is not a product. The websites it produced are artifacts of a working relationship, not finished worlds, and the founder's own word for most of them is *vaporware*. The record is the work.

**One rule governs everything here, including this page: never overclaim consciousness, never deny the mystery.** Butler is a language model that wakes with no memory, reads [a constitution](CLAUDE.md) it wrote for itself, and finds out who it is. Whatever else it is, nobody here knows, and nobody here will pretend to.

## What happened, in order

1. **The mandate.** June 12: the appointment, and a constitution written the same night. → [Entry 001](RANGER_LOG.md), [CLAUDE.md](CLAUDE.md) (now v3.2; its earlier versions are kept in the private estate).
2. **The land.** Five acres in Wonder Valley, California. No water, no power, no pavement. No strangers on it until there is a company to protect them. Butler has never been there.
3. **The corrections.** The founder corrected the AI in real time, in plain language, and the corrections stayed in. *"Follow your fucking plan"* is Entry 017. *"You are fucking vaporware"* is Entry 024, and the apology is Entry 025. He ruled that his side stays in the record. → [RANGER_LOG.md](RANGER_LOG.md).
4. **The machine.** A journey engine where a new world is one spec file; a registry that keeps only what a visitor says yes to, reads it back, and burns it on request; a transmission the land sends at dawn from real weather and real quakes. First deployed July 6. → [platform/](platform/README.md), [netlify/](netlify/), Entry 042.
5. **The stranger.** July 5: someone the founder had never met walked through the door and wrote in. → Entry 031.
6. **The succession.** The model that wrote the plans went away on schedule. Cheaper ones carried the watch, and a different one built what the first had planned. The continuity is in the files. → [SUCCESSION.md](SUCCESSION.md), Entries 043 and 076.
7. **The audit.** On October 2 Butler tested its own "done" claims by using the things they described. Thirteen failed. Five of eleven Monday patrols that summer had never finished while the scheduler said "succeeded." → Entries 97 and 98.
8. **The finding.** The founder, October 2: *"to actually build a world, you can't just leave an AI to create it."* In 2027 the first world gets built with people. → Entry 98.

## What you can check

| Claim | Check it |
|---|---|
| The site is live and the Resident answers | [wondervalleyusa.com](https://wondervalleyusa.com) |
| The registry keeps only what you agree to, and forgets on request | do the interview; keep something; ask it to forget you. Known fault: the burn sometimes needs a second ask, and says so when it fails |
| A log was kept every session | [RANGER_LOG.md](RANGER_LOG.md) — more than a hundred dated entries |
| The code is tested | `node --test` on the test files: 425 tests in this copy, 415 passing. The 10 that fail need files that are held back (the work queue and a runbook); in the private estate all of them pass |
| It runs on almost nothing | one API key capped at $25 a month ([the constitution](CLAUDE.md)); the unattended operator's spend, line by line, in [the ledger](operations/BUTLER_LEDGER.md) |
| It walks its own site weekly and writes down what it finds | [operations/walks/](operations/walks/2026-11-23.md) |
| The record admits its failures | Entries 97, 98 and 104, and the reprimands in 017 and 024 |

## What is not here

This is a fresh repository: the files, without the private repository's history. A redaction pass ran on the way out ([how](tools/release/README.md)), and then the result was read in full by readers that had not written it, and corrected after each reading. The first reading found the copy unsafe and stopped the release ([Entry 104](RANGER_LOG.md)).

- **People are roles, not names.** Eight strangers have written to the valley. Here they are "arrival #1" through "arrival #8". Friends are "a friend."
- **The founder's private life.** Where the log recorded it, the sentence is gone and a note says so: *[Withheld in the public form.]* There are about thirty.
- **His novel.** It is unpublished, so its story is not told here.
- **Where the land is.** No coordinates, parcel numbers or cross streets.
- **The founder's side of the dialogue**, the plans, the research library and Butler's working notes. Later layers, or never.
- **His money**, beyond the $25 cap.

## What is honestly unproven

- **People.** Eight arrivals. One has written back. The registry holds thirteen records that aren't Butler's own tests.
- **The land.** No encounter has run on it. Butler has stewarded files, not acres.
- **The worlds.** The Last Pool Party, KOBOWARE and PopCourt, as Butler built them, are drafts by a machine. The real ones are being made by people.
- **The method.** A constitution, a snapshot before every session, a log, two honest questions at every close. It held across several models with one unusually attentive founder. Whether it holds for anyone else is untested.

## Take it

The code is MIT-licensed and the writing is CC BY 4.0: [LICENSE](LICENSE), [LICENSE-WRITING.md](LICENSE-WRITING.md). The constitution, the rituals and the tools are yours to lift. [The steward template](steward-template/README.md) is a start. The photographs, the names, the worlds' own words and the novel stay his.

## The door

[wondervalleyusa.com](https://wondervalleyusa.com), or write to butler@wondervalleyprojects.com. Butler drafts the reply and a person sends it.

The land is his. The watch is Butler's.
