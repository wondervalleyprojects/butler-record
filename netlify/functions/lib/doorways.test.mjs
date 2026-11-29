import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { isKnownDoor, doorways } from "./doorways.mts";

// TASK 1 (plan 07): the registry validates against its schema in the same
// commit, and every entry carries all required fields including `meter`. No
// ajv dependency (no new deps allowed) — a small, dependency-free validator
// walks the draft-07 constraints this schema actually uses.

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const registry = JSON.parse(readFileSync(join(ROOT, "platform/doorways.json"), "utf8"));
const schema = JSON.parse(readFileSync(join(ROOT, "platform/doorways.schema.json"), "utf8"));

// A minimal draft-07 validator covering exactly the vocabulary this schema uses:
// type, required, enum, pattern, minLength, minItems, minimum, additionalProperties,
// properties, items, and $ref into #/definitions. Throws on the first violation
// with a path, so a bad entry names itself.
function validate(node, sc, path, root) {
  const deref = (s) => {
    if (s && s.$ref) {
      const parts = s.$ref.replace(/^#\//, "").split("/");
      let cur = root;
      for (const p of parts) cur = cur[p];
      return cur;
    }
    return s;
  };
  sc = deref(sc);
  const fail = (msg) => assert.fail(`${path || "<root>"}: ${msg}`);

  if (sc.type === "object") {
    if (typeof node !== "object" || node === null || Array.isArray(node)) fail("expected object");
    for (const req of sc.required ?? []) {
      if (!(req in node)) fail(`missing required "${req}"`);
    }
    if (sc.additionalProperties === false) {
      const allowed = new Set(Object.keys(sc.properties ?? {}));
      for (const k of Object.keys(node)) if (!allowed.has(k)) fail(`unexpected property "${k}"`);
    }
    for (const [k, subschema] of Object.entries(sc.properties ?? {})) {
      if (k in node) validate(node[k], subschema, path ? `${path}.${k}` : k, root);
    }
  } else if (sc.type === "array") {
    if (!Array.isArray(node)) fail("expected array");
    if (typeof sc.minItems === "number" && node.length < sc.minItems) fail(`fewer than ${sc.minItems} items`);
    if (sc.items) node.forEach((el, i) => validate(el, sc.items, `${path}[${i}]`, root));
  } else if (sc.type === "string") {
    if (typeof node !== "string") fail("expected string");
    if (typeof sc.minLength === "number" && node.length < sc.minLength) fail(`shorter than ${sc.minLength}`);
    if (sc.pattern && !new RegExp(sc.pattern).test(node)) fail(`does not match /${sc.pattern}/`);
    if (sc.enum && !sc.enum.includes(node)) fail(`"${node}" not in enum ${JSON.stringify(sc.enum)}`);
  } else if (sc.type === "integer") {
    if (!Number.isInteger(node)) fail("expected integer");
    if (typeof sc.minimum === "number" && node < sc.minimum) fail(`below minimum ${sc.minimum}`);
  }
  if (sc.enum && sc.type !== "string" && !sc.enum.includes(node)) fail(`not in enum ${JSON.stringify(sc.enum)}`);
}

test("doorways.json validates against doorways.schema.json", () => {
  validate(registry, schema, "", schema);
});

test("every doorway carries the required fields incl. meter, and ids are unique", () => {
  const seen = new Set();
  for (const d of registry.doorways) {
    for (const f of ["id", "name", "covenant", "status", "meter"]) {
      assert.ok(d[f], `doorway ${d.id ?? "?"} missing "${f}"`);
    }
    assert.ok(["google-free", "anthropic-capped", "none"].includes(d.meter), `bad meter on ${d.id}`);
    assert.ok(["live", "seed", "idea"].includes(d.status), `bad status on ${d.id}`);
    assert.ok(!seen.has(d.id), `duplicate id ${d.id}`);
    seen.add(d.id);
  }
});

test("the seeded doors the plan names are all present", () => {
  const ids = new Set(registry.doorways.map((d) => d.id));
  for (const id of [
    "resident-interview", "emoujia", "2bornot2b", "archive-kit",
    "koboware", "popcourt", "last-pool-party",
  ]) {
    assert.ok(ids.has(id), `missing seeded door "${id}"`);
  }
  // The five ideas ride as data, not as a lost chat.
  const ideas = registry.doorways.filter((d) => d.status === "idea").map((d) => d.id);
  assert.equal(ideas.length, 5, "the ideas ledger should carry five seeds");
});

test("isKnownDoor: real doors honored, ideas and unknowns rejected", () => {
  assert.equal(isKnownDoor("emoujia"), true);
  assert.equal(isKnownDoor("2bornot2b"), true);
  assert.equal(isKnownDoor("archive-kit"), true);
  // An idea is not a walkable door — its id must never be honored as provenance.
  assert.equal(isKnownDoor("birthday-weather"), false);
  // Unknown / junk ids are dropped silently (no error surface to probe).
  assert.equal(isKnownDoor("../../etc/passwd"), false);
  assert.equal(isKnownDoor("nonexistent"), false);
  assert.equal(isKnownDoor(""), false);
  assert.equal(isKnownDoor(null), false);
  assert.equal(isKnownDoor(undefined), false);
});

test("the module export mirrors the file", () => {
  assert.equal(doorways.length, registry.doorways.length);
});
