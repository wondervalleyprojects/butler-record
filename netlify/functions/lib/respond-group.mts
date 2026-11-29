import { getStore } from "@netlify/blobs";
import { advanceGroup, type Spec } from "./engine.mts";
import { callClaude } from "./generate.mts";
import { getDocket, defaultDocket, renderDocketContext, docketSession } from "./dockets.mts";

// THE GROUP HTTP ADAPTER (plan 03). The counterpart to respond.mts for mode
// "group": it parses the member's turn, resolves the chosen case into the opaque
// session data + the rendered SESSION CONTEXT, and hands off to the generic group
// engine. This is the one wiring layer that knows a case is a docket; the engine
// never does. Netlify injects getStore + the API key at runtime.

const MAX_BODY = 120_000;

const json = (obj: unknown, status: number) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

export async function runGroupJourney(spec: Spec, req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "too long" }, 413);

  let body: {
    messages?: unknown;
    message?: unknown;
    name?: unknown;
    word?: unknown;
    space?: unknown;
    docket?: unknown;
  };
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "bad request" }, 400);
  }

  // The member's latest utterance is their contribution this beat. Accept either
  // a messages[] (last user turn) or a bare message; an empty first "enter" is
  // fine — the engine defaults it to entering the room.
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const lastUser = [...messages]
    .reverse()
    .find((m) => m && (m as { role?: string }).role === "user" && typeof (m as { content?: unknown }).content === "string");
  const message =
    (lastUser as { content?: string } | undefined)?.content ??
    (typeof body.message === "string" ? body.message : "");

  const name = typeof body.name === "string" ? body.name : undefined;
  const word = typeof body.word === "string" ? body.word : undefined;
  const space = typeof body.space === "string" ? body.space : undefined;

  // The case: the client's chosen docket, else the default. (For a two-phone
  // pilot the members agree on one case; the session fixes it on creation.)
  const docket = getDocket(typeof body.docket === "string" ? body.docket : undefined) ?? defaultDocket();

  const apiKey = Netlify.env.get("ANTHROPIC_API_KEY");
  const outcome = await advanceGroup(
    spec,
    message,
    {
      apiKey,
      name,
      word,
      space,
      session: docketSession(docket),
      sessionContext: renderDocketContext(docket),
    },
    { generate: callClaude, getStore }
  );

  if (outcome.status && outcome.status !== 200) {
    return json({ error: outcome.error, hint: outcome.hint }, outcome.status);
  }
  return json({ reply: outcome.reply }, 200);
}
