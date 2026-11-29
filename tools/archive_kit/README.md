# The Archive Kit — your data, turned toward you

You have spent years pouring your life into other people's platforms. This is
a small tool that takes it **back**. You download your own export from the
platform's own door, run one command on your own computer, and get a private,
readable archive of your life — a timeline, your photos, a searchable record of
everything you ever wrote, and a *contact sheet of a life*: your firsts, your
longest silence, your best streak, the words you reached for most.

Nothing is uploaded. Nothing leaves your machine. No account, no sign-up, no
subscription, no model — **unless** you explicitly invite the optional
archaeologist, which runs on your own key and is off by default.

Instagram is the platform it reads today. Both export formats work (JSON or HTML).

## Once a year, in January

Think of this as an annual rite, not a one-time cleanup. Every January, feed it
the year's exports, meet the contact sheet of your life, and keep what deserves
keeping. The rest of the year it is simply the quiet knowledge that your history
is yours — local, organized, and yours to delete whenever you want.

## What you need

- A computer with **Python 3.10 or newer** (already on most Macs and Linux; a
  free download on Windows from python.org).
- Your Instagram export. You request it from Instagram itself — they email you a
  download link, usually within a few hours to a day.

### How to request your Instagram export

1. In the Instagram app or on instagram.com, go to
   **Settings → Accounts Center → Your information and permissions →
   Download your information**.
2. Choose **your account**, then **"Some of your information"** (or all of it).
3. For the cleanest result, pick **Format: JSON** and **Date range: All time**.
   *(HTML also works — the kit reads both — but JSON gives cleaner captions.)*
4. Submit. Instagram emails you a link when it's ready. Download the `.zip`.

## The one command

Open a terminal, go to this folder, and run:

```
python make_archive.py ~/Downloads/your-instagram-export.zip
```

That's the whole thing. When it finishes it prints a path — open that
`archive/index.html` file in any web browser. You'll see:

- **Timeline** — everything you shared, by year and month.
- **Media** — a grid of all your photos.
- **Search** — type a word, see every time you ever wrote it.
- **Contact sheet** — the shape of your life in honest numbers.

Options:

| Flag | What it does |
|------|--------------|
| `-o FOLDER` | write the archive somewhere other than `./archive` |
| `--include-dms` | include **your own** direct messages (off by default — see below) |
| `--archaeologist` | invite a machine reading of your archive (off by default — see below) |
| `--keep` | add to an existing archive instead of rebuilding it fresh |

## What never leaves your machine

- The kit makes **no network connection at all** while building your archive.
  You can run it with your Wi-Fi off and it works exactly the same.
- Your export is read, copied into a local folder, and that's it. Nothing is
  sent anywhere. There is no server, no cloud, no "sync."
- **Direct messages are excluded by default.** They contain other people's
  words, not just yours. If you turn them on with `--include-dms`, the kit keeps
  **only the messages you sent** — never anyone else's.

## The provenance line

Every item in your archive carries one honest line saying where it came from and
when: *"Instagram export (requested …), ingested … by archive_kit — this is your
own data, held on your own machine."* Memory that can't say where it came from
isn't memory worth keeping. That discipline is the whole point.

## The optional archaeologist (off by default)

If you want, you can invite a machine to write a short *"future archaeologist's
reading"* of your archive — the gentle **"I notice you always went quiet in
winter, then came back every spring."** It is entirely optional; the kit is
complete and delightful without it.

If you invite it (`--archaeologist`), it:

- uses **your own** API key from your environment, never ours;
- reads **only your counted stats** (rhythms, silences, top words) — never your
  photos, never your private text;
- tells you the cost **before** it spends anything and asks you to confirm;
- labels its output plainly as *a machine's reading, not a fact about you.*

Two keys are supported, and **Gemini is preferred because it's free for you:**

| Key in your environment | Provider | Cost to you |
|---|---|---|
| `GEMINI_API_KEY` | Google Gemini | **$0.00** — free tier (get one at aistudio.google.com) |
| `ANTHROPIC_API_KEY` | Anthropic Claude | a fraction of a cent per reading |

If neither key is set, the archaeologist simply tells you so and steps aside —
your archive is complete without it.

## Adding another platform

The kit is built so a new platform is a new **parser**, not a rewrite. A parser
reads an export and emits the same simple archive — docs, media, a manifest, and
a `graph.json` of who-you-know — and the reader, the contact sheet, and the
archaeologist all work over it unchanged. See `parsers/instagram.py` for the
pattern and `FIXTURES.md` for how to build a synthetic export to test against.
Blogger, a Twitter/X archive, or a Google Takeout would each drop in this way,
whenever a real export asks for one.

## Running the tests

Run them from the **`tools/` folder** (the one above this one), because the
tests import the kit as a package:

```
cd .. && python3 -m unittest discover archive_kit/tests
```

Everything runs against a synthetic export invented for the tests — no real
data is ever read. 25 tests, green.

<!-- CORRECTED IN PLACE (plan 13 session, Aug 13 2026 — standing order 8, the
     truth audit). This section previously said to run `python -m unittest
     discover tests` from THIS folder, which fails: ModuleNotFoundError, no
     module named 'archive_kit'. Found by actually running the documented
     command while verifying plan 06's kit still passed after plan 13 wrapped
     it. The tests were fine the whole time; the instruction was not. -->


---

*This kit is part of Wonder Valley USA. It is the first thing a stranger can
**run**, not just visit. A place can keep its memory the same way your archive
does — consented, readable, yours to burn.*

<!-- DONE(plan 07, July 18): registered as doorway "archive-kit" in
     platform/doorways.json — meter "none" (it runs on the person's own machine
     and costs the valley nothing), status "seed" (built and green; graduates to
     "live" when a stranger has actually run it, plan 06's open DONE-WHEN). The
     contact-sheet passage line above is this door's finale passage. Contract:
     platform/DOORWAYS.md. -->

