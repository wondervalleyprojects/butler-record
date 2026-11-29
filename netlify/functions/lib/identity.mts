import { createHash } from "node:crypto";

// IDENTITY — the consented, burnable record's primitive. Lifted verbatim from
// resident.mts (plan 01, task 2): the algorithm is sacred and already shared
// by transmissions-list.mts, so it lives in one place now. Do not "improve" it;
// the emoji bug below cost the founder real trust to find.

export function norm(s: string): string {
  // Display/dedup normalization ONLY — must never destroy a name. Emoji,
  // any script, anything a person calls themselves is a valid name.
  // (Bug fixed 2026-07-03: the old version stripped non-ASCII, so emoji
  // names were silently never stored. The founder found it. Of course.)
  return (s || "")
    .toLowerCase()
    .replace(/[<>"\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function keyFor(name: string, word: string): string {
  const raw = (x: string) => (x || "").toLowerCase().replace(/\s+/g, " ").trim();
  return createHash("sha256").update(raw(name) + ":" + raw(word)).digest("hex");
}
