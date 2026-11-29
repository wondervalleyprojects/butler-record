import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { resolveActor, requireMember } from "./lib/season-access.mts";
import type { SeasonSpec } from "./lib/seasons.mts";
import dinosaurZombies from "../../platform/seasons/dinosaur-zombies.json" with { type: "json" };

// THE FULL SETLIST — member-gated (plan 04, ruling b: the full setlist lives
// behind the member gate, the public page carries only the seed teaser; the
// research's registered-node incentive). Any registry member — not only hosts —
// may see the finished setlist, the beat bulletins, the toast, and the night
// date; a stranger gets the interview. The night page (party-night.html) reads
// this to lay out THE NIGHT and to compute the local-sunset countdown in-browser.
const seasons: Record<string, SeasonSpec> = {
  "dinosaur-zombies": dinosaurZombies as unknown as SeasonSpec,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const spec = seasons[id];
  if (!spec) return json(404, { error: `unknown season: ${id}` });

  const url = new URL(req.url);
  const actor = await resolveActor({
    visitorStore: getStore({ name: "visitor-memory", consistency: "strong" }),
    statesStore: getStore({ name: "journey-states", consistency: "strong" }),
    spec,
    name: url.searchParams.get("name") || "",
    word: url.searchParams.get("word") || "",
    now: new Date().toISOString(),
  });
  const gate = requireMember(actor);
  if (gate) return json(gate.status, gate.body);

  const s = actor.state;
  return json(200, {
    beat: s.beat,
    night_date: spec.night_date ?? "",
    toast: (spec as Record<string, unknown>).toast ?? "",
    setlist_vibe: (spec as Record<string, unknown>).setlist_vibe ?? "",
    // the finished setlist (contribution order), plus the seed at the front
    seed_tracks: spec.seed_tracks ?? [],
    setlist: s.setlist.map((t) => ({ title: t.title, artist: t.artist, ...(t.link ? { link: t.link } : {}) })),
    bulletins: s.bulletins.map((b) => ({ beat: b.beat, body: b.body, at: b.at })),
  });
};

export const config: Config = { path: "/api/season/:id/setlist" };
