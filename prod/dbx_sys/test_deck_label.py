# DATBOX / DBX_XLNAME 20261122: crate index and view_doc show title || name.
# Scratch store only. Never touches the real store, live decks, EXAMPLES, or live decks.
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="dbx-xlname-"))
STORE = TMP / "store"
HOME = TMP / "decks"
STORE.mkdir(parents=True)
HOME.mkdir(parents=True)
os.environ["DBX_STORE"] = str(STORE)
os.environ["DBX_DECKS_HOME"] = str(HOME)
os.environ["DBX_TFC_CONNECTORS"] = str(STORE / "connectors.yaml")
os.environ.pop("DBX_LAN_FILE", None)
os.environ.pop("DBX_HOST", None)
os.environ.pop("DBX_PORT", None)

sys.path.insert(0, str(HERE))
import server as S  # noqa: E402
import deckmgr as D  # noqa: E402

DID = "scratch-lost"
CRATE = "crate.0123456789ABCDEF"


class DeckLabelTests(unittest.TestCase):
    def setUp(self) -> None:
        self.root = HOME / "icu-echo-island"
        if self.root.exists():
            shutil.rmtree(self.root)
        card = self.root / "echo-games" / "book-of-hours.rosedoc"
        card.mkdir(parents=True)
        (card / "rosedoc.yaml").write_text("crate: " + CRATE + "\n", encoding="utf-8")
        (card / "file.md").write_text("---\ntitle: BOOK-OF-HOURS\n---\nhello\n", encoding="utf-8")
        S.save_decks([{
            "id": DID,
            "name": "LOST",
            "title": "DEMO ARCHIVE",
            "path": str(self.root),
        }])
        if S.VIEW.exists():
            S.VIEW.unlink()
        S._XL_INDEX["at"] = 0.0
        S._XL_CARDS.clear()
        self.assertTrue(str(S.DECKS).startswith(str(STORE)))
        self.assertNotIn("live-deck", str(S.DECKS).lower())
        self.assertNotIn("!be_imported", str(S.DECKS).lower())

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(TMP, ignore_errors=True)

    def test_helper_prefers_title(self) -> None:
        self.assertEqual(S.deck_label({"name": "LOST", "title": "DEMO ARCHIVE"}), "DEMO ARCHIVE")
        self.assertEqual(S.deck_label({"name": "LOST", "title": ""}), "LOST")
        self.assertEqual(S.deck_label({"name": "LOST"}), "LOST")
        self.assertEqual(S.deck_label(None), "")
        self.assertEqual(S.deck_label({"name": "LOST", "title": "DEMO ARCHIVE"}), D.display_name({"name": "LOST", "title": "DEMO ARCHIVE"}))

    def test_crate_rows_emits_title(self) -> None:
        rows = S.crate_rows()
        self.assertEqual(len(rows), 1, rows)
        self.assertEqual(rows[0]["crate"], CRATE)
        self.assertEqual(rows[0]["deck"], DID)
        self.assertEqual(rows[0]["deck_name"], "DEMO ARCHIVE")
        self.assertNotEqual(rows[0]["deck_name"], "LOST")
        # stored registry is unchanged
        raw = S.DECKS.read_text(encoding="utf-8")
        self.assertIn('name: "LOST"', raw)
        self.assertIn('title: "DEMO ARCHIVE"', raw)

    def test_view_doc_emits_title(self) -> None:
        S.VIEW.write_text(
            'schema: cc.dbx.view.v1\nrev: 1\npage:\n  deck: "' + DID + '"\n  bin: "echo-games"\n'
            '  card: "echo-games/book-of-hours.rosedoc"\n  title: "BOOK-OF-HOURS"\n  crate: "' + CRATE + '"\n'
            '  editing: false\n  at: 100\nfocus:\n  deck: "' + DID + '"\n  bin: "echo-games"\n'
            '  card: "echo-games/book-of-hours.rosedoc"\n  title: "BOOK-OF-HOURS"\n  crate: "' + CRATE + '"\n'
            '  by: "agent"\n  at: 90\n  rev: 1\nlast:\n  deck: "' + DID + '"\n'
            '  card: "echo-games/book-of-hours.rosedoc"\n  title: "BOOK-OF-HOURS"\n  crate: "' + CRATE + '"\n'
            '  what: "io note"\n  by: "agent"\n  at: 90\n  rev: 1\nmindsets:\n  work:\n'
            '    deck: "' + DID + '"\n    card: "echo-games/book-of-hours.rosedoc"\n    title: "BOOK-OF-HOURS"\n'
            '    crate: "' + CRATE + '"\n    at: 80\n',
            encoding="utf-8",
        )
        doc = S.view_doc()
        self.assertTrue(doc["ok"])
        self.assertEqual(doc["page"]["deck_name"], "DEMO ARCHIVE")
        self.assertEqual(doc["focus"]["deck_name"], "DEMO ARCHIVE")
        self.assertEqual(doc["last"]["deck_name"], "DEMO ARCHIVE")
        self.assertEqual(doc["mindsets"]["work"]["deck_name"], "DEMO ARCHIVE")

    def test_fallback_when_title_missing(self) -> None:
        S.save_decks([{"id": DID, "name": "LOST", "path": str(self.root)}])
        S._XL_INDEX["at"] = 0.0
        rows = S.crate_rows()
        self.assertEqual(rows[0]["deck_name"], "LOST")


if __name__ == "__main__":
    unittest.main()
