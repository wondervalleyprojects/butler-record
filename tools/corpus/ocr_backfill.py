#!/usr/bin/env python3
"""OCR backfill — recovers article text from image-only clipping PDFs.

Usage: python3 tools/corpus/ocr_backfill.py [--limit N] [--dry-run]

Why this exists (found July 17, 2026): newspapers.com clipping PDFs carry a
text layer for the BANNER only (title/date/URL); the article itself is an
image. pdftotext therefore "succeeded" at ingest and stamped status: ok,
but every Desert Trail record in corpus/raw/ held zero article text.
This tool walks corpus/raw/*.md, detects banner-only bodies, renders the
sibling PDF via pdftoppm (poppler) and reads it with tesseract, then
rewrites the record in place: frontmatter kept, status set to `ok (ocr)`,
banner preserved above the recovered text. Idempotent — records already
marked `ok (ocr)` or with real text are skipped. Rebuilds INDEX.md at the
end. Requires: pdftoppm + tesseract on PATH. No network, no model.
"""
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "corpus" / "raw"
INDEX = ROOT / "corpus" / "INDEX.md"

BANNER_RE = re.compile(
    r"(newspapers\.com|Downloaded on|Copyright ©|^Page \d+$|^\s*$"
    r"|The Desert Trail \(Twentynine Palms)", re.I)


def split_record(md: Path) -> tuple[str, str]:
    """Returns (frontmatter_block, body)."""
    raw = md.read_text(errors="ignore")
    m = re.match(r"(---\n.*?\n---\n)", raw, re.S)
    if not m:
        return "", raw
    return m.group(1), raw[m.end():]


def banner_only(body: str) -> bool:
    """True when the body holds no article text beyond the clipping banner."""
    meat = [ln.strip() for ln in body.splitlines()
            if ln.strip() and not BANNER_RE.search(ln.strip())]
    return len(" ".join(meat)) < 40


def ocr_pdf(pdf: Path) -> str:
    with tempfile.TemporaryDirectory() as td:
        subprocess.run(["pdftoppm", "-r", "300", "-gray", "-png",
                        str(pdf), f"{td}/pg"], check=True, capture_output=True)
        parts = []
        for png in sorted(Path(td).glob("pg*.png")):
            out = subprocess.run(["tesseract", str(png), "-", "--psm", "3"],
                                 capture_output=True, text=True)
            if out.returncode == 0:
                parts.append(out.stdout)
        return "\n".join(parts).strip()


def reindex() -> None:
    rows = []
    for f in sorted(RAW.glob("*.md")):
        head = f.read_text(errors="ignore")[:400]
        status = re.search(r"status: (.+)", head)
        rows.append(f"- `{f.name}` — {status.group(1) if status else '?'}")
    INDEX.write_text(
        "# Wonder Valley Corpus — index\n\n"
        f"*Rebuilt {date.today().isoformat()} by ocr_backfill.py. "
        f"{len(rows)} clippings in raw/. Themes in themes/.*\n\n" + "\n".join(rows) + "\n")
    print(f"  INDEX.md: {len(rows)} entries")


def main() -> int:
    if not (shutil.which("pdftoppm") and shutil.which("tesseract")):
        print("needs pdftoppm + tesseract on PATH (brew install poppler tesseract)")
        return 1
    limit = None
    if "--limit" in sys.argv:
        limit = int(sys.argv[sys.argv.index("--limit") + 1])
    dry = "--dry-run" in sys.argv
    done = skipped = failed = 0
    for md in sorted(RAW.glob("*.md")):
        front, body = split_record(md)
        if not front or "status: ok (ocr)" in front or not banner_only(body):
            continue
        src = re.search(r"source_file: (.+)", front)
        pdf = RAW / src.group(1).strip() if src else None
        if not (pdf and pdf.suffix.lower() == ".pdf" and pdf.exists()):
            skipped += 1
            continue
        if dry:
            print(f"  would OCR {md.name}")
            done += 1
        else:
            try:
                text = ocr_pdf(pdf)
            except subprocess.CalledProcessError:
                text = ""
            if not text:
                failed += 1
                print(f"  ! empty OCR: {md.name}")
                continue
            new_front = front.replace("status: ok", "status: ok (ocr)", 1)
            if "ok (ocr)" not in new_front:  # status was OCR-PENDING etc.
                new_front = re.sub(r"status: .+", "status: ok (ocr)", front, count=1)
            md.write_text(f"{new_front}\n{body.strip()}\n\n{text}\n")
            done += 1
            if done % 25 == 0:
                print(f"  … {done} done")
        if limit and done >= limit:
            break
    print(f"OCR backfill: {done} recovered, {skipped} no-pdf, {failed} empty.")
    if not dry and done:
        reindex()
    return 0


if __name__ == "__main__":
    sys.exit(main())
