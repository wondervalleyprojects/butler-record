# ECOSYSTEMS v1 — the network's geography, ruled

*Fable, endgame run 3 (July 6, 2026). This is the delegated ruling from response-024: the founder ratified WATERSHED as the unit and season 1 open to all of Southern California, then delegated the SoCal-table-vs-planetary-lookup call to the planner, research first. The research is read: the bioregionalism/watershed report in `corpus/inbox/` (GEMINI RESEARCH — unverified secondary source, July 5; citation spot-check still owed to a patrol — the load-bearing facts below are independently checkable: Jepson subdivisions, USGS HUC structure, LA-exorheic vs Morongo-endorheic hydrology). Ring 4's owner: plan 04 carries the machinery; this doc carries the definition.*

## THE RULING: a SoCal table now, a planetary SHAPE forever

**Season 1 ships a small, hand-checkable table of Southern California ecosystems** (below) — not a planetary watershed lookup. Rationale, stated so it can be argued with:

1. **The research's own warning:** residents don't identify with hydrologic acronyms or giant basins; sustained action happens at scales people intuitively grasp. A planetary HUC-12 gazetteer (105,000 units in the US alone; USGS doesn't cover the rest of the planet) would be technically impressive and humanly meaningless — the exact failure the report documents.
2. **Honest scale (plan 04 ruling g):** season 1's win is THREE backyards, all in SoCal by the founder's ruling. Zero season-1 parties are served by mapping the Danube.
3. **But the SCHEMA is planetary from day one.** Every entry is `{macro, meso, anchor_name, plain_question, status}` — nothing in the format knows about California. Planetary is reached by ADDING ROWS, never by migrating. The protocol is placeless; the table is just where the first fires happen to be.

**The growth trigger (so planetary is demand-driven, not scraped):** the registration flow's graceful no ("sorry, not this time") COUNTS by region — consented, aggregate only. When a season's refusals show real demand from somewhere (a handful of would-be hosts from one basin), that basin gets researched (one Gemini prompt per basin — the lane already exists) and added as rows for the next season. The network grows where people actually are, the way the report says movements actually grow.

## THE V1 TABLE — eight Southern California ecosystems

Derived from the report's Deliverable 2 (Jepson floristic macro-regions × USGS HUC-8 basins), renamed to what a person would actually say. The registration flow's plain question is **"where does your water come from?"** — the report's onboarding formula, minus the acronyms.

| id                    | Anchor name (what a member sees)                                                        | Macro (Jepson)    | Meso (HUC-8 basin)                 |
| --------------------- | --------------------------------------------------------------------------------------- | ----------------- | ---------------------------------- |
| `la-river`            | **The LA River** — San Fernando Valley, downtown, Long Beach      | South Coast       | Los Angeles River Watershed        |
| `san-gabriel-river`   | **The San Gabriel River** — Azusa, Covina, Whittier Narrows, Coyote Creek               | South Coast       | San Gabriel River Watershed        |
| `santa-monica-bay`    | **Santa Monica Bay** — Malibu, the Westside, Ballona Creek, the South Bay               | South Coast       | Santa Monica Bay / Ballona         |
| `santa-ana-river`     | **The Santa Ana River** — the Inland Empire, Chino, Riverside, OC's coastal plain       | South Coast       | Santa Ana River Watershed          |
| `morongo-basin`       | **The Morongo Basin** — Wonder Valley, Twentynine Palms, Joshua Tree, Yucca Valley      | Mojave Desert     | Morongo Basin (closed groundwater) |
| `antelope-valley`     | **The Antelope Valley** — Lancaster, Palmdale, the western Mojave                       | Mojave Desert     | Antelope Valley                    |
| `mountain-headwaters` | **The Mountains** — San Gabriels, San Bernardinos, Big Bear, Arrowhead (the headwaters) | Transverse Ranges | San Gabriel / San Bernardino Mtns  |
| `peninsular-ranges`   | **The Inland Ranges** — Idyllwild, the San Jacintos, the Santa Anas                     | Peninsular Ranges | San Jacinto / Santa Ana Mtns       |

**The anchor-name column is FOUNDER-PASSED (July 6, 2026, response-026):** he renamed `peninsular-ranges` to "The Inland Ranges" with his own hands and kept "The Mountains" knowingly ("a little generic, but it works"). Season-2 renames come from hosts flinching at their assigned name during registration, as ruled below — names are ratified for season 1.

Registration (plan 04, task 2): the host gives a general location (city or a pick from this list — no precise geolocation, no tracking); the platform tells them their ecosystem ("your water is the Morongo Basin's — a closed desert aquifer; what falls here, stays here"); outside all eight → the graceful no, counted. The one-line ecosystem descriptions are season prose (DRAFT until the founder's pass), but each must carry one checkable hydrological fact — the honest-alien trust-form applied to geography.

## SISTER FIRES (the anti-parochialism layer, from the report's precedents)

Ecosystems twin. **Season 1's canonical pair twins a city river with a desert basin**. The report's precedents (Sister Parks, Sister Watersheds, upstream/downstream twinning) supply the design grammar: twins share their testimony feeds and see each other's party roll; the natural SoCal twin-logic is **headwaters ↔ terminus** (the Mountains feed the LA and San Gabriel rivers — a mountains party and a Long Beach party are drinking the same snowmelt). v1 machinery: a `sister_of` field per season, display-only (shared visibility, no shared write access). Deliberation spaces per ecosystem remain a later-season Ring 4 layer, as plan 04 already rules.

## v1.1 — THE THREE SCALES (founder's catch, July 6, response-032)

Reading the bioregion research himself, the founder ruled: macro alone is a mistake — **the structure must carry all three scales, because the micro scale is what lets people work at the literal backyard level.** His words, from the report's own onboarding formula: the decision tree masks the hydrological acronyms behind three intuitive questions —

1. **"What is your soil and climate?"** → macro (Jepson bioregion) — *already in the table.*
2. **"Where does your water flow?"** → meso (HUC-8 basin) — *already in the table; this is the anchor-name column's backbone.*
3. **"What is your community?"** → micro (HUC-12 / municipality) — **NEW: first-class, not just a consent-display field.**

Resulting unit on a host's profile: **"South Coast > Santa Ana River Basin > Riverside."**

What changes concretely (plan 04 task 2 carries the build): the schema per entry becomes `{macro, meso, micro?, anchor_name, plain_question, status}` — the micro value is **the host's own answer to "what is your community?"** (their city/neighborhood, the field registration already collects as `city`), promoted from a display flag to the third rung of the unit. No HUC-12 gazetteer is scraped — the person names their community; the table supplies macro+meso; the profile shows all three rungs. The graceful-no counter keys on the meso rung as before. The backyard-scale payoff is the lever's (ruling f): ecosystem groups can now see their neighbors at community grain, which is the grain where "make changes in your own backyard" is literal.

*Layers, not erasure: the v1 ruling above stands — table now, planetary shape forever; v1.1 adds the third rung to the shape. The founder's verbatim note is archived in response-032.*

## WHAT THIS DOC IS NOT

Not a build task (plan 04 task 2 builds it: `platform/ecosystems.json` generated from this table, the location→ecosystem match, the graceful-no counter). Not settled science (the table is a v1 for parties, not a bioregional atlas; the report itself is unverified until a patrol spot-checks citations). Not a cap on the planetary ambition — the shape is placeless; the rows are earned.
