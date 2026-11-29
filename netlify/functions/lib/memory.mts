import type { Store } from "@netlify/blobs";
import { norm, keyFor } from "./identity.mts";
import type { Msg } from "./generate.mts";

// MEMORY WITH CONSENT — the registry, lifted verbatim from resident.mts (plan
// 01, task 2). Marker parsing, the three store operations against the registry
// store (strong consistency, opened by the engine), MAX_ENTRY enforcement, and
// consent-recovery all live here. Every registry-voiced string the model is
// instructed with lives here too, so the engine holds ZERO such prose.

export const MAX_ENTRY = 1200; // chars, ~150 words ceiling on registry entries
export const MAX_CHAPTERS = 12; // chapters kept per member before the record forgets WELL

// A generation function shaped like generate.callClaude — passed in so the
// engine can inject a mock in tests.
export type GenerateFn = (
  apiKey: string,
  system: string,
  messages: Msg[]
) => Promise<{ ok: boolean; status: number; reply: string }>;

// A single chapter of a member's life-record (schema.sql `memories`: append-only,
// visit 2 appends, never edits). `source` is the journey id that wrote it, or
// "distilled" for a model-composed compression of older chapters.
export type Chapter = {
  entry: string;
  at: string;
  source: string;
  span?: { from: string; to: string }; // distilled chapters only: what dates they cover
  sources?: string[]; // distilled chapters only: which journeys they compressed
  nonce?: string; // direct keeps (plan 05): the client nonce, so a replayed queue item never double-keeps
  door?: string; // doorway provenance (plan 07): the door id the visitor arrived through, if any. Distinct from `source` (the journey id) — a consented note of arrival, never a tracking token.
  // CONSENT FLAGS (plan 10, the commons). A testimony chapter carries the teller's
  // own choices, per-contribution. Generic fields — the engine never names them;
  // only a spec that instructs the model to emit them ever sets them, so an
  // interview chapter never carries any. A chapter bearing ANY of these is
  // consented testimony: kept verbatim or burned, never compressed (the seam
  // ruling — see distillOldest's exemption).
  cite_as?: "name" | "neighbor" | "private"; // how the teller may be attributed on public surfaces
  dawn?: boolean; // the teller consents to being spoken, attributed per cite_as, in the dawn transmission
  how_known?: string; // the teller's OWN answer to "how do you know the valley?" — never ranked, only recorded (ruling a5, the gentrification-of-memory guard)
  cleared?: boolean; // a moderation pass (the founder, or the patrol flagging to him) cleared this for public surfaces (ruling d). Absent/false = private until cleared.
};

// The record on disk. v2 carries `entries` (chapters). A v1 record (single
// `entry` string) is read as one chapter and migrated in place on the next write.
type RecordV1 = { name?: string; hasWord?: boolean; entry?: string; first?: string; updated?: string; visits?: number };
type RecordV2 = { name: string; hasWord: boolean; entries: Chapter[]; first: string; updated: string; visits: number };
type AnyRecord = (RecordV1 & Partial<RecordV2>) | null;

// MARKER SHAPES (September 22, 2026). The model is asked for a self-closing
// marker and does not always oblige: <erase .../>, <erase ...>, and
// <erase ...></erase> all occur in real transcripts. Accepting only the first
// made the registry silently intermittent — a burn the engine never saw, and a
// raw tag that stripMarkers could not strip either, so the visitor saw the
// syntax. One tolerant pattern per verb, used by EVERY parse site.
const MARK = (verb: string) => new RegExp(`<${verb}\\b([^>]*?)\\s*/?>(?:\\s*</${verb}\\s*>)?`, "i");
const MARK_G = (verb: string) => new RegExp(`<${verb}\\b([^>]*?)\\s*/?>(?:\\s*</${verb}\\s*>)?`, "gi");

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(name + "\\s*=\\s*[\"']([^\"']*)[\"']"));
  return m ? m[1] : "";
}

// Normalize a marker's cite_as attribute to the three legal values (plan 10,
// ruling a1). Empty → undefined (no flag). Any unrecognized value is treated as
// the MOST private ("private"): a fail-closed default, never fail-open, so a
// garbled flag can never over-expose a teller.
function parseCiteAs(raw: string): "name" | "neighbor" | "private" | undefined {
  const v = (raw || "").trim().toLowerCase();
  if (!v) return undefined;
  if (v === "name") return "name";
  if (v === "neighbor" || v === "a neighbor") return "neighbor";
  return "private";
}

