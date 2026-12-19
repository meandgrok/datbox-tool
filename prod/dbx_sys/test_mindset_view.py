# DATBOX / DBX_MINDSET 20261120: per-mindset view.yaml slots, scratch store only.
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="dbx-mindset-view-"))
STORE = TMP / "store"
STORE.mkdir(parents=True)
os.environ["DBX_STORE"] = str(STORE)
os.environ.pop("DBX_LAN_FILE", None)

sys.path.insert(0, str(HERE))
import server as S  # noqa: E402


OLD = """schema: cc.dbx.view.v1
rev: 7
page:
  deck: "deck-a"
  bin: "worlds"
  card: "worlds/one.rosedoc"
  title: "One"
  crate: "crate.AAA"
  editing: false
  at: 100
focus:
  deck: "deck-a"
  bin: "worlds"
  card: "worlds/one.rosedoc"
  title: "One"
  crate: "crate.AAA"
  by: "agent"
  at: 90
  rev: 7
last:
  deck: "deck-a"
  card: "worlds/one.rosedoc"
  title: "One"
  crate: "crate.AAA"
  what: "io note"
  by: "agent"
  at: 90
  rev: 7
"""


class MindsetViewTests(unittest.TestCase):
    def setUp(self) -> None:
        if S.VIEW.exists():
            S.VIEW.unlink()
        lock = STORE / ".view.lock"
        if lock.exists():
            lock.unlink()

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(TMP, ignore_errors=True)

    def test_old_file_parses_with_empty_mindsets(self) -> None:
        S.VIEW.write_text(OLD, encoding="utf-8")
        v = S.read_view()
        self.assertEqual(v["rev"], 7)
        self.assertEqual(v["page"]["deck"], "deck-a")
        self.assertEqual(v["page"]["bin"], "worlds")
        self.assertEqual(v["mindsets"], {})

    def test_set_here_without_mindset_keeps_old_shape(self) -> None:
        S.VIEW.write_text(OLD, encoding="utf-8")
        doc = S.set_here({"d": "deck-a", "bin": "worlds", "card": "worlds/one.rosedoc",
                          "title": "One", "crate": "crate.AAA", "editing": False})
        self.assertTrue(doc["ok"])
        text = S.VIEW.read_text(encoding="utf-8")
        self.assertNotIn("mindsets:", text)
        self.assertIn("page:", text)
        self.assertIn("focus:", text)
        self.assertEqual(S.read_view()["focus"]["by"], "agent")

    def test_two_mindsets_keep_separate_bins(self) -> None:
        S.set_here({"d": "deck-a", "bin": "worlds", "card": "worlds/one.rosedoc",
                    "title": "One", "crate": "crate.AAA", "mindset": "personal"})
        S.set_here({"d": "deck-b", "bin": "case/files", "card": "case/files/two.rosedoc",
                    "title": "Two", "crate": "crate.BBB", "mindset": "work"})
        v = S.read_view()
        self.assertEqual(v["page"]["deck"], "deck-b")
        self.assertEqual(v["page"]["bin"], "case/files")
        self.assertEqual(v["mindsets"]["personal"]["deck"], "deck-a")
        self.assertEqual(v["mindsets"]["personal"]["bin"], "worlds")
        self.assertEqual(v["mindsets"]["personal"]["card"], "worlds/one.rosedoc")
        self.assertEqual(v["mindsets"]["work"]["bin"], "case/files")
        self.assertEqual(v["mindsets"]["work"]["card"], "case/files/two.rosedoc")
        for slot in v["mindsets"].values():
            self.assertNotIn("\\", slot["card"])
            self.assertFalse(slot["bin"].startswith("/") or ":" in slot["bin"])

    def test_invalid_mindset_id_is_ignored(self) -> None:
        S.set_here({"d": "deck-a", "bin": "x", "card": "x/y.rosedoc",
                    "title": "Y", "mindset": "../etc"})
        S.set_here({"d": "deck-a", "bin": "x", "card": "x/y.rosedoc",
                    "title": "Y", "mindset": "Has Spaces"})
        S.set_here({"d": "deck-a", "bin": "x", "card": "x/y.rosedoc",
                    "title": "Y", "mindset": "!!!!"})
        v = S.read_view()
        self.assertEqual(v["mindsets"], {})
        self.assertNotIn("mindsets:", S.VIEW.read_text(encoding="utf-8"))
        self.assertEqual(v["page"]["bin"], "x")

    def test_roundtrip_and_ids_only(self) -> None:
        S.set_here({"d": "af3c0cd4", "bin": "campaigns/lords-of-light",
                    "card": "campaigns/lords-of-light/work.rosedoc",
                    "title": "Work", "crate": "crate.448A", "mindset": "rose"})
        v1 = S.read_view()
        S._write_view(v1)
        v2 = S.read_view()
        self.assertEqual(v1["mindsets"]["rose"]["deck"], v2["mindsets"]["rose"]["deck"])
        self.assertEqual(v2["mindsets"]["rose"]["bin"], "campaigns/lords-of-light")
        text = S.VIEW.read_text(encoding="utf-8")
        self.assertIn('deck: "af3c0cd4"', text)
        self.assertIn("  rose:", text)
        self.assertTrue(text.endswith("\n"))
        self.assertFalse(text.startswith("\ufeff"))

    def test_set_focus_preserves_mindsets(self) -> None:
        root = TMP / "deck"
        card = root / "bin" / "note.rosedoc"
        card.mkdir(parents=True)
        (card / "file.md").write_text("# Note\n", encoding="utf-8")
        (STORE / "decks.yaml").write_text(
            "decks:\n  - id: scratch1\n    name: Scratch\n    path: " + str(root).replace("\\", "/") + "\n",
            encoding="utf-8",
        )
        S.set_here({"d": "scratch1", "bin": "bin", "card": "bin/note.rosedoc",
                    "title": "Note", "mindset": "personal"})
        r = S.set_focus("scratch1", "bin/note.rosedoc", "test")
        self.assertTrue(r.get("ok"), r)
        v = S.read_view()
        self.assertEqual(v["mindsets"]["personal"]["bin"], "bin")
        self.assertEqual(v["focus"]["card"], "bin/note.rosedoc")
        self.assertGreater(v["rev"], 0)

    def test_view_doc_includes_mindsets(self) -> None:
        S.set_here({"d": "deck-a", "bin": "w", "card": "w/c.rosedoc", "title": "C", "mindset": "kid"})
        doc = S.view_doc()
        self.assertTrue(doc["ok"])
        self.assertIn("kid", doc["mindsets"])
        self.assertEqual(doc["mindsets"]["kid"]["bin"], "w")
        self.assertIn("age_s", doc["mindsets"]["kid"])

    def test_mindset_id_helper(self) -> None:
        self.assertEqual(S._mindset_id("Personal"), "personal")
        self.assertEqual(S._mindset_id("a-b-1"), "a-b-1")
        self.assertEqual(S._mindset_id(""), "")
        self.assertEqual(S._mindset_id("no spaces"), "")
        self.assertEqual(S._mindset_id("x" * 25), "")
        self.assertEqual(S._mindset_id("-hidden"), "")


if __name__ == "__main__":
    unittest.main()
