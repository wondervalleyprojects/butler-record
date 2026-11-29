import type { Store } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { keyFor } from "./identity.mts";
import { windowState, daysLeft, type Availability } from "./availability.mts";

// THE CATALOG (plan 23) — a volume offered to the registry's members for a
// limited time, then gone. Pure logic over injected stores, so every rule below
// is unit-tested without a network:
//
//  - A stranger gets 403 in every state; the volume is for members (ruling b).
//  - Before it opens: only its name and dates. While open: the entries, the
//    vote, the cause, the questionnaire's id. After it closes: ONLY the closing
//    post and the tally. The offer disappears (ruling a), served by date from
//    the spec itself — no tick, nothing posted, nothing to forget to delete.
//  - The vote (ruling e) stores participation and choice in two places that
//    never meet: a one-way ballot marker that says "this member voted" (never
//    for what), and an aggregate tally that says "N chose this" (never who).
//    One vote per member, final: changing a vote would mean storing who chose
//    what, which ruling e forbids. At tiny numbers anyone watching the tally
//    change could guess; the store itself never links a person to a choice.
//  - The keepsake (ruling f) renders only the member's own words: the latest
//    chapter they kept through this volume's questionnaire. It stays printable
//    after the close — it is their record, not the offer (ruling a).
//  - No money, ever (ruling c). The cause is a plain link and nothing else.

export type Entry = { id: string; title: string; body: string; access?: { label: string; url: string }[] };
export type Volume = {
  id: string;
  title: string;
  volume?: string;
  season?: string;
  availability: Availability;
  questionnaire: string;
  door?: string;
  cause: { name: string; url: string; why?: string } | null;
  entries: Entry[];
  vote: { question: string; options: { id: string; label: string }[] };
  closing: { title: string; body: string };
  keepsake: { lid: string; note?: string };
};
type Chapter = { entry: string; at: string; source?: string };
type MemberRecord = { name?: string; entries?: Chapter[] } | null;

const clean = (s: unknown) => (typeof s === "string" ? s : "").toLowerCase().replace(/\s+/g, " ").trim();

// Who is knocking: a member key + their record, or null for a stranger. Same
// lookup as the kit and transmissions gates (identity.mts's keyFor).
export async function resolveMember(store: Store, name: unknown, word: unknown): Promise<{ key: string; record: MemberRecord } | null> {
  const n = clean(name);
  if (!n) return null;
  const key = keyFor(n, clean(word));
  const record = (await store.get(key, { type: "json" })) as MemberRecord;
  return record ? { key, record } : null;
}

export function tallyKey(volumeId: string): string {
  return `tally/${volumeId}`;
}

// One-way: from a member key you can check "did they vote"; from the marker you
// can never get back to the member, and it holds no choice.
export function ballotKey(volumeId: string, memberKey: string): string {
  const h = createHash("sha256").update(`catalog-ballot:${volumeId}:${memberKey}`).digest("hex");
  return `ballot/${volumeId}/${h}`;
}

export async function readTally(store: Store, v: Volume): Promise<Record<string, number>> {
  const t = ((await store.get(tallyKey(v.id), { type: "json" })) as Record<string, number> | null) ?? {};
  const out: Record<string, number> = {};
  for (const o of v.vote.options) out[o.id] = Number(t[o.id] ?? 0);
  return out;
}

// What a member sees, by date. Strangers never reach this (the adapter 403s).
export async function volumeView(v: Volume, now: Date, catalogStore: Store, memberKey?: string): Promise<Record<string, unknown>> {
  const state = windowState(v.availability, now);
  const head = {
    id: v.id,
    title: v.title,
    volume: v.volume,
    season: v.season,
    opens: v.availability.opens ?? null,
    closes: v.availability.closes ?? null,
    state,
  };
  if (state === "before") return head;
  if (state === "closed") {
    return { ...head, closing: v.closing, vote: { question: v.vote.question, options: v.vote.options }, tally: await readTally(catalogStore, v) };
  }
  const voted = memberKey ? Boolean(await catalogStore.get(ballotKey(v.id, memberKey), { type: "json" })) : false;
  return {
    ...head,
    days_left: daysLeft(v.availability, now),
    entries: v.entries,
    cause: v.cause,
    vote: { question: v.vote.question, options: v.vote.options, voted },
    questionnaire: v.questionnaire,
    keepsake: { lid: v.keepsake.lid },
  };
}

export async function castVote(
  catalogStore: Store,
  v: Volume,
  memberKey: string,
  choice: unknown,
  now: Date
): Promise<{ status: number; body: Record<string, unknown> }> {
  const state = windowState(v.availability, now);
  if (state !== "open") return { status: 409, body: { status: state === "before" ? "not-open" : "closed" } };
  if (typeof choice !== "string" || !v.vote.options.some((o) => o.id === choice)) {
    return { status: 400, body: { status: "unknown-choice" } };
  }
  const bk = ballotKey(v.id, memberKey);
  if (await catalogStore.get(bk, { type: "json" })) return { status: 200, body: { status: "already-voted" } };
  // The marker first: if anything fails after it, a vote is lost — never counted twice.
  await catalogStore.setJSON(bk, { voted: true });
  const t = ((await catalogStore.get(tallyKey(v.id), { type: "json" })) as Record<string, number> | null) ?? {};
  t[choice] = Number(t[choice] ?? 0) + 1;
  await catalogStore.setJSON(tallyKey(v.id), t);
  return { status: 200, body: { status: "counted" } };
}

// "NAME: Freetown" lines → cards. A line without a known label still becomes a
// card (the member's words are never dropped); SKIPPED lines are left out.
const LABELS = ["NAME", "FLAG", "MOTTO", "ANTHEM", "MASCOT", "DISH", "RIGHTS", "THE LAND", "THE LAST BOOK"];
export function parseOrder(text: string): { label: string; answer: string }[] {
  const cards: { label: string; answer: string }[] = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([A-Z][A-Z ]{1,20}):\s*(.*)$/);
    if (m && LABELS.includes(m[1].trim())) {
      const answer = m[2].trim();
      if (!answer || /^skipped\.?$/i.test(answer)) continue;
      cards.push({ label: m[1].trim(), answer });
    } else {
      cards.push({ label: "", answer: line });
    }
  }
  return cards;
}

export function keepsakeFrom(record: MemberRecord, v: Volume): { at: string; cards: { label: string; answer: string }[] } | null {
  const mine = (record?.entries ?? []).filter((c) => c && c.source === v.questionnaire);
  if (mine.length === 0) return null;
  const latest = mine[mine.length - 1];
  return { at: latest.at, cards: parseOrder(latest.entry) };
}
