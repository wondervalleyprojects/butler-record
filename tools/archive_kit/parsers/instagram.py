#!/usr/bin/env python3
"""archive_kit.parsers.instagram — an Instagram export -> your archive.

Instagram lets you request your export in TWO formats: JSON or HTML. This
parser reads both. JSON is authoritative (stable, documented, what the tests
cover); HTML is a best-effort fallback so a person who picked HTML (or has an
older export) is not turned away — it recovers what its obfuscated markup
reliably yields and the manifest counts stay honest about it.

Emits core.Doc items and a graph.json (who-you-know, from followers/following
— the census finding: people stay where their GRAPH reconstructs, so the kit
extracts contacts alongside content). Direct messages are EXCLUDED by default
(they hold other people's words — the boundary); --include-dms is the only way
in, and even then only YOUR messages are kept.

Stdlib only. No network.
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path

from ..core import Archive, Doc, fix_mojibake, provenance_line, slugify

PLATFORM = "instagram"

# Where things live inside an IG export. The layout has drifted over the years;
# we look in every place a given kind has ever lived and take what we find.
POST_JSON_GLOBS = ["your_instagram_activity/media/posts_*.json",
                   "your_instagram_activity/content/posts_*.json",
                   "media/posts_*.json", "content/posts_*.json"]
STORY_JSON_GLOBS = ["your_instagram_activity/media/stories.json",
                    "your_instagram_activity/content/stories.json",
                    "media/stories.json", "content/stories.json"]
REEL_JSON_GLOBS = ["your_instagram_activity/media/reels.json",
                   "your_instagram_activity/content/reels.json",
                   "media/reels.json", "content/reels.json"]
COMMENT_JSON_GLOBS = ["your_instagram_activity/comments/post_comments_*.json",
                      "comments/post_comments_*.json",
                      "your_instagram_activity/comments/reels_comments.json"]
FOLLOWING_JSON = ["connections/followers_and_following/following.json",
                  "followers_and_following/following.json"]
FOLLOWERS_JSON_GLOBS = ["connections/followers_and_following/followers_*.json",
                        "followers_and_following/followers_*.json"]
MESSAGE_JSON_GLOBS = ["your_instagram_activity/messages/inbox/*/message_*.json",
                      "messages/inbox/*/message_*.json"]

POST_HTML_GLOBS = ["your_instagram_activity/media/posts_*.html",
                   "your_instagram_activity/media/posts.html",
                   "media/posts_*.html", "media/posts.html"]
STORY_HTML_GLOBS = ["your_instagram_activity/media/stories.html"]
REEL_HTML_GLOBS = ["your_instagram_activity/media/reels.html"]
FOLLOWING_HTML = ["connections/followers_and_following/following.html"]
FOLLOWERS_HTML_GLOBS = ["connections/followers_and_following/followers_*.html"]


# --------------------------------------------------------------------------
# detection
# --------------------------------------------------------------------------

def detect(export_dir: Path) -> bool:
    """An IG export has a start_here.(html|json) and a your_instagram_activity/
    or media/ tree. Be generous: any of the tell-tale files is enough."""
    export_dir = Path(export_dir)
    markers = [
        "start_here.html", "personal_information",
        "your_instagram_activity", "connections/followers_and_following",
    ]
    if any((export_dir / m).exists() for m in markers):
        return True
    # zip already unpacked into a subdir? peek one level down.
    for child in export_dir.iterdir() if export_dir.is_dir() else []:
        if child.is_dir() and (child / "your_instagram_activity").exists():
            return True
    return False


def _root(export_dir: Path) -> Path:
    """Return the real export root (handles a single wrapping subdir)."""
    export_dir = Path(export_dir)
    if (export_dir / "your_instagram_activity").exists() or \
       (export_dir / "start_here.html").exists() or \
       any(export_dir.glob("media/posts_*.*")):
        return export_dir
    for child in sorted(export_dir.iterdir()) if export_dir.is_dir() else []:
        if child.is_dir() and (child / "your_instagram_activity").exists():
            return child
    return export_dir


def _glob_first(root: Path, patterns: list[str]) -> list[Path]:
    out: list[Path] = []
    for pat in patterns:
        out.extend(sorted(root.glob(pat)))
    return out


def _resolve_post_html(root: Path) -> list[Path]:
    """Some exports ship BOTH the paginated posts_N.html series and the older
    single posts.html — parsing both double-counts. Prefer the numbered series
    when present; else fall back to the single file."""
    files = _glob_first(root, POST_HTML_GLOBS)
    numbered = [p for p in files if re.search(r"posts_\d+\.html$", p.name)]
    if numbered:
        return numbered
    return [p for p in files if p.name in ("posts.html",)]


# --------------------------------------------------------------------------
# the export date, from start_here or the newest file
# --------------------------------------------------------------------------

def _export_date(root: Path) -> str | None:
    sh = root / "start_here.html"
    if sh.exists():
        m = re.search(r"([A-Z][a-z]+ \d{1,2}, \d{4})", sh.read_text(errors="ignore"))
        if m:
            try:
                return datetime.strptime(m.group(1), "%B %d, %Y").date().isoformat()
            except ValueError:
                pass
    # fall back: the export's own newest mtime
    files = [p for p in root.rglob("*") if p.is_file()]
    if files:
        newest = max(files, key=lambda p: p.stat().st_mtime)
        return datetime.fromtimestamp(newest.stat().st_mtime).date().isoformat()
    return None


# --------------------------------------------------------------------------
# JSON parsing (authoritative)
# --------------------------------------------------------------------------

def _load_json(p: Path):
    try:
        return json.loads(p.read_text(errors="ignore"))
    except (json.JSONDecodeError, OSError):
        return None


def _media_records(item: dict) -> list[dict]:
    """A post is either a single media dict or an album with a 'media' list."""
    if isinstance(item.get("media"), list):
        return item["media"]
    if item.get("uri"):
        return [item]
    return []


def _parse_media_json(paths: list[Path], root: Path, archive: Archive,
                      kind: str, id_prefix: str, list_keys: tuple[str, ...],
                      start_n: int = 1) -> list[Doc]:
    docs: list[Doc] = []
    n = start_n
    exp = _export_date(root)
    prov = provenance_line(PLATFORM, exp)
    for p in paths:
        data = _load_json(p)
        if data is None:
            continue
        # posts_*.json is a bare list; stories/reels wrap in a key.
        items = data
        if isinstance(data, dict):
            for k in list_keys:
                if isinstance(data.get(k), list):
                    items = data[k]
                    break
            else:
                items = []
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            recs = _media_records(item)
            # post-level caption/time, else first media's
            title = item.get("title") or ""
            ts = item.get("creation_timestamp")
            if recs and not ts:
                ts = recs[0].get("creation_timestamp")
            if recs and not title:
                title = recs[0].get("title", "")
            media_paths: list[str] = []
            for r in recs:
                uri = r.get("uri")
                if not uri:
                    continue
                src = root / uri
                rel = archive.copy_media(src, uri.split("media/")[-1]
                                         if "media/" in uri else Path(uri).name)
                if rel:
                    media_paths.append(rel)
            doc_id = f"{id_prefix}-{n:05d}"
            docs.append(Doc(
                id=doc_id, kind=kind,
                timestamp=int(ts) if ts else None,
                text=fix_mojibake(title).strip(),
                media=media_paths, provenance=prov,
            ))
            n += 1
    return docs


def _parse_comments_json(paths: list[Path], root: Path, start_n: int = 1) -> list[Doc]:
    docs: list[Doc] = []
    n = start_n
    exp = _export_date(root)
    prov = provenance_line(PLATFORM, exp)
    for p in paths:
        data = _load_json(p)
        # comments come as a bare list or under a key; normalize to a list
        items = data
        if isinstance(data, dict):
            for v in data.values():
                if isinstance(v, list):
                    items = v
                    break
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            smap = item.get("string_map_data", {})
            text, ts = "", None
            if isinstance(smap, dict):
                comment = smap.get("Comment") or smap.get("comment") or {}
                text = comment.get("value", "") if isinstance(comment, dict) else ""
                for key in ("Time", "Media Owner", "Comment"):
                    slot = smap.get(key)
                    if isinstance(slot, dict) and slot.get("timestamp"):
                        ts = slot["timestamp"]
                        break
            if not text:
                continue
            docs.append(Doc(
                id=f"comment-{n:05d}", kind="comment",
                timestamp=int(ts) if ts else None,
                text=fix_mojibake(text).strip(), media=[], provenance=prov,
            ))
            n += 1
    return docs


def _parse_messages_json(root: Path, archive: Archive, start_n: int = 1) -> list[Doc]:
    """ONLY the account owner's own messages, and only with --include-dms.
    Owner = the participant who appears as sender across the most threads is a
    guess; instead we key on the export's own account name when we can find it,
    else we keep messages whose sender matches the single most frequent sender
    in each thread's own-side. Simpler and safe: keep messages sent by the
    owner as identified in personal_information; fall back to keeping none."""
    owner = _owner_name(root)
    if not owner:
        return []  # can't identify the owner -> keep nobody's words
    docs: list[Doc] = []
    n = start_n
    exp = _export_date(root)
    prov = provenance_line(PLATFORM, exp)
    for p in _glob_first(root, MESSAGE_JSON_GLOBS):
        data = _load_json(p)
        if not isinstance(data, dict):
            continue
        for msg in data.get("messages", []):
            if not isinstance(msg, dict):
                continue
            sender = fix_mojibake(msg.get("sender_name", ""))
            if sender.strip().lower() != owner.strip().lower():
                continue  # someone else's words — never kept
            content = fix_mojibake(msg.get("content", ""))
            ts = msg.get("timestamp_ms")
            if not content:
                continue
            docs.append(Doc(
                id=f"message-{n:05d}", kind="message",
                timestamp=int(ts) if ts else None,
                text=content.strip(), media=[], provenance=prov,
                extra={"thread": p.parent.name},
            ))
            n += 1
    return docs


def _owner_name(root: Path) -> str | None:
    """Best-effort: the account owner's display name, for message filtering."""
    for pat in ["personal_information/personal_information/personal_information.json",
                "personal_information/personal_information.json"]:
        data = _load_json(root / pat)
        if isinstance(data, dict):
            for block in data.get("profile_user", []):
                smap = block.get("string_map_data", {}) if isinstance(block, dict) else {}
                for key in ("Name", "Username"):
                    slot = smap.get(key)
                    if isinstance(slot, dict) and slot.get("value"):
                        return fix_mojibake(slot["value"])
    return None


