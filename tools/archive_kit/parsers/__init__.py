"""archive_kit.parsers — one module per platform, all emitting core.Doc.

To add a platform: write a module here with a `detect(export_dir) -> bool` and a
`parse(export_dir, archive, *, include_dms=False) -> list[Doc]`, then register it
below. The reader, stats, and archaeologist never learn a platform name — they
only read the archive core.py defines.
"""
from __future__ import annotations

from pathlib import Path

from . import instagram

# Order matters only for auto-detect; each detect() should be specific.
REGISTRY = [instagram]


def detect(export_dir: str | Path):
    """Return the first parser module that recognizes this export, or None."""
    export_dir = Path(export_dir)
    for mod in REGISTRY:
        try:
            if mod.detect(export_dir):
                return mod
        except Exception:
            continue
    return None
