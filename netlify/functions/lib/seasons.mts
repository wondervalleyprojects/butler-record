import type { Store } from "@netlify/blobs";
import { addPost } from "./spaces.mts";
import type { GenerateFn } from "./memory.mts";

// SEASONS — the event engine (plan 04). A season is a CALENDAR SPINE: ordered
// beats advanced ONLY by dates and participation counts. Never by weather, never
// by a model's judgment — evaluate() is pure code with no fetch and no generate.
// Every bit of story (the theme, the apocalypse, the voice, the beat prose) lives
// in the season SPEC (platform/seasons/<id>.json); grep this file for the story
// and you will find none of it. The machinery does not care whether N=3 backyards
// or N=3,000 — the roster, setlist, and record are all append-only lists.
//
// STORE LAYOUT (store "journey-states", strong consistency — the same store the
// group journeys use, so the Turso migration stays one evening):
//   season/<season_id>            → SeasonState   (the whole event's record)
//   tick/<season_id>/<yyyy-mm-dd> → true          (one-advance-per-day guard)
//
// Every function that touches a store takes it injected, exactly like spaces.mts,
// so this module unit-tests against mocks and never imports the blobs runtime.

export type Op = ">=" | ">" | "==";

// A beat advances when its (single) trigger is met. `date` compares yyyy-mm-dd
// strings (ISO sorts lexicographically); the counts read the live roster/setlist.
export type Advance =
  | { source: "date"; op: Op; value: string }
  | { source: "party_count" | "contribution_count"; op: Op; value: number };

export type Track = { title: string; artist: string; link?: string };

export type Beat = {
  id: string;
  label?: string;
  bulletin_prompt?: string; // generation instructions for THIS beat's bulletin
  advance?: Advance; // when to LEAVE this beat for the next; absent ⇒ terminal
};

export type SeasonSpec = {
  id: string;
  title: string;
  mode: "season";
  hq_space_id: string;
  voice?: string; // the season narrator's system-prompt fragment
  challenge?: string; // the real 21st-century thing (public)
  apocalypse?: string; // its fictional costume (public)
  night_date?: string; // yyyy-mm-dd of THE NIGHT (public; the countdown target)
  seed_tracks?: Track[]; // the public teaser of the setlist
  sister_of?: [string, string][]; // display-only ecosystem twins
  beats: Beat[];
  [k: string]: unknown; // specs carry more prose the engine never reads
};

// A host's party on the roster. host_id is the sha256(name:word) member key —
// carried for the burn cascade and NEVER emitted by publicView. Consent flags
// gathered at registration decide what the public may ever see.
export type RosterEntry = {
  space_id: string;
  host_id: string;
  show_city: boolean;
  city?: string;
  party_name?: string;
  ecosystem_id?: string;
  macro?: string;
  meso?: string;
  micro?: string; // the host's own community answer (v1.1 third rung)
};

export type SetlistEntry = { space_id: string; title: string; artist: string; link?: string };
export type TestimonyEntry = {
  space_id: string;
  body: string;
  show_city: boolean;
  city?: string;
  ecosystem_id?: string;
};
export type Bulletin = { beat: string; body: string; at: string; fallback?: boolean };

export type SeasonState = {
  season_id: string;
  beat: string;
  advanced_at: string;
  closed: boolean;
  roster: RosterEntry[];
  setlist: SetlistEntry[];
  testimony: TestimonyEntry[];
  bulletins: Bulletin[]; // kept on state so publicView reads NO member store
};

export type TickCtx = { now: string; party_count: number; contribution_count: number };

// ---- state lifecycle -------------------------------------------------------

export function initialState(spec: SeasonSpec, now: string): SeasonState {
  return {
    season_id: spec.id,
    beat: spec.beats[0].id,
    advanced_at: now,
    closed: false,
    roster: [],
    setlist: [],
    testimony: [],
    bulletins: [],
  };
}

export async function getSeasonState(
  statesStore: Store,
  seasonId: string,
  spec: SeasonSpec,
  now: string
): Promise<SeasonState> {
  const s = (await statesStore.get(`season/${seasonId}`, { type: "json" })) as SeasonState | null;
  return s ?? initialState(spec, now);
}

