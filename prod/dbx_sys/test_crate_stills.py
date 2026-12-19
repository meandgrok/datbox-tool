"""STEP4C 20261125: stills join DATBOX's crate index; a card's ![caption](crate.HEX) is an embed (a still's "used on").
Scratch only: a temp deck of cards, a temp connection holding stills, a scratch connectors.yaml and words file.
    python test_crate_stills.py
"""

from __future__ import annotations

import hashlib
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402

P = server.pic_lib
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000d4944415478da63f8cfc0f01f0005000201a1e0d2d80000000049454e44ae426082")
S1, S2 = "crate.5111111111111111", "crate.5222222222222222"
CA, CB, CC = "crate.A111111111111111", "crate.B222222222222222", "crate.C333333333333333"
CARD_KEYS = {"crate", "title", "house", "deck", "deck_name", "path"}


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else ""


REAL = [server.CONNECTORS, P.words_file()]
BEFORE = {str(p): sha(p) for p in REAL}


def card(deck: Path, name: str, crate: str, title: str, body: str, threads: str = "") -> None:
    d = deck / (name + ".rosedoc")
    d.mkdir(parents=True)
    (d / "rosedoc.yaml").write_text(f'rosedoc: 1\ncrate: {crate}\ntitle: "{title}"\n', encoding="utf-8")
    (d / "file.md").write_text(f'---\ntitle: "{title}"\n---\n\n{body}\n', encoding="utf-8")
    (d / "cu-tags.yaml").write_text("next: 1\nthoughts: []\n" + threads, encoding="utf-8")
    (d / "meta.yaml").write_text("io:\n  fields: []\n", encoding="utf-8")


def still(home: Path, rel: str, crate: str, title: str, caption: str = "") -> None:
    d = home / rel
    d.mkdir(parents=True)
    (d / "pic.png").write_bytes(PNG)
    (d / "rosedoc.yaml").write_text(
        f'rosedoc: 1\ncrate: {crate}\nkind: still\ntitle: "{title}"\npicture: "pic.png"\ncaption: "{caption}"\n', encoding="utf-8")


