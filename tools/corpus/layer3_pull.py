#!/usr/bin/env python3
"""LAYER 3 — APIs & databases (Discovery Plan), politely. No model, no keys*, stdlib only.

Usage: python3 tools/corpus/layer3_pull.py
Patrol-run weekly (idempotent: monthly snapshots skip if current month exists).

IMPLEMENTED:
  - iNaturalist: species census + recent observations within 10 km of the
    valley (readings centred on the community center) -> corpus/raw/biosphere/
    (the Biosphere census; feeds transmissions)
  - WRCC station 049099 (Twentynine Palms): period-of-record monthly climate
    summary -> corpus/raw/climate/ (the microclimate baseline; changes rarely,
    refreshed only if the saved copy is > 90 days old)

  - PurpleAir: nearest PM2.5 sensors within the 10 km bounding box ->
    corpus/raw/air/ (the air-quality baseline; the founder's key, July 16).
    Key read from the PURPLEAIR_KEY env var
    (git-ignored) — never hardcoded, never committed. Skips politely if no
    key is present, so the patrol never breaks over a missing key.

NOT YET IMPLEMENTED (each needs its own honest look; queued as BACKLOG 2j):
  - BLM GLO patents (glorecords.blm.gov drives an ASPX search service, no
    clean public JSON; the right v1 may be a one-time manual pull of the relevant land
    records, saved with provenance — a finite genealogy, not a feed.)
  - Calflora (API requires registration; iNaturalist covers most of the
    census need meanwhile)
  - USGS TopoView GeoTIFFs (1954/1956 Valley Mountain quads — large one-time
    artifacts, better as a session's deliberate download than a patrol loop)
  - Web Soil Survey AOI (SOAP-era API; one-time pull, session work)
  - NAVFAC ERP (document hunt, not an API; belongs on the MISSING.md pattern)

Failures never crash the patrol: each pull logs to its own MISSING note.
"""
import html
import json
import re
import urllib.request
import urllib.parse
from datetime import date
from pathlib import Path

# The Wonder Valley Community Center: the public landmark, never the parcel.
LAT, LON, RADIUS_KM = 34.1660162, -115.9035593, 10
ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "corpus" / "raw"
UA = {"User-Agent": "WonderValleyUSA-steward-corpus (butler@wondervalleyprojects.com; research archive, low volume)"}
TODAY = date.today().isoformat()
MONTH = TODAY[:7]


def get(url: str, timeout: int = 45, headers: dict | None = None) -> bytes:
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def purpleair_key() -> str | None:
    """The key is a secret: env first, then the git-ignored private layer. Never in tree."""
    import os
    k = os.environ.get("PURPLEAIR_KEY")
    if k:
        return k.strip()
    f = ROOT / "purpleair-key.txt"
    return f.read_text().strip() if f.exists() else None


def provenance(title: str, url: str, note: str) -> str:
    return (f"# {title}\n\n*Provenance: fetched {TODAY} by tools/corpus/layer3_pull.py "
            f"from {url} — Discovery Plan Layer 3. {note}*\n\n")


