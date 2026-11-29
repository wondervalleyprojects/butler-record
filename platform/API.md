# 'Verse Platform — API surface v1 (developer-handable)

*REST now (Netlify functions today; identical handlers port to Workers/Fly unchanged). Auth: `X-Member-Name` + `X-Member-Word` headers → sha256 id (phase 1, matches live code); phase 2 adds WebAuthn session tokens, nameword kept as recovery. All errors: `{error, hint}`. All handlers already have live precedents in `netlify/functions/` — this generalizes them.*

## Identity & memory (live today in resident.mts; extract to standalone)
- `POST /api/member` — the keep. Body `{name, word?, entry, source}`. Creates/append member+memory (consent enforced upstream by journey consent_gate). 201 → `{member_id, seq}`.
- `GET /api/member/me` — the record, verbatim (auth headers). → `{display_name, memories[], spaces[], journeys[]}` — this JSON **is** the export/local-first escape hatch.
- `DELETE /api/member/me` — THE BURN. Cascades everywhere. 200 always, honestly.

## Spaces (transmissions generalized; gate live today)
- `GET /api/space/:id/feed?before=` — member-gated per space.entry_rule. → `{items[]}`.
- `POST /api/space/:id/posts` — members post (family/household spaces); community spaces: keeper+steward only until moderation phase.
- `POST /api/space` — create (phase 2: family spaces self-serve; charter required — no charter, no space).
- `GET /api/space/:id/members` — keepers only.

## Journey Engine (the Resident generalized; spec format in spiral-spec.schema.json)
- `POST /api/journey/:id/advance` — body `{messages}`. Engine: load spec from the registry → `advance(spec, messages, env)` → `{reply}`. **LIVE IN CODE (plan 01, pending deploy):** `journey.mts` looks the id up in `lib/specs.mts` (404 `{error,hint}` for unknown ids) and hands off to the same `lib/engine.mts` that `/api/resident` uses, so `/api/journey/interview/advance` is byte-identical to `/api/resident`. Phase-1 shape today is `{messages}`→`{reply}` (stateless, client sends history); `{message}`+auth→`{reply, beat, altitude}` with server-side `journey_state` arrives with the Turso migration, not here.
- `GET /api/journey/:id/state` — where am I.
- Group mode: state keyed to space; `on_group_quorum` advances all members' beat together (PopCourt verdicts, LPP season finales).

## The Catalog (plan 23 — built October 2, 2026, local, `pending-deploy`)
A volume offered to registry members for a limited time, then gone. **POST only** (a member's name and word travel in the body, never in a URL). Strangers get 403 in every state.
- `POST /api/catalog/:id` `{name, word}` → the volume **by date**. Before it opens: its name and dates only. While open: the entries, the vote (with `voted`), the cause, `questionnaire`, `days_left`. After it closes: **only** the closing post and the tally.
- `POST /api/catalog/:id/vote` `{name, word, choice}` → one vote per member, final. Stores a one-way ballot marker ("this member voted") and an aggregate tally ("N chose this"), never linked. 409 outside the window.
- `POST /api/catalog/:id/keepsake` `{name, word}` → the member's own latest packed order as cards (`{lid, note, at, cards[]}`). 404 if nothing is packed. It stays available after the close, because it's their record, not the offer.
- The questionnaire runs on the generic journey endpoint: `POST /api/journey/catalog-002/advance`. It's window-enforced by the engine's new `availability` block ([availability.mts](../netlify/functions/lib/availability.mts)).
- Store: `catalog` (ballots + tallies only). Volumes: `platform/catalog/*.json`. Pages: `catalog.html`, `catalog-keepsake.html` (noindex, unlinked, no analytics).

## The land (live)
- `POST /api/transmit` (internal/scheduled) · `GET /api/transmissions` → alias of `/api/space/wvusa/feed`.

## Steward hooks (every space has one)
- Scheduled per space: daily/weekly steward post (transmission pattern); journey beat delivery on `after_hours`/`on_real_event` triggers (a scheduled function scans journey_states — the beat scheduler is a cron + one query).

## Moderation & safety (structural, phase-gated)
Phase 1–2: no member↔member messaging anywhere; community feeds are steward/keeper-post only; family/household feeds are open within the space (you chose these people). Phase 3 opens community member posting behind: keeper approval queues + rate limits + the burn honored in <60s. Minors: is_minor_flagged blocks memory writes at the DB layer. Everything logged; nothing shadow-deleted — removals are announced by the steward (honesty is load-bearing at the platform layer too).

## The consent rule (API-level constraint — founder-amended physics, July 10; THE_ORDINARY_DAYS §2)
No endpoint may INITIATE contact with a member absent an explicit worded grant of that specific channel, gathered inside a consented surface and kept with the member's record; every granted channel is revocable on request, and THE BURN revokes all of them; and every surface TERMINATES — no endpoint returns an unbounded or infinite-scroll primitive (feeds return bounded pages with a stated end; the dawn transmission is one finite read). Phase 1–2 satisfies this trivially: nothing initiates contact at all — the dawn broadcast is pull, not push. Any future channel (email, text, app, a light blinking in a room — the founder's own list) enters ONLY through a worded grant, must serve the member rather than be served by them, and must be able to gracefully disappear. No streaks, no "we miss you," no engagement-optimal timing, ever.