// BACKWARD-COMPATIBLE READ. A v2 record hands back its chapters untouched; a v1
// record (single `entry`) becomes one chapter, sourced as the interview — the
// only journey that wrote records before chapters existed. Never drops the old
// entry. Returns [] for an absent/empty record.
export function recordChapters(record: AnyRecord): Chapter[] {
  if (record && Array.isArray(record.entries)) return record.entries;
  if (record && typeof record.entry === "string" && record.entry.length > 0) {
    return [{ entry: record.entry, at: record.updated ?? record.first ?? "", source: "interview" }];
  }
  return [];
}

// One chapter, rendered for the model — the SAME rendering the recall note and
// the member-context block share, so a distilled chapter always announces itself
// as a distillation and the Resident never passes compression off as verbatim.
function renderChapter(c: Chapter): string {
  if (c.source === "distilled") {
    const from = (c.span?.from ?? c.at ?? "").slice(0, 10);
    const to = (c.span?.to ?? c.at ?? "").slice(0, 10);
    const of = c.sources?.length ? ` of earlier ${c.sources.join(" + ")} chapters` : "";
    return `• [${from}–${to}] A DISTILLATION${of} — a compressed summary the valley made to save room, NOT a verbatim memory: ${c.entry}`;
  }
  return `• [${(c.at ?? "").slice(0, 10)}] (${c.source}): ${c.entry}`;
}

// The registry-voiced instruction for forgetting WELL: compress the two oldest
// chapters into one, inventing nothing. Lives here with every other
// registry-voiced model instruction.
const DISTILL_SYSTEM =
  "You are the Wonder Valley registry, compressing the two oldest chapters of one member's record into a single chapter to make room for a new one. Combine ONLY what these two chapters state. Invent nothing, add nothing, infer nothing that is not already written. Write one faithful, concise paragraph (at most ~150 words) that preserves the substance of both. Output only that paragraph — no preamble, no labels, no markers.";

// A chapter is EXEMPT from the forget-well when it carries any consent flag —
// consented testimony (plan 10, the seam ruling, response-035 / plan 02 LOG
// 2026-07-10): kept verbatim or burned, never compressed. The check is on the
// flags, not on any journey id, so the machinery stays generic (no world's name
// lives here). A chapter with none of these is ordinary and freely distillable.
function distillExempt(c: Chapter): boolean {
  return c.cite_as != null || c.dawn != null || c.how_known != null;
}

// THE FORGET-WELL. Distills the two OLDEST DISTILLABLE chapters into one
// "distilled" chapter carrying their date span and sources, and returns the
// shortened list. Consent-flagged testimony is exempt (distillExempt) — it is
// skipped over and left verbatim. If the record has no distillable pair (it is
// full of consented testimony), the well THROWS so the caller fails the keep
// honestly rather than compress a memory the teller was promised we would keep
// verbatim or burn. Also throws on generation failure. Nothing is ever dropped.
// For a record with no exempt chapters this is byte-identical to distilling
// entries[0] and entries[1] (the pre-plan-10 behavior).
async function distillOldest(entries: Chapter[], generate: GenerateFn, apiKey: string): Promise<Chapter[]> {
  const pick: number[] = [];
  for (let k = 0; k < entries.length && pick.length < 2; k++) {
    if (!distillExempt(entries[k])) pick.push(k);
  }
  if (pick.length < 2) {
    throw new Error("forget-well: no distillable pair — the record is consented testimony, exempt from compression");
  }
  const [i, j] = pick;
  const a = entries[i], b = entries[j];
  const res = await generate(apiKey, DISTILL_SYSTEM, [
    {
      role: "user",
      content:
        `Chapter one (${a.source}, ${(a.at ?? "").slice(0, 10)}):\n${a.entry}\n\n` +
        `Chapter two (${b.source}, ${(b.at ?? "").slice(0, 10)}):\n${b.entry}`,
    },
  ]);
  const text = (res.reply ?? "").trim();
  if (!res.ok || text.length < 2) throw new Error("distillation failed");
  const distilled: Chapter = {
    entry: text.slice(0, MAX_ENTRY),
    at: a.at, // keep the older date so it stays in chronological order
    source: "distilled",
    span: { from: a.at, to: b.at },
    sources: [...new Set([a.source, b.source])],
  };
  const out = entries.filter((_, k) => k !== i && k !== j);
  out.splice(i, 0, distilled);
  return out;
}

