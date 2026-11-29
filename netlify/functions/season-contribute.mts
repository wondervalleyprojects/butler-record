import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { resolveActor, requireHost, requireBeat } from "./lib/season-access.mts";
import { addTrack, saveSeasonState } from "./lib/seasons.mts";
import type { SeasonSpec } from "./lib/seasons.mts";
import dinosaurZombies from "../../platform/seasons/dinosaur-zombies.json" with { type: "json" };

// CONTRIBUTE A TRACK — host-gated, PREPARE only (plan 04, task 5). Each party
// adds ONE track to the one global setlist (idempotent by the host's party
// space). A track is {title, artist, link?} — the link points at any service;
// we embed nothing and pay nothing. On THE NIGHT every backyard plays the same
// finished setlist. Gate logic is tested in lib/season-access; the one-per-party
// rule in lib/seasons (addTrack).
const seasons: Record<string, SeasonSpec> = {
  "dinosaur-zombies": dinosaurZombies as unknown as SeasonSpec,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const spec = seasons[id];
  if (!spec) return json(404, { error: `unknown season: ${id}` });
  if (req.method !== "POST") return json(405, { error: "POST a track" });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { error: "expected JSON" });
  }
  const title = String(body.title ?? "").slice(0, 200).trim();
  const artist = String(body.artist ?? "").slice(0, 200).trim();
  const link = body.link ? String(body.link).slice(0, 500).trim() : undefined;
  if (!title || !artist) return json(400, { error: "a track needs a title and an artist" });

  const statesStore = getStore({ name: "journey-states", consistency: "strong" });
  const actor = await resolveActor({
    visitorStore: getStore({ name: "visitor-memory", consistency: "strong" }),
    statesStore,
    spec,
    name: String(body.name ?? ""),
    word: String(body.word ?? ""),
    now: new Date().toISOString(),
  });

  const gate =
    requireHost(actor) ||
    requireBeat(actor, ["prepare"], "The setlist is built during PREPARE. It isn't that beat yet.");
  if (gate) return json(gate.status, gate.body);

  const hostEntry = actor.state.roster.find((r) => r.host_id === actor.key);
  const spaceId = hostEntry.space_id;
  const { state, already } = addTrack(actor.state, spaceId, { title, artist, ...(link ? { link } : {}) });
  if (!already) await saveSeasonState(statesStore, state);

  return json(200, {
    status: already ? "already-contributed" : "contributed",
    setlist_count: state.setlist.length,
  });
};

export const config: Config = { path: "/api/season/:id/contribute" };
