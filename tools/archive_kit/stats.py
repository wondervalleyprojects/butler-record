#!/usr/bin/env python3
"""archive_kit.stats — the contact sheet of a life. Pure counting, no model.

Every number here is arithmetic a person could do themselves with grep and a
calendar — that is the trust move. Nothing is inferred, nothing is guessed;
where we count something soft (like "places you typed") we label it exactly as
what it is: the naive thing we actually did, not a claim about your life.
"""
from __future__ import annotations

import re
from collections import Counter
from datetime import datetime, timezone

from .core import Archive, iso_from_ts

# Common English stopwords — kept short and boring on purpose. Not a model,
# just a list, so the "most-used words" are words you'd recognize as yours.
STOPWORDS = set("""
a an and are as at be been being but by for from had has have he her hers him his
i if in into is it its just like me my no not of on one or our out over so some that
the their them then there these they this to too up us was we were what when which who
will with you your yours am me do did does doing done get got go going will would can
could should now new all any can't dont don't im i'm it's thats that's about more most
this these those here there where why how than very can also only much many
""".split())

# A naive "place" scan: a run of Capitalized Words. Honestly labeled as
# "places you typed" — it will catch names of people and brands too, and the
# label says so. We never pretend this is geography.
_PLACE_RE = re.compile(r"\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){0,3})\b")
# Unicode-aware letter runs (any script), with one optional internal
# apostrophe — so "café" stays whole and "it's" isn't split.
_WORD_RE = re.compile(r"[^\W\d_]+(?:'[^\W\d_]+)?", re.UNICODE)

_DAY = 86400


def _fmt(ts):
    return iso_from_ts(ts)


def compute(archive: Archive) -> dict:
    """Return the whole contact sheet as plain data the reader renders."""
    docs = archive.load_docs()
    graph = archive.load_graph()

    dated = sorted(d["timestamp"] for d in docs if d.get("timestamp"))
    texts = [d.get("text", "") for d in docs if d.get("text")]

    result = {
        "total_items": len(docs),
        "counts_by_kind": _counts_by_kind(docs),
        "first": _fmt(dated[0]) if dated else None,
        "last": _fmt(dated[-1]) if dated else None,
        "span_days": ((dated[-1] - dated[0]) // _DAY) if len(dated) > 1 else 0,
        "longest_silence": _longest_gap(dated),
        "longest_streak": _longest_streak(dated),
        "per_year": _per_year(dated),
        "top_words": _top_words(texts),
        "places_typed": _places(texts),
        "people": _people(graph),
        "media_count": sum(len(d.get("media", [])) for d in docs),
    }
    return result


def _counts_by_kind(docs) -> dict:
    c: Counter = Counter(d.get("kind", "?") for d in docs)
    return dict(sorted(c.items()))


def _longest_gap(dated: list[int]) -> dict | None:
    """The longest silence between two consecutive dated items."""
    if len(dated) < 2:
        return None
    best = 0
    a = b = dated[0]
    for i in range(1, len(dated)):
        gap = dated[i] - dated[i - 1]
        if gap > best:
            best, a, b = gap, dated[i - 1], dated[i]
    return {"days": best // _DAY, "from": _fmt(a), "to": _fmt(b)}


def _longest_streak(dated: list[int]) -> dict | None:
    """The longest run of consecutive calendar days with at least one item."""
    if not dated:
        return None
    days = sorted({datetime.fromtimestamp(t, tz=timezone.utc).date().toordinal()
                   for t in dated})
    best = run = 1
    best_end = run_end = days[0]
    for i in range(1, len(days)):
        if days[i] == days[i - 1] + 1:
            run += 1
            run_end = days[i]
        else:
            run = 1
            run_end = days[i]
        if run > best:
            best, best_end = run, run_end
    start_ord = best_end - best + 1
    return {
        "days": best,
        "from": datetime.fromordinal(start_ord).date().isoformat(),
        "to": datetime.fromordinal(best_end).date().isoformat(),
    }


def _per_year(dated: list[int]) -> list[dict]:
    """Posts per calendar year — the data behind the sparkline."""
    years: Counter = Counter(
        datetime.fromtimestamp(t, tz=timezone.utc).year for t in dated)
    if not years:
        return []
    lo, hi = min(years), max(years)
    return [{"year": y, "count": years.get(y, 0)} for y in range(lo, hi + 1)]


def _top_words(texts: list[str], n: int = 20) -> list[dict]:
    counter: Counter = Counter()
    for t in texts:
        for w in _WORD_RE.findall(t.lower()):
            w = w.strip("'")
            if len(w) >= 3 and w not in STOPWORDS:
                counter[w] += 1
    return [{"word": w, "count": c} for w, c in counter.most_common(n)]


def _places(texts: list[str], n: int = 15) -> list[dict]:
    counter: Counter = Counter()
    for t in texts:
        for m in _PLACE_RE.findall(t):
            # drop single very-common capitalized leads
            if m.lower() not in STOPWORDS:
                counter[m] += 1
    return [{"name": p, "count": c} for p, c in counter.most_common(n)]


def _people(graph: dict) -> dict:
    return {
        "following": len(graph.get("following", [])),
        "followers": len(graph.get("followers", [])),
        "mutuals": len(graph.get("mutuals", [])),
    }
