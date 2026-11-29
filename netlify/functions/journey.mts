import type { Context, Config } from "@netlify/functions";
import { runJourney } from "./lib/respond.mts";
import { runGroupJourney } from "./lib/respond-group.mts";
import { getSpec } from "./lib/specs.mts";

// THE GENERIC JOURNEY ENDPOINT (plan 01, task 5). Every spec-driven experience
// runs here: /api/journey/:id/advance looks the id up in the spec registry and
// hands off to the same engine /api/resident uses. /api/journey/interview/advance
// is byte-identical to /api/resident — same spec, same engine. A new world is a
// JSON file + one import line in lib/specs.mts, not new code.

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const spec = getSpec(id);
  if (!spec) {
    return new Response(
      JSON.stringify({
        error: `unknown journey: ${id}`,
        hint: "known journeys are registered in netlify/functions/lib/specs.mts",
      }),
      { status: 404, headers: { "Content-Type": "application/json" } }
    );
  }
  // A group journey (mode "group") runs shared state across a space's members
  // through the group adapter; a solo journey is byte-identical to /api/resident.
  if (spec.mode === "group") return runGroupJourney(spec, req);
  return runJourney(spec, req);
};

export const config: Config = {
  path: "/api/journey/:id/advance",
};
