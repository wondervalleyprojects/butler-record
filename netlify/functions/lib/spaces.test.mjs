import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getSpace,
  getMembers,
  isMember,
  memberId,
  addPost,
  listFeed,
} from "./spaces.mts";
import { keyFor } from "./identity.mts";

// A blob-store mock: get/setJSON/delete plus list({prefix}) — enough for the
// spaces module, which never touches the runtime @netlify/blobs value.
function fakeStore() {
  const data = new Map();
  return {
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
}

test("memberId === the registry key for the same name+word", () => {
  assert.equal(memberId("Ada Lane", "sequoia"), keyFor("Ada Lane", "sequoia"));
});

test("getSpace / getMembers: read the mirrored blob shapes", async () => {
  const store = fakeStore();
  await store.setJSON("space/ada-bem", {
    id: "ada-bem",
    kind: "family",
    name: "Ada & Bem",
    charter: "two friends, one docket",
    entry_rule: "registry",
    created_at: "2026-07-06T00:00:00Z",
  });
  const idA = memberId("Ada Lane", "");
  await store.setJSON("members/ada-bem", {
    [idA]: { name: "Ada Lane", role: "keeper", joined_at: "2026-07-06T00:00:00Z" },
  });

  const space = await getSpace(store, "ada-bem");
  assert.equal(space.name, "Ada & Bem");
  assert.equal(space.entry_rule, "registry");

  const members = await getMembers(store, "ada-bem");
  assert.equal(members[idA].name, "Ada Lane");
  assert.equal(members[idA].role, "keeper");

  // absent space → empty membership, never a throw
  assert.deepEqual(await getMembers(store, "nope"), {});
  assert.equal(await getSpace(store, "nope"), null);
});

test("isMember: true for a member, false for strangers AND members of other spaces", async () => {
  const store = fakeStore();
  const inA = memberId("A", "x");
  const inB = memberId("B", "y");
  await store.setJSON("members/space-a", { [inA]: { name: "A", role: "member", joined_at: "t" } });
  await store.setJSON("members/space-b", { [inB]: { name: "B", role: "member", joined_at: "t" } });

  assert.equal(await isMember(store, "space-a", inA), true);
  assert.equal(await isMember(store, "space-a", inB), false, "a member of space-b is NOT a member of space-a");
  assert.equal(await isMember(store, "space-a", memberId("stranger", "")), false);
  assert.equal(await isMember(store, "no-such-space", inA), false);
});

test("addPost: stores under a space-scoped, time-sorted key and returns the record", async () => {
  const store = fakeStore();
  const post = await addPost(store, {
    space_id: "ada-bem",
    author: "steward",
    kind: "verdict",
    body: "the court rules…",
    data_json: { docket_id: "soft-launch-situation" },
  });
  assert.ok(post.id.startsWith("post/ada-bem/"));
  assert.equal(post.kind, "verdict");
  assert.equal(post.data_json.docket_id, "soft-launch-situation");
  const stored = await store.get(post.id);
  assert.equal(stored.body, "the court rules…");
});

test("addPost: omits data_json entirely when not provided", async () => {
  const store = fakeStore();
  const post = await addPost(store, { space_id: "s", author: "steward", kind: "note", body: "hi" });
  assert.ok(!("data_json" in post), "no data_json key when none passed");
});

test("listFeed: newest first, capped, scoped to the one space", async () => {
  const store = fakeStore();
  // three posts in space-a at increasing timestamps, one in space-b
  for (const [i, ts] of [
    [0, "2026-07-06T00:00:01Z"],
    [1, "2026-07-06T00:00:02Z"],
    [2, "2026-07-06T00:00:03Z"],
  ]) {
    await store.setJSON(`post/space-a/${ts}-aaa`, {
      id: `post/space-a/${ts}-aaa`,
      space_id: "space-a",
      author: "steward",
      kind: "verdict",
      body: `post ${i}`,
      created_at: ts,
    });
  }
  await store.setJSON("post/space-b/2026-07-06T00:00:09Z-zzz", {
    id: "x",
    space_id: "space-b",
    author: "steward",
    kind: "verdict",
    body: "OTHER SPACE",
    created_at: "2026-07-06T00:00:09Z",
  });

  const feed = await listFeed(store, "space-a", 30);
  assert.equal(feed.length, 3, "only space-a's posts");
  assert.equal(feed[0].body, "post 2", "newest first");
  assert.equal(feed[2].body, "post 0", "oldest last");
  assert.ok(!feed.some((p) => p.body === "OTHER SPACE"), "space-b's feed never leaks in");

  const capped = await listFeed(store, "space-a", 2);
  assert.equal(capped.length, 2, "respects the limit");
  assert.equal(capped[0].body, "post 2");
});