// Belt and suspenders: no marker syntax ever reaches a visitor.
export function stripMarkers(reply: string): string {
  return reply
    .replace(/<remember[^>]*>[\s\S]*?<\/remember>/g, "")
    .replace(MARK_G("recall"), "")
    .replace(MARK_G("erase"), "")
    .trim();
}

// Consent detected in prose but the marker may be missing — the July recovery
// case. Mirrors the original consentLikely test exactly.
export function detectConsent(prevAssistant: string, lastUserRaw: string): boolean {
  const lastUser = (lastUserRaw || "").toLowerCase();
  return (
    /shall i keep this|keep this, exactly|keep it, exactly/i.test(prevAssistant) &&
    /^(yes|yep|yeah|keep it|please|do it|kept|sure)\b/.test(lastUser.trim())
  );
}

// One narrow recovery call, retried once on a TRANSIENT failure (429/529 — the
// probe runs of September 22 hit exactly this: the marker was recoverable, the
// call that would have recovered it was rate-limited, and the visitor got the
// honest failure line for want of one retry). A model that answers without the
// marker is not retried — that is a refusal, not a blip.
async function markerCall(
  generate: GenerateFn,
  apiKey: string,
  system: string,
  messages: Msg[],
  re: RegExp
): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const fix = await generate(apiKey, system, messages);
    if (fix.ok) {
      const m = fix.reply.match(re);
      return m ? m[0] : null;
    }
    if (fix.status !== 429 && fix.status !== 529) return null;
  }
  return null;
}

// THE KEEP CLAIM. Does this reply tell the visitor their record was written?
// The mirror of claimsErase, and the fix for the other half of September 22:
// P4 caught the Resident saying "It's kept" while the transmissions gate showed
// nothing minted. detectConsent only fires when the model used the scripted
// read-back wording, so a keep claimed in any other phrasing slipped through
// unrecovered — and unrecovered means the sentence was false.
// "It's ALREADY kept" — a true statement about an earlier keep. Neither a fresh
// claim nor a failure; the engine must leave it entirely alone.
export function saysAlreadyKept(reply: string): boolean {
  const s = (reply || "").toLowerCase();
  return /already (kept|done|stands|saved|in the registry|there)|still (kept|stands)|nothing new to (save|keep)|that part'?s already/.test(s);
}