export async function saveSeasonState(statesStore: Store, state: SeasonState): Promise<void> {
  await statesStore.setJSON(`season/${state.season_id}`, state);
}

// ---- the pure calendar core ------------------------------------------------

function cmp(op: Op, a: string | number, b: string | number): boolean {
  if (op === ">") return a > b;
  if (op === "==") return a === b;
  return a >= b; // ">=" default
}

function meets(advance: Advance, ctx: TickCtx): boolean {
  if (advance.source === "date") return cmp(advance.op, ctx.now, advance.value);
  const actual = advance.source === "party_count" ? ctx.party_count : ctx.contribution_count;
  return cmp(advance.op, actual, advance.value);
}

// PURE. Given spec + state + ctx, return the state after AT MOST ONE advance and
// the beat (if any) we advanced INTO — its bulletin is what the tick composes.
// Entering the LAST beat closes the season (the record page stands, archival).
// No fetch, no model, no clock read: the caller supplies `now`.
export function evaluate(
  spec: SeasonSpec,
  state: SeasonState,
  ctx: TickCtx
): { state: SeasonState; advancedInto: Beat | null } {
  if (state.closed) return { state, advancedInto: null };
  const idx = spec.beats.findIndex((b) => b.id === state.beat);
  const i = idx < 0 ? 0 : idx;
  const cur = spec.beats[i];
  if (!cur.advance || !meets(cur.advance, ctx)) return { state, advancedInto: null };
  if (i >= spec.beats.length - 1) {
    // a terminal beat whose advance fires: nothing left to enter, just close.
    return { state: { ...state, closed: true, advanced_at: ctx.now }, advancedInto: null };
  }
  const next = spec.beats[i + 1];
  const nextIsLast = i + 1 >= spec.beats.length - 1;
  return {
    state: { ...state, beat: next.id, advanced_at: ctx.now, closed: nextIsLast },
    advancedInto: next,
  };
}

// ---- roster / setlist / testimony mutations (all pure) ---------------------

export function isHost(state: SeasonState, hostId: string): boolean {
  return state.roster.some((r) => r.host_id === hostId);
}

// A stable, non-reversible party id: the season plus a slice of the member hash.
export function partySpaceId(seasonId: string, hostId: string): string {
  return `${seasonId}-${hostId.slice(0, 12)}`;
}

// Register one party. Idempotent: a host who already has a party gets their same
// space back (already:true), never a second. Returns the new space + membership
// for the caller to write into the spaces store when already:false.
export function registerParty(
  spec: SeasonSpec,
  state: SeasonState,
  host: { id: string; name: string },
  consent: { show_city: boolean; city?: string; party_name?: string },
  eco: { id: string; macro: string; meso: string } | null,
  now: string
): {
  state: SeasonState;
  spaceId: string;
  already: boolean;
  space?: { id: string; kind: string; name: string; charter: string; entry_rule: string; created_at: string };
  membership?: Record<string, { name: string; role: "keeper"; joined_at: string }>;
} {
  const existing = state.roster.find((r) => r.host_id === host.id);
  if (existing) return { state, spaceId: existing.space_id, already: true };

  const spaceId = partySpaceId(spec.id, host.id);
  const entry: RosterEntry = {
    space_id: spaceId,
    host_id: host.id,
    show_city: consent.show_city,
    ...(consent.city ? { city: consent.city } : {}),
    ...(consent.party_name ? { party_name: consent.party_name } : {}),
    ...(eco ? { ecosystem_id: eco.id, macro: eco.macro, meso: eco.meso, ...(consent.city ? { micro: consent.city } : {}) } : {}),
  };
  return {
    state: { ...state, roster: [...state.roster, entry] },
    spaceId,
    already: false,
    space: {
      id: spaceId,
      kind: "party",
      name: consent.party_name ?? "a backyard, somewhere",
      charter: `A backyard registered to the ${spec.id} season.`,
      entry_rule: "registry",
      created_at: now,
    },
    membership: { [host.id]: { name: host.name, role: "keeper", joined_at: now } },
  };
}