# --------------------------------------------------------------------------
# HTML parsing (best-effort fallback)
# --------------------------------------------------------------------------

_TS_RE = re.compile(
    r"([A-Z][a-z]{2,8} \d{1,2}, \d{4}(?:,)? \d{1,2}:\d{2}\s*[ap]m)")

# IG HTML exports render each item's metadata table as visible text (Type,
# Source, Device, ...). Those labels are export chrome, not caption — a single
# text node equal to one of these is dropped so word stats stay honest. This is
# the known fragility of the HTML fallback (the JSON export has none of it).
_HTML_CHROME = {
    "type", "position", "source", "device", "metadata", "media", "photos",
    "videos", "caption", "filter", "uri", "title", "reshare", "unknown",
    "false", "true", "name", "sender", "timestamp", "creation timestamp",
    "camera information", "camera metadata", "ig media", "instagram",
    "software", "latitude", "longitude", "aperture", "exposure",
    "focal length", "iso speed", "shutter speed", "orientation",
}


def _parse_ts_text(s: str) -> int | None:
    s = s.replace(",", "").strip()
    for fmt in ("%b %d %Y %I:%M %p", "%B %d %Y %I:%M %p"):
        try:
            return int(datetime.strptime(s, fmt).timestamp())
        except ValueError:
            continue
    return None


