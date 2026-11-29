import { getStore } from "@netlify/blobs";
import { advance, trimMessages, type Spec } from "./engine.mts";
import { callClaude } from "./generate.mts";
import { isKnownDoor } from "./doorways.mts";

// THE HTTP ADAPTER — the one place request parsing and the {reply} contract
// live, shared by every journey endpoint so they behave IDENTICALLY (plan 01,
// task 5: /api/resident and /api/journey/interview/advance must be the same).
// The guardrails here (POST-only, MAX_BODY, the bad-request 400) are lifted
// verbatim from the pre-refactor resident.mts. Everything downstream — the
// no-key/rate-limit/error/reply outcomes — is a 200 carrying {reply}, exactly
// as before. Netlify injects getStore + the API key at runtime.

const MAX_BODY = 120_000;

const ok = (reply: string) =>
  new Response(JSON.stringify({ reply }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const bad = (error: string, status: number) =>
  new Response(JSON.stringify({ error }), { status });

export async function runJourney(spec: Spec, req: Request): Promise<Response> {
  if (req.method !== "POST") return bad("POST only", 405);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return bad("too long", 413);

  let body: { messages?: unknown; name?: unknown; word?: unknown; thread?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("bad request", 400);
  }

  const messages = trimMessages(Array.isArray(body.messages) ? body.messages : []);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return bad("bad request", 400);
  }

  // Member credentials for registry-gated journeys; ignored by anonymous ones.
  const name = typeof body.name === "string" ? body.name : undefined;
  const word = typeof body.word === "string" ? body.word : undefined;

  // DOORWAY PROVENANCE (plan 07). A ?door=<id> in the query names the door the
  // visitor arrived through. Honored only if it names a real door in the registry;
  // an unknown id is dropped silently here — no error surface to probe. Every
  // journey endpoint that goes through this adapter inherits it (the interview
  // via /api/resident, any spec via /api/journey/:id/advance).
  let door: string | undefined;
  try {
    const q = new URL(req.url).searchParams.get("door");
    if (isKnownDoor(q)) door = q as string;
  } catch {
    // A malformed URL simply means no door — never a failure.
  }

  // Threaded journeys only (plan 05): {anonymous:true} tags an ungated per-person
  // thread within an authorized session. Ignored by non-threaded specs.
  let thread: { anonymous?: boolean; id?: string } | undefined;
  if (body.thread && typeof body.thread === "object") {
    const t = body.thread as { anonymous?: unknown; id?: unknown };
    thread = {
      anonymous: t.anonymous === true,
      id: typeof t.id === "string" ? t.id : undefined,
    };
  }

  const apiKey = Netlify.env.get("ANTHROPIC_API_KEY");
  const outcome = await advance(spec, messages, { apiKey, name, word, thread, door }, { generate: callClaude, getStore });
  // The gate's 403 (or any non-200 outcome) is rendered as {error, hint}; the
  // normal path is a 200 carrying {reply}.
  if (outcome.status && outcome.status !== 200) {
    return new Response(JSON.stringify({ error: outcome.error, hint: outcome.hint }), {
      status: outcome.status,
      headers: { "Content-Type": "application/json" },
    });
  }
  return ok(outcome.reply);
}
