import type { Store } from "@netlify/blobs";
import { callClaude, type Msg } from "./generate.mts";
import { norm, keyFor } from "./identity.mts";
import {
  stripMarkers,
  detectConsent,
  recoverKeep,
  applyKeep,
  applyErase,
  claimsErase,
  claimsKeep,
  refusesErase,
  saysAlreadyKept,
  claimsRecall,
  detectEraseConsent,
  recoverErase,
  recoverRecall,
  lookupRecall,
  memberContextNote,
} from "./memory.mts";
import { getMembers, isMember, addPost } from "./spaces.mts";
import { windowState, type Availability } from "./availability.mts";

// THE JOURNEY ENGINE (plan 01, task 4). One generic function runs any journey
// from its spec, reproducing the live Resident's flow in the live Resident's
// order — byte-for-byte behavior, now spec-driven. The engine holds ZERO
// journey-voiced prose: every user-visible string comes from spec.fallback_lines,
// and every registry-voiced model instruction lives in lib/memory.mts.
//
// Stateless by design this phase: the client sends full history; only registry
// entries and the daily counter persist. journey_states/altitude arrive with
// the Turso migration, NOT here.
//
// generate and getStore are injected (deps) so the engine unit-tests with mocks
// and never imports the @netlify/blobs runtime value — the adapters (resident.mts,
// journey.mts) pass the real implementations.

// The engine's own honest line when a burn could not be completed. A spec may
// override it (fallback_lines.erase_failed) in its own voice; what it may never
// do is let a visitor walk away believing they were forgotten when they were not.
const ERASE_FAILED_DEFAULT =
  "I could not complete that erasure just now, and I will not tell you it is done when it is not — your record is still here. Try again in a moment, and it will go.";

// The engine's own honest lines for a journey offered for a limited time (plan
// 23). A spec may say these in its own voice (fallback_lines.not_open / closed);
// what it may never do is run outside its window.
const NOT_OPEN_DEFAULT = "This is not open yet. It opens on its own date.";
const CLOSED_DEFAULT =
  "This has closed — it was only ever here for a while. Anything you chose to keep is still yours, readable and burnable as always.";

const MAX_TURNS = 40;
const MAX_CHARS = 4000;

// One anchor beat: a fixed hinge (its `meaning`) plus responsive generation
// instructions (`surface_prompt`) plus what moves the room onward (`advance`).
// The solo engine never reads beats (solo journeys are prose-driven in
// system_sections); the GROUP engine does — a shared room needs server-side
// knowledge of which beat it is on and who has spoken.
export type Beat = {
  id: string;
  meaning: string;
  surface_prompt: string;
  advance: {
    on_reply?: boolean;
    on_return_visit?: boolean;
    after_hours?: number;
    on_group_quorum?: number;
    on_real_event?: string;
  };
  consent_gate?: boolean;
  estrangement?: boolean;
};

export type Completion = {
  grants_space?: string;
  grants_journey?: string;
  altitude_reset?: boolean;
  // On the final beat, compose ONE post of this kind and file it to the space
  // feed. The kind ('verdict', 'note', ...) comes from here, never hardcoded —
  // the engine knows nothing of what is being decided.
  posts_to_feed?: { kind: string };
};

