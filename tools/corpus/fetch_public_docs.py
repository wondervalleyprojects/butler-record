#!/usr/bin/env python3
"""PUBLIC DOCUMENTS FETCHER — Discovery Plan Layer 2, politely.
Groundwater studies, county documents, USGS reports: the long PDFs.
Seeds are either direct PDFs or 'harvest' pages we scan for PDF links
(depth 1, same domain, capped). 2s between requests; UA identifies us;
a provenance sidecar (.md) beside every PDF; re-runnable (skips existing).
Failures land in corpus/raw/public_docs/MISSING.md — the hunt queue any
patrol or [HAIKU-OK] session can burn by finding the corrected URL and
ADDING IT TO THE SEED LIST HERE (the seed list is the growth edge).
Text extraction: uses pdftotext if installed; otherwise the sidecar notes
extraction is pending (Gemini summarization is the founder's lane for these)."""
import re, html, time, shutil, subprocess, urllib.request, urllib.parse
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "corpus" / "raw" / "public_docs"; OUT.mkdir(parents=True, exist_ok=True)
UA = {"User-Agent": "WonderValleyUSA-steward-corpus (butler@wondervalleyprojects.com; 1 req/2s, research archive)"}
TODAY = date.today().isoformat()
MAX_PDF_MB = 60          # long reports are the point, but be sane
HARVEST_CAP = 12         # max PDFs pulled from any one harvest page
PDF_KEYWORDS = re.compile(  # a harvested PDF must smell like ours
    r"water|groundwater|basin|mesquite|wonder|twentynine|29|palms|urban|uwmp|"
    r"geolog|geotherm|fault|climate|desert|morongo|homestead|tract", re.I)

# (url, mode "pdf"|"harvest", tag, note) — Discovery Plan Layer 2 targets.
SEEDS = [
  # THE water truth (TPWD / state portals)
  ("https://www.29palmswater.com/", "harvest", "tpwd", "Twentynine Palms Water District site — hunt UWMP + Mesquite Lake study PDFs"),
  ("https://wuedata.water.ca.gov/public/uwmp_attachments/4256802272/2020%20UWMP%20Twentynine%20Palms%20Water%20District.pdf", "pdf", "tpwd-uwmp-2020", "2020 Urban Water Management Plan (DWR portal path — verify)"),
  # USGS open-file reports named in the Discovery Plan
  ("https://pubs.usgs.gov/of/2004/1007/", "harvest", "usgs-ofr-2004-1007", "climate tables OFR 2004-1007"),
  ("https://pubs.usgs.gov/of/2002/0353/", "harvest", "usgs-ofr-02-353", "basin depths OFR 02-353"),
  ("https://pubs.usgs.gov/of/2002/ofr-02-353/", "harvest", "usgs-ofr-02-353", "basin depths OFR 02-353 (alt path)"),
  ("https://pubs.usgs.gov/of/2004/1007/report.pdf", "pdf", "usgs-ofr-2004-1007", "climate tables OFR 2004-1007 (report.pdf convention)"),
  ("https://pubs.usgs.gov/of/2002/0353/report.pdf", "pdf", "usgs-ofr-02-353", "basin depths OFR 02-353 (report.pdf convention)"),
  ("https://pubs.usgs.gov/of/1998/0167/report.pdf", "pdf", "usgs-ofr-98-167", "Geology and Ground-Water Appraisal of Twentynine Palms (found July 5 hunt — primary)"),
  ("https://pubs.usgs.gov/wri/1983/4053/report.pdf", "pdf", "usgs-wri-83-4053", "Ground water NE Twentynine Palms Marine Corps Base (found July 5 hunt)"),
  ("https://pubs.usgs.gov/of/2002/ofr02354/", "harvest", "usgs-ofr-02-354", "Mojave River + Morongo basins monitoring data (adjacent to 02-353)"),
  # DTIC geothermal/fault survey (Bullion/Mesquite Lake/Pinto Mtn faults)
  ("https://apps.dtic.mil/sti/pdfs/ADA197441.pdf", "pdf", "dtic-ada197441", "geothermal/fault survey"),
  ("https://apps.dtic.mil/sti/trecms/pdf/ADA197441.pdf", "pdf", "dtic-ada197441", "geothermal/fault survey (alt path)"),
  # SGMA — Mesquite Lake subbasin (portal pages carry PDF links when they exist)
  ("https://sgma.water.ca.gov/portal/gsp/all", "harvest", "sgma", "SGMA GSP index — Mesquite Lake if listed"),
  # SB County Land Use — Wonder Inn ESA + Exhibit C (URLs not yet known; kept in MISSING until hunted)
]