def pull_inaturalist() -> str:
    out = RAW / "biosphere"
    out.mkdir(parents=True, exist_ok=True)
    dest = out / f"{MONTH}_inaturalist-census.md"
    if dest.exists():
        return f"biosphere: {dest.name} current (this month) — skipped"
    base = "https://api.inaturalist.org/v1/observations/species_counts?" + urllib.parse.urlencode(
        {"lat": LAT, "lng": LON, "radius": RADIUS_KM, "per_page": 200, "verifiable": "true"})
    data = json.loads(get(base))
    rows = []
    for r in data.get("results", []):
        t = r.get("taxon") or {}
        rows.append((r.get("count", 0),
                     t.get("preferred_common_name") or "(no common name)",
                     t.get("name", "?"),
                     t.get("iconic_taxon_name", "?")))
    obs_url = "https://api.inaturalist.org/v1/observations?" + urllib.parse.urlencode(
        {"lat": LAT, "lng": LON, "radius": RADIUS_KM, "per_page": 30,
         "order_by": "observed_on", "verifiable": "true"})
    recent = json.loads(get(obs_url))
    body = provenance("The Biosphere Census — iNaturalist, within 10 km of the community center", base,
                      "Community science, verifiable observations only; identifications are the "
                      "community's, not confirmed by us — a census of what has been SEEN, not a survey.")
    body += f"**Species observed (top {len(rows)} by observation count, {data.get('total_results', '?')} taxa total):**\n\n"
    body += "| count | common name | scientific | group |\n|---|---|---|---|\n"
    for c, common, sci, group in rows:
        body += f"| {c} | {common} | *{sci}* | {group} |\n"
    body += "\n**Most recent observations:**\n\n"
    for r in recent.get("results", []):
        t = r.get("taxon") or {}
        body += (f"- {r.get('observed_on', '?')}: {t.get('preferred_common_name') or t.get('name', '?')} "
                 f"(*{t.get('name', '?')}*) — {r.get('place_guess', '')}\n")
    dest.write_text(body)
    return f"biosphere: wrote {dest.name} ({len(rows)} taxa)"


def _table_text(page: str) -> str:
    """WRCC serves data as HTML <TABLE>; flatten to pipe-separated text rows."""
    page = re.sub(r"</T[DH]>", " | ", page, flags=re.I)
    page = re.sub(r"</TR>", "\n", page, flags=re.I)
    page = re.sub(r"<[^>]+>", "", page)
    page = html.unescape(page)
    lines = [re.sub(r"\s+", " ", ln).strip(" |") for ln in page.splitlines()]
    return "\n".join(ln for ln in lines if ln and "|" in ln)


WRCC_TABLES = [  # (endpoint, table title) — period-of-record, station ca9099
    ("cliGCStT", "General climate summary (temperature)"),
    ("cliMONtavt", "Monthly average temperature, year by year"),
    ("cliMONtpre", "Monthly total precipitation, year by year"),
]


def pull_wrcc() -> str:
    import time
    out = RAW / "climate"
    out.mkdir(parents=True, exist_ok=True)
    dest = out / "wrcc-049099-twentynine-palms-por-summary.md"
    if dest.exists():
        age_days = (date.today() - date.fromisoformat(
            re.search(r"fetched (\d{4}-\d{2}-\d{2})", dest.read_text()).group(1))).days
        if age_days < 90:
            return f"climate: {dest.name} is {age_days}d old — skipped (refresh at 90d)"
    body = provenance("WRCC Station 049099 (Twentynine Palms) — period-of-record climate tables",
                      "https://wrcc.dri.edu/cgi-bin/cliMAIN.pl?ca9099",
                      "The microclimate baseline the Eyes compare against; decades of monthly data, "
                      "year by year, from the nearest long-record station.")
    total = 0
    for ep, title in WRCC_TABLES:
        url = f"https://wrcc.dri.edu/cgi-bin/{ep}.pl?ca9099"
        text = _table_text(get(url).decode("utf-8", errors="ignore"))
        body += f"\n## {title}\n*({url})*\n\n```\n{text[:80000]}\n```\n"
        total += len(text)
        time.sleep(2)
    dest.write_text(body)
    return f"climate: wrote {dest.name} ({total} chars across {len(WRCC_TABLES)} tables)"


# PurpleAir: the valley has NO sensors inside 10 km.
# So the pull uses a wide box and reports
# by distance, honestly: what the region's air says, and how far away it was measured.
PA_DEG = 0.55  # ~55 km box; wide enough to hold the nearest real sensors
PA_FIELDS = "name,latitude,longitude,altitude,pm2.5,pm2.5_24hour,humidity,temperature,last_seen"
PA_NEAR_KM = 10  # the Discovery Plan's own radius — reported against, never faked


def _km(lat: float, lon: float) -> float:
    """Great-circle km from the community center (haversine, stdlib)."""
    from math import radians, sin, cos, asin, sqrt
    dlat, dlon = radians(lat - LAT), radians(lon - LON)
    a = sin(dlat / 2) ** 2 + cos(radians(LAT)) * cos(radians(lat)) * sin(dlon / 2) ** 2
    return 2 * 6371.0088 * asin(sqrt(a))