export type Spec = {
  id: string;
  system_sections?: string[];
  fallback_lines: {
    no_key: string;
    rate_limited: string;
    error: string;
    registry_slow: string;
    empty_reply: string;
    keep_failed: string;
    // The burn could not be completed. Optional: the engine carries an honest
    // default (ERASE_FAILED_DEFAULT) so no spec is broken by its absence, but a
    // world that has a voice should say this in its own.
    erase_failed?: string;
    // group only: the room POSTs again after it has already closed.
    session_closed?: string;
    // The availability window (plan 23): before it opens / after it closes.
    // Optional — the engine carries honest defaults.
    not_open?: string;
    closed?: string;
  };
  registry?: { enabled?: boolean; store?: string };
  counter_key?: string;
  // "registry": the journey admits only kept members — advance requires
  // {name, word}, verifies a record exists, and speaks to them through it.
  // "open": explicitly anonymous, unauthenticated, no gate (an open-door gift —
  // plan 07). Absent behaves identically to "open" (the interview's default).
  entry_rule?: "registry" | "open";
  // HARD CAPS (plan 07). An OPEN, unauthenticated door on the metered key needs
  // a real ceiling, not just the model's own 429. Both optional; a spec without
  // `caps` is unaffected (the interview is unchanged, the golden holds).
  //  - session_turns: refuse once a single conversation exceeds this many user
  //    turns (bounds one visitor's model calls).
  //  - daily: refuse to START new conversations past this many per UTC day
  //    (bounds the door's total daily model calls to daily × session_turns).
  caps?: { session_turns?: number; daily?: number };
  // THREADED JOURNEYS (plan 05). A journey where ONE session holds several people,
  // each their own conversational thread on one shared device. Generic machinery —
  // any journey MAY thread; the story lives entirely in the spec. When enabled, a
  // request tagged env.thread.anonymous runs UNGATED and anonymous even on a
  // registry-gated spec: the session-opener's verification authorized the session,
  // and this thread is a fresh voice that gets NO member context and whose keep (if
  // any) creates that voice's OWN record from the marker name — the interview's
  // anonymous path — never a chapter on the opener's record. This is the SEAM
  // RULING: routing keeps to the verified opener here (plan 02's precedent) would
  // file strangers' memories into the opener's record and read it back to strangers.
  threads?: { enabled?: boolean };
  // GROUP MODE (plan 03). "group": the journey runs as shared state across a
  // space's members — quorum gates each beat, and the last beat files a post.
  // Absent or "solo": the stateless single-visitor engine above, untouched.
  mode?: "solo" | "group";
  space_id?: string;
  voice?: string;
  beats?: Beat[];
  completion?: Completion;
  // DOOR PROVENANCE (plan 07). Optional map from a door id to a system-prompt
  // section the journey injects when a visitor arrives through that door. Spec-
  // level content; the engine stays generic — it only concatenates the matching
  // line, and only when a door is present (a no-door conversation is unchanged).
  door_acknowledgments?: Record<string, string>;
  // THE AVAILABILITY WINDOW (plan 23, the Catalog). Calendar days on the valley's
  // clock (Pacific): open from `opens`, closed from `closes`. Absent = always open
  // — every spec written before October 2, 2026, and the golden prompt, untouched.
  availability?: Availability;
};

// The shared state of one group session, held at journey-states
// group/<space_id>/<journey_id> (strong consistency — quorum is a race
// otherwise). `session` is opaque per-session data the engine carries but never
// inspects (e.g. a chosen case id + its reference ruling), passed in by the
// adapter and mirrored verbatim into the filed post's data_json.
export type GroupState = {
  beat: string;
  session?: Record<string, unknown>;
  arrivals: Record<string, string>; // member_id → first-seen ISO
  contributions: Record<string, Record<string, string>>; // beat_id → member_id → text
  verdict?: { at: string; post_id: string }; // set once the completion post is filed
  updated_at: string;
};

type GetStore = (opts: { name: string; consistency: "strong" }) => Store;
// `now` is injectable so the window is testable on both edges without a clock.
export type Deps = { generate?: typeof callClaude; getStore?: GetStore; now?: () => Date };