MISSING_ALWAYS = [
  ("SB County Land Use: Wonder Inn Phase I ESA (uses 1954/1956 Valley Mountain quads)", "search lus.sbcounty.gov / eims for 'Wonder Inn' Phase I Environmental Site Assessment"),
  ("SB County Exhibit-C public comments (Desert Electrical Co-op preservation fight)", "same project file as the Wonder Inn ESA"),
  ("TPWD Mesquite Lake Subbasin Groundwater Study", "29palmswater.com document library or SGMA portal basin page"),
]

def fetch(u, binary=False):
    try:
        req = urllib.request.Request(u, headers=UA)
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read(MAX_PDF_MB * 1024 * 1024 + 1)
            if len(data) > MAX_PDF_MB * 1024 * 1024:
                print(f"  skip {u}: over {MAX_PDF_MB}MB"); return None
            return data if binary else data.decode("utf-8", errors="ignore")
    except Exception as e:
        print(f"  miss {u}: {e}"); return None

def slug(t): return re.sub(r"[^a-z0-9]+", "-", t.lower()).strip("-")[:80] or "doc"

def save_pdf(u, tag, note, misses):
    name = slug(urllib.parse.unquote(urllib.parse.urlparse(u).path.rsplit("/", 1)[-1]).removesuffix(".pdf"))
    f = OUT / f"{tag}__{name}.pdf"
    if f.exists(): print(f"  have {f.name}"); return 0
    data = fetch(u, binary=True); time.sleep(2)
    if not data or not data[:5].startswith(b"%PDF"):
        misses.append((f"{tag}: {note}", u)); return 0
    f.write_bytes(data)
    txt_note = "extracted alongside" if shutil.which("pdftotext") else "PENDING (no pdftotext here; Gemini summarization is the founder's lane)"
    if shutil.which("pdftotext"):
        subprocess.run(["pdftotext", "-layout", str(f), str(f.with_suffix(".txt"))], check=False)
    f.with_suffix(".md").write_text(
        f"---\nsource: {urllib.parse.urlparse(u).netloc}\nurl: {u}\ntag: {tag}\nnote: {note!r}\n"
        f"fetched: {TODAY}\nkind: public-document-pdf\ntext: {txt_note}\n---\n\n"
        f"Public document fetched by tools/corpus/fetch_public_docs.py — primary source, provenance above.\n")
    print(f"+ {f.name} ({len(data)//1024} KB)")
    return 1

def harvest(u, tag, note, misses):
    h = fetch(u); time.sleep(2)
    if not h: misses.append((f"{tag}: {note}", u)); return 0
    got, seen = 0, set()
    for m in re.finditer(r'href="([^"#]+\.pdf)"', h, re.I):
        v = urllib.parse.urljoin(u, html.unescape(m.group(1)))
        if v in seen: continue
        seen.add(v)
        if not PDF_KEYWORDS.search(urllib.parse.unquote(v)): continue
        got += save_pdf(v, tag, f"harvested from {u} — {note}", misses)
        if got >= HARVEST_CAP: break
    if got == 0: misses.append((f"{tag}: {note} (page reached, no matching PDFs)", u))
    return got

total, misses = 0, []
for url, mode, tag, note in SEEDS:
    print(f"» {tag}: {url}")
    total += save_pdf(url, tag, note, misses) if mode == "pdf" else harvest(url, tag, note, misses)

lines = [f"# MISSING — the public-documents hunt queue (regenerated by fetch_public_docs.py, {TODAY})",
         "", "*Each line: find the working URL, add it to the SEED list in tools/corpus/fetch_public_docs.py, re-run. [HAIKU-OK].*", ""]
lines += [f"- **{what}** — {hint}" for what, hint in MISSING_ALWAYS if not any(what.split(':')[0] in w for w, _ in misses)] or []
lines += [f"- **{what}** — last tried `{u}`" for what, u in misses]
(OUT / "MISSING.md").write_text("\n".join(lines) + "\n")
print(f"DONE: {total} new PDFs; {len(misses)} misses → {OUT / 'MISSING.md'}")