def pull_purpleair() -> str:
    key = purpleair_key()
    if not key:
        return "air: no PURPLEAIR_KEY (env or a private file) — skipped"
    out = RAW / "air"
    out.mkdir(parents=True, exist_ok=True)
    dest = out / f"{MONTH}_purpleair-nearby-sensors.md"
    if dest.exists():
        return f"air: {dest.name} current (this month) — skipped"
    box = {"nwlat": LAT + PA_DEG, "nwlng": LON - PA_DEG,
           "selat": LAT - PA_DEG, "selng": LON + PA_DEG}
    url = "https://api.purpleair.com/v1/sensors?" + urllib.parse.urlencode(
        {"fields": PA_FIELDS, "location_type": 0, **box})
    data = json.loads(get(url, headers={"X-API-Key": key}))
    fields = data.get("fields", [])
    rows = [dict(zip(fields, s)) for s in data.get("data", [])]
    for r in rows:
        r["_km"] = _km(r.get("latitude") or 0, r.get("longitude") or 0)
    rows.sort(key=lambda r: r["_km"])
    near = [r for r in rows if r["_km"] <= PA_NEAR_KM]
    body = provenance("Air Quality — PurpleAir outdoor sensors, nearest first",
                      "https://api.purpleair.com/v1/sensors (bounding box; key redacted)",
                      "Outdoor sensors only, community-owned and uncalibrated — a reading of what "
                      "neighbors' devices report, not a regulatory monitor. Monthly snapshot; the "
                      "Eyes' air baseline. PM2.5 in ug/m3, temperature in F as PurpleAir reports it.")
    body += (f"**Sensors within {PA_NEAR_KM} km of the community center: {len(near)}. "
             f"Sensors in the ~{int(PA_DEG * 111)} km box: {len(rows)}.**\n\n")
    if not near:
        nearest = f"{rows[0]['_km']:.1f} km away ({rows[0].get('name')})" if rows else "none in the box at all"
        body += (f"*Nothing measures the air where the land is. The closest outdoor sensor is {nearest}. "
                 "This absence is itself a finding, and a durable one: the valley is thin on "
                 "instrumentation, so regional readings below are context, never a measurement of "
                 "the land. If the land ever needs its own air record, it will have to make it.*\n\n")
    if rows:
        body += "| km | sensor | pm2.5 | pm2.5 (24h) | temp F | humidity % | last seen |\n|---|---|---|---|---|---|---|\n"
        for r in rows:
            seen = r.get("last_seen")
            seen = date.fromtimestamp(seen).isoformat() if isinstance(seen, int) else "?"
            body += (f"| {r['_km']:.1f} | {r.get('name', '?')} | {r.get('pm2.5', '?')} | "
                     f"{r.get('pm2.5_24hour', '?')} | {r.get('temperature', '?')} | "
                     f"{r.get('humidity', '?')} | {seen} |\n")
    dest.write_text(body)
    return f"air: wrote {dest.name} ({len(rows)} sensors, {len(near)} within {PA_NEAR_KM} km)"


def main() -> None:
    print("layer 3 pull:")
    missing = RAW / "layer3-MISSING.md"
    failures = []
    for name, fn in (("inaturalist", pull_inaturalist), ("wrcc", pull_wrcc),
                     ("purpleair", pull_purpleair)):
        try:
            print("  " + fn())
        except Exception as e:  # a dead API must never kill the patrol
            failures.append(f"- {TODAY} {name}: {e}")
            print(f"  {name}: FAILED ({e}) — logged to {missing.name}")
    if failures:
        prior = missing.read_text() if missing.exists() else "# Layer 3 hunt queue — failed pulls, retry or fix here\n\n"
        missing.write_text(prior + "\n".join(failures) + "\n")
    print("done.")


if __name__ == "__main__":
    main()
