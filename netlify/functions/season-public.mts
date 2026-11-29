import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { getSeasonState, publicView } from "./lib/seasons.mts";
import type { SeasonSpec } from "./lib/seasons.mts";
import dinosaurZombies from "../../platform/seasons/dinosaur-zombies.json" with { type: "json" };

// THE PUBLIC SEASON ENDPOINT (plan 04, task 3). No gate: this is the season's
// front doorway — theme, apocalypse, night date, countdown fuel, party count,
// the consented city roll, the seed-track teaser, and the beat bulletins. It
// serves AGGREGATE + CONSENTED data ONLY: publicView (lib/seasons.mts, tested to
// leak nothing) is the boundary, and it reads the season state alone — never a
// member store, never the registry. After the season closes it also carries the
// full setlist + testimony (consented), becoming the public record page.
const seasons: Record<string, SeasonSpec> = {
  "dinosaur-zombies": dinosaurZombies as unknown as SeasonSpec,
};

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const spec = seasons[id];
  if (!spec) {
    return new Response(JSON.stringify({ error: `unknown season: ${id}` }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }
  const statesStore = getStore({ name: "journey-states", consistency: "strong" });
  const today = new Date().toISOString().slice(0, 10);
  const state = await getSeasonState(statesStore, id, spec, today);
  return new Response(JSON.stringify(publicView(spec, state)), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=120" },
  });
};

export const config: Config = { path: "/api/season/:id/public" };