// Outside its window a journey refuses BEFORE the gate and before any model
// call — no member lookup, no counter, no spend. Pure date logic (availability.mts).
function windowRefusal(spec: Spec, deps: Deps): Outcome | null {
  const state = windowState(spec.availability, deps.now ? deps.now() : new Date());
  if (state === "open") return null;
  const fb = spec.fallback_lines;
  return { reply: state === "before" ? fb.not_open ?? NOT_OPEN_DEFAULT : fb.closed ?? CLOSED_DEFAULT };
}
// apiKey is the environment; name/word are the per-request member credentials,
// present only for registry-gated journeys (the adapter parses them from the body).
// space/session/sessionContext are group-only: which space the session runs in,
// the opaque per-session data for a NEW session, and a rendered context string
// the adapter injects into the prompt (both built from content the engine never
// names).
export type Env = {
  apiKey: string | undefined;
  name?: string;
  word?: string;
  space?: string;
  session?: Record<string, unknown>;
  sessionContext?: string;
  // Threaded journeys only (plan 05). Absent (or {}) is the gated, verified path —
  // the session-opener. {anonymous:true} is a fresh ungated voice within the
  // session: no gate, no member context, keeps route to the marker name. `id`
  // distinguishes threads for the caller; the engine is stateless and ignores it.
  thread?: { anonymous?: boolean; id?: string };
  // Door provenance (plan 07). The already-validated id of the door the visitor
  // arrived through (the adapter drops unknown ids). Absent for a direct arrival.
  door?: string;
};

// The engine's result. A 200 carries {reply}; a gated journey with no valid
// member returns {status: 403, error, hint} for the adapter to render.
export type Outcome = { reply: string; status?: number; error?: string; hint?: string };

// The full system prompt, assembled from the spec's ordered sections. For the
// interview journey this reproduces the canonical SYSTEM_PROMPT byte-for-byte
// (split("\n\n").join("\n\n") is an identity — see tools/probe/golden).
export function assembleSystemPrompt(spec: Spec): string {
  return (spec.system_sections ?? []).join("\n\n");
}

// The request guardrails, lifted verbatim: same roles, same non-empty filter,
// same MAX_TURNS window, same MAX_CHARS cap. Idempotent (safe to re-run).
export function trimMessages(raw: unknown): Msg[] {
  const arr = Array.isArray(raw) ? (raw as Msg[]) : [];
  return arr
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
    )
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
}

