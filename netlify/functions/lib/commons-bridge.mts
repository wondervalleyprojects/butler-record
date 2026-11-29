import type { Store } from "@netlify/blobs";
import type { Chapter } from "./memory.mts";
import { recordChapters } from "./memory.mts";

// THE COMMONS BRIDGE (plan 10, task 2). The JS brain the commons' three
// non-registry surfaces share — the corpus export (task 2), the dawn testimony
// line (task 3), and the public commons page (task 4). It reads the SAME source
// of truth those all draw on: the members' own records in `visitor-memory`. A
// commons testimony is just a chapter with source "commons" and consent flags;
// this module extracts them, attributes them per the teller's cite_as, and
// hands each surface exactly what it is allowed to show and nothing more.
//
// WHY read records directly instead of a mirror queue: the member record IS the
// testimony. Reading it live means the burn cascade is automatic — the instant a
// member erases their record, every live surface (dawn, public page) stops
// seeing their testimony, by construction, with no queue to purge. Only two
// things live outside the record: the moderation flags (cleared / spoken), kept
// in the small `commons` store, and the corpus export files in the repo — both
// swept on burn (orphaned flags are harmless; the export tool withdraws files).
//
// Every function is pure or takes an injected Store, so this unit-tests with
// mocks and never imports the @netlify/blobs runtime value.

// One extracted testimony. `name` is the teller's display name, carried ONLY so
// a cite_as:"name" surface can attribute it; every consumer redacts it for
// neighbor/private. `id` is stable and unique per testimony (memberKey + the
// chapter's timestamp) — the key the moderation flags hang off.
export type Testimony = {
  id: string;
  memberKey: string;
  name: string;
  entry: string;
  cite_as: "name" | "neighbor" | "private";
  dawn: boolean;
  how_known: string;
  at: string;
};

type LoadedRecord = { key: string; record: unknown };

// Enumerate every record in the members store and pull its commons chapters.
// Server-side enumeration of a hash-keyed store — the same trust boundary as the
// store itself; nothing here is ever exposed without the per-surface redaction
// below. A record's own name is read from the record, never from a chapter.
export async function loadRecords(members: Store): Promise<LoadedRecord[]> {
  const { blobs } = await members.list();
  const out: LoadedRecord[] = [];
  for (const b of blobs) {
    const record = await members.get(b.key, { type: "json" });
    if (record) out.push({ key: b.key, record });
  }
  return out;
}

// Pull every commons testimony out of the loaded records. A chapter is a
// testimony iff its source is "commons"; its consent flags come off the chapter
// (defaulting to the most private if somehow absent — fail closed).
export function collectTestimony(records: LoadedRecord[]): Testimony[] {
  const out: Testimony[] = [];
  for (const { key, record } of records) {
    const name = (record as { name?: string })?.name ?? "";
    for (const c of recordChapters(record as Parameters<typeof recordChapters>[0])) {
      if (c.source !== "commons") continue;
      out.push(chapterToTestimony(key, name, c));
    }
  }
  return out;
}

function chapterToTestimony(memberKey: string, name: string, c: Chapter): Testimony {
  const cite = c.cite_as === "name" || c.cite_as === "neighbor" ? c.cite_as : "private";
  return {
    id: `${memberKey}/${c.at}`,
    memberKey,
    name,
    entry: c.entry,
    cite_as: cite,
    dawn: c.dawn === true,
    how_known: c.how_known ?? "",
    at: c.at,
  };
}

// THE ATTRIBUTION (ruling a1 + b). How a testimony may be named on a PUBLIC
// surface. name → the teller's chosen name; neighbor → "a neighbor"; private →
// null, meaning it must never appear on a public surface at all.
export function attribution(t: Testimony): string | null {
  if (t.cite_as === "name") return t.name || "a neighbor";
  if (t.cite_as === "neighbor") return "a neighbor";
  return null; // private: not shown outside the record, ever
}

// ---- moderation flags (the small `commons` store) ----------------------
// A public surface shows testimony only after a human clearance pass (ruling d):
// the founder, or the patrol flagging to him. cleared/<id> and spoken/<id> are
// the only state the commons keeps outside the member record. Keys embed the
// memberKey (id = memberKey/at) so a burn can sweep them by prefix.

export type FlagKind = "cleared" | "spoken";
const flagKey = (kind: FlagKind, id: string) => `${kind}/${id}`;

export async function loadFlags(store: Store, kind: FlagKind): Promise<Set<string>> {
  const { blobs } = await store.list({ prefix: `${kind}/` });
  return new Set(blobs.map((b) => b.key.slice(kind.length + 1)));
}

export async function setFlag(store: Store, kind: FlagKind, id: string): Promise<void> {
  await store.setJSON(flagKey(kind, id), { at: new Date().toISOString() });
}

// Withdraw every moderation flag for one member — the blob-side of the burn
// cascade. The live surfaces already forgot them (they read the now-deleted
// record); this only sweeps the orphaned flags so nothing lingers.
export async function burnFlags(store: Store, memberKey: string): Promise<number> {
  let n = 0;
  for (const kind of ["cleared", "spoken"] as FlagKind[]) {
    const { blobs } = await store.list({ prefix: `${kind}/${memberKey}/` });
    for (const b of blobs) {
      await store.delete(b.key);
      n++;
    }
  }
  return n;
}

// ---- the dawn surface (task 3) -----------------------------------------

