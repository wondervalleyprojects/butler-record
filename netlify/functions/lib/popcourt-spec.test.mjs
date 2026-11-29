import { test } from "node:test";
import assert from "node:assert/strict";
import { getSpec } from "./specs.mts";

// The popcourt-session spec: registered, group-shaped, and DRAFT to the last
// prose field. Machinery is asserted here; the words are the founder's to tune.

test("popcourt-session: registered and carries the group engine-driving fields", () => {
  const spec = getSpec("popcourt-session");
  assert.ok(spec, "must be registered in specs.mts");
  assert.equal(spec.mode, "group");
  assert.equal(spec.entry_rule, "registry");
  assert.equal(spec.registry.enabled, true);
  assert.equal(spec.registry.store, "visitor-memory");
  assert.equal(spec.counter_key, "popcourt");
  assert.equal(spec.completion.posts_to_feed.kind, "verdict");
});

test("popcourt-session: five beats, first four quorum-gated at 2, adjournment terminal", () => {
  const spec = getSpec("popcourt-session");
  const ids = spec.beats.map((b) => b.id);
  assert.deepEqual(ids, ["convening", "evidence", "arguments", "deliberation", "adjournment"]);
  for (const b of spec.beats.slice(0, 4)) {
    assert.equal(b.advance.on_group_quorum, 2, `${b.id} needs both members`);
  }
  const adj = spec.beats[4];
  assert.ok(!adj.advance.on_group_quorum, "adjournment is terminal — the completion beat, no quorum of its own");
});

test("popcourt-session: EVERY prose field is tracked as awaiting his voice (nothing ships as founder's words)", () => {
  const spec = getSpec("popcourt-session");
  const tracked = new Set(spec.voice_pass?.fields ?? []);
  assert.ok(spec.voice_pass?.pending, "still awaiting his voice");
  assert.ok(!/DRAFT/.test(spec.title), "no marker in the title");
  assert.ok(/DRAFT/.test(spec.draft), "the internal note still explains the state");
  assert.ok(tracked.has("voice"), "voice is tracked as pending");

  for (const k of Object.keys(spec.fallback_lines)) {
    assert.ok(tracked.has(`fallback_lines.${k}`), `fallback_lines.${k} tracked as pending`);
  }
  spec.system_sections.forEach((_s, i) => assert.ok(tracked.has(`system_sections[${i}]`), `system_sections[${i}] tracked as pending`));
  spec.beats.forEach((b) => {
    assert.ok(/DRAFT/.test(b.draft ?? ""), `beat ${b.id} internal draft note`);
    assert.ok(tracked.has(`beats[${spec.beats.indexOf(b)}].surface_prompt`), `beat ${b.id} surface_prompt tracked as pending`);
  });
});
