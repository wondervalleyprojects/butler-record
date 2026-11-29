#!/usr/bin/env python3
"""Live land data — the corpus's real-time layer. No model, no keys, stdlib only.

Usage: python3 tools/corpus/live_pull.py
Pulls for the valley (readings centred on the community center):
  - NWS forecast + current hazards (api.weather.gov)
  - USGS earthquakes within ~50 km, past 7 days
Writes land/observations/YYYY-MM-DD.md — the daily conditions line the
ranger log can cite, and the seed of the agentic ladder's rung 3.
Patrols may run this weekly; it is polite (2 requests, public APIs).
"""
import json
import urllib.request
from datetime import date
from pathlib import Path

# The Wonder Valley Community Center: the public landmark, never the parcel
# (his ruling, November 25, 2026). Readings near it are readings of the valley.
LAT, LON = 34.1660162, -115.9035593
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "land" / "observations"
UA = {"User-Agent": "wondervalleyusa.com ranger (butler@wondervalleyprojects.com)"}


def get(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    lines = [f"# Land observations — {date.today().isoformat()}", ""]

    try:
        point = get(f"https://api.weather.gov/points/{LAT},{LON}")
        fc = get(point["properties"]["forecast"])
        periods = fc["properties"]["periods"][:4]
        lines.append("## Weather (NWS)")
        for p in periods:
            lines.append(f"- **{p['name']}**: {p['detailedForecast']}")
    except Exception as e:  # noqa: BLE001 — a failed feed is a fact worth logging
        lines.append(f"## Weather: UNAVAILABLE ({e})")

    try:
        alerts = get(f"https://api.weather.gov/alerts/active?point={LAT},{LON}")
        feats_a = alerts.get("features", [])
        lines.append("")
        lines.append(f"## Active alerts in the valley ({len(feats_a)})")
        for a in feats_a[:5]:
            pr = a["properties"]
            lines.append(f"- **{pr.get('event','?')}**: {pr.get('headline','')[:140]}")
        if not feats_a:
            lines.append("- none — no watches, warnings, or red-flag conditions")
    except Exception as e:  # noqa: BLE001
        lines.append(f"## Alerts: UNAVAILABLE ({e})")

    try:
        eq = get(
            "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson"
            f"&latitude={LAT}&longitude={LON}&maxradiuskm=50&minmagnitude=1.5"
            "&orderby=time&limit=10"
        )
        feats = eq.get("features", [])
        lines.append("")
        lines.append(f"## Earthquakes within 50 km, recent ({len(feats)})")
        for f in feats[:5]:
            p = f["properties"]
            lines.append(f"- M{p['mag']} — {p['place']}")
        if not feats:
            lines.append("- quiet ground")
    except Exception as e:  # noqa: BLE001
        lines.append(f"## Earthquakes: UNAVAILABLE ({e})")

    out = OUT / f"{date.today().isoformat()}.md"
    out.write_text("\n".join(lines) + "\n")
    print(f"wrote {out.relative_to(ROOT)}")
    print("\n".join(lines[:8]))


if __name__ == "__main__":
    main()
