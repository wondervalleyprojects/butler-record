import type { Store } from "@netlify/blobs";
import { keyFor } from "./identity.mts";

// SPACES — a space is a fire: a feed + members + rules (schema.sql `spaces`,
// `space_members`, `posts`). Plan 03, task 1. Generic and minimal: nothing here
// knows what a tribunal, a docket, or a verdict is — a space is a room, a post
// is a post. The blob shapes mirror schema.sql 1:1 so the Turso migration stays
// a read-blobs-insert-rows evening.
//
// Every function takes an injected Store so this module unit-tests with mocks
// and never imports the @netlify/blobs runtime value — the adapters (the
// endpoints) open the real stores and pass them in, exactly as the engine does.
//
// STORE LAYOUT
//   store "spaces":
//     space/<id>     → Space           (the room's record)
//     members/<id>   → Membership       (member_id → {name, role, joined_at})
//   store "posts":
//     post/<space_id>/<ISO-timestamp>-<rand> → Post   (feed items, one per key)

export type SpaceRole = "member" | "keeper" | "steward";

export type Space = {
  id: string;
  kind: string; // 'community' | 'family' | 'household' | 'node'
  name: string;
  charter: string;
  entry_rule: string; // 'registry' | 'invite' | 'journey:<id>'
  created_at: string;
};

// member_id → membership. `name` is the member's display name, carried here so a
// group journey can say who the room still waits for BY NAME without reversing
// the identity hash (which is one-way by design). role mirrors space_members.role.
export type Membership = Record<string, { name: string; role: SpaceRole; joined_at: string }>;

export type Post = {
  id: string;
  space_id: string;
  author: string; // member_id | 'steward'
  kind: string; // 'transmission' | 'note' | 'verdict' | 'beat'
  body: string;
  data_json?: unknown; // verifiable inputs — the lobby card never lies
  created_at: string;
};

// The member's stable id: the same sha256(name:word) the registry keys on, so a
// space membership and a registry record point at the same person by construction.
export function memberId(name: string, word: string): string {
  return keyFor(name, word);
}

export async function getSpace(spacesStore: Store, spaceId: string): Promise<Space | null> {
  return (await spacesStore.get(`space/${spaceId}`, { type: "json" })) as Space | null;
}

export async function getMembers(spacesStore: Store, spaceId: string): Promise<Membership> {
  return ((await spacesStore.get(`members/${spaceId}`, { type: "json" })) as Membership | null) ?? {};
}

// Membership check by id. Non-members and members of OTHER spaces both come back
// false — spaces are not enumerable, and the gate refuses everyone equally.
export async function isMember(spacesStore: Store, spaceId: string, id: string): Promise<boolean> {
  const members = await getMembers(spacesStore, spaceId);
  return Boolean(members[id]);
}

// APPEND A POST. The key embeds the space id and an ISO timestamp so the feed
// sorts chronologically by key alone (no index needed at this scale); the random
// suffix keeps two posts in the same millisecond distinct. Returns the stored Post.
export async function addPost(
  postsStore: Store,
  post: { space_id: string; author: string; kind: string; body: string; data_json?: unknown }
): Promise<Post> {
  const created_at = new Date().toISOString();
  const rand = Math.random().toString(36).slice(2, 8);
  const id = `post/${post.space_id}/${created_at}-${rand}`;
  const record: Post = {
    id,
    space_id: post.space_id,
    author: post.author,
    kind: post.kind,
    body: post.body,
    ...(post.data_json !== undefined ? { data_json: post.data_json } : {}),
    created_at,
  };
  await postsStore.setJSON(id, record);
  return record;
}

// THE FEED — newest first, capped. Lists only this space's post keys (prefix),
// so one space can never read another's feed even by mistake.
export async function listFeed(postsStore: Store, spaceId: string, limit = 30): Promise<Post[]> {
  const { blobs } = await postsStore.list({ prefix: `post/${spaceId}/` });
  const keys = blobs
    .map((b) => b.key)
    .sort()
    .reverse()
    .slice(0, limit);
  const items: Post[] = [];
  for (const k of keys) {
    const p = (await postsStore.get(k, { type: "json" })) as Post | null;
    if (p) items.push(p);
  }
  return items;
}
