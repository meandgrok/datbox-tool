# DATBOX / DBX_DECKMGR 20261122: titles, hide, rename, aliases, trash. Scratch store only.
# Never touches the real store, live decks, EXAMPLES, or any registered live deck.
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="dbx-deckmgr-"))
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


A = "scratch-a"
B = "scratch-b"


def _write_decks(rows: list[dict[str, str]]) -> None:
    STORE.mkdir(parents=True, exist_ok=True)
    S.save_decks(rows)


class DeckMgrTests(unittest.TestCase):
    def setUp(self) -> None:
        self.deck_a = HOME / "alpha-deck"
        self.deck_b = HOME / "beta-deck"
        if self.deck_a.exists():
            shutil.rmtree(self.deck_a)
        if self.deck_b.exists():
            shutil.rmtree(self.deck_b)
        self.deck_a.mkdir(parents=True)
        (self.deck_a / "Genesis").mkdir()
        (self.deck_a / "Genesis" / "figures").mkdir()
        (self.deck_a / "Exodus").mkdir()
        self.deck_b.mkdir(parents=True)
        (self.deck_b / "notes").mkdir()
        _write_decks([
            {"id": A, "name": "Alpha", "path": str(self.deck_a)},
            {"id": B, "name": "Beta", "path": str(self.deck_b)},
        ])
        if S.VIEW.exists():
            S.VIEW.unlink()
        if S.CONNECTORS.exists():
            S.CONNECTORS.unlink()
        # The real store must never be this test's target
        self.assertTrue(str(S.DECKS).startswith(str(STORE)))
        self.assertNotIn("live-deck", str(S.DECKS).lower())

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(TMP, ignore_errors=True)

    def test_title_writes_decks_yaml_not_json(self) -> None:
        r = D.title_deck(A, "The Alpha Deck")
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["title"], "The Alpha Deck")
        self.assertEqual(r["id"], A)
        self.assertEqual(Path(r["path"]).resolve(), self.deck_a.resolve())
        raw = S.DECKS.read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertNotIn(b"\r", raw)
        text = raw.decode("utf-8")
        self.assertIn("schema: cc.dbx.decks.v1", text)
        self.assertIn('title: "The Alpha Deck"', text)
        self.assertIn('id: "scratch-a"', text)
        self.assertTrue(self.deck_a.is_dir())
        listed = D.list_decks(include_hidden=True, counts=True)
        row = next(d for d in listed["decks"] if d["id"] == A)
        self.assertEqual(row["title"], "The Alpha Deck")
        self.assertEqual(row["cards"], 0)
        self.assertEqual(row["bins"], 3)  # Genesis, Genesis/figures, Exodus

    def test_hide_is_a_flag_folder_untouched(self) -> None:
        before = list(self.deck_a.rglob("*"))
        r = D.hide_deck(A, True)
        self.assertTrue(r["ok"], r)
        self.assertTrue(r["hidden"])
        self.assertTrue(self.deck_a.is_dir())
        self.assertEqual(list(self.deck_a.rglob("*")), before)
        visible = D.list_decks(include_hidden=False)["decks"]
        self.assertEqual([d["id"] for d in visible], [B])
        all_rows = D.list_decks(include_hidden=True)["decks"]
        self.assertEqual([d["id"] for d in all_rows], [A, B])
        self.assertTrue(next(d for d in all_rows if d["id"] == A)["hidden"])
        text = S.DECKS.read_text(encoding="utf-8")
        self.assertIn("hidden: true", text)
        u = D.hide_deck(A, False)
        self.assertTrue(u["ok"], u)
        self.assertFalse(u["hidden"])
        self.assertNotIn("hidden: true", S.DECKS.read_text(encoding="utf-8"))
        self.assertEqual([d["id"] for d in D.list_decks(include_hidden=False)["decks"]], [A, B])

    def test_rename_keeps_id_and_aliases_path(self) -> None:
        S.set_here({"d": A, "bin": "Genesis/figures", "card": "", "title": "", "crate": "", "editing": False})
        r = D.rename_deck(A, "renamed-alpha")
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["id"], A)
        new = HOME / "renamed-alpha"
        self.assertTrue(new.is_dir())
        self.assertTrue((new / "Genesis" / "figures").is_dir())
        self.assertFalse(self.deck_a.exists())
        self.assertEqual(Path(r["path"]).resolve(), new.resolve())
        # view.yaml still points at the same deck id
        v = S.read_view()
        self.assertEqual(v["page"]["deck"], A)
        self.assertEqual(v["page"]["bin"], "Genesis/figures")
        alias = (S.STORE / "deck-aliases.yaml").read_text(encoding="utf-8")
        self.assertIn("schema: cc.dbx.deck-aliases.v1", alias)
        self.assertIn("alpha-deck", alias)
        self.assertEqual(D.resolve_deck_path(self.deck_a).resolve(), new.resolve())
        # id still finds the new folder
        self.assertEqual(S.deck_root(A).resolve(), new.resolve())

    def test_rename_connector_root_is_title_only(self) -> None:
        # Pretend a File Cabinet connector is this deck folder.
        S.CONNECTORS.parent.mkdir(parents=True, exist_ok=True)
        S.CONNECTORS.write_text(
            "schema: cc.tfc.connectors.v1\nconnectors:\n- id: \"c1\"\n  name: \"Cab\"\n  path: "
            + __import__("json").dumps(str(self.deck_a)) + "\n",
            encoding="utf-8",
        )
        r = D.rename_deck(A, "should-not-move")
        self.assertFalse(r["ok"], r)
        self.assertTrue(r.get("title_only"))
        self.assertTrue(self.deck_a.is_dir())
        self.assertFalse((HOME / "should-not-move").exists())
        self.assertEqual(row_of_path(), str(self.deck_a))

    def test_order_and_trash_are_recoverable(self) -> None:
        r = D.order_decks([B, A])
        self.assertTrue(r["ok"], r)
        self.assertEqual([d["id"] for d in r["decks"]], [B, A])
        t = D.delete_deck(B)
        self.assertTrue(t["ok"], t)
        self.assertFalse(self.deck_b.exists())
        trash = Path(t["trash"])
        self.assertTrue(trash.is_dir(), t)
        self.assertTrue((trash / "notes").is_dir())
        self.assertTrue(any(p.name == "_trash" for p in trash.parents))
        ids = [d["id"] for d in D.list_decks(include_hidden=True)["decks"]]
        self.assertEqual(ids, [A])
        rec = (S.STORE / "deck-trash.yaml").read_text(encoding="utf-8")
        self.assertIn("schema: cc.dbx.deck-trash.v1", rec)
        self.assertIn(B, rec)
        raw = (S.STORE / "deck-trash.yaml").read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertNotIn(b"\r", raw)

    def test_case_only_rename_keeps_id(self) -> None:
        r = D.rename_deck(A, "Alpha-Deck")
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["id"], A)
        names = [c.name for c in HOME.iterdir() if c.is_dir()]
        self.assertIn("Alpha-Deck", names)
        self.assertNotIn("alpha-deck", names)
        self.assertTrue((HOME / "Alpha-Deck" / "Genesis" / "figures").is_dir())
        self.assertEqual(S.deck_root(A).resolve(), (HOME / "Alpha-Deck").resolve())
        r = D.rename_deck(A, "alpha-deck")
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["id"], A)
        names = [c.name for c in HOME.iterdir() if c.is_dir()]
        self.assertIn("alpha-deck", names)
        self.assertNotIn("Alpha-Deck", names)
        self.assertEqual(D.resolve_deck_path(HOME / "Alpha-Deck").resolve(), (HOME / "alpha-deck").resolve())

    def test_refuse_bad_names(self) -> None:
        self.assertFalse(D.rename_deck(A, "")["ok"])
        self.assertFalse(D.rename_deck(A, "_hidden")["ok"])
        self.assertFalse(D.rename_deck(A, "has/slash")["ok"])
        self.assertFalse(D.rename_deck("nope", "x")["ok"])
        self.assertFalse(D.hide_deck("nope", True)["ok"])


def row_of_path() -> str:
    for r in S.load_decks():
        if r.get("id") == A:
            return r.get("path") or ""
    return ""


if __name__ == "__main__":
    unittest.main(verbosity=2)
