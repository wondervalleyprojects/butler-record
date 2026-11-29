#!/usr/bin/env python3
"""Corpus ingest — batches Japhy's newspaper clippings into the corpus.

Usage: python3 tools/corpus/ingest.py
Takes everything in corpus/inbox/ (pdf, txt, md, jpg/png), creates one
provenance-stamped file per clipping in corpus/raw/, rebuilds corpus/INDEX.md.
Text extraction: .txt/.md verbatim; .pdf via pdftotext if installed; images
are catalogued with text="" and flagged OCR-PENDING (a session or patrol
fills them in — or save clippings as PDF from newspapers.com, which keeps
the text layer). No network, no model, no dependencies beyond stdlib.
"""
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INBOX, RAW = ROOT / "corpus" / "inbox", ROOT / "corpus" / "raw"
INDEX = ROOT / "corpus" / "INDEX.md"


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s[:60] or "clipping"


def extract_text(p: Path) -> tuple[str, str]:
    """Returns (text, status)."""
    if p.suffix.lower() in {".txt", ".md"}:
        return p.read_text(errors="ignore"), "ok"
    if p.suffix.lower() == ".pdf":
        if shutil.which("pdftotext"):
            out = subprocess.run(["pdftotext", "-layout", str(p), "-"],
                                 capture_output=True, text=True)
            if out.returncode == 0 and out.stdout.strip():
                return out.stdout, "ok"
        return "", "OCR-PENDING (pdftotext missing or empty)"
    if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".tif", ".tiff"}:
        return "", "OCR-PENDING (image)"
    return "", f"unsupported ({p.suffix})"


def ingest() -> int:
    RAW.mkdir(parents=True, exist_ok=True)
    INBOX.mkdir(parents=True, exist_ok=True)
    n = 0
    for p in sorted(INBOX.iterdir()):
        if p.name.startswith(".") or p.is_dir():
            continue
        text, status = extract_text(p)
        stamp = date.today().isoformat()
        dest_md = RAW / f"{stamp}_{slugify(p.stem)}.md"
        i = 1
        while dest_md.exists():
            i += 1
            dest_md = RAW / f"{stamp}_{slugify(p.stem)}-{i}.md"
        keep = RAW / dest_md.with_suffix(p.suffix.lower()).name
        shutil.move(str(p), keep)  # original preserved beside its record
        dest_md.write_text(
            f"---\ningested: {stamp}\nsource_file: {keep.name}\n"
            f"status: {status}\npaper: UNKNOWN (fill in)\ndate_published: UNKNOWN\n"
            f"search_term: UNKNOWN\n---\n\n{text.strip()}\n"
        )
        n += 1
        print(f"  + {dest_md.name} [{status}]")
    return n


def reindex() -> None:
    rows = []
    for f in sorted(RAW.glob("*.md")):
        head = f.read_text(errors="ignore")[:400]
        status = re.search(r"status: (.+)", head)
        rows.append(f"- `{f.name}` — {status.group(1) if status else '?'}")
    INDEX.write_text(
        "# Wonder Valley Corpus — index\n\n"
        f"*Rebuilt {date.today().isoformat()} by ingest.py. "
        f"{len(rows)} clippings in raw/. Themes in themes/.*\n\n" + "\n".join(rows) + "\n"
    )
    print(f"  INDEX.md: {len(rows)} entries")


if __name__ == "__main__":
    print("corpus ingest:")
    count = ingest()
    reindex()
    print(f"done — {count} new clipping(s).")
    sys.exit(0)
