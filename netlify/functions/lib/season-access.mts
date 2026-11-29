import type { Store } from "@netlify/blobs";
import { keyFor } from "./identity.mts";
import { getSeasonState, isHost } from "./seasons.mts";
import type { SeasonSpec, SeasonState } from "./seasons.mts";

// SEASON ACCESS — the shared gate for the host-only surfaces (the kit, the
// contribution, the testimony). Lifted into lib so it unit-tests against mocks
// and every endpoint stays a thin store-opener. Two locks, same as the rest of
// the platform: a real registry record, then — for host actions — membership of
// this season's roster. The beat window is the caller's to enforce (each surface
// opens at a different beat), via requireBeat.

export type Actor = {
  key: string;
  member: boolean; // holds a registry record
  host: boolean; // has a party on this season's roster
  hostName: string | null;
  state: SeasonState;
};

// Resolve who is knocking. Reads the registry (visitor-memory) and the season
// state; decides member + host by construction. No side effects.
export async function resolveActor(opts: {
  visitorStore: Store;
  statesStore: Store;
  spec: SeasonSpec;
  name: string;
  word: string;
  now: string;
}): Promise<Actor> {
  const name = (opts.name || "").toLowerCase().replace(/\s+/g, " ").trim();
  const word = (opts.word || "").toLowerCase().replace(/\s+/g, " ").trim();
  const key = keyFor(name, word);
  const record = name ? ((await opts.visitorStore.get(key, { type: "json" })) as { name?: string } | null) : null;
  const state = await getSeasonState(opts.statesStore, opts.spec.id, opts.spec, opts.now.slice(0, 10));
  return {
    key,
    member: Boolean(record),
    host: isHost(state, key),
    hostName: record?.name ?? null,
    state,
  };
}

// A member-gate refusal (403) or null when clear. The transmissions/kit door.
export function requireMember(actor: Actor): { status: number; body: Record<string, unknown> } | null {
  if (!actor.member) return { status: 403, body: { status: "no-key", door: "resident.html" } };
  return null;
}

// A host-gate refusal (403) or null when clear. A non-host and a stranger get
// the same refusal — you cannot tell from the outside whether the season exists.
export function requireHost(actor: Actor): { status: number; body: Record<string, unknown> } | null {
  if (!actor.member) return { status: 403, body: { status: "no-key", door: "resident.html" } };
  if (!actor.host) return { status: 403, body: { status: "not-a-host", door: "party.html" } };
  return null;
}

// A beat-window refusal (409) or null when the current beat is allowed. Honest,
// not a 500 — the surface simply isn't open yet (or is already past).
export function requireBeat(
  actor: Actor,
  allowed: string[],
  message: string
): { status: number; body: Record<string, unknown> } | null {
  if (!allowed.includes(actor.state.beat)) {
    return { status: 409, body: { status: "wrong-beat", beat: actor.state.beat, message } };
  }
  return null;
}
