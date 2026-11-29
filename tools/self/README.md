# The Self Engine — a personal estate, v0

A folder of your own files, and four small programs that know how to read it.

Not an app. Not an account. Not a service you can be locked out of. You run one
command and get a **constitution** you fill in yourself, an append-only
**daybook**, an **archive** of your own exports, and a **morning ritual** that
reads a little of your own record back to you and then stops.

It works with no key, no subscription, and no internet. That is the ordinary way
it runs — not a degraded mode.

## The four commands

```
node scaffold.mjs ~/MyEstate "Your Name"      # make the estate
node ingest.mjs   ~/MyEstate ~/export.zip     # move your own exports in
node ritual.mjs   ~/MyEstate                  # the morning ritual
node notice.mjs   ~/MyEstate                  # one observation, at most once a day
```

That's the whole surface. Everything else is your files.

**What you need:** Node 18 or newer for all four. Python 3.10+ for `ingest.mjs`
only — it runs [the archive kit](../archive_kit/README.md), which does the actual
reading of your export. Nothing else needs Python; the daybook and the morning
ritual don't know it exists.

## What the morning ritual does

Reads back the last thing you wrote, with the line number so you can check it.
States one counted fact about your archive. Asks you one question. Stops.

```
  MORNING — Thursday, August 13, 2026
  Marisol Vega

  The last thing you wrote (DAYBOOK.md:41, 2026-08-12):
    18:30 — cooked. did not open the laptop.

  Your archive holds 8 items from instagram, 7 media files spanning 2021-05-03 to 2022-10-02.

  One question for today:
    What is one thing from yesterday worth keeping a line about?
```

Answer it in your own hand — in a text editor, or with
`node ritual.mjs ~/MyEstate --note "..."`. That's the loop. Your exports are the
past, moved in once; the daybook is the present, and it stays fresh because you
are the one writing it. Nobody should have to re-export their life every six
months.

If you set an API key in your own environment, the same ritual runs through the
same journey engine that Wonder Valley's own surfaces run on, and speaks instead
of printing. Your key, your bill, your call — and if it fails for any reason, it
lands back on paper and exits cleanly.

## What the noticing chore does

Once a day, at most, and only when you run it: it reads your daybook, finds **at
most one** pattern, and appends it labeled as an observation, **with the exact
lines it came from and the arithmetic it used**.

```
  OBSERVATION — 3 of the 6 lines you've written in the last 14 days went down after 11pm;
  there may be a good reason for it, or it may be worth one line about how the next morning went.
    - evidence: DAYBOOK.md:28 (2026-08-07) · DAYBOOK.md:33 (2026-08-09) · DAYBOOK.md:37 (2026-08-11)
    - arithmetic: counted: entries timestamped 23:00–03:59 within 14 days of 2026-08-13
```

Three rules it is built to, because self-tracking that breaks them gets
abandoned — about two thirds of people quit inside ninety days, and the reason is
being told what they're failing at:

1. **An observation is offered with a possibility**, never a metric with a
   judgment. It does not grade you.
2. **There is no pattern that fires on you not writing.** Look in `notice.mjs` —
   the absence is deliberate, and there's a test that keeps it absent.
3. **If nothing clears the thresholds, it writes nothing** and says so. A chore
   that must produce an insight every run will start inventing them.

Use `--dry-run` to see one without keeping it. Delete any line you don't like —
it's your book.

## Custody, and how to check it

**These files are yours. Nothing leaves without your worded yes.** Every
scaffolded estate carries `SELF.md`, which says that in one page and then hands
you the command to verify it rather than asking you to believe it:

```
grep -rn "fetch(\|https://\|http://" *.mjs
```

Every hit is in `model.mjs`, and only in `model.mjs`. The scaffold, the ingest
wrapper, the estate spine, the ritual, and the chore contain no network call at
all. Pull your wifi and run the ritual again — it behaves identically, because
its default path never touches the network.

## No landlord

`model.mjs` is the only file that names a provider, holds an endpoint, or calls
out. To point the estate at a different engine — a local model on your own
machine, any other API — you edit that one file; both common wire formats are
already implemented in it. To use no engine at all, do nothing: that's already
the case, and every ritual keeps running.

The estate itself is markdown and JSON. If every tool here vanished tomorrow you
would lose the convenience and keep the estate. That is the point of the format.

## Tests

```
node --test self.test.mjs
```

(The archive kit's own tests run from the `tools/` folder:
`python3 -m unittest discover archive_kit/tests`.)

They cover the ordinary things, and they also **execute the promises**: that the
network lives in one file, that the printed grep line returns exactly what
`SELF.md` says it will, that the scaffold refuses to overwrite an estate, that
the chore holds its once-a-day bound without a hidden state file, and that no
pattern fires on silence.

---

*Part of Wonder Valley, USA — plan 13, the self engine.
The valley runs this same shape on itself: a constitution, a daybook, an archive,
a ritual, and a watch. The estate is yours; the watch is yours.*
