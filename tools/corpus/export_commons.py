#!/usr/bin/env python3
"""COMMONS EXPORT — the corpus side of the commons (plan 10, task 2).

A neighbor's consented, citeable testimony lives in the registry (blobs). This
tool is the seam to the corpus (the repo): it pulls the provenance JSON from the
patrol-only endpoint `/api/commons/export` and stamps one file per testimony into
`corpus/raw/commons/`, so a theme can cite a named neighbor's word.

TWO HALVES OF THE BURN CASCADE. Registry-side, erasing a member's record already
removes their testimony from every live surface (dawn, the public page read the
records directly) and the endpoint stops returning it. Corpus-side is THIS tool:
  * a full run withdraws any teller whose testimony is no longer in the export
    (they burned) — reconciled against `.index.json`;
  * `--withdraw <slug>` withdraws one teller's files on demand.
Because `corpus/raw/commons/` is git-ignored, a withdrawal truly reaches zero.

PRIVACY. The endpoint never returns `private`-cited testimony and never returns a
`neighbor`-cited teller's real name — only the redacted attribution. This tool
writes only what the endpoint hands it. `<slug>` is a non-identifying hash prefix.

USAGE
  python3 tools/corpus/export_commons.py                 # pull + stamp + reconcile
  python3 tools/corpus/export_commons.py --from-json f    # stamp from a saved dump (offline/probe)
  python3 tools/corpus/export_commons.py --withdraw SLUG  # burn one teller's corpus files
  python3 tools/corpus/export_commons.py --dry-run        # show what would change

ENV
  COMMONS_EXPORT_BASE   API base (default http://localhost:8888)
  COMMONS_EXPORT_TOKEN  the x-commons-export token (must match the site's env)
"""
import argparse
import json
import os
import sys
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "corpus" / "raw" / "commons"
INDEX = OUT / ".index.json"
BASE = os.environ.get("COMMONS_EXPORT_BASE", "http://localhost:8888")
TOKEN = os.environ.get("COMMONS_EXPORT_TOKEN", "")


def load_index() -> dict:
    if INDEX.exists():
        try:
            return json.loads(INDEX.read_text())
        except Exception:
            return {}
    return {}


def save_index(idx: dict, dry: bool) -> None:
    if dry:
        return
    OUT.mkdir(parents=True, exist_ok=True)
    INDEX.write_text(json.dumps(idx, indent=2, sort_keys=True) + "\n")


def fetch_rows() -> list:
    """Pull the provenance rows from the patrol-only endpoint."""
    if not TOKEN:
        sys.exit("COMMONS_EXPORT_TOKEN is unset — the export endpoint is patrol-gated. "
                 "Set it to the site's COMMONS_EXPORT env value, or use --from-json.")
    req = urllib.request.Request(
        f"{BASE}/api/commons/export",
        headers={"x-commons-export": TOKEN, "User-Agent": "wvusa-commons-export"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        payload = json.loads(r.read().decode("utf-8"))
    return payload.get("rows", [])


def filename(row: dict) -> str:
    return f"{row['date']}_{row['slug']}_{row['n']}.md"


def render(row: dict) -> str:
    """One testimony, stamped with provenance frontmatter (ruling e). Kept
    verbatim in the teller's voice; the frontmatter records their consent."""
    fm = [
        "---",
        "source: commons",
        "journey: commons",
        f"attribution: {json.dumps(row['attribution'])}",
        f"cite_as: {row['cite_as']}",
        f"dawn_consent: {str(bool(row.get('dawn'))).lower()}",
        f"how_known: {json.dumps(row.get('how_known', ''))}",
        f"testimony_date: {row['date']}",
        f"exported: {datetime.now(timezone.utc).date().isoformat()}",
        "note: a Wonder Valley neighbor's testimony, kept verbatim with consent; "
        "cite as attributed, never wholesale.",
        "---",
        "",
        row["entry"].strip(),
        "",
    ]
    return "\n".join(fm)


def withdraw_slug(idx: dict, slug: str, dry: bool) -> int:
    """Erase one teller's corpus files and their index entry."""
    n = 0
    for fname in idx.get(slug, []):
        p = OUT / fname
        if p.exists():
            print(f"  withdraw {fname}")
            if not dry:
                p.unlink()
            n += 1
    if slug in idx and not dry:
        del idx[slug]
    return n


def main() -> None:
    ap = argparse.ArgumentParser(description="Export consented commons testimony to the corpus.")
    ap.add_argument("--from-json", help="read rows from a saved JSON dump instead of the endpoint")
    ap.add_argument("--withdraw", metavar="SLUG", help="withdraw one teller's corpus files, then exit")
    ap.add_argument("--dry-run", action="store_true", help="show changes without writing")
    args = ap.parse_args()

    idx = load_index()

    if args.withdraw:
        n = withdraw_slug(idx, args.withdraw, args.dry_run)
        save_index(idx, args.dry_run)
        print(f"withdrew {n} file(s) for {args.withdraw}.")
        return

    # Pull the rows.
    if args.from_json:
        payload = json.loads(Path(args.from_json).read_text())
        rows = payload.get("rows", payload) if isinstance(payload, dict) else payload
    else:
        rows = fetch_rows()

    OUT.mkdir(parents=True, exist_ok=True)
    new_idx: dict = {}
    written = 0
    for row in rows:
        fname = filename(row)
        new_idx.setdefault(row["slug"], []).append(fname)
        body = render(row)
        p = OUT / fname
        existing = p.read_text() if p.exists() else None
        if existing != body:
            print(f"  {'would write' if args.dry_run else 'write'} {fname}")
            if not args.dry_run:
                p.write_text(body)
            written += 1

    # RECONCILE THE BURN CASCADE: any teller in the old index but absent from the
    # fresh export has withdrawn their record — withdraw their corpus files too.
    withdrawn = 0
    for slug in list(idx.keys()):
        if slug not in new_idx:
            withdrawn += withdraw_slug(idx, slug, args.dry_run)

    save_index(new_idx, args.dry_run)
    print(f"exported {len(rows)} testimony record(s): {written} written/updated, "
          f"{withdrawn} withdrawn (burn cascade).")


if __name__ == "__main__":
    main()
