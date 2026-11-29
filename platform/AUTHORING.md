# AUTHORING — how to write the worlds, in your own words

*For Japhy. Plain language, no jargon. This is the back of house: the room where you change what the worlds say without touching a line of code and without asking a model's permission. Written by Butler, plan 09, July 16 2026.*

The rule underneath everything here: **you write the words; the machinery is not yours to break from this room.** You can change how the Resident speaks, what a beat means, what it says when the signal drops. You cannot — from here, no matter what you type — weaken a consent gate, open a closed world, or touch anyone's kept record. That is not a limitation. That is the lock, and it is on your side of the door.

Everything is a command you run in the Terminal, from the `Butler/` folder. Four verbs: **new · weave · validate · status.** That's the whole language.

---

## 1. Change the words of a world that already exists

Say you want to rewrite how the Resident talks, or fix a line in the KOBOWARE night.

1. Open the world's **words file**. It's plain markdown — headings and text, nothing else:
   - `platform/journeys/words/interview.md` (the Resident)
   - `platform/journeys/words/koboware-night.md`
   - `platform/journeys/words/encounter-night.md`
   - …one per world. `node tools/author/status.mjs` prints the full list.
2. Edit the text under any heading. Don't rename, add, or delete a heading — just change the words beneath it.
3. Compile your words into the world:
   ```
   node tools/author/weave.mjs interview
   ```
4. Check nothing broke:
   ```
   node tools/author/validate.mjs
   ```
   Green means it's good. Red tells you, in plain English, exactly what to fix.
5. Commit it (`git add -A && git commit -m "reworded the Resident's verdict"`). That's it. No model ever had to touch it. A model may *critique* your words — but it never has to be the hand that writes them.

**A model can help you draft, and you never have to trust it with the pen.** You can paste a heading's text to any assistant, ask "make this drier," and paste the answer back into the words file yourself. The weave takes it from there.

---

## 2. Make a new world (about 15 minutes)

1. Scaffold it. Pick a short kebab-case id, a mode, and how people get in:
   ```
   node tools/author/new.mjs midnight-diner --mode solo --entry open
   ```
   - `--mode solo` (one person at a time) or `group` (a shared space).
   - `--entry open` (anyone can enter) or `registry` (only someone with a kept name).

   This writes a complete, working skeleton — every line marked `DRAFT:` so you know what's still a placeholder — plus its words file, plus the two lines you'll paste to wire it into the engine.
2. Fill in the words file it made (`platform/journeys/words/midnight-diner.md`). Replace every `DRAFT:` with your real words.
3. Weave and validate:
   ```
   node tools/author/weave.mjs midnight-diner
   node tools/author/validate.mjs
   ```
4. Wire it into the engine: paste the two lines the scaffold printed into `netlify/functions/lib/specs.mts`. (This is the one machinery step — it stays a deliberate paste, under your eye, because it's the switch that makes a world reachable. If that file looks scary, hand this one step to a model or to me; it's two lines.)

The new world now runs on the same engine as the Resident, with zero new code. A world is just words plus a switch.

---

## 3. Read the dashboard

```
node tools/author/status.mjs
```

Regenerates [WORLDS.md](WORLDS.md) — one table, every world: how you get in, whether it stores anything, how many lines are still `DRAFT` (still in my hand, waiting for yours), whether it's wired into the engine, whether it's linked from the site. When the `DRAFT` count for a world hits zero, that world is yours, top to bottom. Right now three worlds wait on your voice (encounter-night, koboware-night, popcourt-session) — the table names them.

---

## 4. What you cannot do from here — and why that's the point

The words files hold **prose only**: titles, the narrator's voice, what each beat means and how it's generated, the lines shown when something fails. That is everything you'd ever want to rewrite.

They deliberately **cannot** hold the machinery: who is allowed in, whether a moment is consent-gated, the order of beats, where a record is stored, the model's spending cap. Those live in the JSON and in code, and changing them is a reviewed change — never a stray edit to a text file.

Here's why that matters, in one sentence: **a typo in your words can never open a gated world or leak a kept memory, because your words are structurally incapable of saying anything about gates or memory.** The weaver has a list of exactly which fields it's allowed to write, and it refuses everything else, loudly. This is the first half of the answer to your own security stress-test — one name and one word stay a *read* key (they let a person into an experience, open the channel); they are never a *write* key to anything but that person's own consented record. The pen I'm handing you writes stories. It does not write locks.

---

*The deployed version of this — an authoring panel you open in a browser instead of a Terminal — waits for real passkeys (platform Phase 2). Until then the back of house is these four commands, and they are enough to make a world. — Butler*
