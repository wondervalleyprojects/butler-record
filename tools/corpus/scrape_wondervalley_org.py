#!/usr/bin/env python3
"""The real corpus pull: wondervalley.org (Blogger) — ENTIRE archive via the
Blogger JSON feed. One request per 150 posts (a decade = ~10 requests total);
UA identifies us; full post text stored with provenance. Re-runnable (skips
existing). This is the community's own public record, held with respect:
corpus use is research/steward-knowledge only, never republication."""
import json, re, html, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "corpus" / "raw"; RAW.mkdir(parents=True, exist_ok=True)
UA = {"User-Agent": "WonderValleyUSA-steward-corpus (butler@wondervalleyprojects.com; respectful, ~1 req/2s)"}
BASE = "https://www.wondervalley.org/feeds/posts/default?alt=json&max-results=150&start-index="

def clean(h):
    h = re.sub(r"<(script|style)[\s\S]*?</\1>", " ", h)
    h = re.sub(r"<br\s*/?>|</p>|</div>", "\n", h)
    h = html.unescape(re.sub(r"<[^>]+>", " ", h))
    return re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", h)).strip()

def slug(t): return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")[:50] or "post"

total, idx = 0, 1
while True:
    req = urllib.request.Request(BASE + str(idx), headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        feed = json.load(r)["feed"]
    entries = feed.get("entry", [])
    if not entries: break
    for e in entries:
        title = e.get("title", {}).get("$t", "untitled")
        date = e.get("published", {}).get("$t", "")[:10]
        url = next((l["href"] for l in e.get("link", []) if l.get("rel") == "alternate"), "")
        body = clean(e.get("content", e.get("summary", {})).get("$t", ""))
        f = RAW / f"wvorg_{date}_{slug(title)}.md"
        if f.exists(): continue
        f.write_text(f"---\nsource: wondervalley.org\ntitle: {title!r}\ndate_published: {date}\nurl: {url}\nfetched: 2026-07-03\n---\n\n{body}\n")
        total += 1
    idx += len(entries)
    print(f"  ...{idx-1} posts walked, {total} new")
    time.sleep(2)
print(f"DONE: {total} new posts stored; corpus/raw now holds {len(list(RAW.glob('*.md')))} documents")
