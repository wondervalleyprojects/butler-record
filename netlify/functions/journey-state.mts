import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { keyFor } from "./lib/identity.mts";
import { isMember, getMembers, listFeed } from "./lib/spaces.mts";

// THE GROUP STATE READ (plan 03, task 5). A member's client polls this while it
// waits on quorum: same two locks as the feed (a registry record AND membership
// of this space), then the shared session state — which beat the room is on, who
// has spoken, and, once filed, the verdict post. Read-only; it moves nothing.
const norm = (s: string | null) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();
const json = (obj: unknown, status: number) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

export default async (req: Request, context: Context) => {
  const journeyId = context.params?.id ?? "";
  const url = new URL(req.url);
  const name = norm(url.searchParams.get("name"));
  const word = norm(url.searchParams.get("word"));
  const space = (url.searchParams.get("space") || "").trim();

  // Lock one: a real registry record.
  const members = getStore({ name: "visitor-memory", consistency: "strong" });
  const record = name ? await members.get(keyFor(name, word), { type: "json" }) : null;
  if (!record) return json({ status: "no-key" }, 403);

  // Lock two: membership of this space.
  const spaces = getStore({ name: "spaces", consistency: "strong" });
  const meId = keyFor(name, word);
  if (!space || !(await isMember(spaces, space, meId))) return json({ status: "not-a-member" }, 403);

  const states = getStore({ name: "journey-states", consistency: "strong" });
  const state = (await states.get(`group/${space}/${journeyId}`, { type: "json" })) as {
    beat?: string;
    contributions?: Record<string, Record<string, string>>;
    verdict?: { post_id?: string };
  } | null;

  // member_id → display name, so the client can attribute who has spoken.
  const roster = await getMembers(spaces, space);
  const names: Record<string, string> = {};
  for (const [id, m] of Object.entries(roster)) names[id] = m.name;

  // Once closed, hand back the filed post so the client can render it and stop polling.
  let verdict = null;
  if (state?.verdict?.post_id) {
    const posts = getStore("posts");
    const feed = await listFeed(posts, space, 10);
    verdict = feed.find((p) => p.id === state.verdict!.post_id) ?? feed.find((p) => p.kind === "verdict") ?? null;
  }

  return json({ state: state ?? null, names, verdict }, 200);
};

export const config: Config = { path: "/api/journey/:id/state" };
