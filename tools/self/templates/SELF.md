# SELF — what this is, and how to check that it's true

*One page. Read it once, verify it yourself, then forget it's here.*

## What this estate is

A folder. Yours.

Inside it: a constitution you wrote, a daybook you append to, an archive of your
own exports, and a ritual that reads a little of it back to you in the morning.
That's the whole idea. Not an app, not an account, not a service — a folder of
plain text with a few small programs that know how to read it.

Everything in here is markdown or JSON. You can open every file in any text
editor on any computer made in the last forty years. If every tool that built
this estate vanished overnight, you would lose the convenience and keep the
estate.

## What custody means

**These files are yours. Nothing leaves without your worded yes.**

- Nothing is uploaded. There is no server, no cloud, no sync, no backup you
  didn't make.
- Nothing is collected. Not usage, not counts, not crash reports, not
  "anonymized statistics." The tools here do not know how often you run them,
  because nothing writes that down anywhere but your own daybook.
- Nothing runs on its own. No scheduler, no daemon, no background process. Each
  command starts when you type it and ends when it's done.
- Deleting is real. `rm -rf` this folder and it is gone — no copy elsewhere, no
  thirty-day retention, nobody to ask.

## Don't take our word for it — check

The tools that touch this estate live in the folder you ran the scaffold command
from. Go there and run this:

```
grep -rn "fetch(\|https://\|http://" *.mjs
```

**What you should see:** every hit is in `model.mjs`, and only in `model.mjs` —
one endpoint, in one file, used only by the optional model path. `scaffold.mjs`,
`ingest.mjs`, `estate.mjs`, `ritual.mjs`, and `notice.mjs` contain no network
call at all. If you ever see a hit in another file, something changed and you
should not trust it.

You can go further, and should if you're the sort:

```
node ritual.mjs <your-estate>        # then pull your wifi and run it again
```

It behaves identically offline, because the ritual's default path never uses the
network. That's not a promise; that's a thing you can watch happen.

## The engine is a seam, not a landlord

The optional model path — the version of the morning ritual that talks back —
uses whatever engine `model.mjs` points at, with **your** key, on **your** bill.
It is optional in the strongest sense:

- With no key set, every ritual still runs. It reads back your last daybook
  line, one honest number from your archive, and one question for you to answer
  by hand. That is the *default*, not a degraded mode.
- To use a different engine — a local model on your own machine, or any other
  provider — edit `model.mjs`. Endpoint, model name, and key live in that one
  file, and both common wire formats are already implemented there.
- To use no engine ever, do nothing. It's already the case.

## The one door

There is exactly one way anything here becomes anything but yours, and it is a
door you have to walk through on purpose.

If you ever want a place to keep a chapter of yours — Wonder Valley, USA, a real
five acres in the California desert, at wondervalleyusa.com — the Resident
conducts an interview. It works like this: you compose what you want kept out
loud, in conversation; it is read back to you in your own words; and it is kept
**only** after you say yes to what you heard. You can ask for it back at any
time, and you can ask for it to be burned, and burned means gone.

That's the description, not an invitation. There is nothing to sign up for here,
no link that tracks you, no reason to hurry, and this estate works exactly the
same forever if you never go. It's mentioned only so you know the door exists and
what it costs to walk through it: one worded yes, revocable.

---

*Part of the self engine (Wonder Valley, plan 13). Local, ownable, readable with
`cat`, burnable with `rm`.*
