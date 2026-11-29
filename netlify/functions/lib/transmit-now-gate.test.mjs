// The manual transmit endpoint keeps no secret in code (October 2, 2026).
// transmit-now.mts imports through the bundler's .mjs→.mts mapping, so this
// reads its source, the way the engine's story-free grep test does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(join(HERE, "..", "transmit-now.mts"), "utf8");
const CODE = SRC.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

test("the word comes from the TRANSMIT_WORD env var", () => {
  assert.match(CODE, /Netlify\.env\.get\("TRANSMIT_WORD"\)/);
});

test("no request value is compared against a string literal", () => {
  assert.doesNotMatch(CODE, /word\s*[!=]==?\s*["'`]/);
  assert.doesNotMatch(CODE, /["'`]\s*[!=]==?\s*word/);
});

test("an unset word disables the endpoint (403) rather than opening it", () => {
  assert.match(CODE, /if \(!expected \|\| word !== expected\) return new Response\("\{\}", \{ status: 403 \}\)/);
});

test("the duplicate check still runs before any model call in the core", () => {
  const core = readFileSync(join(HERE, "transmit.mts"), "utf8");
  const dup = core.indexOf('if (existing) return { status: "already-transmitted"');
  const model = core.indexOf("https://api.anthropic.com/v1/messages");
  assert.ok(dup > 0 && model > 0 && dup < model, "already-transmitted must return before the model is called");
});
