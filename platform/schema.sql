-- 'VERSE PLATFORM — canonical schema v1
-- Target: libSQL/Turso or Cloudflare D1 (SQLite-dialect at the edge).
-- Today's blobs map 1:1 onto these tables; migration = read blobs, insert rows.
-- Principles encoded structurally: consent is a column, not a policy doc;
-- burning cascades; a member's data is exportable as one JSON document
-- (the local-first escape hatch is a query, not a promise).

CREATE TABLE members (
  id TEXT PRIMARY KEY,              -- sha256(lower(name)+':'+lower(word)) — today's key, unchanged
  display_name TEXT NOT NULL,       -- as kept; any script, any emoji
  auth_kind TEXT NOT NULL DEFAULT 'nameword',  -- 'nameword' | 'passkey' (phase 2: WebAuthn credential added, nameword kept as recovery)
  passkey_credential TEXT,          -- CBOR/JSON, null until enrolled
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  is_minor_flagged INTEGER NOT NULL DEFAULT 0   -- if ever set: no memory rows permitted, structurally
);

CREATE TABLE memories (             -- the consented record: the experience's memory AND the profile
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,             -- chapters: visit 2 appends, never edits (append-only life)
  entry TEXT NOT NULL,              -- <=1200 chars, composed aloud, consented verbatim
  consented_at TEXT NOT NULL,
  source TEXT NOT NULL,             -- 'interview' | 'encounter' | 'space:<id>'
  PRIMARY KEY (member_id, seq)
);
-- BURN = DELETE FROM members WHERE id=? ; cascade erases everything, everywhere, forever.

CREATE TABLE spaces (               -- a space = a fire: feed + members + rules
  id TEXT PRIMARY KEY,              -- 'wvusa' is space #1 (the conspiracy)
  kind TEXT NOT NULL,               -- 'community' | 'family' | 'household' | 'node'
  name TEXT NOT NULL,
  charter TEXT NOT NULL,            -- the space's constitution, markdown, human-amendable
  entry_rule TEXT NOT NULL          -- 'registry' | 'invite' | 'journey:<id>' (finish a journey to enter)
);

CREATE TABLE space_members (
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',   -- 'member' | 'keeper' (human steward) | 'steward' (the AI)
  joined_at TEXT NOT NULL,
  PRIMARY KEY (space_id, member_id)
);

CREATE TABLE posts (                -- transmissions generalized: every feed item everywhere
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  author TEXT NOT NULL,             -- member_id | 'steward'
  kind TEXT NOT NULL,               -- 'transmission' | 'note' | 'verdict' | 'beat'
  body TEXT NOT NULL,
  data_json TEXT,                   -- verifiable inputs (weather, quakes...) — the lobby card never lies
  created_at TEXT NOT NULL
);
CREATE INDEX posts_feed ON posts (space_id, created_at DESC);

CREATE TABLE journeys (             -- the Journey Engine: spiral specs (see spiral-spec.schema.json)
  id TEXT PRIMARY KEY,              -- 'interview' | 'koboware-night' | 'popcourt-session' | 'pilgrimage-socal'
  spec_json TEXT NOT NULL,          -- anchor beats fixed, surfaces responsive
  space_id TEXT REFERENCES spaces(id)   -- journeys can run inside a space (group games) or solo
);

CREATE TABLE journey_states (       -- where each member stands in each spiral
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  journey_id TEXT NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
  beat TEXT NOT NULL,               -- current anchor beat id
  altitude INTEGER NOT NULL DEFAULT 1,   -- spiral pass number: same beat, new depth
  state_json TEXT,                  -- surface memory for generation (loves, fears, choices)
  updated_at TEXT NOT NULL,
  PRIMARY KEY (member_id, journey_id)
);

CREATE TABLE corpus_docs (          -- the land's knowledge; RAG substrate
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL, title TEXT, date_published TEXT, url TEXT,
  body TEXT NOT NULL,
  embedding BLOB                    -- sqlite-vec column; phase 2
);