export async function advance(
  spec: Spec,
  rawMessages: Msg[],
  env: Env,
  deps: Deps = {}
): Promise<Outcome> {
  const refused = windowRefusal(spec, deps);
  if (refused) return refused;

  const generate = deps.generate ?? callClaude;
  const fb = spec.fallback_lines;
  const system = assembleSystemPrompt(spec);
  const messages = trimMessages(rawMessages);

  const apiKey = env.apiKey;
  if (!apiKey) return { reply: fb.no_key };

  // THE REGISTRY GATE (generic). A registry-gated journey admits only kept
  // members: verify the {name, word} record exists (same lookup as the
  // transmissions gate), 403 otherwise. For a verified member, build the MEMBER
  // CONTEXT block so the journey speaks to someone it already knows, and carry
  // the member identity so any keep inside the journey APPENDS to THEIR record.
  let member: { name: string; word: string } | undefined;
  let memberContext = "";
  // An anonymous thread of a threaded journey is deliberately ungated: the
  // session-opener's verification authorized the session, and this fresh voice
  // gets no gate, no member context, and (if it keeps) the marker-name path — the
  // interview's anonymous keep. This is the SEAM RULING (see Spec.threads).
  const anonThread = spec.threads?.enabled === true && env.thread?.anonymous === true;
  if (spec.entry_rule === "registry" && !anonThread) {
    const gateStore =
      deps.getStore && spec.registry?.store
        ? deps.getStore({ name: spec.registry.store, consistency: "strong" })
        : null;
    const name = env.name ?? "";
    const word = env.word ?? "";
    const record =
      gateStore && norm(name) ? await gateStore.get(keyFor(name, word), { type: "json" }) : null;
    if (!record) {
      return {
        reply: "",
        status: 403,
        error: "this journey is for registry members",
        hint: "the Resident conducts interviews at wondervalleyusa.com",
      };
    }
    member = { name, word };
    memberContext = memberContextNote(record as Parameters<typeof memberContextNote>[0]);
  }
  // The system prompt the model actually sees — base sections plus, for a gated
  // journey, the member's record.
  let sys = memberContext ? system + "\n\n" + memberContext : system;
  // DOOR PROVENANCE (plan 07). If the visitor arrived through a known door and
  // this spec carries a line for it, the journey greets them through it. Injected
  // only when both are present, so a no-door conversation is byte-identical to
  // before (the golden prompt holds).
  const doorAck = env.door ? spec.door_acknowledgments?.[env.door] : undefined;
  if (doorAck) sys += "\n\n" + doorAck;

  // THE PER-SESSION TURN CAP (plan 07). An open door bounds one conversation:
  // past the cap, refuse before spending another model call. Counts user turns in
  // the (already trimmed) history. No-op for a spec without caps.
  if (spec.caps?.session_turns) {
    const userTurns = messages.filter((m) => m.role === "user").length;
    if (userTurns > spec.caps.session_turns) return { reply: fb.rate_limited };
  }

  // The funnel's number: a conversation's first user message = one journey
  // started. A daily counter blob, nothing else — no identity, no content.
  // THE HARD DAILY CAP (plan 07) rides the same counter: at a new conversation,
  // if the day is already at the cap, refuse WITHOUT incrementing or generating.
  if (spec.counter_key && messages.length === 1 && deps.getStore) {
    try {
      const counters = deps.getStore({ name: "counters", consistency: "strong" });
      const day = new Date().toISOString().slice(0, 10);
      const n = ((await counters.get(`${spec.counter_key}/${day}`, { type: "json" })) as number | null) ?? 0;
      if (spec.caps?.daily && n >= spec.caps.daily) return { reply: fb.rate_limited };
      await counters.setJSON(`${spec.counter_key}/${day}`, n + 1);
    } catch (e) {
      console.error("counter failed (non-fatal)", e);
    }
  }

  const first = await generate(apiKey, sys, messages);
  if (!first.ok) {
    return {
      reply: first.status === 429 || first.status === 529 ? fb.rate_limited : fb.error,
    };
  }

  let reply = first.reply;

  // THE REGISTRY — only for journeys that enable it. keep, then erase, then
  // recall, exactly as the live Resident ordered them.
  if (spec.registry?.enabled && deps.getStore && spec.registry.store) {
    const store = deps.getStore({ name: spec.registry.store, consistency: "strong" });

    // Consent obtained in prose but the marker may be missing — recover it.
    const prevAssistant = messages.length >= 2 ? messages[messages.length - 2].content : "";
    const lastUser = messages[messages.length - 1].content;
    // INTENT, NOT PROSE (September 22). Whether a keep was meant is decided by
    // the CONVERSATION — the visitor consented — or by the reply claiming one.
    // Prose matching alone is leaky: the live Resident burned a record in words
    // ("Done. None of it sits in the registry anymore") that no claim pattern
    // caught, and the false sentence stood. Intent is the reliable signal.
    const keepIntended = detectConsent(prevAssistant, lastUser) || claimsKeep(reply);
    if (keepIntended) {
      reply = await recoverKeep(reply, messages, generate, apiKey);
    }
    // Intended, and still markerless after recovery → nothing was written. Never
    // let the visitor believe otherwise. ("Already kept" is left alone: true.)
    if (keepIntended && !/<remember\b/.test(reply) && !saysAlreadyKept(reply)) {
      reply = fb.keep_failed;
    }

    reply = await applyKeep(reply, store, fb.keep_failed, { source: spec.id, member, door: env.door, generate, apiKey });

    // THE BURN (hardened 2026-09-22, plan 11's red hour). The model routinely
    // announces a burn — "It's done. No copy, no trace" — and omits the marker,
    // so the record survives the sentence that says it doesn't. Recover the
    // marker the same way a missing keep is recovered; then VERIFY the delete;
    // and if the record is still there, never let the false claim reach them.
    const eraseIntended = detectEraseConsent(prevAssistant, lastUser) || claimsErase(reply);
    if (eraseIntended) {
      reply = await recoverErase(reply, messages, generate, apiKey);
    }
    const { reply: afterErase, erased, found, searched } = await applyErase(reply, store, { member, messages });
    reply = afterErase;
    // The burn was meant, and the record is still there. Whatever the prose said,
    // the honest line replaces it — unless the Resident already said plainly that
    // there was nothing to burn, which is true and stands.
    // Meant, and the record is STILL THERE → the honest failure line, whatever
    // the prose said. If nothing was found under any identity they offered, the
    // Resident's own words stand: there is nothing to burn (and a marker was
    // produced, so it tried). Only a surviving record is a broken promise.
    // The burn was meant and did not happen → the honest line, whatever the
    // prose said. Two ways it did not happen: no marker was ever produced (the
    // engine never looked), or the record was found and survived. The one case
    // left alone is a completed search that found nothing — then they really
    // are forgotten, and the Resident's own words stand.
    if (eraseIntended && !erased && !refusesErase(reply) && (!searched || found)) {
      reply = fb.erase_failed ?? ERASE_FAILED_DEFAULT;
    }

    // THE RETURN. Same failure shape: the model writes "give me a moment with
    // the registry" and drops the <recall/>, leaving the visitor on a promise
    // nothing will ever answer. Recover it, and if it cannot be recovered say
    // so honestly instead of going quiet.
    if (claimsRecall(reply)) {
      reply = await recoverRecall(reply, messages, generate, apiKey);
    }
    const { reply: afterRecall, registryNote } = await lookupRecall(reply, store);
    reply = afterRecall;
    if (registryNote !== null) {
      const second = await generate(apiKey, sys + "\n\n" + registryNote, messages);
      const settled = second.ok ? stripMarkers(second.reply) : "";
      // A second pass that asks for ANOTHER moment with the registry is the same
      // dangling promise in a new costume: the lookup already happened. Say the
      // honest slow line instead of promising a third time.
      reply = settled && !claimsRecall(settled) ? settled : fb.registry_slow;
    } else if (claimsRecall(reply)) {
      reply = fb.registry_slow;
    }
  }

  // Belt and suspenders: no marker syntax ever reaches a visitor,
  // and no visitor ever receives silence.
  reply = stripMarkers(reply);
  if (reply.length < 2 || reply === "…") {
    reply = fb.empty_reply;
  }

  return { reply };
}

