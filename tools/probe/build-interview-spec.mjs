#!/usr/bin/env node
// build-interview-spec.mjs — regenerate platform/journeys/interview.json from
// the golden prompt (plan 01, task 3), so system_sections is byte-exact.
//
// system_sections = golden.split("\n\n"); the engine rejoins with "\n\n".
// split(D).join(D) is a mathematical identity, so the byte-for-byte guard is
// guaranteed by construction — this generator is why the golden test can never
// silently drift. Existing spec fields (beats, completion, etc.) are preserved
// from the current file; the fallback_lines are transcribed verbatim from the
// pre-refactor resident.mts and asserted against the golden's own error strings
// is not possible (they aren't in the prompt), so they are the reviewer's spot-check.

import { readFileSync, writeFileSync } from "node:fs";

const GOLDEN = "tools/probe/golden/interview-prompt.txt";
const SPEC = "platform/journeys/interview.json";

const golden = readFileSync(GOLDEN, "utf8");
const current = JSON.parse(readFileSync(SPEC, "utf8"));

const system_sections = golden.split("\n\n");

// Sanity: round-trip must reproduce the golden exactly, or refuse to write.
if (system_sections.join("\n\n") !== golden) {
  console.error("FATAL: system_sections.join does not reproduce golden");
  process.exit(1);
}

const fallback_lines = {
  no_key: "The line to the valley is down. Come back another night.",
  rate_limited: "Many arrivals tonight. The desert teaches waiting — try again in a little while.",
  error: "Something between us and the tower. Try again.",
  registry_slow: "The registry is slow tonight — the desert's pace, not yours. Ask me again in a moment.",
  empty_reply: "The registry moved slower than my mouth just now. Say that once more, exactly as you did.",
  keep_failed: "A correction, honestly given: the registry did not take the entry just now. The intent is recorded nowhere, which is the opposite of what we both wanted — try once more before you go.",
};

// Rebuild preserving existing fields; add the engine-driving fields. Field order
// is cosmetic (the engine reads by key).
const spec = {
  id: current.id,
  title: current.title,
  mode: current.mode,
  voice: current.voice,
  registry: { enabled: true, store: "visitor-memory" },
  counter_key: "interviews",
  fallback_lines,
  system_sections,
  beats: current.beats,
  completion: current.completion,
};

writeFileSync(SPEC, JSON.stringify(spec, null, 2) + "\n");
console.log(`wrote ${SPEC}: ${system_sections.length} system_sections, joined length ${golden.length}`);
