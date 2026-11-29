import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { keyFor } from "./lib/identity.mts";
import kobowareKit from "../../platform/kits/koboware.json" with { type: "json" };

// THE KIT ENDPOINT (plan 02, task 4). Same gate as the transmissions channel: a
// kept name (+ word, if one was set) or a 403. Members only — the kit is not a
// public download. The content is DATA (platform/kits/<id>.json), so a new kit is
// a JSON file plus one line in the registry below; this function never changes.
const kits: Record<string, unknown> = {
  koboware: kobowareKit,
};

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  const kit = kits[id];
  if (!kit) {
    return new Response(JSON.stringify({ error: `unknown kit: ${id}` }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const url = new URL(req.url);
  const name = (url.searchParams.get("name") || "").toLowerCase().replace(/\s+/g, " ").trim();
  const word = (url.searchParams.get("word") || "").toLowerCase().replace(/\s+/g, " ").trim();
  const key = keyFor(name, word);
  const members = getStore({ name: "visitor-memory", consistency: "strong" });
  const record = name ? await members.get(key, { type: "json" }) : null;
  if (!record) {
    return new Response(JSON.stringify({ status: "no-key" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ kit }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

export const config: Config = { path: "/api/kit/:id" };
