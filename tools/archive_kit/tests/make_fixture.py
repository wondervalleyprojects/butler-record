#!/usr/bin/env python3
"""Build a SYNTHETIC Instagram export for the tests. No real data ever — every
byte here is invented. Two layouts are supported so the parser is exercised
against both the current and the older JSON shape (ruling e: synthetic only).

Known truths the tests assert against live in FIXTURE_TRUTH below.
"""
from __future__ import annotations

import json
import zipfile
from pathlib import Path

# Timestamps (unix seconds) chosen so tests can assert exact date math.
T_2021_05_03 = 1620000000   # 2021-05-03 (UTC)
T_2021_05_04 = 1620086400   # +1 day  (a 2-day streak with the next)
T_2021_05_05 = 1620172800   # +1 day
T_2022_10_01 = 1664582400   # a long silence after 2021, then activity
T_2022_10_02 = 1664668800

FIXTURE_TRUTH = {
    "posts": 3,
    "stories": 2,
    "reels": 1,
    "comments": 2,
    "post_media_files": 4,       # album(2) + single(1) + single(1)
    "following": 3,
    "followers": 2,
    "mutuals": 1,                # "desert_friend" is in both
    "messages_owner": 2,         # with --include-dms
    "mojibake_caption_fixed": "café — it's alive",  # after repair
    "first_iso_date": "2021-05-03",
    "last_iso_date": "2022-10-02",
}

OWNER = "Test Person"


def _write(root: Path, rel: str, data) -> None:
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(data, (dict, list)):
        p.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    else:
        p.write_bytes(data if isinstance(data, bytes) else str(data).encode())


def _tiny_jpg() -> bytes:
    # Minimal but non-empty file; the kit copies bytes, never decodes them.
    return b"\xff\xd8\xff\xe0synthetic-jpeg\xff\xd9"


def _mojibake(s: str) -> str:
    """Encode a clean UTF-8 string the way IG's export mangles it (utf-8 bytes
    reinterpreted as latin-1), so fix_mojibake has something real to repair."""
    return s.encode("utf-8").decode("latin-1")


def build(dest: Path, layout: str = "current") -> Path:
    """Create a synthetic export dir at `dest`. layout: 'current' or 'old'."""
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)

    (dest / "start_here.html").write_text(
        "<html><body>Your Instagram data — requested June 29, 2026</body></html>")

    media_prefix = "your_instagram_activity/media" if layout == "current" else "content"

    # --- media files ---
    for rel in ["media/posts/202105/album_a.jpg", "media/posts/202105/album_b.jpg",
                "media/posts/202105/single_one.jpg", "media/posts/202210/single_two.jpg",
                "media/stories/202105/story_a.jpg", "media/stories/202210/story_b.jpg",
                "media/reels/202210/reel_a.mp4"]:
        _write(dest, rel, _tiny_jpg())

    # --- posts: album (2 media) + 2 singles; one caption has mojibake ---
    posts = [
        {"title": _mojibake("café — it's alive"),
         "creation_timestamp": T_2021_05_03,
         "media": [
             {"uri": "media/posts/202105/album_a.jpg", "creation_timestamp": T_2021_05_03},
             {"uri": "media/posts/202105/album_b.jpg", "creation_timestamp": T_2021_05_03},
         ]},
        {"media": [{"uri": "media/posts/202105/single_one.jpg",
                    "creation_timestamp": T_2021_05_04, "title": "jackrabbit cabin at dusk"}]},
        {"media": [{"uri": "media/posts/202210/single_two.jpg",
                    "creation_timestamp": T_2022_10_01, "title": "storms alive against the land desert"}]},
    ]
    _write(dest, f"{media_prefix}/posts_1.json", posts)

    # --- stories ---
    stories = {"ig_stories": [
        {"uri": "media/stories/202105/story_a.jpg", "creation_timestamp": T_2021_05_05,
         "title": "morning light"},
        {"uri": "media/stories/202210/story_b.jpg", "creation_timestamp": T_2022_10_02,
         "title": ""},
    ]}
    _write(dest, f"{media_prefix}/stories.json", stories)

    # --- reels ---
    reels = {"ig_reels": [
        {"uri": "media/reels/202210/reel_a.mp4", "creation_timestamp": T_2022_10_02,
         "title": "desert wind reel"},
    ]}
    _write(dest, f"{media_prefix}/reels.json", reels)

    # --- comments (one valid + one valid; plus an empty that must be skipped) ---
    comments = [
        {"string_map_data": {"Comment": {"value": "beautiful", "timestamp": T_2021_05_04},
                             "Time": {"timestamp": T_2021_05_04}}},
        {"string_map_data": {"Comment": {"value": _mojibake("nice — café"),
                                         "timestamp": T_2022_10_01}}},
        {"string_map_data": {"Comment": {"value": "", "timestamp": T_2022_10_01}}},
    ]
    _write(dest, "your_instagram_activity/comments/post_comments_1.json", comments)

    # --- following / followers (mutual = desert_friend) ---
    following = {"relationships_following": [
        {"string_list_data": [{"href": "https://www.instagram.com/desert_friend",
                               "value": "desert_friend", "timestamp": T_2021_05_03}]},
        {"string_list_data": [{"href": "https://www.instagram.com/mojave_muse",
                               "value": "mojave_muse", "timestamp": T_2021_05_03}]},
        {"string_list_data": [{"href": "https://www.instagram.com/joshua_tree_gallery",
                               "value": "joshua_tree_gallery", "timestamp": T_2021_05_03}]},
    ]}
    _write(dest, "connections/followers_and_following/following.json", following)
    followers = [
        {"string_list_data": [{"href": "https://www.instagram.com/desert_friend",
                               "value": "desert_friend", "timestamp": T_2021_05_03}]},
        {"string_list_data": [{"href": "https://www.instagram.com/random_follower",
                               "value": "random_follower", "timestamp": T_2021_05_03}]},
    ]
    _write(dest, "connections/followers_and_following/followers_1.json", followers)

    # --- personal_information (owner name, for message filtering) ---
    pinfo = {"profile_user": [
        {"string_map_data": {"Name": {"value": OWNER},
                             "Username": {"value": "test_person"}}}]}
    _write(dest, "personal_information/personal_information/personal_information.json", pinfo)

    # --- messages: owner sent 2, someone else sent 1 ---
    thread = {"participants": [{"name": OWNER}, {"name": "Someone Else"}],
              "messages": [
                  {"sender_name": OWNER, "timestamp_ms": T_2021_05_03 * 1000,
                   "content": "my own words one"},
                  {"sender_name": "Someone Else", "timestamp_ms": T_2021_05_03 * 1000,
                   "content": "their words — never kept"},
                  {"sender_name": OWNER, "timestamp_ms": T_2021_05_04 * 1000,
                   "content": "my own words two"},
              ]}
    _write(dest, "your_instagram_activity/messages/inbox/someone_else_123/message_1.json", thread)

    return dest


