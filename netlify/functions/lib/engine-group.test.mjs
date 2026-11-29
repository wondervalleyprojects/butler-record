import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceGroup } from "./engine.mts";
import { keyFor } from "./identity.mts";

// ---- multi-store mock: one persistent store per name, so state survives across
// advanceGroup calls exactly as Netlify blobs would. ----
function makeStores(seed = {}) {
  const stores = new Map();
  const mk = (name) => {
    const data = new Map(Object.entries(seed[name] ?? {}));
    return {
      _data: data,
      async get(k) {
        return data.has(k) ? data.get(k) : null;
      },
      async setJSON(k, v) {
        data.set(k, v);
      },
      async delete(k) {
        data.delete(k);
      },
      async list({ prefix } = {}) {
        const blobs = [...data.keys()]
          .filter((k) => (prefix ? k.startsWith(prefix) : true))
          .map((k) => ({ key: k }));
        return { blobs };
      },
    };
  };
  const getStore = ({ name }) => {
    if (!stores.has(name)) stores.set(name, mk(name));
    return stores.get(name);
  };
  // Safe reads for stores that may not have been opened yet (e.g. "posts"
  // during a hold): size 0, null get, rather than a throw.
  const postCount = () => stores.get("posts")?._data.size ?? 0;
  const readState = () => stores.get("journey-states")?._data.get("group/s/j") ?? null;
  return { getStore, stores, postCount, readState };
}

const FB = {
  no_key: "NOKEY",
  rate_limited: "RATE",
  error: "ERR",
  registry_slow: "SLOW",
  empty_reply: "EMPTY",
  keep_failed: "KEEPFAIL",
  session_closed: "CLOSED",
};

// Two members, A and B, both kept in the registry and both in space "s".
const A = { name: "Ada", word: "one" };
const B = { name: "Bem", word: "two" };
const idA = keyFor(A.name, A.word);
const idB = keyFor(B.name, B.word);

function seedFor(beats, completion) {
  return {
    "visitor-memory": {
      [idA]: { name: "ada", hasWord: true, entries: [], first: "t", updated: "t", visits: 1 },
      [idB]: { name: "bem", hasWord: true, entries: [], first: "t", updated: "t", visits: 1 },
    },
    spaces: {
      "members/s": {
        [idA]: { name: "Ada", role: "member", joined_at: "t" },
        [idB]: { name: "Bem", role: "member", joined_at: "t" },
      },
      "space/s": { id: "s", kind: "family", name: "S", charter: "c", entry_rule: "registry", created_at: "t" },
    },
  };
}

const twoBeat = {
  id: "j",
  system_sections: ["HOST"],
  registry: { enabled: true, store: "visitor-memory" },
  entry_rule: "registry",
  mode: "group",
  counter_key: "j",
  fallback_lines: FB,
  voice: "V",
  beats: [
    { id: "open", meaning: "the room convenes", surface_prompt: "open", advance: { on_group_quorum: 2 } },
    { id: "close", meaning: "the room closes", surface_prompt: "close", advance: {} },
  ],
  completion: { posts_to_feed: { kind: "verdict" } },
};

// A generate mock that reports which SHARED-SESSION note it saw.
function noteSpyGen(record) {
  return async (apiKey, system, messages) => {
    record.push(system);
    return { ok: true, status: 200, reply: "host says: " + (messages[0]?.content ?? "") };
  };
}

test("group: quorum holds at 1/2 (no advance, names who is awaited), advances at 2/2", async () => {
  const { getStore, stores, postCount, readState } = makeStores(seedFor());
  const seen = [];
  const gen = noteSpyGen(seen);

  // A speaks first → held.
  let out = await advanceGroup(twoBeat, "I say aye", { apiKey: "k", name: A.name, word: A.word, space: "s" }, { generate: gen, getStore });
  assert.ok(!out.status || out.status === 200, "A admitted");
  assert.match(seen[0], /room is NOT yet full/, "A's turn holds the room");
  assert.match(seen[0], /Bem/, "names the awaited member by display name");

  const st1 = readState();
  assert.equal(st1.beat, "open", "beat has NOT advanced at 1/2");
  assert.equal(st1.contributions.open[idA], "I say aye", "A's contribution keyed under the open beat");
  assert.equal(postCount(), 0, "no post yet");

  // B speaks → quorum 2/2 → advance + close + file.
  out = await advanceGroup(twoBeat, "I say nay", { apiKey: "k", name: B.name, word: B.word, space: "s" }, { generate: gen, getStore });
  assert.ok(!out.status || out.status === 200, "B admitted");
  assert.match(seen[1], /reached its decision|now full/, "B's turn resolves the moment");

  const st2 = readState();
  assert.equal(st2.contributions.open[idB], "I say nay", "B's contribution keyed correctly");
  assert.ok(st2.verdict, "session closed with a verdict record");
});

