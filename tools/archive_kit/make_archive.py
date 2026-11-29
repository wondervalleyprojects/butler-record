#!/usr/bin/env python3
"""make_archive.py — turn your own platform export into an archive you can read.

    python make_archive.py my_instagram_export.zip

That is the whole thing. It reads an export YOU downloaded from the platform's
own export door, writes a private archive to ./archive/ on THIS machine, and
opens as archive/index.html in your browser. Nothing is uploaded. Nothing
leaves your computer. No account, no model, no network — unless you explicitly
ask for the optional --archaeologist reading, which uses YOUR OWN api key.

Run it once a year, in January, on the year's exports: meet the contact sheet
of your life, keep what deserves keeping. The rest of the year it is simply the
quiet knowledge that your history is yours, local, and organized.
"""
from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

# Allow running as a script (python make_archive.py) or as a module.
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from archive_kit import core, parsers, reader, stats  # type: ignore
    from archive_kit import archaeologist as arch_mod       # type: ignore
else:  # pragma: no cover
    from . import core, parsers, reader, stats
    from . import archaeologist as arch_mod


def _unpack(export: Path, workdir: Path) -> Path:
    """Return a directory to parse. A zip is unpacked; a dir is used in place."""
    if export.is_dir():
        return export
    if export.suffix.lower() == ".zip" and zipfile.is_zipfile(export):
        dest = workdir / "export"
        with zipfile.ZipFile(export) as z:
            z.extractall(dest)
        return dest
    raise SystemExit(f"error: {export} is neither a folder nor a .zip export")


def run(export_path: str, out_dir: str = "archive", *,
        include_dms: bool = False, archaeologist: bool = False,
        fresh: bool = True) -> dict:
    export = Path(export_path).expanduser()
    if not export.exists():
        raise SystemExit(f"error: {export} does not exist")

    out = Path(out_dir).expanduser()
    if fresh and out.exists():
        shutil.rmtree(out)
    archive = core.Archive(out)

    with tempfile.TemporaryDirectory() as td:
        export_dir = _unpack(export, Path(td))
        mod = parsers.detect(export_dir)
        if mod is None:
            raise SystemExit(
                "error: could not recognize this export. Instagram is the "
                "platform this kit reads today (JSON or HTML export both work).")
        platform = getattr(mod, "PLATFORM", "unknown")
        print(f"  reading your {platform} export…")
        docs = mod.parse(export_dir, archive, include_dms=include_dms)

    graph = archive.load_graph()
    manifest = core.build_manifest(docs, platform,
                                   exported=getattr(archive, "export_date", None),
                                   graph=graph)
    archive.write_manifest(manifest)

    print(f"  {manifest['total_docs']} items: " +
          ", ".join(f"{n} {k}" for k, n in sorted(manifest["counts"].items())))

    life = stats.compute(archive)
    if archaeologist:
        arch_mod.write_reading(archive, life, manifest)
    reader.build(archive, life, manifest, archaeologist=archaeologist)

    index = archive.root / "index.html"
    print(f"\n  done. open your archive:\n    {index}\n")
    return manifest


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description="Turn your own platform export into a private, local archive you can read.")
    ap.add_argument("export", help="path to your export .zip (or an unpacked folder)")
    ap.add_argument("-o", "--out", default="archive", help="output directory (default: ./archive)")
    ap.add_argument("--include-dms", action="store_true",
                    help="include YOUR OWN direct messages (off by default — DMs hold other people's words)")
    ap.add_argument("--archaeologist", action="store_true",
                    help="invite a machine to write a reading of your archive, using YOUR OWN api key (off by default)")
    ap.add_argument("--keep", action="store_true",
                    help="add to an existing archive instead of rebuilding it fresh")
    args = ap.parse_args(argv)
    run(args.export, args.out, include_dms=args.include_dms,
        archaeologist=args.archaeologist, fresh=not args.keep)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
