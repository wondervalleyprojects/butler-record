import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { resolveActor, requireHost, requireBeat } from "./lib/season-access.mts";
import { addTestimony, saveSeasonState } from "./lib/seasons.mts";
import type { SeasonSpec } from "./lib/seasons.mts";
import dinosaurZombies from "../../platform/seasons/dinosaur-zombies.json" with { type: "json" };

// THE RECORD — testimony, host-gated, at the RECORD beat (plan 04, task 6 /
// ruling f: the lever is testimony, never payment processing). Each party states
// what it did about the real thing; the season keeps their words by consent. The
// city/ecosystem shown alongside come from the HOST'S OWN registration consent
// flags — never re-asked, never widened here. One testimony per party (a
// re-submission replaces, per addTestimony). No money moves through us, anywhere.
const seasons: Record<string, SeasonSpec> = {
  "dinosaur-zombies": dinosaurZombies as unknown as SeasonSpec,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const spec = seasons[id];
  if (!spec) return json(404, { error: `unknown season: ${id}` });
  if (req.method !== "POST") return json(405, { error: "POST your testimony" });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { error: "expected JSON" });
  }
  const testimony = String(body.body ?? "").slice(0, 1200).trim();
  if (!testimony) return json(400, { error: "say what your party did" });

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
    requireBeat(actor, ["record"], "Testimony opens at THE RECORD, after the night. Not yet.");
  if (gate) return json(gate.status, gate.body);

  // Consent for what's shown alongside the words comes from the host's own
  // registration — the record never asks for more than the roster already holds.
  const entry = actor.state.roster.find((r) => r.host_id === actor.key);
  const state = addTestimony(actor.state, entry.space_id, testimony, {
    show_city: entry.show_city,
    ...(entry.city ? { city: entry.city } : {}),
    ...(entry.ecosystem_id ? { ecosystem_id: entry.ecosystem_id } : {}),
  });
  await saveSeasonState(statesStore, state);

  return json(200, { status: "recorded", testimony_count: state.testimony.length });
};

export const config: Config = { path: "/api/season/:id/testify" };
