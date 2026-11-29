import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { keepChapterDirect } from "./lib/memory.mts";
import { callClaude } from "./lib/generate.mts";

// THE DIRECT KEEP ENDPOINT (plan 05, task 4). The encounter night keeps a guest's
// registry entry IN COMPANY, off-model: composed aloud at the fire, read back, an
// explicit yes — then written here. Because the desert drops the signal, a keep is
// queued locally with its full consent payload and a client nonce and drained to
// this endpoint when the network returns. Idempotent per nonce (a replayed queue
// item appends nothing). Creates the GUEST's own record — never the host's.
//
// Only journeys that keep off-model are allowed as a source; the id is the
// chapter's provenance, not a member gate — the registry entry itself is the
// consent, exactly as an anonymous interview keep is.
const OFF_MODEL_KEEP_SOURCES = new Set(["encounter-night"]);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req: Request, context: Context) => {
  const id = context.params?.id ?? "";
  if (!OFF_MODEL_KEEP_SOURCES.has(id)) return json(404, { error: `no off-model keep for: ${id}` });
  if (req.method !== "POST") return json(405, { error: "POST the keep" });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { error: "expected JSON" });
  }

  const name = String(body.name ?? "").slice(0, 200).trim();
  const word = String(body.word ?? "").slice(0, 200).trim();
  const entry = String(body.entry ?? "").trim();
  const nonce = body.nonce ? String(body.nonce).slice(0, 120).trim() : undefined;
  const consent = body.consent === true;

  // A NO is never queued and never kept. Guard here too — belt and suspenders.
  if (!consent) return json(400, { error: "a keep requires explicit consent" });
  if (!name || !entry) return json(400, { error: "a keep needs a name and an entry composed in company" });

  const store = getStore({ name: "visitor-memory", consistency: "strong" });
  const apiKey = Netlify.env.get("ANTHROPIC_API_KEY");
  try {
    const result = await keepChapterDirect(store, {
      name,
      word,
      entry,
      source: id,
      nonce,
      consent: true,
      generate: callClaude,
      apiKey,
    });
    // duplicate is a success from the client's view: the entry is safely kept,
    // exactly once. The client can drain the queue item either way.
    return json(200, { status: result.duplicate ? "already-kept" : result.kept ? "kept" : "not-kept" });
  } catch (e) {
    console.error("direct keep failed", e);
    return json(503, { status: "keep-failed", error: "the registry did not take it just now" });
  }
};

export const config: Config = { path: "/api/keep/:id" };