// The candidates the dawn broadcast may speak: consented to dawn, cleared by the
// moderation pass, not yet spoken, and citeable (private is never spoken).
export function dawnCandidates(
  testimonies: Testimony[],
  cleared: Set<string>,
  spoken: Set<string>
): Testimony[] {
  return testimonies.filter(
    (t) => t.dawn && t.cite_as !== "private" && cleared.has(t.id) && !spoken.has(t.id)
  );
}

// Pick the one testimony to speak this dawn: the newest unspoken (so the freshest
// neighbor's memory surfaces first), or null when there is nothing new to say.
export function pickDawn(candidates: Testimony[]): Testimony | null {
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => (a.at < b.at ? 1 : -1))[0];
}

// The dawn line, framed unmistakably AS a neighbor's memory (ruling b): never
// blended into the factual layer, always attributed, always presented as
// testimony the audience can weigh as testimony. The composer weaves this
// verbatim; it does not go through the model, so a human memory is never
// laundered into the land's own voice.
export function dawnLine(t: Testimony): string {
  const who = attribution(t);
  if (!who) return ""; // private never reaches here, but fail closed
  return `As ${who} tells it: ${t.entry.trim()}`;
}

// THE DAWN SELECTION (task 3), end to end. Reads the members store and the
// commons moderation store, picks at most one testimony to speak this dawn, and
// hands back its framed line plus its id (so the caller can mark it spoken).
// Returns null when there is nothing new and cleared to say — the broadcast then
// carries no testimony line, and its factual body is untouched either way. The
// composer appends this as a SEPARATE line/field; it never passes through the
// model, so a neighbor's memory is never laundered into the land's own voice
// (ruling b, the Quito lesson).
export async function selectDawnTestimony(
  members: Store,
  commons: Store
): Promise<{ line: string; id: string } | null> {
  const testimonies = collectTestimony(await loadRecords(members));
  if (testimonies.length === 0) return null;
  const cleared = await loadFlags(commons, "cleared");
  const spoken = await loadFlags(commons, "spoken");
  const t = pickDawn(dawnCandidates(testimonies, cleared, spoken));
  if (!t) return null;
  const line = dawnLine(t);
  return line ? { line, id: t.id } : null;
}

// ---- the public page (task 4) ------------------------------------------

// A single public excerpt: the cleared, citeable testimony with its attribution
// and the teller's own provenance phrase — and NOTHING that identifies the
// teller beyond what cite_as permits (no memberKey, no name unless cite_as:name).
export type PublicExcerpt = { attribution: string; how_known: string; excerpt: string };

// The whole public view of the commons: the honest count of what is KEPT (all
// consented testimony, so the page shows the record is alive and growing), the
// cleared+citeable excerpts (the only testimony bodies shown), and the gaps
// (passed in — founder-curated content, ruling a3). Provably leaks no
// member-identifying field: private and uncleared testimony contribute only to
// the count, never a body, never a name.
export function commonsPublicView(
  testimonies: Testimony[],
  cleared: Set<string>,
  gaps: string[]
): { kept: number; excerpts: PublicExcerpt[]; gaps: string[] } {
  const excerpts: PublicExcerpt[] = [];
  for (const t of testimonies) {
    if (!cleared.has(t.id)) continue;
    const who = attribution(t);
    if (!who) continue; // private: never a public body
    excerpts.push({ attribution: who, how_known: t.how_known, excerpt: t.entry.trim() });
  }
  return { kept: testimonies.length, excerpts, gaps };
}

// ---- the corpus export (task 2) ----------------------------------------

// A testimony's short, stable, NON-identifying slug — the first bytes of the
// memberKey hash. Used for the corpus filename and the withdrawal index so the
// teller's real name never appears in a path.
export function memberSlug(memberKey: string): string {
  return memberKey.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "anon";
}

// The testimony a corpus export MAY carry (ruling e). Private-cited testimony is
// EXCLUDED: "private" means the teller asked not to be cited outside their own
// record, so it is never copied into the corpus for a theme to cite — it lives
// only in the member record, readable and burnable by them. This is the
// conservative reading of ruling d, and it is what "unconsented chapters never
// export" means for the commons: no citeable consent, no export.
export function exportable(testimonies: Testimony[]): Testimony[] {
  return testimonies.filter((t) => t.cite_as === "name" || t.cite_as === "neighbor");
}

// The JSON the export endpoint hands the local corpus tool. Carries the
// provenance the tool stamps into each file's frontmatter. `attribution` is the
// already-redacted public name (never the raw name for a "neighbor" testimony).
export type ExportRow = {
  slug: string;
  n: number; // sequence within this member's exports, for a stable filename
  date: string; // the testimony's date (YYYY-MM-DD)
  attribution: string;
  cite_as: "name" | "neighbor";
  how_known: string;
  dawn: boolean;
  entry: string;
};

export function exportRows(testimonies: Testimony[]): ExportRow[] {
  const seq: Record<string, number> = {};
  const rows: ExportRow[] = [];
  for (const t of exportable(testimonies)) {
    const slug = memberSlug(t.memberKey);
    seq[slug] = (seq[slug] ?? 0) + 1;
    rows.push({
      slug,
      n: seq[slug],
      date: (t.at || "").slice(0, 10),
      attribution: attribution(t) as string,
      cite_as: t.cite_as as "name" | "neighbor",
      how_known: t.how_known,
      dawn: t.dawn,
      entry: t.entry.trim(),
    });
  }
  return rows;
}
