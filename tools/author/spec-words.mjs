// spec-words.mjs — the reversible bridge between a journey spec's JSON and its
// human-editable words file. Plan 09 (BACK OF HOUSE), tasks 2–3.
//
// This is the load-bearing safety property of the whole authoring layer
// (ruling b): the weaver has an ALLOWLIST of writable paths — prose only —
// and can touch nothing else. Entry rules, consent gates, ids, advance
// triggers, registry config are machinery: not representable in a words file,
// so a words edit CANNOT weaken a consent gate or open a gated world.
//
// Zero dependencies, deterministic: the same spec extracts to the same words
// file, and the same words file weaves to the same bytes, every run. No model
// anywhere in this pipeline.

// ── the prose allowlist ─────────────────────────────────────────────────────
// The ONLY paths the weaver may write. Everything else in a spec is machinery.
export const PROSE_ALLOWLIST = Object.freeze([
  "title",
  "voice",
  "fallback_lines.*",
  "system_sections[]",
  "beats[].meaning",
  "beats[].surface_prompt",
]);

// Fallback keys in canonical order (matches spiral-spec.schema.json). A words
// file lists only the ones the spec actually declares.
const FALLBACK_ORDER = [
  "no_key",
  "rate_limited",
  "error",
  "registry_slow",
  "empty_reply",
  "keep_failed",
];

// Label vocabulary — the headings in a words file. Kept human and stable so a
// git diff of a words edit reads like an edit to prose, not to a data file.
const L = {
  title: "title",
  voice: "voice",
  fallback: (k) => `fallback · ${k}`,
  system: (n) => `system · ${n}`,
  beatMeaning: (id) => `beat · ${id} · meaning`,
  beatSurface: (id) => `beat · ${id} · surface`,
};

// ── extract: spec → ordered [{label, value}] ────────────────────────────────
// Emits every prose slot the spec actually has, in a fixed order, so extraction
// is deterministic. The order is also the reading order for a human.
export function extractFields(spec) {
  const fields = [];
  if (typeof spec.title === "string") fields.push({ label: L.title, value: spec.title });
  if (typeof spec.voice === "string") fields.push({ label: L.voice, value: spec.voice });

  if (spec.fallback_lines && typeof spec.fallback_lines === "object") {
    for (const k of FALLBACK_ORDER) {
      if (typeof spec.fallback_lines[k] === "string") {
        fields.push({ label: L.fallback(k), value: spec.fallback_lines[k] });
      }
    }
  }

  if (Array.isArray(spec.system_sections)) {
    spec.system_sections.forEach((v, i) => {
      fields.push({ label: L.system(i + 1), value: String(v) });
    });
  }

  if (Array.isArray(spec.beats)) {
    for (const b of spec.beats) {
      if (typeof b.meaning === "string") fields.push({ label: L.beatMeaning(b.id), value: b.meaning });
      if (typeof b.surface_prompt === "string") fields.push({ label: L.beatSurface(b.id), value: b.surface_prompt });
    }
  }
  return fields;
}

// ── serialize: id + fields → words-file text ────────────────────────────────
// Format: an ignored header block, then `## <label>\n<value>` sections joined
// by blank lines. Reversible because no prose value contains a blank line
// followed by "## " (asserted below).
const HEADER = (id) =>
  `# WORDS · ${id}\n` +
  `<!-- MACHINE-BRIDGED PROSE. Edit the text under each heading, then:\n` +
  `       node tools/author/weave.mjs ${id}\n` +
  `     You are editing WORDS ONLY. Entry rules, consent gates, beat ids and\n` +
  `     order, registry settings — the machinery — live in the JSON and cannot\n` +
  `     be changed from this file. That is the point: your words can never\n` +
  `     weaken a gate or open a closed world. Do not add, remove, or rename a\n` +
  `     heading; the weave will reject an unknown or missing field. -->`;

const SECTION_DELIM = "\n\n## ";

export function serializeWords(id, fields) {
  for (const { label, value } of fields) {
    assertReversible(label, value);
  }
  const body = fields.map(({ label, value }) => `## ${label}\n${value}`).join("\n\n");
  return `${HEADER(id)}\n\n${body}\n`;
}

function assertReversible(label, value) {
  if (/\n\n## /.test(value)) {
    throw new Error(`words value for "${label}" contains a "\\n\\n## " sequence, which would break round-trip parsing`);
  }
  if (/^\s|\s$/.test(value)) {
    throw new Error(`words value for "${label}" has leading/trailing whitespace, which would not round-trip`);
  }
}

// ── parse: words-file text → ordered [{label, value}] ───────────────────────
export function parseWords(text) {
  // Drop the trailing newline we always append, then split on the section
  // delimiter. The first chunk is the header block (ignored).
  const trimmed = text.endsWith("\n") ? text.slice(0, -1) : text;
  const chunks = trimmed.split(SECTION_DELIM);
  const fields = [];
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i];
    const nl = chunk.indexOf("\n");
    if (nl === -1) {
      // A heading with no body — an empty prose value. Allowed but flagged empty.
      fields.push({ label: chunk, value: "" });
      continue;
    }
    fields.push({ label: chunk.slice(0, nl), value: chunk.slice(nl + 1) });
  }
  return fields;
}

// ── apply: words fields → a new spec (machinery preserved) ───────────────────
// Takes the existing spec (the machinery source of truth) and overlays ONLY the
// allowlisted prose paths from the words fields. Rejects loudly on any label
// that doesn't map to an existing prose slot — this is the machinery guard.
export function applyWords(spec, fields) {
  const out = structuredClone(spec);
  const expected = new Set(extractFields(spec).map((f) => f.label));
  const seen = new Set();

  for (const { label, value } of fields) {
    if (!expected.has(label)) {
      throw new Error(
        `words file names a field the spec has no prose slot for: "${label}". ` +
          `The weaver only writes prose (${PROSE_ALLOWLIST.join(", ")}); machinery ` +
          `and new/renamed fields are rejected.`
      );
    }
    if (seen.has(label)) throw new Error(`duplicate heading in words file: "${label}"`);
    seen.add(label);
    writeField(out, label, value);
  }

  const missing = [...expected].filter((l) => !seen.has(l));
  if (missing.length) {
    throw new Error(`words file is missing prose slot(s) present in the spec: ${missing.join(", ")}`);
  }
  return out;
}

function writeField(spec, label, value) {
  if (label === L.title) { spec.title = value; return; }
  if (label === L.voice) { spec.voice = value; return; }

  let m = label.match(/^fallback · (.+)$/);
  if (m) { spec.fallback_lines[m[1]] = value; return; }

  m = label.match(/^system · (\d+)$/);
  if (m) { spec.system_sections[Number(m[1]) - 1] = value; return; }

  m = label.match(/^beat · (.+) · meaning$/);
  if (m) { beatById(spec, m[1]).meaning = value; return; }

  m = label.match(/^beat · (.+) · surface$/);
  if (m) { beatById(spec, m[1]).surface_prompt = value; return; }

  // Unreachable: applyWords already gated on the expected set.
  throw new Error(`unroutable words label: "${label}"`);
}

function beatById(spec, id) {
  const b = (spec.beats || []).find((x) => x.id === id);
  if (!b) throw new Error(`words file references unknown beat id: "${id}"`);
  return b;
}

// ── canonical JSON — the one true on-disk form ───────────────────────────────
export function canonicalJson(spec) {
  return JSON.stringify(spec, null, 2) + "\n";
}
