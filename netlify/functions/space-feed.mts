import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { keyFor } from "./lib/identity.mts";
import { isMember, listFeed } from "./lib/spaces.mts";

// A SPACE FEED IS PRIVATE (plan 03, task 1). The same door as the transmissions
// channel plus one more lock: your kept name + word must resolve to a registry
// record AND you must be a member of THIS space. A stranger, and a member of some
// OTHER space, get the exact same 403 — spaces are not enumerable, and the
// refusal never reveals whether the space even exists.
export default async (req: Request, context: Context) => {
  const spaceId = context.params?.id ?? "";
  const url = new URL(req.url);
  const name = (url.searchParams.get("name") || "").toLowerCase().replace(/\s+/g, " ").trim();
  const word = (url.searchParams.get("word") || "").toLowerCase().replace(/\s+/g, " ").trim();

  // Lock one: a real registry record (identical to the transmissions gate).
  const members = getStore({ name: "visitor-memory", consistency: "strong" });
  const record = name ? await members.get(keyFor(name, word), { type: "json" }) : null;
  if (!record) {
    return new Response(JSON.stringify({ status: "no-key" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Lock two: membership of this specific space.
  const spaces = getStore({ name: "spaces", consistency: "strong" });
  const id = keyFor(name, word);
  if (!spaceId || !(await isMember(spaces, spaceId, id))) {
    return new Response(JSON.stringify({ status: "not-a-member" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  const posts = getStore("posts");
  const items = await listFeed(posts, spaceId, 30);
  return new Response(JSON.stringify({ items }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

export const config: Config = { path: "/api/space/:id/feed" };
