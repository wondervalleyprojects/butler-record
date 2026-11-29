# Fixtures — the synthetic exports the tests run against

**No real data is ever used in a test.** Every byte in these fixtures is
invented (ruling e of plan 06). The founder's real archive may be used for a
one-off local *smoke run* by a session — counts logged, nothing committed — but
never enters the repo, the fixtures, or these docs.

`tests/make_fixture.py` builds three kinds of synthetic Instagram export, and
`tests/test_kit.py` asserts against the known truths baked into the fixture.

## 1. JSON export — `build(dest, layout="current")`

The modern Instagram JSON export. Structure it lays down:

```
export/
  start_here.html                                  (carries the export date)
  your_instagram_activity/media/posts_1.json       (album + 2 singles)
  your_instagram_activity/media/stories.json       (ig_stories: 2)
  your_instagram_activity/media/reels.json         (ig_reels: 1)
  your_instagram_activity/comments/post_comments_1.json   (2 valid + 1 empty)
  connections/followers_and_following/following.json      (3)
  connections/followers_and_following/followers_1.json    (2)
  personal_information/.../personal_information.json       (owner name)
  your_instagram_activity/messages/inbox/…/message_1.json  (owner:2, other:1)
  media/posts|stories|reels/…                       (tiny synthetic jpg/mp4)
```

Known truths live in `FIXTURE_TRUTH` and cover: exact counts per kind, media
files copied, the mojibake caption repaired to `café — it's alive`, DMs absent
by default and owner-only when opted in, and the graph's 1 mutual.

## 2. Old JSON layout — `build(dest, layout="old")`

Same data written under the older `content/` directory instead of
`your_instagram_activity/media/`, so the parser's fallback globs are exercised.
Posts, stories, and reels must parse identically.

## 3. HTML export — `build_html(dest)`

The founder's real export is **HTML**, not JSON, so this fixture mirrors the
real HTML structure that the fallback parser depends on:

```
[caption text]  [media …]  [camera metadata: Latitude/Longitude/Has Camera Metadata]  [timestamp]
```

The key invariant the tests lock: the **caption is the text before the first
media** in each item; anything after the media is the camera-metadata table and
is dropped. `HTML_TRUTH` asserts the real caption survives, the metadata chrome
(`Latitude`, `Longitude`, `Has Camera Metadata`) never leaks into text, media
and timestamps are recovered, and the graph is read from the followers/following
HTML.

## Writing a fixture for a new platform

1. Add a `build_<platform>(dest)` to `make_fixture.py` that lays down that
   platform's real export structure with invented content.
2. Record the known counts/strings in a `<PLATFORM>_TRUTH` dict.
3. Add a `Test<Platform>` case in `test_kit.py` asserting against them.
4. Never use a real export as a fixture. If you need to understand a real
   layout, inspect it locally and encode the *structure* here — not the data.