export function claimsKeep(reply: string): boolean {
  const s = (reply || "").toLowerCase();
  if (/can'?t keep|cannot keep|not kept|nothing (was )?kept|didn'?t keep/.test(s)) return false;
  // "It's ALREADY kept" is a true statement about an EARLIER keep, not a claim
  // about this turn. Without this the honesty guard fires backwards: a visitor
  // whose record exists is told "the registry did not take the entry" (caught
  // live against production, September 22, minutes after the guard shipped).
  if (saysAlreadyKept(reply)) return false;
  return /(it'?s|it is) kept|kept, exactly as read|the record stands|is in the registry now|i'?ve kept it|has been kept|now opens the transmissions/.test(s);
}

// The model confirmed a keep in prose but omitted the marker — recover it with
// a second, narrow model call. Returns the (possibly amended) reply.
export async function recoverKeep(
  reply: string,
  messages: Msg[],
  generate: GenerateFn,
  apiKey: string
): Promise<string> {
  if (/<remember\b/.test(reply)) return reply;
  const marker = await markerCall(
    generate,
    apiKey,
    "You omitted the <remember> marker after obtaining consent. From the conversation, output ONLY the marker, exactly: <remember name=\"THEIR NAME\" word=\"THEIR WORD OR EMPTY\">the exact entry that was read back</remember> — nothing else.",
    [...messages, { role: "assistant", content: reply }],
    /<remember\b[^>]*>[\s\S]*?<\/remember>/
  );
  if (marker) return reply + "\n" + marker;
  console.error("keep-recovery failed: consent detected, no marker obtainable");
  return reply;
}

// THE KEEPING. Parses and strips the <remember> marker, APPENDS a chapter to the
// member's record (migrating a v1 record in place, never dropping its entry), and
// at the 12-chapter cap distills the two oldest into one so the record forgets
// WELL. On any store or distillation failure appends the honest keep-failure
// correction (from the spec's fallback_lines) and writes nothing — nothing is
// ever dropped or overwritten silently.
//
// opts.source is the writing journey's id (the chapter's provenance).
// opts.member, when present (registry-gated journeys), routes the keep to the
// VERIFIED member rather than the marker's claimed name — a journey that already
// knows who it speaks to never trusts an in-band name.
// opts.door (plan 07), when present, is the known doorway id the visitor arrived
// through — recorded on the chapter created by THIS keep as consented arrival
// provenance, never overloading `source` (which stays the journey id).
// opts.generate/opts.apiKey power the distillation call at the cap.
export async function applyKeep(
  reply: string,
  store: Store,
  keepFailedLine: string,
  opts: { source?: string; member?: { name: string; word: string }; door?: string; generate?: GenerateFn; apiKey?: string } = {}
): Promise<string> {
  const rem = reply.match(/<remember\b([^>]*)>([\s\S]*?)<\/remember>/);
  if (!rem) return reply;
  reply = reply.replace(rem[0], "").trim();
  const entryRaw = rem[2];
  const source = opts.source ?? "interview";
  const idName = opts.member ? opts.member.name : attr(rem[1], "name");
  const idWord = opts.member ? opts.member.word : attr(rem[1], "word");
  if (!norm(idName)) return reply;
  // CONSENT FLAGS (plan 10). A testimony journey instructs the model to stamp
  // the marker with the teller's own choices; a chapter carrying any of them is
  // consented testimony (distillExempt). Parsed generically from the marker —
  // absent on every non-testimony journey (the interview's marker never sets
  // them), so those chapters are untouched. cite_as is normalized to the three
  // legal values; anything else falls back to the most private ("private").
  const citeAs = parseCiteAs(attr(rem[1], "cite_as"));
  const dawnRaw = attr(rem[1], "dawn");
  const howKnown = attr(rem[1], "how_known").trim().slice(0, 200);
  try {
    const key = keyFor(idName, idWord);
    const existing = (await store.get(key, { type: "json" })) as AnyRecord;
    const chapters = recordChapters(existing);
    chapters.push({
      entry: entryRaw.trim().slice(0, MAX_ENTRY),
      at: new Date().toISOString(),
      source,
      ...(opts.door ? { door: opts.door } : {}),
      ...(citeAs ? { cite_as: citeAs } : {}),
      ...(dawnRaw ? { dawn: /^(yes|true|1)$/i.test(dawnRaw.trim()) } : {}),
      ...(howKnown ? { how_known: howKnown } : {}),
    });
    // The forget-well: over the cap, distill the two oldest into one. A failed
    // distillation THROWS here → the catch fails the keep honestly, storing nothing.
    const kept =
      chapters.length > MAX_CHAPTERS
        ? await distillOldest(chapters, opts.generate as GenerateFn, opts.apiKey as string)
        : chapters;
    const record: RecordV2 = {
      name: norm(idName),
      hasWord: Boolean(norm(idWord)),
      entries: kept,
      first: existing?.first ?? new Date().toISOString(),
      updated: new Date().toISOString(),
      visits: (existing?.visits ?? 0) + 1,
    };
    await store.setJSON(key, record);
  } catch (e) {
    console.error("registry keep failed", e);
    reply += "\n\n" + keepFailedLine;
  }
  return reply;
}

// THE DIRECT KEEP (plan 05). The encounter night composes a guest's registry
// entry IN COMPANY — spoken aloud at the fire, read back, an explicit yes — and
// the keep is carried by the fire page, not by a model marker. It must survive a
// dropped signal: queued locally with its full consent payload and a client
// nonce, then drained here when the network returns. Idempotent per nonce: a
// replayed queue item finds its nonce already on the record and appends nothing.
// Creates the GUEST's own record from the supplied name+word (the SEAM RULING —
// never the host's). Same forget-well at the cap as applyKeep; same honest
// failure (throws, nothing written) so the caller can tell the host it did not land.
export async function keepChapterDirect(
  store: Store,
  opts: {
    name: string;
    word: string;
    entry: string;
    source: string;
    nonce?: string;
    consent: boolean;
    generate?: GenerateFn;
    apiKey?: string;
  }
): Promise<{ kept: boolean; duplicate: boolean }> {
  // A NO is never kept — the caller should never reach here without consent, but
  // the primitive refuses anyway. Empty name or entry is a no-op, not a write.
  if (opts.consent !== true) return { kept: false, duplicate: false };
  const entry = (opts.entry ?? "").trim();
  if (!norm(opts.name) || entry.length < 1) return { kept: false, duplicate: false };

  const key = keyFor(opts.name, opts.word);
  const existing = (await store.get(key, { type: "json" })) as AnyRecord;
  const chapters = recordChapters(existing);

  // Idempotency: this nonce already landed → do nothing, report the duplicate.
  if (opts.nonce && chapters.some((c) => c.nonce === opts.nonce)) {
    return { kept: false, duplicate: true };
  }

  chapters.push({
    entry: entry.slice(0, MAX_ENTRY),
    at: new Date().toISOString(),
    source: opts.source || "encounter-night",
    ...(opts.nonce ? { nonce: opts.nonce } : {}),
  });
  const kept =
    chapters.length > MAX_CHAPTERS
      ? await distillOldest(chapters, opts.generate as GenerateFn, opts.apiKey as string)
      : chapters;
  const record: RecordV2 = {
    name: norm(opts.name),
    hasWord: Boolean(norm(opts.word)),
    entries: kept,
    first: existing?.first ?? new Date().toISOString(),
    updated: new Date().toISOString(),
    visits: (existing?.visits ?? 0) + 1,
  };
  await store.setJSON(key, record);
  return { kept: true, duplicate: false };
}

// THE MEMBER CONTEXT. For a registry-gated journey the engine already knows who
// it speaks to; this block, injected into the system prompt, hands the journey
// the member's display name and every chapter (same rendering as recall, so
// distillations stay honest). Registry-voiced, so it lives here.
export function memberContextNote(record: AnyRecord): string {
  const chapters = recordChapters(record);
  const name = record?.name ?? "";
  const body = chapters.length ? chapters.map(renderChapter).join("\n") : "• (no chapters kept yet)";
  return `MEMBER CONTEXT — you are speaking with a known member of the registry: "${name}". You already hold their record; do not greet them as a stranger or ask them to introduce themselves. Their kept chapters, oldest first:\n${body}\nSpeak to them as someone the valley already knows, drawing on these naturally. Chapters marked A DISTILLATION are compressed summaries — never quote them as verbatim memory. Invent nothing beyond what is written here.`;
}

// THE BURN CLAIM. Does this reply TELL the visitor they have been forgotten?
// Used to catch the September 22 failure: the model says "It's done. No copy, no
// trace" and omits the <erase/> marker, so the record survives and the sentence
// is a lie. A refusal ("there's nothing to erase", "I can't burn a record that
// isn't here") is NOT a claim — those are the Resident being honest.
// An honest refusal to burn: there is nothing there, or it cannot be found.
// Never a claim, and never to be overwritten by the failure line.
export function refusesErase(reply: string): boolean {
  const s = (reply || "").toLowerCase();
  return /nothing to erase|can'?t (burn|erase)|cannot (burn|erase)|no record (under|found)|isn'?t here|doesn'?t exist/.test(s);
}

export function claimsErase(reply: string): boolean {
  const s = (reply || "").toLowerCase();
  if (refusesErase(reply)) return false;
  return /(it'?s|it is) (done|gone)|no longer (holds|exists|has)|has been (erased|burned|removed)|(record|it) is gone|erased(\.|,| it)|burned(\.|,| it)|no copy, no trace/.test(s);
}

// Erase consent in prose, the mirror of detectConsent: the prompt tells the
// Resident to confirm once ("The whole record, gone — yes?") and only then emit
// the marker. If the confirmation happened and the marker did not, recover it.
export function detectEraseConsent(prevAssistant: string, lastUserRaw: string): boolean {
  const lastUser = (lastUserRaw || "").toLowerCase().trim();
  return (
    /whole record,? gone|erase (your|the) (whole )?record|forget you entirely|be forgotten/i.test(prevAssistant || "") &&
    /^(yes|yep|yeah|do it|please|erase it|burn it|gone|confirm|sure)\b/.test(lastUser)
  );
}

// The model confirmed (or announced) a burn in prose but omitted the marker —
// recover it with a second, narrow model call. Same shape as recoverKeep. If the
// marker cannot be obtained the reply is returned unchanged; the ENGINE then
// refuses to let the false claim stand (fallback_lines.erase_failed).
export async function recoverErase(
  reply: string,
  messages: Msg[],
  generate: GenerateFn,
  apiKey: string
): Promise<string> {
  if (MARK("erase").test(reply)) return reply;
  const marker = await markerCall(
    generate,
    apiKey,
    'You omitted the <erase> marker after the visitor asked to be forgotten and confirmed. From the conversation, output ONLY the marker, exactly: <erase name="THEIR NAME" word="THEIR WORD OR EMPTY"/> — nothing else. If no name was ever given in this conversation, output nothing at all.',
    [...messages, { role: "assistant", content: reply }],
    MARK("erase")
  );
  if (marker) return reply + "\n" + marker;
  console.error("erase-recovery failed: burn intended, no marker obtainable");
  return reply;
}

// READING AND BURNING. Parses and strips the <erase> marker, deletes the record,
// and VERIFIES the deletion by reading the key back (order 8 — a delete that
// returns without throwing is a claim, not a fact). Returns whether the record
// is really gone, so the caller never tells a person they were forgotten when
// they were not.
export async function applyErase(
  reply: string,
  store: Store,
  opts: { member?: { name: string; word: string }; messages?: Msg[] } = {}
): Promise<{ reply: string; erased: boolean; found: boolean; searched: boolean }> {
  const ers = reply.match(MARK("erase"));
  // No marker at all: nothing was even attempted. The caller must NOT read this
  // as "there was nothing to burn" — it never looked.
  if (!ers) return { reply, erased: false, found: false, searched: false };
  reply = reply.replace(ers[0], "").trim();

  // WHO to erase. A gated journey already knows who it speaks to and never
  // trusts an in-band name (applyKeep's rule, applied here too). Otherwise the
  // marker names them — but the model routinely drops the secret word, and a
  // record keyed name+word is NOT at keyFor(name, ""). Deleting that empty key
  // "succeeds" against nothing while the real record survives: that is how the
  // burn silently failed all through September 22 (probe P11, repeatedly).
  // So try the marker's key, then the words the VISITOR THEMSELF typed in this
  // conversation — never a guess, and the same authorization the gate requires.
  const name = opts.member ? opts.member.name : attr(ers[1], "name");
  if (!norm(name)) return { reply, erased: false, found: false, searched: false };
  const markerWord = opts.member ? opts.member.word : attr(ers[1], "word");
  const candidates = [markerWord, ...(opts.member ? [] : wordsOffered(opts.messages ?? []))];

  const seen = new Set<string>();
  try {
    for (const word of candidates) {
      const key = keyFor(name, word ?? "");
      if (seen.has(key)) continue;
      seen.add(key);
      const record = await store.get(key, { type: "json" });
      if (record == null) continue;
      await store.delete(key);
      const after = await store.get(key, { type: "json" });
      return { reply, erased: after == null, found: true, searched: true };
    }
  } catch (e) {
    console.error("registry erase failed", e);
    return { reply, erased: false, found: false, searched: true };
  }
  // Searched every identity they offered and found nothing: there is genuinely
  // nothing here to burn, and they are as forgotten as they asked to be.
  return { reply, erased: false, found: false, searched: true };
}

// The secret words the visitor offered IN THEIR OWN TURNS — used only to find
// the record they are asking to burn when the model's marker omitted the word.
// Assistant turns are never mined: the valley does not put words in their mouth.
export function wordsOffered(messages: Msg[]): string[] {
  const FILLER = /^(is|was|are|the|my|a|an|stays|stay|remains|remain|will|be|and|or|shall|still|just|now|as|it|to|of|that|this|no|not|none|same|secret|word|words)$/i;
  const out: string[] = [];
  for (const m of messages) {
    if (m.role !== "user") continue;
    const text = m.content || "";
    const re = /\bwords?\b/giu;
    let hit: RegExpExecArray | null;
    while ((hit = re.exec(text)) !== null) {
      const tail = text.slice(hit.index + hit[0].length, hit.index + hit[0].length + 80);
      for (const tok of tail.match(/[\p{L}\p{N}_-]{1,30}/giu) ?? []) {
        if (FILLER.test(tok)) continue;
        if (tok.length >= 2 && !out.includes(tok)) out.push(tok);
        break;
      }
    }
  }
  return out.slice(0, 4);
}

// THE LOOKUP PROMISE. Does this reply tell the visitor to wait while the registry
// is consulted? The prompt scripts that exact sentence ("Give me a moment with
// the registry") to accompany a <recall/> marker; when the model writes the line
// and drops the marker, the visitor is left hanging forever on a promise.
export function claimsRecall(reply: string): boolean {
  const s = (reply || "").toLowerCase();
  return /moment with the registry|check the registry|consult the registry|look (you |this )?up in the registry|let me look|give me a moment/.test(s);
}

// The model promised a lookup but omitted the marker — recover it, same shape as
// recoverKeep/recoverErase. Unobtainable marker → unchanged reply, and the engine
// falls back to the honest "registry is slow" line rather than a dangling promise.
export async function recoverRecall(
  reply: string,
  messages: Msg[],
  generate: GenerateFn,
  apiKey: string
): Promise<string> {
  if (MARK("recall").test(reply)) return reply;
  const marker = await markerCall(
    generate,
    apiKey,
    'You promised to consult the registry but omitted the <recall> marker. From the conversation, output ONLY the marker, exactly: <recall name="THEIR NAME" word="THEIR WORD OR EMPTY"/> — nothing else. If no name was given in this conversation, output nothing at all.',
    [...messages, { role: "assistant", content: reply }],
    MARK("recall")
  );
  if (marker) return reply + "\n" + marker;
  console.error("recall-recovery failed: lookup promised, no marker obtainable");
  return reply;
}

// THE RETURN. Parses and strips the <recall> marker and looks up the record,
// returning the reply (marker removed) plus the registryNote to append to the
// system prompt for the second-pass generation. registryNote is null when there
// was no <recall> marker. The engine performs the second-pass call itself.
export async function lookupRecall(
  reply: string,
  store: Store
): Promise<{ reply: string; registryNote: string | null }> {
  const rec = reply.match(MARK("recall"));
  if (!rec) return { reply, registryNote: null };
  reply = reply.replace(rec[0], "").trim();
  const recName = attr(rec[1], "name"), recWord = attr(rec[1], "word");
  let registryNote: string;
  try {
    const record = (await store.get(keyFor(recName, recWord), { type: "json" })) as AnyRecord;
    const chapters = recordChapters(record);
    // THE LOOKUP IS OVER (September 22, 2026). Without this line the model, still
    // reading the RETURN instruction in its system prompt, answers the registry
    // result by asking for a moment with the registry AGAIN — the visitor gets a
    // second promise instead of their record (probe P3, twice).
    const ALREADY = "You have ALREADY consulted the registry and what follows IS its answer. Do not ask them to wait, do not say you need a moment, and never emit another recall marker — speak to them now, in this reply.\n";
    registryNote = record
      ? `${ALREADY}REGISTRY RESULT for "${norm(recName)}": record found. First written ${(record.first ?? "").slice(0, 10)}, last updated ${(record.updated ?? "").slice(0, 10)}, visits recorded: ${record.visits ?? 0}. Their kept chapters, oldest first:\n${chapters.map(renderChapter).join("\n")}\nGreet them THROUGH these — reference them naturally, note what has changed, ask accordingly. If they ask to see what is kept, quote the non-distilled chapters verbatim; chapters marked A DISTILLATION are compressed summaries, so describe them as such and never present them as verbatim memory. Do not invent anything beyond these.`
      : `${ALREADY}REGISTRY RESULT for "${norm(recName)}": no record found under that name${norm(recWord) ? " and word" : ""}. Tell them honestly — perhaps the word is wrong, perhaps it was never kept. Offer to start a record now, via the usual ritual.`;
  } catch (e) {
    console.error("registry recall failed", e);
    registryNote = "REGISTRY RESULT: the registry could not be reached just now. Say so honestly and continue the visit; suggest they try the name again in a few minutes.";
  }
  return { reply, registryNote };
}
