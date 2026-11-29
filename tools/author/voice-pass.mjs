#!/usr/bin/env node
// voice-pass.mjs — WHAT STILL WAITS FOR JAPHY'S VOICE.
//
// Written 2026-09-25, on his instruction: *"I do think it's valuable to make
// sure that I actually do this and do it in my own voice... somewhere I need
// that to be something that I actually do, and you remind me to do it, but it
// shouldn't be public-facing."*
//
// Before this, the scaffold marker lived INSIDE the prose — which meant the
// only "reminder" was a visitor reading the words "Draft — awaiting the
// founder's voice pass" on a live page. Now the state is a machine flag
// (voice_pass: { pending, fields[] } in each spec), this tool is the reminder,
// and THE_DESK carries its output.
//
//   node tools/author/voice-pass.mjs           # the queue, biggest first
//   node tools/author/voice-pass.mjs --desk    # markdown for THE_DESK
//   node tools/author/voice-pass.mjs <spec>    # every pending field, in full
//
// Filling them: platform/AUTHORING.md is the manual; the words go in the JSON
// and `node tools/author/weave.mjs` places them. No model touches his prose.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
// platform/catalog joined October 2, 2026 (plan 23): a volume's words are his too.
const DIRS = ["platform/journeys", "platform/kits", "platform/seasons", "platform/catalog"];

const specs = [];
for (const dir of DIRS) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) continue;
  for (const f of readdirSync(abs).filter((f) => f.endsWith(".json") && !f.includes("schema"))) {
    const path = join(abs, f);
    let obj;
    try { obj = JSON.parse(readFileSync(path, "utf8")); } catch { continue; }
    const fields = obj?.voice_pass?.pending ? (obj.voice_pass.fields ?? []) : [];
    specs.push({ rel: `${dir}/${f}`, id: obj.id ?? f, title: obj.title ?? f, fields });
  }
}
for (const extra of ["platform/doorways.json", "platform/commons-public.json"]) {
  const path = join(ROOT, extra);
  if (!existsSync(path)) continue;
  const obj = JSON.parse(readFileSync(path, "utf8"));
  const fields = obj?.voice_pass?.pending ? (obj.voice_pass.fields ?? []) : [];
  specs.push({ rel: extra, id: extra.split("/").pop(), title: obj.title ?? extra, fields });
}

const pending = specs.filter((s) => s.fields.length).sort((a, b) => b.fields.length - a.fields.length);
const done = specs.filter((s) => !s.fields.length);
const total = pending.reduce((n, s) => n + s.fields.length, 0);

const one = process.argv.find((a) => !a.startsWith("--") && a.endsWith(".json"));
if (one) {
  const s = specs.find((x) => x.rel.endsWith(one) || x.id === one);
  if (!s) { console.error(`no spec matching ${one}`); process.exit(1); }
  console.log(`${s.title}\n${s.rel}\n`);
  s.fields.forEach((f, i) => console.log(`${String(i + 1).padStart(3)}. ${f}`));
  process.exit(0);
}

if (process.argv.includes("--desk")) {
  console.log(`**${total} prose fields across ${pending.length} worlds still speak in Butler's voice, not yours.** No visitor sees that — it is a flag in the spec, never a word on the page (your call, Sept 25). This list is the reminder.\n`);
  for (const s of pending) {
    console.log(`- [ ] **${s.title}** — ${s.fields.length} fields · \`${s.rel}\` · \`node tools/author/voice-pass.mjs ${s.id}\` lists them`);
  }
  if (done.length) console.log(`\nAlready in your voice: ${done.map((s) => s.id).join(", ")}.`);
  process.exit(0);
}

console.log(`\nAWAITING THE FOUNDER'S VOICE — ${total} fields across ${pending.length} worlds\n`);
for (const s of pending) {
  console.log(`  ${String(s.fields.length).padStart(3)}  ${s.id.padEnd(22)} ${s.rel}`);
}
if (done.length) {
  console.log(`\nIn his voice already (${done.length}): ${done.map((s) => s.id).join(", ")}`);
}
console.log(`\nOne world at a time: node tools/author/voice-pass.mjs <id>`);
console.log(`The manual: platform/AUTHORING.md · place the words with tools/author/weave.mjs\n`);
