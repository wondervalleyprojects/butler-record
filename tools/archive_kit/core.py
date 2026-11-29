#!/usr/bin/env python3
"""archive_kit.core — the archive format and layout, shared by every parser.

This is the one contract every parser writes to and the reader/stats read from.
A parser turns a platform export into a pile of DOCS (one JSON per item) plus a
MANIFEST and an optional GRAPH — nothing else. Add a new platform by writing a
new parser module that emits this same shape; the reader, stats, and
archaeologist never learn a platform name.

Stdlib only. No network. Everything is a file on the person's own machine.

Provenance is load-bearing (the house style, ported from the corpus tools):
every doc says where it came from, when it was exported, and when it was
ingested. Memory that can't say where it came from is not memory we keep.
"""
from __future__ import annotations

import json
import re
import shutil
from dataclasses import dataclass, field, asdict
from datetime import date, datetime, timezone
from pathlib import Path

KIT_VERSION = "1.0"

# The kinds of thing a person's own archive can hold. Messages are opt-in only
# (other people's words live in them — the boundary), see parsers/instagram.py.
KINDS = ("post", "story", "reel", "comment", "message")


def now_iso() -> str:
    return date.today().isoformat()


def iso_from_ts(ts: int | float | None) -> str | None:
    """Unix epoch seconds -> ISO date-time (UTC), or None. Robust to ms."""
    if ts is None:
        return None
    try:
        ts = float(ts)
    except (TypeError, ValueError):
        return None
    if ts <= 0:
        return None
    # Some exports use milliseconds; anything past ~year 5000 is surely ms.
    if ts > 1e11:
        ts = ts / 1000.0
    try:
        return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def provenance_line(platform: str, exported: str | None, ingested: str | None = None) -> str:
    """The one line every doc carries. Honest about where memory came from."""
    ingested = ingested or now_iso()
    exp = f"requested {exported}" if exported else "export date unknown"
    return (
        f"{platform.capitalize()} export ({exp}), "
        f"ingested {ingested} by archive_kit — this is your own data, held on your own machine."
    )


@dataclass
class Doc:
    """One item in a life: a post, a story, a comment. The atom of the archive."""

    id: str
    kind: str
    timestamp: int | None            # unix epoch seconds, or None if undated
    text: str
    media: list[str] = field(default_factory=list)   # archive-relative paths
    provenance: str = ""
    extra: dict = field(default_factory=dict)         # place for platform crumbs

    @property
    def iso(self) -> str | None:
        return iso_from_ts(self.timestamp)

    def to_json(self) -> dict:
        d = asdict(self)
        d["iso"] = self.iso
        return d


class Archive:
    """The directory a parser fills and the reader/stats read.

    Layout:
        archive/
          docs/<id>.json      one Doc per item
          media/...           media copied out of the export, structure preserved
          manifest.json       counts, date range, graph summary, provenance
          graph.json          who-you-know (followers/following), if the export had it
          index.html          the reader (written by reader.py)
    """

    def __init__(self, root: str | Path):
        self.root = Path(root)
        self.docs_dir = self.root / "docs"
        self.media_dir = self.root / "media"
        self.manifest_path = self.root / "manifest.json"
        self.graph_path = self.root / "graph.json"
        self.export_date: str | None = None   # set by the parser

    # -- setup -----------------------------------------------------------
    def prepare(self) -> None:
        self.docs_dir.mkdir(parents=True, exist_ok=True)
        self.media_dir.mkdir(parents=True, exist_ok=True)

    # -- writing ---------------------------------------------------------
    def write_doc(self, doc: Doc) -> None:
        (self.docs_dir / f"{doc.id}.json").write_text(
            json.dumps(doc.to_json(), indent=2, ensure_ascii=False)
        )

    def copy_media(self, src: Path, rel_dest: str) -> str | None:
        """Copy one media file into archive/media/<rel_dest>. Returns the
        archive-relative path (media/<rel_dest>) or None if the source is gone."""
        if not src.exists() or not src.is_file():
            return None
        dest = self.media_dir / rel_dest
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists():
            shutil.copy2(src, dest)
        return str(Path("media") / rel_dest)

    def write_graph(self, graph: dict) -> None:
        self.graph_path.write_text(json.dumps(graph, indent=2, ensure_ascii=False))

    def write_manifest(self, manifest: dict) -> None:
        self.manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False))

    # -- reading ---------------------------------------------------------
    def load_docs(self) -> list[dict]:
        docs = []
        for f in sorted(self.docs_dir.glob("*.json")):
            try:
                docs.append(json.loads(f.read_text()))
            except (json.JSONDecodeError, OSError):
                continue
        # Sort by timestamp, undated last (as 0 -> but keep them at the end).
        docs.sort(key=lambda d: (d.get("timestamp") is None, d.get("timestamp") or 0))
        return docs

    def load_manifest(self) -> dict:
        if self.manifest_path.exists():
            return json.loads(self.manifest_path.read_text())
        return {}

    def load_graph(self) -> dict:
        if self.graph_path.exists():
            return json.loads(self.graph_path.read_text())
        return {}


def build_manifest(docs: list[Doc], platform: str, exported: str | None,
                   graph: dict | None = None) -> dict:
    """Summarize what a parse produced. Pure counting, no interpretation."""
    counts: dict[str, int] = {}
    dated = []
    media_total = 0
    for d in docs:
        counts[d.kind] = counts.get(d.kind, 0) + 1
        media_total += len(d.media)
        if d.timestamp:
            dated.append(d.timestamp)
    date_range = None
    if dated:
        date_range = [iso_from_ts(min(dated)), iso_from_ts(max(dated))]
    graph_summary = None
    if graph:
        graph_summary = {k: len(v) for k, v in graph.items()
                         if isinstance(v, list)}
    return {
        "kit_version": KIT_VERSION,
        "source_platform": platform,
        "export_requested": exported,
        "generated": now_iso(),
        "total_docs": len(docs),
        "counts": counts,
        "media_files": media_total,
        "date_range": date_range,
        "graph": graph_summary,
        "provenance": provenance_line(platform, exported),
    }


# -- small shared helpers parsers reuse ---------------------------------

def slugify(name: str, maxlen: int = 60) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")
    return s[:maxlen] or "item"


def fix_mojibake(s: str) -> str:
    """Instagram (and other Meta) JSON exports double-encode UTF-8 as latin-1.
    'Iâ€™m' should be 'I'm'. Reverse it when it round-trips cleanly; otherwise
    leave the string alone so we never corrupt already-correct text."""
    if not s:
        return s
    try:
        repaired = s.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s
    # Only accept the repair if it plausibly fixed mojibake (removed the
    # tell-tale 'Ã'/'â€' sequences) and didn't introduce replacement chars.
    if ("�" not in repaired) and (("Ã" in s or "â€" in s or "Â" in s)):
        return repaired
    return s