// One track per party (idempotent by space_id). The setlist is what the parties
// build during PREPARE and every backyard plays on THE NIGHT.
export function addTrack(state: SeasonState, spaceId: string, track: Track): { state: SeasonState; already: boolean } {
  if (state.setlist.some((s) => s.space_id === spaceId)) return { state, already: true };
  const item: SetlistEntry = { space_id: spaceId, title: track.title, artist: track.artist, ...(track.link ? { link: track.link } : {}) };
  return { state: { ...state, setlist: [...state.setlist, item] }, already: false };
}

// One testimony per party (idempotent: a re-submission replaces, never doubles).
export function addTestimony(
  state: SeasonState,
  spaceId: string,
  body: string,
  opts: { show_city: boolean; city?: string; ecosystem_id?: string }
): SeasonState {
  const rest = state.testimony.filter((t) => t.space_id !== spaceId);
  const entry: TestimonyEntry = {
    space_id: spaceId,
    body,
    show_city: opts.show_city,
    ...(opts.city ? { city: opts.city } : {}),
    ...(opts.ecosystem_id ? { ecosystem_id: opts.ecosystem_id } : {}),
  };
  return { ...state, testimony: [...rest, entry] };
}

// THE BURN CASCADE (pure). Given the set of member ids that STILL EXIST in the
// registry, drop every roster entry whose host is gone, and cascade the removal
// to that party's setlist track and testimony. A burned host's party vanishes
// from the roster AND the record — exactly the registry's forget-well promise,
// extended to the season.
export function reconcileBurns(state: SeasonState, existingHostIds: Set<string>): SeasonState {
  const keptRoster = state.roster.filter((r) => existingHostIds.has(r.host_id));
  if (keptRoster.length === state.roster.length) return state;
  const keepSpaces = new Set(keptRoster.map((r) => r.space_id));
  return {
    ...state,
    roster: keptRoster,
    setlist: state.setlist.filter((s) => keepSpaces.has(s.space_id)),
    testimony: state.testimony.filter((t) => keepSpaces.has(t.space_id)),
  };
}

// ---- THE PRIVACY BOUNDARY --------------------------------------------------

function consentedCities(state: SeasonState): string[] {
  return state.roster.map((r) => (r.show_city && r.city ? r.city : "a backyard, somewhere"));
}

// PUBLIC VIEW — the one function that decides what a stranger may see. It reads
// spec (all-public fields) + state, and emits AGGREGATE and CONSENTED data ONLY:
// no host_id, no name, no word, no email, no unconsented city ever crosses this
// boundary. The full setlist and testimony appear ONLY after the season closes
// (before then the seed tracks are the public teaser). Tested to leak nothing.
export function publicView(spec: SeasonSpec, state: SeasonState): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: spec.id,
    title: spec.title,
    challenge: spec.challenge ?? "",
    apocalypse: spec.apocalypse ?? "",
    night_date: spec.night_date ?? "",
    beat: state.beat,
    closed: state.closed,
    party_count: state.roster.length,
    cities: consentedCities(state),
    seed_tracks: spec.seed_tracks ?? [],
    // `fallback` rides along (a boolean, never rendered) so a patrol reading the
    // public endpoint can tell a model-written bulletin from the plain fallback.
    bulletins: state.bulletins.map((b) => ({ beat: b.beat, body: b.body, at: b.at, ...(b.fallback ? { fallback: true } : {}) })),
  };
  if (!state.closed) return base;
  return {
    ...base,
    setlist: state.setlist.map((s) => ({ title: s.title, artist: s.artist, ...(s.link ? { link: s.link } : {}) })),
    testimony: state.testimony.map((t) => ({
      body: t.body,
      ...(t.show_city && t.city ? { city: t.city } : {}),
      ...(t.ecosystem_id ? { ecosystem_id: t.ecosystem_id } : {}),
    })),
  };
}

// ---- the daily tick --------------------------------------------------------

