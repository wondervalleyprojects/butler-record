import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { runTick } from "./lib/seasons.mts";
import { callClaude } from "./lib/generate.mts";
import type { SeasonSpec } from "./lib/seasons.mts";
import dinosaurZombies from "../../platform/seasons/dinosaur-zombies.json" with { type: "json" };

// THE SEASON TICK — 13:20 UTC ≈ 6:20am PDT, daily, ten minutes after the dawn
// transmission. Scheduled functions run only on published deploys; the tick is
// idempotent per day (a dated guard blob), so a redeploy or a manual re-run
// never double-advances. All advance logic lives in lib/seasons.mts (pure and
// tested); this adapter only opens the real stores and hands them in.
const seasons: Record<string, SeasonSpec> = {
  "dinosaur-zombies": dinosaurZombies as unknown as SeasonSpec,
};

export default async () => {
  const statesStore = getStore({ name: "journey-states", consistency: "strong" });
  const postsStore = getStore("posts");
  const visitorStore = getStore({ name: "visitor-memory", consistency: "strong" });
  const now = new Date().toISOString().slice(0, 10);
  const apiKey = Netlify.env.get("ANTHROPIC_API_KEY");
  for (const [seasonId, spec] of Object.entries(seasons)) {
    const r = await runTick({ statesStore, postsStore, visitorStore, spec, seasonId, now, generate: callClaude, apiKey });
    console.log("season-tick:", seasonId, r.status, r.date, r.beat ?? "");
  }
};

export const config: Config = { schedule: "20 13 * * *" };
