#!/usr/bin/env node
// new.mjs — scaffold a brand-new world: a valid skeleton spec (all prose DRAFT),
// its words file, and the one machinery line to register it. Plan 09, task 3.
//
//   node tools/author/new.mjs <id> --mode solo|group --entry open|registry
//
// A new world becomes: run this → fill the words file in markdown → weave →
// validate. Zero hand-edited JSON. The machinery defaults match echo-lot's
// proven shape; every prose field is "DRAFT:" so the DRAFT census (ruling f)
// counts an honest starting state.
//
// The one thing this tool does NOT do automatically is edit the engine's spec
// registry (netlify/functions/lib/specs.mts). Wiring a world into the engine is
// a machinery change and stays under human review (rulings b/c) — so we PRINT
// the exact import + registry lines to paste, rather than reaching into the
// engine from an authoring tool.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { extractFields, serializeWords } from "./spec-words.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const JOURNEYS = join(ROOT, "platform/journeys");
const WORDS = join(JOURNEYS, "words");

function fail(msg) { console.error(`new: ${msg}`); process.exit(1); }
function rel(p) { return p.replace(ROOT + "/", ""); }

// ── the skeleton (machinery defaults; every prose field DRAFT) ───────────────
// Pure and side-effect-free so it is unit-testable: scaffold → weave → validate
// → runs on the engine, all in memory.
export function buildSkeleton(id, mode = "solo", entry = "open") {
  const gated = entry === "registry";
  return {
    id,
    title: `DRAFT: ${id} — a new world (rename me)`,
    draft: `DRAFT — scaffolded ${new Date().toISOString().slice(0, 10)}. Every prose field is a placeholder. Fill platform/journeys/words/${id}.md, then weave. Not to be linked from any public page until the founder's voice pass.`,
    mode,
    ...(mode === "group" ? { space_id: `${id}-space` } : {}),
    voice: `DRAFT: how this world's narrator speaks — register, tone, what it never does`,
    registry: gated ? { enabled: true, store: "visitor-memory" } : { enabled: false },
    ...(gated ? { entry_rule: "registry" } : {}),
    counter_key: id,
    fallback_lines: {
      no_key: `DRAFT: the line to the valley is down. Come back another night.`,
      rate_limited: `DRAFT: many arrivals tonight — try again in a little while.`,
      error: `DRAFT: something between us and the tower. Try again.`,
      registry_slow: `DRAFT: the registry is slow tonight. Ask me again in a moment.`,
      empty_reply: `DRAFT: say that once more, exactly as you did.`,
      keep_failed: `DRAFT: the registry did not take the entry just now — try once more before you go.`,
    },
    system_sections: [
      `DRAFT: who the narrator is and the premise it operates inside. Show, never tell.`,
      `DRAFT: how it speaks — length, plainness, what it refuses. One question at a time.`,
    ],
    beats: [
      { id: "open", meaning: `DRAFT: the invariant this first hinge means`, surface_prompt: `DRAFT: generation instructions for the opening beat`, advance: { on_reply: true } },
      { id: "close", meaning: `DRAFT: the invariant this closing hinge means`, surface_prompt: `DRAFT: generation instructions for the closing beat`, advance: { on_reply: true } },
    ],
    completion: { altitude_reset: false },
  };
}

function main() {
  const args = process.argv.slice(2);
  const id = args.find((a) => !a.startsWith("--"));
  const getOpt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i !== -1 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : def;
  };
  const mode = getOpt("mode", "solo");
  const entry = getOpt("entry", "open");

  if (!id) fail("usage: new.mjs <id> --mode solo|group --entry open|registry");
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) fail(`id "${id}" must be lowercase kebab-case (a-z, 0-9, -)`);
  if (!["solo", "group"].includes(mode)) fail(`--mode must be solo or group`);
  if (!["open", "registry"].includes(entry)) fail(`--entry must be open or registry`);
  if (existsSync(join(JOURNEYS, `${id}.json`))) fail(`platform/journeys/${id}.json already exists — refusing to overwrite`);

  const spec = buildSkeleton(id, mode, entry);
  writeFileSync(join(JOURNEYS, `${id}.json`), JSON.stringify(spec, null, 2) + "\n");
  if (!existsSync(WORDS)) mkdirSync(WORDS, { recursive: true });
  writeFileSync(join(WORDS, `${id}.md`), serializeWords(id, extractFields(spec)));

  const camel = id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
  console.log(`scaffolded world "${id}" (mode=${mode}, entry=${entry})`);
  console.log(`  spec:  ${rel(join(JOURNEYS, `${id}.json`))}`);
  console.log(`  words: ${rel(join(WORDS, `${id}.md`))}`);
  console.log(``);
  console.log(`Next: fill the words file, then:`);
  console.log(`  node tools/author/weave.mjs ${id}`);
  console.log(`  node tools/author/validate.mjs`);
  console.log(``);
  console.log(`To register it in the engine, paste these two lines into netlify/functions/lib/specs.mts:`);
  console.log(`  import (top of file):`);
  console.log(`    import ${camel} from "../../../platform/journeys/${id}.json" with { type: "json" };`);
  console.log(`  registry entry (inside the specs object):`);
  console.log(`    "${id}": ${camel} as unknown as Spec,`);
}

if (import.meta.main) main();