test("group: completion files EXACTLY ONE post carrying both reasons verbatim + session data", async () => {
  const { getStore, stores, postCount, readState } = makeStores(seedFor());
  const gen = noteSpyGen([]);
  const env = (m) => ({ apiKey: "k", name: m.name, word: m.word, space: "s", session: { docket_id: "case-1" } });

  await advanceGroup(twoBeat, "aye because fairness", env(A), { generate: gen, getStore });
  await advanceGroup(twoBeat, "nay because habit", env(B), { generate: gen, getStore });

  const posts = stores.get("posts")._data;
  assert.equal(posts.size, 1, "exactly one post filed");
  const [post] = [...posts.values()];
  assert.equal(post.kind, "verdict", "kind comes from spec.completion");
  assert.equal(post.author, "steward");
  assert.equal(post.space_id, "s");
  assert.equal(post.data_json.docket_id, "case-1", "opaque session data rides along");
  assert.equal(post.data_json.contributions.open[idA], "aye because fairness", "A's reason verbatim");
  assert.equal(post.data_json.contributions.open[idB], "nay because habit", "B's reason verbatim");
});

test("group: a third non-member is refused (403) and never reaches the model", async () => {
  const { getStore } = makeStores(seedFor());
  let called = false;
  const gen = async () => {
    called = true;
    return { ok: true, status: 200, reply: "x" };
  };
  // C is kept in the registry but NOT in the space.
  const C = { name: "Cyd", word: "three" };
  const idC = keyFor(C.name, C.word);
  const stores2 = makeStores(seedFor());
  // materialize the store, then add C to the registry (but NOT to the space)
  stores2.getStore({ name: "visitor-memory" })._data.set(idC, { name: "cyd", hasWord: true, entries: [], first: "t", updated: "t", visits: 1 });
  const out = await advanceGroup(
    twoBeat,
    "let me in",
    { apiKey: "k", name: C.name, word: C.word, space: "s" },
    { generate: gen, getStore: stores2.getStore }
  );
  assert.equal(out.status, 403, "non-member of the space refused");
  assert.equal(called, false, "the model is never called for a non-member");
});

test("group: a total stranger (no registry record) is refused with the interview hint", async () => {
  const { getStore } = makeStores(seedFor());
  const out = await advanceGroup(
    twoBeat,
    "hello",
    { apiKey: "k", name: "Nobody", word: "nope", space: "s" },
    { generate: async () => ({ ok: true, status: 200, reply: "x" }), getStore }
  );
  assert.equal(out.status, 403);
  assert.match(out.hint, /wondervalleyusa\.com/);
});

test("group: missing space → 403 (a gated member still needs to be IN a room)", async () => {
  const { getStore } = makeStores(seedFor());
  const out = await advanceGroup(
    twoBeat,
    "hi",
    { apiKey: "k", name: A.name, word: A.word }, // no space
    { generate: async () => ({ ok: true, status: 200, reply: "x" }), getStore }
  );
  assert.equal(out.status, 403);
});

test("group: a straggler POSTing after close gets session_closed, files nothing new", async () => {
  const { getStore, stores, postCount, readState } = makeStores(seedFor());
  const gen = noteSpyGen([]);
  const env = (m) => ({ apiKey: "k", name: m.name, word: m.word, space: "s" });
  await advanceGroup(twoBeat, "aye", env(A), { generate: gen, getStore });
  await advanceGroup(twoBeat, "nay", env(B), { generate: gen, getStore });
  assert.equal(postCount(), 1);
  // A wanders back in.
  const out = await advanceGroup(twoBeat, "wait!", env(A), { generate: gen, getStore });
  assert.equal(out.reply, "CLOSED");
  assert.equal(postCount(), 1, "no second post filed");
});

// ---- intermediate advance (3 beats): the middle beat advances WITHOUT filing ----
const threeBeat = {
  ...twoBeat,
  beats: [
    { id: "b1", meaning: "first", surface_prompt: "s1", advance: { on_group_quorum: 2 } },
    { id: "b2", meaning: "second", surface_prompt: "s2", advance: { on_group_quorum: 2 } },
    { id: "b3", meaning: "close", surface_prompt: "s3", advance: {} },
  ],
};

test("group: an intermediate beat advances on quorum but files NO post; only the final beat files", async () => {
  const { getStore, stores, postCount, readState } = makeStores(seedFor());
  const gen = noteSpyGen([]);
  const env = (m) => ({ apiKey: "k", name: m.name, word: m.word, space: "s" });

  await advanceGroup(threeBeat, "a1", env(A), { generate: gen, getStore });
  await advanceGroup(threeBeat, "b1", env(B), { generate: gen, getStore }); // b1 quorum → advance to b2
  let st = readState();
  assert.equal(st.beat, "b2", "advanced to the second beat");
  assert.equal(postCount(), 0, "no post on an intermediate advance");
  assert.ok(!st.verdict);

  await advanceGroup(threeBeat, "a2", env(A), { generate: gen, getStore });
  await advanceGroup(threeBeat, "b2", env(B), { generate: gen, getStore }); // b2 quorum → advance to final b3 → file
  st = readState();
  assert.ok(st.verdict, "closed on the final beat");
  assert.equal(postCount(), 1, "exactly one post, on the final beat");
});

test("group: no apiKey → no_key, model never called", async () => {
  const { getStore } = makeStores(seedFor());
  let called = false;
  const out = await advanceGroup(
    twoBeat,
    "hi",
    { apiKey: undefined, name: A.name, word: A.word, space: "s" },
    { generate: async () => ((called = true), { ok: true, status: 200, reply: "x" }), getStore }
  );
  assert.equal(out.reply, "NOKEY");
  assert.equal(called, false);
});
