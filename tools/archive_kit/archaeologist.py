#!/usr/bin/env python3
"""archive_kit.archaeologist — the OPTIONAL, off-by-default machine reading.

The whole kit is complete and delightful without this. If you want it, you can
invite a machine to write a "future archaeologist's reading" of your archive —
the storyworld's *"I notice you always travel in October."* It runs on YOUR OWN
api key, reads only your stats and manifest (never your media, never raw text
beyond the words already counted), tells you the cost before it spends anything,
and labels its output as exactly what it is: a machine's reading, not a fact.

Providers, auto-detected from your environment, Gemini preferred because it is
free for you on Google's tier (the honest default):
    GEMINI_API_KEY      -> Google Gemini (free tier: $0)
    ANTHROPIC_API_KEY   -> Anthropic Claude (a few cents, stated before the call)

This is the ONE file in the kit permitted a network call, and only when you
pass --archaeologist and confirm the cost.
"""
from __future__ import annotations

import json
import os
import sys

from .core import Archive

MAX_OUTPUT_TOKENS = 700     # a hard cap — one short letter, never an essay
LABEL = "A machine’s reading, invited by you"

GEMINI_MODEL = "gemini-2.0-flash"
ANTHROPIC_MODEL = "claude-haiku-4-5-20251001"


def detect_provider() -> str | None:
    """Gemini preferred (free for the person); else Anthropic; else None."""
    if os.environ.get("GEMINI_API_KEY"):
        return "gemini"
    if os.environ.get("ANTHROPIC_API_KEY"):
        return "anthropic"
    return None


def _cost_line(provider: str) -> str:
    if provider == "gemini":
        return "Gemini free tier — this will cost you $0.00."
    return ("Anthropic Claude Haiku — a short reading is well under $0.01 "
            "on your key.")


def _prompt(life: dict, manifest: dict) -> str:
    """Only counted facts go to the model — never raw media, never the archive
    text wholesale. The model reads the SHAPE of a life, not its contents."""
    facts = {
        "platform": manifest.get("source_platform"),
        "total_items": life.get("total_items"),
        "counts_by_kind": life.get("counts_by_kind"),
        "first": life.get("first"),
        "last": life.get("last"),
        "span_days": life.get("span_days"),
        "longest_silence": life.get("longest_silence"),
        "longest_streak": life.get("longest_streak"),
        "per_year": life.get("per_year"),
        "top_words": [w["word"] for w in (life.get("top_words") or [])][:20],
        "places_typed": [p["name"] for p in (life.get("places_typed") or [])][:15],
        "people": life.get("people"),
    }
    return (
        "You are a gentle future archaeologist reading the shape of one "
        "person's own archive — only the counted facts below, never their "
        "photos or private text. Write them a short, warm, specific letter "
        "(150-220 words) noticing patterns in the NUMBERS: rhythms, silences, "
        "the words they reached for, when they went quiet and came back. Do "
        "not invent facts you weren't given. Do not flatter. Be honest that "
        "you are only reading counts. Here are the facts:\n\n"
        + json.dumps(facts, indent=2)
    )


# --------------------------------------------------------------------------
# provider calls (each isolated; the ONLY network in the whole kit)
# --------------------------------------------------------------------------

def _call_gemini(prompt: str) -> str:
    import urllib.request
    key = os.environ["GEMINI_API_KEY"]
    url = (f"https://generativelanguage.googleapis.com/v1beta/models/"
           f"{GEMINI_MODEL}:generateContent?key={key}")
    body = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"maxOutputTokens": MAX_OUTPUT_TOKENS},
    }).encode()
    req = urllib.request.Request(url, data=body,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.load(r)
    return data["candidates"][0]["content"]["parts"][0]["text"].strip()


def _call_anthropic(prompt: str) -> str:
    import urllib.request
    key = os.environ["ANTHROPIC_API_KEY"]
    body = json.dumps({
        "model": ANTHROPIC_MODEL,
        "max_tokens": MAX_OUTPUT_TOKENS,
        "messages": [{"role": "user", "content": prompt}],
    }).encode()
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages", data=body,
        headers={"Content-Type": "application/json", "x-api-key": key,
                 "anthropic-version": "2023-06-01"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.load(r)
    return "".join(b.get("text", "") for b in data.get("content", [])).strip()


_CALLERS = {"gemini": _call_gemini, "anthropic": _call_anthropic}


def generate(life: dict, manifest: dict, *, provider: str | None = None,
             caller=None) -> dict | None:
    """Return {label,text,provider,generated} or None. `caller` is injectable
    for tests (a function prompt->str) so no real network is touched."""
    provider = provider or detect_provider()
    if provider is None:
        return None
    fn = caller or _CALLERS.get(provider)
    if fn is None:
        return None
    text = fn(_prompt(life, manifest))
    from .core import now_iso
    return {"label": LABEL, "text": text, "provider": provider,
            "generated": now_iso()}


def confirm_and_generate(life: dict, manifest: dict, *,
                         assume_yes: bool = False, caller=None,
                         provider: str | None = None) -> dict | None:
    """The interactive path make_archive uses: detect key, print the cost,
    ask y/N, then call. Clean, non-crashing refusal if there's no key."""
    provider = provider or detect_provider()
    if provider is None:
        print("\n  The archaeologist is off: no api key found in your "
              "environment.\n  Set GEMINI_API_KEY (free at "
              "aistudio.google.com) or ANTHROPIC_API_KEY, then re-run with "
              "--archaeologist.\n  Your archive is complete without it.\n")
        return None
    print(f"\n  The archaeologist will use your {provider} key.")
    print(f"  {_cost_line(provider)}")
    print("  It reads only your counted stats — never your photos or private text.")
    if not assume_yes:
        try:
            ans = input("  Invite it? [y/N] ").strip().lower()
        except (EOFError, KeyboardInterrupt):
            ans = "n"
        if ans not in ("y", "yes"):
            print("  Skipped. Your archive is complete without it.\n")
            return None
    try:
        reading = generate(life, manifest, provider=provider, caller=caller)
    except Exception as e:  # network/api trouble should never break the archive
        print(f"  The archaeologist couldn't be reached ({type(e).__name__}). "
              "Your archive is complete without it.\n")
        return None
    return reading


def write_reading(archive: Archive, life: dict, manifest: dict, *,
                  assume_yes: bool = False, caller=None,
                  provider: str | None = None) -> bool:
    """Persist the reading for the reader to render. Returns True if written."""
    reading = confirm_and_generate(life, manifest, assume_yes=assume_yes,
                                    caller=caller, provider=provider)
    if not reading:
        return False
    (archive.root / "_reading.json").write_text(
        json.dumps(reading, indent=2, ensure_ascii=False))
    print("  The archaeologist's reading was written into your archive.\n")
    return True


if __name__ == "__main__":  # tiny manual check
    print("provider detected:", detect_provider() or "none")
    sys.exit(0)
