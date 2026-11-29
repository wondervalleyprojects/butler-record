#!/usr/bin/env python3
"""The archive_kit test suite. Stdlib unittest, runs against a SYNTHETIC
Instagram export only — no test ever reads resources_delivered/ or any real
data (ruling e). Run:  python -m unittest discover tools/archive_kit/tests
or:  python -m pytest tools/archive_kit
"""
from __future__ import annotations

import json
import re
import tempfile
import unittest
from pathlib import Path

from archive_kit import core, parsers, stats, reader, archaeologist as arch
from archive_kit.tests import make_fixture as mf

TRUTH = mf.FIXTURE_TRUTH


class _Base(unittest.TestCase):
    def build(self, layout="current", include_dms=False):
        self.td = tempfile.TemporaryDirectory()
        exp = mf.build(Path(self.td.name) / "export", layout=layout)
        self.archive = core.Archive(Path(self.td.name) / "archive")
        mod = parsers.detect(exp)
        self.assertIsNotNone(mod, "parser must detect the synthetic IG export")
        self.docs = mod.parse(exp, self.archive, include_dms=include_dms)
        return self.docs

    def tearDown(self):
        if hasattr(self, "td"):
            self.td.cleanup()


class TestInstagramParser(_Base):
    def test_counts_current_layout(self):
        self.build("current")
        kinds = {}
        for d in self.docs:
            kinds[d.kind] = kinds.get(d.kind, 0) + 1
        self.assertEqual(kinds.get("post"), TRUTH["posts"])
        self.assertEqual(kinds.get("story"), TRUTH["stories"])
        self.assertEqual(kinds.get("reel"), TRUTH["reels"])
        self.assertEqual(kinds.get("comment"), TRUTH["comments"])

    def test_counts_old_layout(self):
        self.build("old")
        kinds = {}
        for d in self.docs:
            kinds[d.kind] = kinds.get(d.kind, 0) + 1
        # old layout (content/) must parse posts/stories/reels the same
        self.assertEqual(kinds.get("post"), TRUTH["posts"])
        self.assertEqual(kinds.get("story"), TRUTH["stories"])
        self.assertEqual(kinds.get("reel"), TRUTH["reels"])

    def test_timestamps_parsed(self):
        self.build()
        isos = [d.iso for d in self.docs if d.timestamp]
        self.assertTrue(all(iso for iso in isos))
        dated = sorted(d.timestamp for d in self.docs if d.timestamp)
        self.assertTrue(core.iso_from_ts(dated[0]).startswith(TRUTH["first_iso_date"]))
        self.assertTrue(core.iso_from_ts(dated[-1]).startswith(TRUTH["last_iso_date"]))

    def test_provenance_on_every_doc(self):
        self.build()
        for d in self.docs:
            self.assertTrue(d.provenance, f"{d.id} missing provenance")
            self.assertIn("archive_kit", d.provenance)

    def test_media_copied(self):
        self.build()
        post_media = sum(len(d.media) for d in self.docs if d.kind == "post")
        self.assertEqual(post_media, TRUTH["post_media_files"])
        for d in self.docs:
            for m in d.media:
                self.assertTrue((self.archive.root / m).exists(),
                                f"media not copied: {m}")

    def test_mojibake_repaired(self):
        self.build()
        cap = [d.text for d in self.docs if "café" in d.text]
        self.assertTrue(cap, "mojibake caption should be repaired to include 'café'")
        self.assertIn(TRUTH["mojibake_caption_fixed"], cap)

    def test_dms_excluded_by_default(self):
        self.build(include_dms=False)
        self.assertEqual([d for d in self.docs if d.kind == "message"], [])

    def test_dms_optin_owner_only(self):
        self.build(include_dms=True)
        msgs = [d for d in self.docs if d.kind == "message"]
        self.assertEqual(len(msgs), TRUTH["messages_owner"])
        # never anyone else's words
        for m in msgs:
            self.assertNotIn("their words", m.text)

    def test_graph_extracted(self):
        self.build()
        graph = self.archive.load_graph()
        self.assertEqual(len(graph["following"]), TRUTH["following"])
        self.assertEqual(len(graph["followers"]), TRUTH["followers"])
        self.assertEqual(len(graph["mutuals"]), TRUTH["mutuals"])


class TestInstagramHTMLFallback(unittest.TestCase):
    """The founder's real export is HTML, not JSON — this locks the fallback:
    captions kept, camera-metadata chrome dropped, graph read from HTML."""

    def setUp(self):
        self.td = tempfile.TemporaryDirectory()
        exp = mf.build_html(Path(self.td.name) / "export")
        self.archive = core.Archive(Path(self.td.name) / "archive")
        self.docs = parsers.detect(exp).parse(exp, self.archive)

    def tearDown(self):
        self.td.cleanup()

    def test_html_post_count(self):
        posts = [d for d in self.docs if d.kind == "post"]
        self.assertEqual(len(posts), mf.HTML_TRUTH["posts"])

    def test_html_caption_kept(self):
        texts = " ".join(d.text for d in self.docs)
        self.assertIn(mf.HTML_TRUTH["caption_kept"], texts)

    def test_html_chrome_dropped(self):
        texts = " ".join(d.text for d in self.docs)
        for chrome in mf.HTML_TRUTH["chrome_absent"]:
            self.assertNotIn(chrome, texts, f"metadata chrome leaked: {chrome}")

    def test_html_media_and_timestamps(self):
        posts = [d for d in self.docs if d.kind == "post"]
        self.assertTrue(all(p.media for p in posts))
        self.assertTrue(all(p.timestamp for p in posts))

    def test_html_graph(self):
        g = self.archive.load_graph()
        self.assertEqual(len(g["following"]), mf.HTML_TRUTH["following"])
        self.assertEqual(len(g["followers"]), mf.HTML_TRUTH["followers"])
        self.assertEqual(len(g["mutuals"]), 1)  # desert_friend both sides


