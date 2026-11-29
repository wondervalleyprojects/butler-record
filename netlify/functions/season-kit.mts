import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { resolveActor, requireHost, requireBeat } from "./lib/season-access.mts";
import type { SeasonSpec } from "./lib/seasons.mts";
import dinosaurZombies from "../../platform/seasons/dinosaur-zombies.json" with { type: "json" };
import lastPoolParty from "../../platform/kits/last-pool-party.json" with { type: "json" };

// THE PARTY KIT — host-gated (plan 04, task 4). Two locks then a beat window:
// a registry record, membership of THIS season's roster (a host), and the season
// at PREPARE or later (the kit unlocks when it's time to build the night). The
// content is DATA (platform/kits/<id>.json); a new season's kit is a JSON file
// plus one line here. The gate logic is tested in lib/season-access.
const seasons: Record<string, SeasonSpec> = {
  "dinosaur-zombies": dinosaurZombies as unknown as SeasonSpec,
};
const kits: Record<string, unknown> = {
  "dinosaur-zombies": lastPoolParty,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const spec = seasons[id];
  const kit = kits[id];
  if (!spec || !kit) return json(404, { error: `unknown season: ${id}` });

  const url = new URL(req.url);
  const actor = await resolveActor({
    visitorStore: getStore({ name: "visitor-memory", consistency: "strong" }),
    statesStore: getStore({ name: "journey-states", consistency: "strong" }),
    spec,
    name: url.searchParams.get("name") || "",
    word: url.searchParams.get("word") || "",
    now: new Date().toISOString(),
  });

  const gate =
    requireHost(actor) ||
    requireBeat(actor, ["prepare", "night", "record"], "The kit unlocks when the season reaches PREPARE. Hold tight.");
  if (gate) return json(gate.status, gate.body);

  return json(200, { kit });
};

export const config: Config = { path: "/api/season/:id/kit" };