class _MediaHTMLParser(HTMLParser):
    """Walks an IG media HTML file, emitting an ordered stream of events:
    ('media', path), ('text', chunk), ('time', unix_ts). Segmentation into
    posts happens after, on the 'time' boundaries."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.events: list[tuple[str, object]] = []
        self._skip = 0   # depth inside <script>/<style> (their text isn't caption)

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self._skip += 1
        d = dict(attrs)
        for key in ("href", "src"):
            v = d.get(key, "")
            if v and ("media/" in v) and not v.startswith("http"):
                self.events.append(("media", v))

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self._skip > 0:
            self._skip -= 1

    def handle_data(self, data):
        if self._skip:
            return
        text = data.strip()
        if not text:
            return
        m = _TS_RE.search(text)
        if m:
            ts = _parse_ts_text(m.group(1))
            # text before the timestamp is caption; emit it then the time
            before = text[:m.start()].strip()
            if before:
                self.events.append(("text", before))
            self.events.append(("time", ts))
        else:
            self.events.append(("text", text))


def _is_caption_text(val: str) -> bool:
    """True if a pre-media text node looks like a real caption, not file-header
    junk ('Posts', 'Generated by …', the export date line) or a chrome label."""
    low = val.strip().lower()
    if not low or low in _HTML_CHROME:
        return False
    if low in ("posts", "stories", "reels", "archived posts"):
        return False
    if low.startswith("generated by") or "utc" in low:
        return False
    return True


def _parse_media_html(paths: list[Path], root: Path, archive: Archive,
                      kind: str, id_prefix: str, start_n: int = 1) -> list[Doc]:
    docs: list[Doc] = []
    n = start_n
    exp = _export_date(root)
    prov = provenance_line(PLATFORM, exp)
    for p in paths:
        parser = _MediaHTMLParser()
        try:
            parser.feed(p.read_text(errors="ignore"))
        except Exception:
            continue
        # Segment on 'time' boundaries. In IG's HTML the layout per item is:
        #   [caption text] [media ...] [camera metadata: Latitude/Longitude/…]
        #   [timestamp]
        # So the CAPTION is the text BEFORE the first media; any text after the
        # media is the metadata table (chrome) and is ignored. That single
        # observation removes the export's camera-metadata pollution cleanly.
        cur_media: list[str] = []
        cur_text: list[str] = []
        seen_media = False
        for kindev, val in parser.events:
            if kindev == "media":
                src = root / val
                rel = archive.copy_media(
                    src, val.split("media/")[-1] if "media/" in val else Path(val).name)
                if rel:
                    cur_media.append(rel)
                seen_media = True
            elif kindev == "text":
                if not seen_media and _is_caption_text(val):
                    cur_text.append(val.strip())
            elif kindev == "time":
                if cur_media or cur_text:
                    docs.append(Doc(
                        id=f"{id_prefix}-{n:05d}", kind=kind,
                        timestamp=val,
                        text=fix_mojibake(" ".join(cur_text)).strip(),
                        media=cur_media, provenance=prov,
                    ))
                    n += 1
                cur_media, cur_text, seen_media = [], [], False
    return docs


# --------------------------------------------------------------------------
# the graph (who-you-know) — JSON and HTML
# --------------------------------------------------------------------------

def _graph_entries_json(data) -> list[dict]:
    """Normalize IG following/followers JSON to [{username, href, since}]."""
    entries = []
    items = data
    if isinstance(data, dict):
        for v in data.values():
            if isinstance(v, list):
                items = v
                break
    if not isinstance(items, list):
        return entries
    for item in items:
        sld = item.get("string_list_data", []) if isinstance(item, dict) else []
        for e in sld:
            href = e.get("href", "")
            value = e.get("value", "")
            username = value or (href.rstrip("/").split("/")[-1] if href else "")
            if username:
                entries.append({
                    "username": fix_mojibake(username),
                    "href": href,
                    "since": int(e["timestamp"]) if e.get("timestamp") else None,
                })
    return entries


class _GraphHTMLParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.entries: list[dict] = []

    def handle_starttag(self, tag, attrs):
        if tag != "a":
            return
        href = dict(attrs).get("href", "")
        if "instagram.com/" in href:
            username = href.rstrip("/").split("/")[-1]
            if username and username not in ("instagram.com", "www.instagram.com"):
                self.entries.append({"username": username, "href": href, "since": None})


def _graph_entries_html(path: Path) -> list[dict]:
    parser = _GraphHTMLParser()
    try:
        parser.feed(path.read_text(errors="ignore"))
    except Exception:
        return []
    return parser.entries


def _build_graph(root: Path) -> dict:
    following: list[dict] = []
    followers: list[dict] = []
    # JSON first
    for pat in FOLLOWING_JSON:
        data = _load_json(root / pat)
        if data is not None:
            following = _graph_entries_json(data)
            break
    for p in _glob_first(root, FOLLOWERS_JSON_GLOBS):
        data = _load_json(p)
        if data is not None:
            followers.extend(_graph_entries_json(data))
    # HTML fallback
    if not following:
        for pat in FOLLOWING_HTML:
            fp = root / pat
            if fp.exists():
                following = _graph_entries_html(fp)
                break
    if not followers:
        for p in _glob_first(root, FOLLOWERS_HTML_GLOBS):
            followers.extend(_graph_entries_html(p))
    fset = {e["username"] for e in following}
    followerset = {e["username"] for e in followers}
    mutuals = sorted(fset & followerset)
    return {
        "provenance": provenance_line(PLATFORM, _export_date(root)),
        "following": following,
        "followers": followers,
        "mutuals": [{"username": u} for u in mutuals],
    }


# --------------------------------------------------------------------------
# the entry point
# --------------------------------------------------------------------------

def parse(export_dir: Path, archive: Archive, *, include_dms: bool = False) -> list[Doc]:
    root = _root(Path(export_dir))
    archive.prepare()
    # remember the export date so make_archive can stamp the manifest with the
    # same date the per-doc provenance uses.
    archive.export_date = _export_date(root)
    docs: list[Doc] = []

    # POSTS — JSON authoritative, HTML fallback
    post_json = _glob_first(root, POST_JSON_GLOBS)
    if post_json:
        docs += _parse_media_json(post_json, root, archive, "post", "post",
                                  ("posts", "ig_posts"))
    else:
        docs += _parse_media_html(_resolve_post_html(root),
                                  root, archive, "post", "post")

    # STORIES
    story_json = _glob_first(root, STORY_JSON_GLOBS)
    if story_json:
        docs += _parse_media_json(story_json, root, archive, "story", "story",
                                  ("ig_stories", "stories"))
    else:
        docs += _parse_media_html(_glob_first(root, STORY_HTML_GLOBS),
                                  root, archive, "story", "story")

    # REELS
    reel_json = _glob_first(root, REEL_JSON_GLOBS)
    if reel_json:
        docs += _parse_media_json(reel_json, root, archive, "reel", "reel",
                                  ("ig_reels", "reels"))
    else:
        docs += _parse_media_html(_glob_first(root, REEL_HTML_GLOBS),
                                  root, archive, "reel", "reel")

    # COMMENTS (JSON only — HTML comments are rarely present/parseable)
    docs += _parse_comments_json(_glob_first(root, COMMENT_JSON_GLOBS), root)

    # MESSAGES — opt-in, owner's words only
    if include_dms:
        docs += _parse_messages_json(root, archive)

    # write docs
    for d in docs:
        archive.write_doc(d)

    # GRAPH (who-you-know)
    graph = _build_graph(root)
    archive.write_graph(graph)

    return docs