// Compose one beat's bulletin in the season's voice, weaving the real facts in
// verbatim (party count, cities, the beat). No key / no generator / a failed
// call ⇒ a plain, true line instead — and a `fallback` flag the patrol can find.
//
// October 2, 2026: the fallback used to begin "DRAFT: [...]", and bulletins are
// PUBLIC (publicView). The September 25 ruling took every scaffold marker off
// every page a visitor can reach; this one was generated at run time, so the
// conversion never saw it. If the model call failed on the morning a beat
// advanced, a visitor would have read "DRAFT:" on lastpoolparty.com.
export function fallbackBulletin(beat: Beat, state: SeasonState): string {
  const n = state.roster.length;
  const label = String(beat.label ?? beat.id).split(" — ")[0];
  return `${label}. ${n} backyard${n === 1 ? "" : "s"} registered so far.`;
}

async function composeBulletin(
  spec: SeasonSpec,
  beat: Beat,
  state: SeasonState,
  generate?: GenerateFn,
  apiKey?: string
): Promise<{ body: string; fallback: boolean }> {
  const cities = consentedCities(state).filter((c) => c !== "a backyard, somewhere");
  const facts = `Beat: ${beat.label ?? beat.id}. Registered parties: ${state.roster.length}. Named cities: ${cities.join(", ") || "none yet"}. Tracks so far: ${state.setlist.length}.`;
  if (!apiKey || !generate) return { body: fallbackBulletin(beat, state), fallback: true };
  const system = [spec.voice ?? "", beat.bulletin_prompt ?? ""].filter(Boolean).join("\n\n");
  const res = await generate(apiKey, system, [
    { role: "user", content: `Compose this beat's bulletin. Weave these REAL facts in verbatim where natural:\n${facts}` },
  ]);
  return res.ok && res.reply ? { body: res.reply.trim(), fallback: false } : { body: fallbackBulletin(beat, state), fallback: true };
}

// THE DAILY TICK (idempotent per day). Reconciles burns, evaluates the calendar,
// and on an advance composes the new beat's bulletin — stored on state (for the
// public page) and posted to the HQ space feed (for members). One bulletin per
// advance; the dated guard makes a second run the same day a no-op.
export async function runTick(opts: {
  statesStore: Store;
  postsStore?: Store;
  visitorStore?: Store;
  spec: SeasonSpec;
  seasonId: string;
  now: string;
  generate?: GenerateFn;
  apiKey?: string;
}): Promise<{ status: string; date: string; beat?: string; advancedInto?: string | null }> {
  const { statesStore, postsStore, visitorStore, spec, seasonId, now, generate, apiKey } = opts;
  const guard = `tick/${seasonId}/${now}`;
  if (await statesStore.get(guard, { type: "json" })) return { status: "already-ticked", date: now };

  let state = await getSeasonState(statesStore, seasonId, spec, now);

  // Reconcile burns: a host who erased their registry record loses their party.
  if (visitorStore) {
    const existing = new Set<string>();
    for (const r of state.roster) {
      if (await visitorStore.get(r.host_id, { type: "json" })) existing.add(r.host_id);
    }
    state = reconcileBurns(state, existing);
  }

  const ctx: TickCtx = { now, party_count: state.roster.length, contribution_count: state.setlist.length };
  const { state: advanced, advancedInto } = evaluate(spec, state, ctx);
  state = advanced;

  let status = "no-change";
  if (advancedInto) {
    const { body, fallback } = await composeBulletin(spec, advancedInto, state, generate, apiKey);
    state = { ...state, bulletins: [...state.bulletins, { beat: advancedInto.id, body, at: now, ...(fallback ? { fallback: true } : {}) }] };
    if (postsStore) await addPost(postsStore, { space_id: spec.hq_space_id, author: "narrator", kind: "beat", body });
    status = "advanced";
  }

  await saveSeasonState(statesStore, state);
  await statesStore.setJSON(guard, true);
  return { status, date: now, beat: state.beat, advancedInto: advancedInto ? advancedInto.id : null };
}
