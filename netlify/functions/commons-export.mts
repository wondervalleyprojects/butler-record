import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { loadRecords, collectTestimony, exportRows } from "./lib/commons-bridge.mts";

// THE CORPUS EXPORT ENDPOINT (plan 10, task 2). The seam between the registry
// (blobs, JS) and the corpus (repo, the local Python tool). It enumerates the
// members store, extracts consented, citeable commons testimony, and returns it
// as provenance JSON for tools/corpus/export_commons.py to stamp into files.
//
// SAFE BY DEFAULT. This dumps testimony, so it is a privacy surface. It is
// DISABLED unless a patrol token is configured in the env var COMMONS_EXPORT,
// and every request must present that token in the x-commons-export header.
// Unset env → 404, so on production (where the var is not set) the endpoint does
// not exist. This is the "runs locally / patrol-side" ruling in code: the patrol
// sets the token in its own netlify-dev env; production stays dark. No new
// MANDATORY secret — unset is the safe, inert default.
export default async (req: Request) => {
  const token = Netlify.env.get("COMMONS_EXPORT");
  if (!token) return json(404, { error: "commons export is not enabled here" });
  if (req.headers.get("x-commons-export") !== token) {
    return json(403, { error: "the corpus export is patrol-only" });
  }
  const members = getStore({ name: "visitor-memory", consistency: "strong" });
  const testimony = collectTestimony(await loadRecords(members));
  return json(200, { rows: exportRows(testimony), at: new Date().toISOString() });
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const config: Config = { path: "/api/commons/export" };
