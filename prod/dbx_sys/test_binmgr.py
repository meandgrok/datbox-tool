# DATBOX / DBX_BINMGR 20261122: titles, rename, aliases, trash. Scratch store only.
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="dbx-binmgr-"))
STORE = TMP / "store"
HOME = TMP / "decks"
STORE.mkdir(parents=True)
HOME.mkdir(parents=True)
os.environ["DBX_STORE"] = str(STORE)
os.environ["DBX_DECKS_HOME"] = str(HOME)
os.environ.pop("DBX_LAN_FILE", None)
os.environ.pop("DBX_HOST", None)
os.environ.pop("DBX_PORT", None)

sys.path.insert(0, str(HERE))
import server as S  # noqa: E402
import binmgr as B  # noqa: E402


DID = "scratch01"


def _write_decks(path: Path) -> None:
    STORE.mkdir(parents=True, exist_ok=True)
    yaml = (
        "schema: cc.dbx.decks.v1\n"
        "sku: cc.dbx\n"
        "decks:\n"
        "- id: \"" + DID + "\"\n"
        "  name: \"Scratch\"\n"
        "  path: " + __import__("json").dumps(str(path)) + "\n"
    )
    S.DECKS.write_text(yaml, encoding="utf-8")


class BinMgrTests(unittest.TestCase):
    def setUp(self) -> None:
        self.deck = HOME / "scratch-deck"
        if self.deck.exists():
            shutil.rmtree(self.deck)
        self.deck.mkdir(parents=True)
        (self.deck / "alpha").mkdir()
        (self.deck / "alpha" / "sub").mkdir()
        (self.deck / "beta").mkdir()
        _write_decks(self.deck)
        if S.VIEW.exists():
            S.VIEW.unlink()
        made = S.new_card(DID, "alpha", "Leaf Card")
        self.assertTrue(made.get("ok"), made)
        self.card_rel = made["rel"]

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(TMP, ignore_errors=True)

    def test_title_writes_bin_yaml_not_json(self) -> None:
        r = B.title_bin(DID, "alpha", "The Alpha Bin")
        self.assertTrue(r["ok"], r)
        p = self.deck / "alpha" / "bin.yaml"
        self.assertTrue(p.is_file())
        raw = p.read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertNotIn(b"\r", raw)
        text = raw.decode("utf-8")
        self.assertIn("schema: cc.dbx.bin.v1", text)
        self.assertIn('title: "The Alpha Bin"', text)
        listed = S.list_bin(DID, "")
        names = {it["name"]: it for it in listed["items"] if it["kind"] == "bin"}
        self.assertEqual(names["alpha"]["title"], "The Alpha Bin")
        self.assertEqual(listed["ok"], True)

    def test_rename_updates_view_and_keeps_alias(self) -> None:
        S.set_here({
            "d": DID, "bin": "alpha/sub", "card": self.card_rel,
            "title": "Leaf Card", "crate": "", "editing": False,
        })
        r = B.rename_bin(DID, "alpha", "renamed-alpha")
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["rel"], "renamed-alpha")
        self.assertTrue((self.deck / "renamed-alpha" / "sub").is_dir())
        self.assertFalse((self.deck / "alpha").is_dir())
        self.assertTrue((self.deck / "renamed-alpha" / Path(self.card_rel).name / "file.md").is_file())
        v = S.read_view()
        self.assertEqual(v["page"]["bin"], "renamed-alpha/sub")
        self.assertTrue(str(v["page"]["card"]).startswith("renamed-alpha/"))
        # old path still resolves
        self.assertEqual(B.resolve_rel(self.deck, "alpha"), "renamed-alpha")
        self.assertEqual(B.resolve_rel(self.deck, "alpha/sub"), "renamed-alpha/sub")
        folder = S.card_folder(DID, "alpha/" + Path(self.card_rel).name)
        self.assertIsNotNone(folder)
        self.assertEqual(folder.resolve(), (self.deck / "renamed-alpha" / Path(self.card_rel).name).resolve())
        alias = (self.deck / "_aliases.yaml").read_text(encoding="utf-8")
        self.assertIn("schema: cc.dbx.aliases.v1", alias)
        self.assertIn("alpha", alias)
        # crate links are by crate id, not path; the card is still findable
        self.assertTrue((self.deck / "renamed-alpha" / Path(self.card_rel).name / "rosedoc.yaml").is_file())

    def test_move_and_trash_are_recoverable(self) -> None:
        nested = S.new_card(DID, "alpha/sub", "Nested Card")
        self.assertTrue(nested.get("ok"), nested)
        r = B.move_bin(DID, "alpha/sub", "beta")
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["rel"], "beta/sub")
        self.assertTrue((self.deck / "beta" / "sub").is_dir())
        self.assertFalse((self.deck / "alpha" / "sub").is_dir())
        t = B.delete_bin(DID, "beta")
        self.assertTrue(t["ok"], t)
        self.assertTrue(str(t["trash"]).startswith("_trash/"))
        trash = self.deck / Path(t["trash"])
        # t["trash"] is posix relative
        trash_path = self.deck.joinpath(*str(t["trash"]).split("/"))
        self.assertTrue(trash_path.is_dir(), t)
        self.assertTrue((trash_path / "sub").is_dir())
        self.assertFalse((self.deck / "beta").is_dir())
        # nothing was hard-deleted: the leaf card still exists in trash
        cards = list(trash_path.rglob("file.md"))
        self.assertTrue(cards)

    def test_order_bins(self) -> None:
        r = B.order_bins(DID, "", ["beta", "alpha"])
        self.assertTrue(r["ok"], r)
        listed = S.list_bin(DID, "")
        bins = [it["name"] for it in listed["items"] if it["kind"] == "bin"]
        self.assertEqual(bins, ["beta", "alpha"])

    def test_refuse_hidden_and_deck_root(self) -> None:
        self.assertFalse(B.title_bin(DID, "", "Nope")["ok"])
        self.assertFalse(B.rename_bin(DID, "", "nope")["ok"])
        self.assertFalse(B.rename_bin(DID, "alpha", "_hidden")["ok"])
        self.assertFalse(B.rename_bin(DID, "alpha", "has/slash")["ok"])
        self.assertFalse(B.delete_bin(DID, "")["ok"])

    def test_case_only_rename(self) -> None:
        r = B.rename_bin(DID, "alpha", "ALPHA")
        self.assertTrue(r["ok"], r)
        names = [c.name for c in self.deck.iterdir() if c.is_dir()]
        self.assertIn("ALPHA", names)
        self.assertNotIn("alpha", names)
        self.assertTrue((self.deck / "ALPHA" / "sub").is_dir())
        self.assertEqual(r["rel"], "ALPHA")
        r = B.rename_bin(DID, "ALPHA", "alpha")
        self.assertTrue(r["ok"], r)
        names = [c.name for c in self.deck.iterdir() if c.is_dir()]
        self.assertIn("alpha", names)
        self.assertNotIn("ALPHA", names)
        self.assertEqual(r["rel"], "alpha")
        self.assertEqual(B.resolve_rel(self.deck, "ALPHA"), "alpha")
        self.assertTrue((self.deck / "alpha" / "sub").is_dir())

    def test_chained_alias(self) -> None:
        self.assertTrue(B.rename_bin(DID, "alpha", "mid")["ok"])
        self.assertTrue(B.rename_bin(DID, "mid", "final")["ok"])
        self.assertEqual(B.resolve_rel(self.deck, "alpha/sub"), "final/sub")
        self.assertEqual(B.resolve_rel(self.deck, "mid"), "final")


if __name__ == "__main__":
    unittest.main(verbosity=2)
