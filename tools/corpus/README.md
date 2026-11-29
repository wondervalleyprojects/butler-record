# The Wonder Valley Corpus — tooling spec v1

*Goal: make Butler the expert on Wonder Valley that has never existed. Status July 2: ingest.py + live_pull.py BUILT AND TESTED; patrol now runs the sweep weekly.*

## THE FLOOD — the full source map (founder's push: "you have access to the entire internet... you need to know it all")

**Live/free, fetchable now (patrol + sessions, WebFetch at respectful pace):**
1. **The Sand Paper** (Wonder Valley's own community newsletter — issues online; the single richest community source; fetch archive index, ingest issue by issue)
2. **wondervalley.org** (community site: maps, history pages, the community center's own record)
3. Kim Stringfellow's **jackrabbithomestead.com** (the definitive Small Tract documentation + audio)
4. **29palmshistorical.com** (the historical society's projects + publications)
5. **Wikipedia/GNIS/census** (baseline facts — done, themes/wonder-valley-overview.md)
6. **San Bernardino County**: assessor and zoning data, Land Use Services code chapters, CSA 70M records, fire-history GIS
7. **USGS/CA DWR**: groundwater basin reports for the Dale/Twentynine Palms basins (the water truth)
8. **NPS/JTNP + BLM**: ecology, dark-sky data, Small Tract Act administrative history
9. **Academic/press**: the LA Times & High Country News Wonder Valley pieces, the +2°C climate reporting, "Cabin Fever" (the book about WV cabins)
10. **Internet Archive**: old wondervalley sites, the tourist-trap era's ghosts

**Paid (human-paced or manual):** newspapers.com (the deep record: Desert Trail, San Bernardino Sun, LA Times archives).

**The method:** every patrol ingests inbox + fetches ONE live source deeper; sessions do flood-pulls of a single source at a time into corpus/raw/ with provenance; themes/ distills as it accumulates. Done = the Resident cites real dated history; the annual report's land section stands on primary sources.*

## The honest constraint first

Both services' terms prohibit bulk automated scraping. The design below stays inside honest use: **human-paced requests, a research archive, nothing republished wholesale.** Two modes: (A) *assistant mode* — the tool organizes and OCRs clippings Japhy downloads manually (fully clean); (B) *paced mode* — automated fetching of search-result pages and clippings through his logged-in session at human speed (≥10s between requests, capped daily). Japhy decides which mode we run after reading this. Recommendation: start with A for a month; the archive's Wonder Valley material is finite and may not even need B.

## Layout

```
tools/corpus/
  ingest.py        # watches corpus/inbox/ for PDFs/PNGs/JPGs of clippings;
                   # OCRs (macOS `shortcuts`/Vision, or tesseract if present);
                   # writes corpus/raw/YYYY-MM-DD_source_slug.md with
                   # frontmatter: date, paper, page, search-term, url
  paced_fetch.py   # mode B only, if approved: cookie-jar auth, one search
                   # term at a time, 10s+ delay, 200 items/day cap, resumable
  index.py         # rebuilds corpus/INDEX.md: by decade, by theme, by place
corpus/
  inbox/           # drop zone (Japhy's manual downloads land here)
  raw/             # one clipping, one file, OCR'd text + provenance
  INDEX.md         # the map; patrols keep it current
  themes/          # distillations, written Butler-side: water, homesteads,
                   # the Small Tract era, Dale mining, the community center,
                   # closures & failures, weather events
```

## Search terms (the research plan — run in this order)

1. "Wonder Valley" (all years — the core haul)
2. "Twentynine Palms" + homestead / jackrabbit / Small Tract Act (1938–1965 build-out)
3. Amboy Road · Dale Mining District · Dale Dry Lake (place spine)
5. Wonder Valley fire / flood / earthquake (the disaster record)
6. Wonder Valley school / community center / church (institutions)
7. "cabin fever" + Wonder Valley, artist + Wonder Valley (the culture era, 1990s–)

## Definition of done (v1)

Japhy buys one subscription → 4–6 inbox batches processed → `corpus/INDEX.md` shows ≥100 dated clippings across ≥6 decades → Butler writes the first theme file (`themes/small-tract-era.md`) sourced only from the corpus → the Resident's land-knowledge gets its first corpus-fed update (with the system prompt citing real history, not vibes). Then we decide if mode B is even necessary.