// ===========================================================================
// GROUP MODE (plan 03, task 2). A shared room: several members of one space
// move through the same beats together, and the last beat files one post to the
// space's feed. Everything below is generic — it knows about beats, quorum,
// contributions, spaces and posts, and NOTHING about what is being decided. The
// host's voice, the beats' meaning, and the session's content all arrive as data
// (spec + injected sessionContext); the engine only runs the machine.
//
// State lives at journey-states group/<space>/<journey_id> under STRONG
// consistency: quorum is a read-modify-write race otherwise (P3's July-3 lesson).
// Two members POSTing in the same instant remains a narrow residual race — a
// two-phones-in-one-living-room session takes turns — documented, not yet locked.

// Finish a group reply: honor a consented keep (the interview's ritual, routed
// to THIS member — a game night keeps no chapter by default, but if a member
// explicitly asks the court to remember something, the same consent machinery
// applies unchanged), strip any marker syntax, never return silence. Runs BEFORE
// a completion post is filed, so no marker can ever reach the feed.
async function finishGroupReply(
  raw: string,
  spec: Spec,
  fb: Spec["fallback_lines"],
  opts: { store: Store | null; member: { name: string; word: string }; generate: typeof callClaude; apiKey: string }
): Promise<string> {
  let reply = raw;
  if (spec.registry?.enabled && opts.store) {
    reply = await applyKeep(reply, opts.store, fb.keep_failed, {
      source: spec.id,
      member: opts.member,
      generate: opts.generate,
      apiKey: opts.apiKey,
    });
  }
  reply = stripMarkers(reply);
  if (reply.length < 2 || reply === "…") reply = fb.empty_reply;
  return reply;
}

// Render one beat's contributions, attributed by display name, for the prompt.
function renderContributions(
  byMember: Record<string, string> | undefined,
  displayName: (id: string) => string
): string {
  return Object.entries(byMember ?? {})
    .map(([id, text]) => `— ${displayName(id)}: ${text}`)
    .join("\n");
}

