#!/usr/bin/env python3
"""THE BIG SWEEP — everything public about Wonder Valley, politely.
Seed list of sources; same-domain crawl depth 1 where flagged; 2s between
requests; UA identifies us; provenance on every doc; re-runnable (skips
existing). Patrol re-runs this weekly — the seed list is the growth edge:
ADD SOURCES HERE as they're found."""
import re, html, time, urllib.request, urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "corpus" / "raw"; RAW.mkdir(parents=True, exist_ok=True)
UA = {"User-Agent": "WonderValleyUSA-steward-corpus (butler@wondervalleyprojects.com; 1 req/2s, research archive)"}

SEEDS = [  # (url, crawl_same_domain_depth1, tag)
  ("https://jackrabbithomestead.com/", True, "stringfellow"),
  ("https://www.29palmshistorical.com/projects/jrhs_event.php", True, "historical-society"),
  ("https://visit29.org/historic-29/homesteading/", True, "visit29"),
  ("https://en.wikipedia.org/wiki/Wonder_Valley,_California", False, "wikipedia"),
  ("https://en.wikipedia.org/wiki/Small_Tract_Act", False, "wikipedia"),
  ("https://www.desertusa.com/dusablog/the-jackrabbit-homesteads/", False, "press"),
  ("https://historytrove.com/2021/07/27/jackrabbit-homesteads/", False, "press"),
  ("https://theradavist.com/jackrabbit-homesteads", False, "press"),
  ("https://www.wondervalley.org/p/maps.html", False, "community"),
  ("https://www.wondervalley.org/p/resources.html", False, "community"),
  ("https://scampgrounds.com/wonder-valley-twenty-nine-palms/", False, "press"),
  ("https://folkworks.org/venue/the-palms-wonder-valley/", False, "community"),
  ("https://www.census.gov/quickfacts/fact/table/twentyninepalmscitycalifornia", False, "gov"),
  # --- Discovery Report seeds (Gemini research gift, July 4) ---
  ("https://specialdistricts.sbcounty.gov/parks-and-recreation/csa-70-m-wonder-valley/", False, "gov-csa70m"),
  ("https://specialdistricts.sbcounty.gov/roads/road-districts/csa70m/", False, "gov-csa70m"),
  ("https://mojaveproject.org/dispatches-item/jackrabbits-ghost-grids-and-landbanking/", False, "stringfellow"),
  ("https://29palmshistory.com/", True, "historical-society"),
  ("https://z1077fm.com/dale-basin-well-owners-association-twice-yearly-meeting-recap/", False, "water"),
  ("https://z1077fm.com/dale-basin-well-owners-association-hosts-ask-a-hydrogeologist-this-friday-in-wonder-valley-4-10/", False, "water"),
  ("https://www.wondervalley.org/p/waste.html", False, "community"),
  ("https://www.pbssocal.org/shows/artbound/jackrabbits-ghost-grids-and-landbanking", False, "press"),
  ("https://joshuatreevoice.com/the-glass-outhouse-29-palms-eccentric-art-apex/", False, "culture"),
  ("https://joshuatreevoice.com/magic-at-the-palms-wonder-valley/", False, "culture"),
  ("https://visit29.org/see-and-do/arts-culture-history/art-galleries-studios/", False, "culture"),
  ("https://visit29.org/see-and-do/arts-culture-history/museums-history/", False, "culture"),
  ("https://archive.hdts.site/programs/projects/desert-destination-log/wonder-valley/glass-house-art-gallery", False, "culture"),
  ("https://www.visitgreaterpalmsprings.com/listing/the-palms-bar-%26-restaurant/33431/", False, "culture"),
  ("https://installations.militaryonesource.mil/in-depth-overview/twentynine-palms-mcagcc", False, "military"),
  ("https://www.29palms.marines.mil/Articles/Article/498899/petroglyphs-aboard-combat-center-tell-history/", False, "indigenous"),
  ("https://www.mdlt.org/in-the-news/covid-19-2020-and-a-sad-face-emoji-graffiti-vandalism-still-a-problem-on-mojave-desert-public-lands", False, "conservation"),
  ("https://en.wikipedia.org/wiki/Homestead_Acts", False, "wikipedia"),
  ("https://linktr.ee/WonderValleySandPaper", False, "sandpaper"),
  ("https://www.nps.gov/jotr/planyourvisit/blooms.htm", False, "biosphere"),
]

def fetch(u):
    try:
        req = urllib.request.Request(u, headers=UA)
        with urllib.request.urlopen(req, timeout=30) as r:
            if "html" not in (r.headers.get("Content-Type") or "html"): return None
            return r.read().decode("utf-8", errors="ignore")
    except Exception as e:
        print(f"  skip {u}: {e}"); return None

def clean(h):
    h = re.sub(r"<(script|style|nav|header|footer)[\s\S]*?</\1>", " ", h, flags=re.I)
    h = re.sub(r"<br\s*/?>|</p>|</div>|</h\d>", "\n", h)
    h = html.unescape(re.sub(r"<[^>]+>", " ", h))
    return re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", h)).strip()

def title_of(h):
    m = re.search(r"<title[^>]*>(.*?)</title>", h, re.S|re.I)
    return html.unescape(m.group(1)).strip()[:120] if m else "untitled"

def slug(t): return re.sub(r"[^a-z0-9]+","-",t.lower()).strip("-")[:60] or "page"

def store(u, h, tag):
    body = clean(h)
    if len(body) < 400: return False
    # Discovery Report disambiguation: the OTHER Wonder Valley (Fresno resort)
    if "Fresno" in body[:3000] and "Morongo" not in body and "Twentynine" not in body:
        print(f"  filtered (Fresno decoy): {u}"); return False  # not worth a document
    f = RAW / f"sweep_{tag}_{slug(title_of(h))}.md"
    if f.exists(): return False
    f.write_text(f"---\nsource: {urllib.parse.urlparse(u).netloc}\ntitle: {title_of(h)!r}\nurl: {u}\ntag: {tag}\nfetched: 2026-07-04\n---\n\n{body[:60000]}\n")
    return True

def links_same_domain(u, h, cap=15):
    base = urllib.parse.urlparse(u)
    out, seen = [], set()
    for m in re.finditer(r'href="([^"#]+)"', h):
        v = urllib.parse.urljoin(u, m.group(1))
        p = urllib.parse.urlparse(v)
        if p.netloc == base.netloc and v not in seen and not re.search(r"\.(jpg|png|pdf|css|js|xml|ico)$", p.path, re.I):
            seen.add(v); out.append(v)
        if len(out) >= cap: break
    return out

total = 0
for url, crawl, tag in SEEDS:
    h = fetch(url); time.sleep(2)
    if not h: continue
    if store(url, h, tag): total += 1; print(f"+ {tag}: {url}")
    if crawl:
        for v in links_same_domain(url, h):
            h2 = fetch(v); time.sleep(2)
            if h2 and store(v, h2, tag): total += 1; print(f"  + {tag}: {v}")
print(f"SWEEP DONE: {total} new docs; corpus/raw = {len(list(RAW.glob('*.md')))} total")