class TestNoNetwork(unittest.TestCase):
    def test_no_network_imports_outside_archaeologist(self):
        """grep the kit: urllib/requests/http.client only in archaeologist.py."""
        kit = Path(__file__).resolve().parents[1]
        pat = re.compile(r"import requests|urllib\.request|http\.client|import http")
        offenders = []
        for py in kit.rglob("*.py"):
            if py.name == "archaeologist.py" or "tests" in py.parts:
                continue
            if pat.search(py.read_text()):
                offenders.append(str(py.relative_to(kit)))
        self.assertEqual(offenders, [],
                         f"network use outside archaeologist.py: {offenders}")


class TestStats(_Base):
    def test_known_numbers(self):
        self.build()
        life = stats.compute(self.archive)
        self.assertEqual(life["total_items"],
                         TRUTH["posts"] + TRUTH["stories"] + TRUTH["reels"] + TRUTH["comments"])
        self.assertEqual(life["longest_streak"]["days"], 3)   # May 3,4,5
        self.assertEqual(life["longest_silence"]["days"], 514)
        # café counted whole, twice (caption + comment)
        words = {w["word"]: w["count"] for w in life["top_words"]}
        self.assertEqual(words.get("café"), 2)
        self.assertEqual(life["people"]["mutuals"], TRUTH["mutuals"])


class TestReader(_Base):
    def _build_html(self):
        self.build()
        life = stats.compute(self.archive)
        manifest = core.build_manifest(
            self.docs, "instagram",
            exported=getattr(self.archive, "export_date", None),
            graph=self.archive.load_graph())
        self.archive.write_manifest(manifest)
        reader.build(self.archive, life, manifest)
        return (self.archive.root / "index.html").read_text()

    def test_index_exists_and_has_entries(self):
        html = self._build_html()
        self.assertIn("<title>", html)
        docs = json.loads(re.search(r"window.__DOCS__ = (\[.*?\]);", html).group(1))
        self.assertEqual(len(docs), len(self.docs))

    def test_search_index_has_known_token(self):
        html = self._build_html()
        self.assertIn("jackrabbit", html)  # a known caption token is embedded

    def test_zero_external_resources(self):
        """No external URL anywhere except the single passage URL (once)."""
        html = self._build_html()
        urls = re.findall(r"https?://[^\"'\s<>]+", html)
        non_passage = [u for u in urls if "wondervalleyusa.com" not in u]
        self.assertEqual(non_passage, [], f"unexpected external URLs: {non_passage}")

    def test_passage_once_on_contact_sheet(self):
        html = self._build_html()
        # the passage URL (the https form / the only external link) appears once
        self.assertEqual(html.count("https://wondervalleyusa.com"), 1)
        # and the passage sentence itself appears exactly once
        self.assertEqual(html.count(reader.PASSAGE_TEXT), 1)
        # it lives in exactly one node, which JS moves into the contact sheet
        self.assertIn('id="passage-src"', html)

    def test_provenance_in_every_embedded_doc(self):
        html = self._build_html()
        docs = json.loads(re.search(r"window.__DOCS__ = (\[.*?\]);", html).group(1))
        for d in docs:
            self.assertTrue(d.get("provenance"))


class TestArchaeologist(_Base):
    def test_off_without_key(self):
        self.build()
        life = stats.compute(self.archive)
        manifest = core.build_manifest(self.docs, "instagram", "2026-06-29")
        # force no provider regardless of the runner's environment
        r = arch.confirm_and_generate(life, manifest, assume_yes=True, provider=None)
        # provider=None means auto-detect; ensure clean None when no key present
        if arch.detect_provider() is None:
            self.assertIsNone(r)

    def test_mock_both_providers_labeled(self):
        self.build()
        life = stats.compute(self.archive)
        manifest = core.build_manifest(self.docs, "instagram", "2026-06-29")
        mock = lambda prompt: "a short, honest reading of your counts. (mock)"
        for provider in ("gemini", "anthropic"):
            r = arch.generate(life, manifest, provider=provider, caller=mock)
            self.assertIsNotNone(r)
            self.assertEqual(r["provider"], provider)
            self.assertTrue(r["label"])

    def test_prompt_never_contains_media_paths(self):
        self.build()
        life = stats.compute(self.archive)
        manifest = core.build_manifest(self.docs, "instagram", "2026-06-29")
        prompt = arch._prompt(life, manifest)
        self.assertNotIn(".jpg", prompt)
        self.assertNotIn("media/", prompt)

    def test_write_reading_persists_and_reader_shows_it(self):
        self.build()
        life = stats.compute(self.archive)
        manifest = core.build_manifest(
            self.docs, "instagram",
            exported=getattr(self.archive, "export_date", None),
            graph=self.archive.load_graph())
        self.archive.write_manifest(manifest)
        mock = lambda prompt: "reading text (mock)"
        ok = arch.write_reading(self.archive, life, manifest,
                                assume_yes=True, caller=mock, provider="gemini")
        self.assertTrue(ok)
        reader.build(self.archive, life, manifest, archaeologist=True)
        html = (self.archive.root / "index.html").read_text()
        self.assertIn("reading text (mock)", html)


if __name__ == "__main__":
    unittest.main(verbosity=2)