// `message` is this member's single contribution to the current beat (the last
// user turn from the client). Group play is turn-based: state is the source of
// truth, so the engine needs only the newest utterance, not the whole history.
export async function advanceGroup(
  spec: Spec,
  message: string,
  env: Env,
  deps: Deps = {}
): Promise<Outcome> {
  const refused = windowRefusal(spec, deps);
  if (refused) return refused;

  const generate = deps.generate ?? callClaude;
  const fb = spec.fallback_lines;
  const apiKey = env.apiKey;
  if (!apiKey) return { reply: fb.no_key };
  if (!deps.getStore) return { reply: fb.error };

  const beats = spec.beats ?? [];
  if (beats.length === 0) return { reply: fb.error };
  const text = String(message ?? "").slice(0, MAX_CHARS);

  // 1. THE REGISTRY GATE — same lookup the solo engine uses. Only kept members
  // are admitted, and we speak to them through their record.
  const gateStore =
    spec.registry?.store ? deps.getStore({ name: spec.registry.store, consistency: "strong" }) : null;
  const name = env.name ?? "";
  const word = env.word ?? "";
  const record = gateStore && norm(name) ? await gateStore.get(keyFor(name, word), { type: "json" }) : null;
  if (!record) {
    return {
      reply: "",
      status: 403,
      error: "this journey is for registry members",
      hint: "the Resident conducts interviews at wondervalleyusa.com",
    };
  }
  const me = keyFor(name, word);

  // 2. THE SPACE GATE — membership of THIS space. A non-member and a member of
  // some other space get the same refusal; spaces are not enumerable.
  const spaceId = env.space ?? "";
  const spaces = deps.getStore({ name: "spaces", consistency: "strong" });
  if (!spaceId || !(await isMember(spaces, spaceId, me))) {
    return {
      reply: "",
      status: 403,
      error: "this room is for its members",
      hint: "you are not part of this space",
    };
  }

  // 3. LOAD OR OPEN the shared state (strong consistency).
  const states = deps.getStore({ name: "journey-states", consistency: "strong" });
  const stateKey = `group/${spaceId}/${spec.id}`;
  const nowIso = new Date().toISOString();
  let state = (await states.get(stateKey, { type: "json" })) as GroupState | null;
  if (!state) {
    state = { beat: beats[0].id, arrivals: {}, contributions: {}, updated_at: nowIso };
    if (env.session) state.session = env.session;
    // The funnel's number: a new session started. Best-effort, never fatal.
    if (spec.counter_key) {
      try {
        const counters = deps.getStore({ name: "counters", consistency: "strong" });
        const day = nowIso.slice(0, 10);
        const n = ((await counters.get(`${spec.counter_key}/${day}`, { type: "json" })) as number | null) ?? 0;
        await counters.setJSON(`${spec.counter_key}/${day}`, n + 1);
      } catch (e) {
        console.error("counter failed (non-fatal)", e);
      }
    }
  }

  // Already closed: a straggler POSTs after the post was filed. Say so gently,
  // change nothing.
  if (state.verdict) {
    return { reply: fb.session_closed ?? fb.empty_reply };
  }

  const idx = beats.findIndex((b) => b.id === state.beat);
  const beat = beats[idx] ?? beats[0];

  // 4. RECORD this member's contribution for the current beat.
  state.arrivals[me] ??= nowIso;
  (state.contributions[beat.id] ??= {})[me] = text;
  state.updated_at = nowIso;

  // Display names, for who-the-room-still-waits-for (the id hash is one-way).
  const members = await getMembers(spaces, spaceId);
  const memberIds = Object.keys(members);
  const displayName = (id: string) => members[id]?.name ?? "someone";

  const quorumN = beat.advance.on_group_quorum ?? memberIds.length ?? 1;
  const contributors = Object.keys(state.contributions[beat.id]);
  const waiting = memberIds.filter((id) => !contributors.includes(id)).map(displayName);

  // The base prompt: sections + voice + this member's record + injected context.
  let sys = assembleSystemPrompt(spec);
  if (spec.voice) sys += "\n\n" + spec.voice;
  sys += "\n\n" + memberContextNote(record as Parameters<typeof memberContextNote>[0]);
  if (env.sessionContext) sys += "\n\n" + env.sessionContext;

  const userTurn: Msg[] = [{ role: "user", content: text || "(enters the room)" }];

  // 5a. QUORUM NOT YET MET — hold the room.
  if (contributors.length < quorumN) {
    const note =
      `SHARED SESSION — you are hosting more than one member in one room at once. ` +
      `The room's current moment: "${beat.meaning}". ${beat.surface_prompt}\n` +
      `Spoken so far this moment:\n${renderContributions(state.contributions[beat.id], displayName)}\n` +
      `The room is NOT yet full — it still waits on: ${waiting.join(", ") || "the others"}. ` +
      `Acknowledge ${displayName(me)} warmly, hold the room, and name who is still awaited. ` +
      `Do NOT move the room forward or deliver this moment's resolution until everyone has spoken.`;
    await states.setJSON(stateKey, state);
    const out = await generate(apiKey, sys + "\n\n" + note, userTurn);
    if (!out.ok) return { reply: out.status === 429 || out.status === 529 ? fb.rate_limited : fb.error };
    const reply = await finishGroupReply(out.reply, spec, fb, { store: gateStore, member: { name, word }, generate, apiKey });
    return { reply };
  }

  // 5b. QUORUM MET — resolve this moment and move the room on. If moving on
  // lands on a final beat that files a post, close the session there.
  const next = beats[idx + 1];
  const closesHere = !next || (isLast(beats, next) && Boolean(spec.completion?.posts_to_feed));

  let note: string;
  if (next && !closesHere) {
    state.beat = next.id;
    note =
      `SHARED SESSION — the room is now full for the moment "${beat.meaning}". Everyone has spoken:\n` +
      `${renderContributions(state.contributions[beat.id], displayName)}\n` +
      `Give this moment its resolution, then carry the room into what comes next: "${next.meaning}". ${next.surface_prompt}`;
  } else {
    // The closing generation. If there is a distinct final beat, frame the close
    // with IT (e.g. the adjournment); otherwise close on this beat.
    const closingBeat = next ?? beat;
    if (next) state.beat = next.id;
    note =
      `SHARED SESSION — the room has reached its decision at "${beat.meaning}". Everyone has spoken:\n` +
      `${renderContributions(state.contributions[beat.id], displayName)}\n` +
      `Now bring the room to its close (${closingBeat.meaning}). ${closingBeat.surface_prompt}\n` +
      `Read the members' decision and their stated reasons back to them faithfully and in their own words, and set it down for the record.`;
  }

  const out = await generate(apiKey, sys + "\n\n" + note, userTurn);
  if (!out.ok) return { reply: out.status === 429 || out.status === 529 ? fb.rate_limited : fb.error };
  const reply = await finishGroupReply(out.reply, spec, fb, { store: gateStore, member: { name, word }, generate, apiKey });

  // File the completion post exactly once, on close.
  if (closesHere && spec.completion?.posts_to_feed) {
    try {
      const posts = deps.getStore({ name: "posts", consistency: "strong" });
      const filed = await addPost(posts, {
        space_id: spaceId,
        author: "steward",
        kind: spec.completion.posts_to_feed.kind,
        body: reply,
        // The members' reasons ARE their contributions, kept verbatim; the
        // opaque session data (e.g. the case id + reference ruling) rides along
        // unread. The lobby card never lies.
        data_json: { ...(state.session ?? {}), contributions: state.contributions },
      });
      state.verdict = { at: nowIso, post_id: filed.id };
    } catch (e) {
      console.error("completion post failed", e);
    }
  }

  await states.setJSON(stateKey, state);
  return { reply };
}

function isLast(beats: Beat[], beat: Beat): boolean {
  return beats.length > 0 && beats[beats.length - 1].id === beat.id;
}