HTML_TRUTH = {
    "posts": 2,
    "caption_kept": "the creosote hums at dusk",     # real caption survives
    "chrome_absent": ["Latitude", "Longitude", "Has Camera Metadata"],
    "following": 2,
    "followers": 2,
}


def build_html(dest: Path) -> Path:
    """A synthetic HTML-format IG export mirroring the real structure:
    caption text BEFORE media, camera-metadata chrome AFTER media, then the
    timestamp. Proves the HTML fallback keeps captions and drops chrome."""
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "start_here.html").write_text("<html><body>requested June 29, 2026</body></html>")
    for rel in ["media/posts/a1.jpg", "media/posts/b1.jpg"]:
        _write(dest, rel, _tiny_jpg())

    posts_html = """<html><body>
    <div>Posts</div>
    <div>Generated by test_person on</div>
    <div>Monday, June 29, 2026 at 11:59 PM UTC</div>
    <div>
      <div>the creosote hums at dusk</div>
      <a href="media/posts/a1.jpg"><img src="media/posts/a1.jpg"></a>
      <table><tr><td>Latitude</td><td>0.0</td></tr>
      <tr><td>Longitude</td><td>0.0</td></tr>
      <tr><td>Has Camera Metadata</td></tr></table>
      <div>Apr 22, 2025 3:14 pm</div>
    </div>
    <div>
      <div>come discover your future</div>
      <a href="media/posts/b1.jpg"><img src="media/posts/b1.jpg"></a>
      <table><tr><td>Latitude</td><td>0.0</td></tr>
      <tr><td>Has Camera Metadata</td></tr></table>
      <div>Apr 11, 2025 9:31 am</div>
    </div>
    </body></html>"""
    _write(dest, "your_instagram_activity/media/posts_1.html", posts_html)

    following_html = """<html><body>
      <a href="https://www.instagram.com/desert_friend">desert_friend</a>
      <a href="https://www.instagram.com/mojave_muse">mojave_muse</a>
    </body></html>"""
    followers_html = """<html><body>
      <a href="https://www.instagram.com/desert_friend">desert_friend</a>
      <a href="https://www.instagram.com/random_follower">random_follower</a>
    </body></html>"""
    _write(dest, "connections/followers_and_following/following.html", following_html)
    _write(dest, "connections/followers_and_following/followers_1.html", followers_html)
    return dest


def build_zip(dest_zip: Path, layout: str = "current") -> Path:
    """Build the fixture then zip it (the kit accepts a zip or a dir)."""
    import tempfile
    dest_zip = Path(dest_zip)
    with tempfile.TemporaryDirectory() as td:
        src = build(Path(td) / "export", layout=layout)
        with zipfile.ZipFile(dest_zip, "w", zipfile.ZIP_DEFLATED) as z:
            for p in sorted(src.rglob("*")):
                if p.is_file():
                    z.write(p, p.relative_to(src))
    return dest_zip


if __name__ == "__main__":
    import sys
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("synthetic_export")
    build(out)
    print(f"built synthetic export at {out}")
