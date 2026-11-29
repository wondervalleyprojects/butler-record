import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { keyFor } from "./lib/identity.mts";

// THE CHANNEL IS PRIVATE (founder's correction, July 3): the community is a
// conspiracy you ENTER, not a page you stumble on. Entry = a registry record —
// the Resident's interview is the door; your kept name + word are the key.
export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const name = (url.searchParams.get("name") || "").toLowerCase().replace(/\s+/g, " ").trim();
  const word = (url.searchParams.get("word") || "").toLowerCase().replace(/\s+/g, " ").trim();
  // keyFor re-normalizes (idempotently); the hash is identical to the old inline one.
  const key = keyFor(name, word);
  const members = getStore({ name: "visitor-memory", consistency: "strong" });
  const record = name ? await members.get(key, { type: "json" }) : null;
  if (!record) {
    return new Response(JSON.stringify({ status: "no-key" }), {
      status: 403, headers: { "Content-Type": "application/json" },
    });
  }
  const store = getStore("transmissions");
  const { blobs } = await store.list();
  const keys = blobs.map((b) => b.key).sort().reverse().slice(0, 30);
  const items = [];
  for (const k of keys) {
    const t = await store.get(k, { type: "json" });
    if (t) items.push(t);
  }
  return new Response(JSON.stringify({ items }), {
    status: 200, headers: { "Content-Type": "application/json" },
  });
};

export const config: Config = { path: "/api/transmissions" };