class CrateStills(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="dbx-stills-"))
        self.saved = (server.CONNECTORS, server.load_decks, list(P._WF))
        words = self.tmp / "names.yaml"
        words.write_text("kinds:\n  still: roseimg\n  sketch: rosesketch\n", encoding="utf-8")
        P._WF[:] = [words]
        P.set_cache_dir(self.tmp / "cache")
        self.deck = self.tmp / "deck"
        self.home = self.tmp / "pics"
        card(self.deck, "alpha", CA, "Alpha", f"Text.\n\n![](crate.{S1[6:].lower()})\n\nAgain ![mine]({S1}) and ![x]({S1}).\n")
        card(self.deck, "beta", CB, "Beta", f"See ^{S1} and [[Leaf study]] and ^{CA}.",
             f'threads:\n  - id: "t1"\n    at: 1\n    from: {CB}\n    rel: shows\n    to: {S1}\n')
        card(self.deck, "gamma", CC, "Gamma", f"Nothing but ![w](https://x.test/a.png) and ![n](crate.123).")
        still(self.home, "garden/leaf.roseimg", S1, "Leaf study", "After rain.")
        still(self.home, "garden/clash.roseimg", CA, "Clash with a card")  # same crate as a card: the card keeps it
        still(self.home, "_trash/old.roseimg", S2, "Spare copy")
        sk = self.home / "m.rosesketch"
        sk.mkdir()
        (sk / "rosedoc.yaml").write_text('rosedoc: 1\ncrate: crate.5333333333333333\nkind: sketch\ntitle: "sk"\npreview: "p.png"\n', encoding="utf-8")
        (sk / "p.png").write_bytes(PNG)
        conn = self.tmp / "connectors.yaml"
        server.conn_lib.save([{"id": "5c7a0009", "name": "Scratch pics", "path": str(self.home)}], conn)
        server.CONNECTORS = conn
        server.load_decks = lambda: [{"id": "d1", "name": "Deck", "path": str(self.deck)}]
        self.reset()

    def reset(self) -> None:
        server._XL_INDEX.update(at=0.0, rows=[])
        server._XL_CARDS.clear()
        P.forget()
        P.refresh(server.conn_lib.rows(server.CONNECTORS))

    def tearDown(self) -> None:
        server.CONNECTORS, server.load_decks, wf = self.saved
        P._WF[:] = wf
        P.set_cache_dir(None)
        server._XL_INDEX.update(at=0.0, rows=[])
        server._XL_CARDS.clear()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def index(self) -> dict[str, dict]:
        return {r["crate"]: r for r in server.crate_index()["crates"]}

    def test_a_still_is_in_the_index_with_its_name_and_caption(self) -> None:
        ix = self.index()
        r = ix[S1]
        self.assertEqual((r["kind"], r["title"], r["caption"], r["house"]), ("still", "Leaf study", "After rain.", ""))
        self.assertEqual((r["deck_name"], r["path"], r["deck"]), ("Scratch pics", "garden/leaf.roseimg", "5c7a0009"))

    def test_only_stills_join_and_cards_keep_their_old_shape(self) -> None:
        ix = self.index()
        self.assertNotIn(S2, ix)                       # a spare copy in _trash
        self.assertNotIn("crate.5333333333333333", ix)  # a sketch
        for c in (CA, CB, CC):
            self.assertEqual(set(ix[c]) if c in ix else CARD_KEYS, CARD_KEYS, c)
        self.assertEqual(ix[CA]["title"], "Alpha")      # the card keeps a crate a still also claims
        self.assertEqual(sum(1 for r in server.crate_index()["crates"] if r["crate"] == CA), 1)

    def test_used_on_counts_each_card_once(self) -> None:
        links = server.crate_backlinks(S1)["links"]
        emb = [l for l in links if l["kind"] == "embed"]
        self.assertEqual([(l["crate"], l["rel"]) for l in emb], [(CA, "embeds")])  # embedded three times, listed once
        self.assertEqual(emb[0]["title"], "Alpha")
        self.assertTrue(any(l["kind"] == "text" and l["crate"] == CB for l in links))      # ^crate is a mention
        self.assertTrue(any(l["kind"] == "thread" and l["crate"] == CB and l["rel"] == "shows" for l in links))
        self.assertFalse(any(l["crate"] == S1 for l in links))

    def test_a_picture_title_is_not_a_key(self) -> None:
        # Beta says [[Leaf study]], the still's title: that must not become a mention of the still
        mentions = [l for l in server.crate_backlinks(S1)["links"] if l["kind"] == "text"]
        self.assertEqual([l["crate"] for l in mentions], [CB])  # only the ^crate in Beta
        self.assertEqual(sum(1 for l in mentions if l["crate"] == CB), 1)

    def test_card_backlinks_are_unchanged(self) -> None:
        links = server.crate_backlinks(CA)["links"]
        self.assertEqual([(l["crate"], l["kind"]) for l in links], [(CB, "text")])
        self.assertFalse(any(l["kind"] == "embed" for l in links))
        self.assertEqual(server.crate_backlinks(CC)["links"], [])

    def test_non_crate_pictures_are_not_embeds(self) -> None:
        rec = server._xl_card(self.deck / "gamma.rosedoc")
        self.assertEqual(rec["embeds"], [])
        rec = server._xl_card(self.deck / "alpha.rosedoc")
        self.assertEqual(rec["embeds"], [S1])

    def test_no_picture_library_means_cards_only(self) -> None:
        real = P.find
        P.find = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no catalog"))
        try:
            self.reset_cards_only()
            self.assertEqual({r["crate"] for r in server.crate_index()["crates"]}, {CA, CB, CC})
        finally:
            P.find = real

    def reset_cards_only(self) -> None:
        server._XL_INDEX.update(at=0.0, rows=[])
        server._XL_CARDS.clear()

    def test_a_changed_caption_shows_after_the_catalog_is_told(self) -> None:
        d = self.home / "garden/leaf.roseimg"
        P.set_face(d, caption="Drying out.", words=self.tmp / "names.yaml")
        P.note_packed("5c7a0009", "garden/leaf.roseimg", server.conn_lib.rows(server.CONNECTORS))
        server._XL_INDEX["at"] = 0.0
        self.assertEqual(self.index()[S1]["caption"], "Drying out.")

    def test_zz_real_files_untouched(self) -> None:
        self.assertEqual({str(p): sha(p) for p in REAL}, BEFORE)


if __name__ == "__main__":
    unittest.main(verbosity=2)
