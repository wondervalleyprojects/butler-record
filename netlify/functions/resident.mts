import type { Context, Config } from "@netlify/functions";
import { runJourney } from "./lib/respond.mts";
import { getSpec } from "./lib/specs.mts";

// The Resident, Face A: the public voice of Wonder Valley, USA — an immersive
// first-contact fiction conducted by a real machine intelligence. Face B (the
// ranger) lives in the repo and the log.
//
// As of the Phase 2 engine refactor (plan 01) this file is a THIN ADAPTER:
// /api/resident is secretly journey "interview". The system prompt, the registry
// (memory with consent — the thesis feature), the fallback strings, and the
// whole flow now live in platform/journeys/interview.json + the generic engine
// (netlify/functions/lib/). The canonical prompt's reference copy is preserved
// byte-for-byte at tools/probe/golden/interview-prompt.txt. Behavior is
// unchanged: same path, same {reply} contract, same guardrails.

export default async (req: Request, _context: Context) => {
  const spec = getSpec("interview");
  if (!spec) {
    return new Response(JSON.stringify({ error: "interview spec missing" }), { status: 500 });
  }
  return runJourney(spec, req);
};

export const config: Config = {
  path: "/api/resident",
};
