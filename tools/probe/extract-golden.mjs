#!/usr/bin/env node
// extract-golden.mjs — pull the Resident's SYSTEM_PROMPT out of a source file
// byte-for-byte and write it to tools/probe/golden/interview-prompt.txt.
//
// Run ONCE against the PRE-REFACTOR resident.mts to capture the reference
// prompt before the engine refactor touches anything (plan 01, task 1/3).
// After the refactor, resident.mts no longer holds the prompt, so re-running
// this points at git history instead:
//   node tools/probe/extract-golden.mjs <(git show <sha>:netlify/functions/resident.mts)
//
// Extraction is safe because the SYSTEM_PROMPT template literal contains no
// backticks and no ${...} interpolation — the first backtick after the
// declaration opens it, the next backtick closes it.

import { readFileSync, writeFileSync } from "node:fs";

const src = process.argv[2] ?? "netlify/functions/resident.mts";
const out = process.argv[3] ?? "tools/probe/golden/interview-prompt.txt";

const text = readFileSync(src, "utf8");
const marker = "const SYSTEM_PROMPT = `";
const start = text.indexOf(marker);
if (start === -1) {
  console.error(`no SYSTEM_PROMPT template literal found in ${src}`);
  process.exit(1);
}
const contentStart = start + marker.length;
const end = text.indexOf("`", contentStart);
if (end === -1) {
  console.error("unterminated SYSTEM_PROMPT template literal");
  process.exit(1);
}
const prompt = text.slice(contentStart, end);

// A template literal has no trailing newline unless written; write exactly the
// bytes between the backticks — no added newline, no trimming.
writeFileSync(out, prompt);
console.log(`golden written: ${out} (${prompt.length} chars)`);
