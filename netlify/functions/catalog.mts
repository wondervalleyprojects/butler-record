import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { resolveMember, volumeView, castVote, keepsakeFrom, type Volume } from "./lib/catalog.mts";
import volume002 from "../../platform/catalog/volume-002.json" with { type: "json" };

// THE CATALOG ENDPOINT (plan 23). POST only, so a member's name and word travel
// in the body, never in a URL. One registry of volumes; a new volume is a JSON
// file plus one line here. The questionnaire itself runs on the generic journey
// endpoint (/api/journey/catalog-002/advance), window-enforced by the engine.
//
//   POST /api/catalog/:id            {name, word}          → the volume, by date
//   POST /api/catalog/:id/vote       {name, word, choice}  → one final vote
//   POST /api/catalog/:id/keepsake   {name, word}          → your own order, as cards
//
// A stranger gets 403 everywhere. Never linked from a public page (ruling b).

const volumes: Record<string, Volume> = {
  "volume-002": volume002 as unknown as Volume,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const v = volumes[context.params?.id ?? ""];
  if (!v) return json({ error: "unknown volume" }, 404);
  const action = context.params?.action ?? "";
  if (action && action !== "vote" && action !== "keepsake") return json({ error: "unknown action" }, 404);

  let body: { name?: unknown; word?: unknown; choice?: unknown } = {};
  try {
    body = JSON.parse((await req.text()).slice(0, 4000) || "{}");
  } catch {
    return json({ error: "bad request" }, 400);
  }

  const members = getStore({ name: "visitor-memory", consistency: "strong" });
  const who = await resolveMember(members, body.name, body.word);
  if (!who) return json({ status: "no-key", door: `resident.html?door=${v.door ?? ""}` }, 403);

  const catalog = getStore({ name: "catalog", consistency: "strong" });
  const now = new Date();

  if (action === "vote") {
    const r = await castVote(catalog, v, who.key, body.choice, now);
    return json(r.body, r.status);
  }
  if (action === "keepsake") {
    const k = keepsakeFrom(who.record, v);
    return k ? json({ lid: v.keepsake.lid, note: v.keepsake.note ?? "", ...k }) : json({ status: "nothing-packed" }, 404);
  }
  return json(await volumeView(v, now, catalog, who.key));
};

export const config: Config = { path: ["/api/catalog/:id", "/api/catalog/:id/:action"] };
