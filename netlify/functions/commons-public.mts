import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { loadRecords, collectTestimony, loadFlags, commonsPublicView } from "./lib/commons-bridge.mts";
import content from "../../platform/commons-public.json" with { type: "json" };

// THE PUBLIC COMMONS ENDPOINT (plan 10, task 4). No gate: this is the commons'
// front doorway. It serves AGGREGATE + CLEARED-CONSENTED data ONLY —
// commonsPublicView (lib/commons-bridge.mts, tested to leak nothing) is the
// boundary. It shows: what the commons is (founder-editable DRAFT prose), the
// honest COUNT of testimony kept (so the record reads as alive and growing —
// ruling a1: a dead archive recruits no one), the cleared+citeable excerpts,
// and THE GAPS (what the record does not know yet — ruling a3, the recruiter).
//
// PRIVACY (same posture as the season public page, plan 04): no member store is
// keyed, no name/word is read from a request, and the only testimony bodies that
// leave here are cleared AND citeable — private and uncleared testimony
// contribute to the count and nothing else. No member-identifying field is ever
// in the response (proven by the probe, task 6).
export default async (req: Request) => {
  const members = getStore({ name: "visitor-memory", consistency: "strong" });
  const commons = getStore({ name: "commons", consistency: "strong" });
  let view = { kept: 0, excerpts: [] as unknown[], gaps: content.gaps };
  try {
    const testimony = collectTestimony(await loadRecords(members));
    const cleared = await loadFlags(commons, "cleared");
    view = commonsPublicView(testimony, cleared, content.gaps);
  } catch (e) {
    // The doorway stands even if the record is briefly unreachable — it shows
    // what it is and what it needs, with a count of zero.
    console.error("commons-public read failed (non-fatal)", e);
  }
  return new Response(
    JSON.stringify({ draft: content.draft, intro: content.intro, ...view }),
    { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=120" } }
  );
};

export const config: Config = { path: "/api/commons/public" };
