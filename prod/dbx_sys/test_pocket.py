# DATBOX / DBX_POCKET 20261128: quick capture, title search, stale-save refusal, bind guard, LAN gate, the page files.
# Pocket notes (20261202): the phone's one cabinet write is a single appended note chip, tested on a scratch pocket root
# (its own mypi.yaml, connectors list, library copy and blotters), never the real .mypi.
# Scratch store and scratch decks only, on scratch ports. Never touches the real store, decks, or any live deck,
# or any registered live deck, and never binds the LAN: the gate test uses 127.0.0.x loopback addresses.
from __future__ import annotations

import http.client
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="dbx-pocket-"))
STORE = TMP / "store"
HOME = TMP / "decks"
STORE.mkdir(parents=True)
HOME.mkdir(parents=True)
os.environ["DBX_STORE"] = str(STORE)
os.environ["DBX_DECKS_HOME"] = str(HOME)
os.environ["DBX_TFC_CONNECTORS"] = str(STORE / "connectors.yaml")
for _k in ("DBX_LAN_FILE", "DBX_HOST", "DBX_PORT"):
    os.environ.pop(_k, None)

sys.path.insert(0, str(HERE))
import server as S  # noqa: E402
import pocket as P  # noqa: E402

PASS = "scratch-only-passphrase-123"
REAL_PORTS = (43186, 43192, 43191, 43179, 43177)


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    assert port not in REAL_PORTS
    return port


def write_decks(rows):
    S.save_decks(rows)


def mk_card(deck_dir: Path, rel_bin: str, title: str, body: str = "") -> str:
    """A scratch card made the way the desk makes one."""
    did = "t-main"
    r = S.new_card(did, rel_bin, title)
    assert r["ok"], r
    if body:
        c = S.read_card(did, r["rel"])
        code, _ = S.save_card({"d": did, "p": r["rel"], "title": title, "body": body, "stamp": c["stamp"]})
        assert code == 200
    return r["rel"]



def fill_cabinet(folder: Path) -> None:
    """Plant real-looking cabinet files on a scratch card, the same YAML the desk writes."""
    created, walked = 1795900000, 1795903600
    (folder / "meta.yaml").write_text(
        "io:\n  fields:\n    - { type: input, label: Witness, value: Marrow }\n"
        "ab:\n  fields:\n    - { type: textbox, label: Open question, value: Who keeps the fifth lamp? }\n"
        "dx:\n  fields: []\n"
        "cu:\n  fields:\n    - { type: input, label: Mood, value: quiet }\n"
        "tps:\n  stamps:\n"
        f"    - {{ id: created-{created}, title: created, at: {created}, grain: day }}\n"
        f"    - {{ id: walked-{walked}, title: walked the wall, at: {walked}, grain: clock }}\n",
        encoding="utf-8",
    )
    (folder / "cu-tags.yaml").write_text(
        "next: 3\n"
        "thoughts:\n"
        f"  - {{ id: moth, at: {created}, leaf: moth }}\n"
        "threads:\n"
        f"  - {{ id: t1, at: {created}, from: lanterns, rel: remembers, to: harbor }}\n"
        f"  - {{ id: t2, at: {created}, from: crate.AABBCCDDEEFF0011, rel: cites, to: crate.1122334455667788 }}\n",
        encoding="utf-8",
    )
    (folder / "cabinet.notes").write_text(
        "---\nhouse: ab\ntitle: Fog came early\nclassification: blotter\n---\n"
        "The fog came in earlier than the chart said. The fifth lamp was still dark.\n",
        encoding="utf-8",
    )


class Base(unittest.TestCase):
    def setUp(self):
        for d in HOME.iterdir():
            shutil.rmtree(d, ignore_errors=True)
        self.main = HOME / "main-deck"
        self.other = HOME / "other-deck"
        self.hid = HOME / "hidden-deck"
        for d in (self.main / "inbox", self.main / "ideas" / "night", self.other / "notes", self.hid / "x"):
            d.mkdir(parents=True)
        write_decks([
            {"id": "t-main", "name": "Main", "path": str(self.main), "title": "MAIN BOX"},
            {"id": "t-other", "name": "Other", "path": str(self.other)},
            {"id": "t-hid", "name": "Hidden", "path": str(self.hid), "hidden": True},
        ])
        if S.VIEW.exists():
            S.VIEW.unlink()
        P._SEEN.clear()
        self.assertTrue(str(S.DECKS).startswith(str(STORE)), "the real store must never be this test's target")


class SplitTests(unittest.TestCase):
    def test_short_first_line_is_the_title_and_rest_is_body(self):
        self.assertEqual(P.split_capture("Lanterns at dusk\nsecond\n\nthird"), ("Lanterns at dusk", "second\n\nthird"))

    def test_one_line_is_all_title(self):
        self.assertEqual(P.split_capture("  just a thought  \n"), ("just a thought", ""))

    def test_leading_blank_lines_and_heading_marks(self):
        self.assertEqual(P.split_capture("\n\n## Night shift\nbody here"), ("Night shift", "body here"))
        self.assertEqual(P.split_capture("- a bullet start\nmore"), ("a bullet start", "more"))

    def test_marks_a_name_cannot_hold_keep_every_word_in_the_body(self):
        title, body = P.split_capture("Idea: lanterns? yes/no\nsecond line")
        self.assertEqual(title, "Idea lanterns yes no")
        self.assertEqual(body, "Idea: lanterns? yes/no\nsecond line")

    def test_long_first_line_is_cut_tidily_and_nothing_is_lost(self):
        long = "I keep thinking about the lighthouse and the way the lamp room smelled of lamp oil and cold brass at four in the morning"
        title, body = P.split_capture(long + "\nmore")
        self.assertLessEqual(len(title), P.TITLE_MAX)
        self.assertTrue(long.startswith(title))
        self.assertEqual(body, long + "\nmore")

    def test_double_dots_never_survive(self):
        title, _ = P.split_capture("wait.. what")
        self.assertNotIn("..", title)

    def test_nothing_usable_gets_a_dated_title(self):
        title, body = P.split_capture("???\nreal words", now=1795900000)
        self.assertTrue(title.startswith("Pocket note 2026-"))
        self.assertEqual(body, "???\nreal words")


class CaptureTests(Base):
    def test_capture_makes_a_card_with_title_and_body(self):
        code, r = P.capture({"d": "t-main", "p": "inbox", "text": "Lanterns at dusk\nsecond line\nthird"})
        self.assertEqual(code, 200, r)
        self.assertTrue(r["ok"])
        self.assertEqual(r["title"], "Lanterns at dusk")
        self.assertTrue(r["p"].startswith("inbox/") and r["p"].endswith(".rosedoc"))
        card = S.read_card("t-main", r["p"])
        self.assertEqual(card["header"]["title"], "Lanterns at dusk")
        self.assertEqual(card["body"], "second line\nthird\n")
        self.assertEqual(card["stamp"], r["stamp"])
        folder = self.main / "inbox" / Path(r["p"]).name
        raw = (folder / "file.md").read_bytes()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), "no BOM")
        self.assertNotIn(b"\r", raw, "LF for new cards")
        for name in ("rosedoc.yaml", "meta.yaml", "cu-tags.yaml", "cabinet.notes"):
            self.assertTrue((folder / name).is_file(), name)
        self.assertIn("crate: crate.", (folder / "rosedoc.yaml").read_text(encoding="utf-8"))

    def test_title_only_card(self):
        code, r = P.capture({"d": "t-main", "p": "", "text": "only a title"})
        self.assertEqual(code, 200, r)
        self.assertEqual(S.read_card("t-main", r["p"])["body"], "")

    def test_same_title_twice_makes_a_second_card_never_overwrites(self):
        c1, a = P.capture({"d": "t-main", "p": "inbox", "text": "Notes\nfirst"})
        c2, b = P.capture({"d": "t-main", "p": "inbox", "text": "Notes\nsecond"})
        self.assertEqual((c1, c2), (200, 200))
        self.assertNotEqual(a["p"], b["p"])
        self.assertEqual(b["title"], "Notes 2")
        self.assertEqual(S.read_card("t-main", a["p"])["body"], "first\n")
        self.assertEqual(S.read_card("t-main", b["p"])["body"], "second\n")

    def test_client_id_retry_answers_the_same_card(self):
        body = {"d": "t-main", "p": "inbox", "text": "Retry me\nonce", "client_id": "abc123XYZ-retry"}
        c1, a = P.capture(dict(body))
        c2, b = P.capture(dict(body))
        self.assertEqual((c1, c2), (200, 200))
        self.assertEqual(a["p"], b["p"])
        cards = [p for p in (self.main / "inbox").iterdir() if p.name.endswith(".rosedoc")]
        self.assertEqual(len(cards), 1)

    def test_bad_requests_are_refused_and_write_nothing(self):
        before = sorted(str(p) for p in HOME.rglob("*"))
        bad = [
            {"d": "t-main", "p": "inbox", "text": "   \n "},
            {"d": "t-main", "p": "inbox", "text": 5},
            {"d": "t-main", "p": "inbox", "text": "nul\x00here"},
            {"d": "t-main", "p": "inbox", "text": "x" * (P.MAX_TEXT + 1)},
            {"d": "nope", "p": "inbox", "text": "hello"},
            {"d": "t-hid", "p": "x", "text": "into a hidden deck"},
            {"d": "t-main", "p": "../other-deck/notes", "text": "escape"},
            {"d": "t-main", "p": "_trash", "text": "into a system folder"},
            {"d": "t-main", "p": "missing-bin", "text": "no such bin"},
        ]
        for b in bad:
            code, r = P.capture(b)
            self.assertEqual(code, 400, (b.get("p"), r))
            self.assertFalse(r["ok"])
        self.assertEqual(sorted(str(p) for p in HOME.rglob("*")), before)

    def test_cannot_capture_into_a_card(self):
        rel = mk_card(self.main, "inbox", "A card")
        code, r = P.capture({"d": "t-main", "p": rel, "text": "inside a card"})
        self.assertEqual(code, 400, r)

    def test_capture_does_not_touch_other_decks_decks_yaml_or_view_yaml(self):
        decks_before = S.DECKS.read_bytes()
        other_before = sorted(str(p) for p in self.other.rglob("*"))
        code, r = P.capture({"d": "t-main", "p": "ideas/night", "text": "deep in\nthe bin"})
        self.assertEqual(code, 200, r)
        self.assertEqual(S.DECKS.read_bytes(), decks_before)
        self.assertEqual(sorted(str(p) for p in self.other.rglob("*")), other_before)
        self.assertFalse(S.VIEW.exists(), "the pocket never moves the desk window or any agent's focus")

    def test_words_with_hashtags_still_save(self):
        code, r = P.capture({"d": "t-main", "p": "inbox", "text": "Tagged\nthinking about #lanterns tonight"})
        self.assertEqual(code, 200, r)
        self.assertIn("#lanterns", S.read_card("t-main", r["p"])["body"])


class FindTests(Base):
    def test_title_words_in_any_order_and_ranking(self):
        mk_card(self.main, "inbox", "Lantern keeper")
        mk_card(self.main, "inbox", "The old lantern song")
        mk_card(self.main, "ideas/night", "Moths")
        S._XL_INDEX["at"] = 0.0
        code, r = P.find("lantern")
        self.assertEqual(code, 200)
        titles = [x["title"] for x in r["results"]]
        self.assertEqual(titles, ["Lantern keeper", "The old lantern song"])  # starts-with first
        code, r = P.find("song old")
        self.assertEqual([x["title"] for x in r["results"]], ["The old lantern song"])
        row = r["results"][0]
        self.assertEqual(row["d"], "t-main")
        self.assertTrue(row["p"].endswith(".rosedoc"))
        self.assertEqual(row["bin"], "inbox")
        self.assertEqual(S.read_card(row["d"], row["p"])["ok"], True, "a result opens with /api/card")

    def test_matches_a_bin_name_too_and_empty_query_is_empty(self):
        mk_card(self.main, "ideas/night", "Moths")
        S._XL_INDEX["at"] = 0.0
        self.assertEqual([x["title"] for x in P.find("night moths")[1]["results"]], ["Moths"])
        self.assertEqual(P.find("   ")[1]["results"], [])

    def test_hidden_decks_are_left_out(self):
        S.new_card("t-hid", "x", "Secret lantern")
        mk_card(self.main, "inbox", "Plain lantern")
        S._XL_INDEX["at"] = 0.0
        self.assertEqual([x["title"] for x in P.find("lantern")[1]["results"]], ["Plain lantern"])

    def test_limit_and_junk_limit(self):
        for i in range(5):
            mk_card(self.main, "inbox", f"Moth {i}")
        S._XL_INDEX["at"] = 0.0
        self.assertEqual(len(P.find("moth", 3)[1]["results"]), 3)
        self.assertEqual(len(P.find("moth", "junk")[1]["results"]), 5)

    def test_a_just_captured_card_is_found_at_once(self):
        P.find("zzz")  # warm the index
        code, r = P.capture({"d": "t-main", "p": "inbox", "text": "Fresh as paint"})
        self.assertEqual(code, 200)
        self.assertEqual([x["title"] for x in P.find("fresh paint")[1]["results"]], ["Fresh as paint"])



class CabinetReadTests(Base):
    def test_a_plain_new_card_is_not_marked_as_having_cabinet_data(self):
        rel = mk_card(self.main, "inbox", "Just words", "only the page")
        folder = self.main / rel
        view = S.cabs_lib.crate_view(folder, None)
        self.assertFalse(P.cabinet_has(view), "the automatic created stamp is not enough")
        S._XL_INDEX["at"] = 0.0
        row = P.find("just words")[1]["results"][0]
        self.assertFalse(row["has_cab"])

    def test_filed_cabinet_data_is_found_and_has_cab_is_true(self):
        rel = mk_card(self.main, "inbox", "Harbor watch", "The wall is quiet tonight.")
        fill_cabinet(self.main / rel)
        view = S.cabs_lib.crate_view(self.main / rel, None)
        self.assertTrue(P.cabinet_has(view))
        # the desk parser sees the fields, the thread, the pin, the note, and the extra stamp
        labels = {f.get("label") for f in (view.get("io") or []) + (view.get("ab") or []) + (view.get("cu") or {}).get("fields", [])}
        self.assertEqual(labels, {"Witness", "Open question", "Mood"})
        self.assertEqual((view.get("cu") or {}).get("pins")[0].get("leaf"), "moth")
        threads = (view.get("cu") or {}).get("threads") or []
        self.assertEqual(len(threads), 2)
        self.assertEqual(threads[0]["rel"], "remembers")
        self.assertTrue(any((n.get("title") == "Fog came early") for n in view.get("notes") or []))
        stamps = [s.get("title") for s in view.get("tps") or []]
        self.assertIn("walked the wall", stamps)
        S._XL_INDEX["at"] = 0.0
        row = P.find("harbor watch")[1]["results"][0]
        self.assertTrue(row["has_cab"])
        self.assertFalse(P.cabinet_has({}), "junk view is not cabinet data")

    def test_pocket_cabinet_write_is_only_the_one_note_append(self):
        src = (HERE / "pocket.py").read_text(encoding="utf-8")
        js = (HERE / "pocket" / "app.js").read_text(encoding="utf-8")
        html = (HERE / "pocket" / "index.html").read_text(encoding="utf-8")
        # the server module for the phone stays read-only toward the cabinet
        for needle in ("/api/cabinets", "/api/cab-note", "write_cabinets", "save_cab_note"):
            self.assertNotIn(needle, src, "pocket.py " + needle)
        # the page may never send a whole list, move the desk window, or edit a note
        for needle in ("/api/cabinets", "write_cabinets", "save_cab_note", "/api/here", "/api/view", "base_rev"):
            self.assertNotIn(needle, js, "app.js " + needle)
        self.assertNotIn("/api/cabinets", html)
        self.assertNotIn("/api/cab-note", html)
        self.assertEqual(js.count('"/api/cab-note"'), 1, "exactly one place posts a note")
        posts = set(re.findall(r'api\("POST",\s*"([^"]+)"', js))
        self.assertEqual(posts, {"/api/pocket/capture", "/api/save", "/api/cab-note"})
        # what a note carries: house, title, body, author owner, and (optionally) a kind. No id, on, rel, rev.
        self.assertIn('var NOTE_AUTHOR = "owner";', js)
        self.assertIn("var note = { house: nd.house, title: title, body: body, author: NOTE_AUTHOR };", js)
        chunk = js[js.index("  function submitNote()"):js.index("  function noteDone(")]
        self.assertIsNone(re.search(r"\b(id|on|rel|rev|base_rev|pins|threads)\s*:", chunk), "a note never carries an id or a reply link")
        self.assertIn("/api/crate", js, "the page reads cabinet data through the existing desk API")
        self.assertIn('id="r-cab"', html)


# ---------- the phone adds a cabinet note: one chip, append only, scratch pocket root ----------

def scratch_pocket(root: Path, connector_dir: Path) -> dict:
    """A throwaway pocket root: its own mypi.yaml, a copy of the shared cabinet library, its own connectors list, and
    (by default) its own blotters. A chip written under it never touches the real .mypi."""
    libs = Path(S.cabs_lib.__file__).resolve().parent
    shutil.copytree(libs, root / ".mypi" / "libs" / "cabs", ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    (root / "mypi.yaml").write_text("root: .mypi\nconnectors: connectors.yaml\n", encoding="utf-8")
    (root / "connectors.yaml").write_text(
        "schema: cc.tfc.connectors.v1\nsku: cc.tfc\nconnectors:\n- id: sc01\n  name: Scratch\n  path: '" + str(connector_dir) + "'\n  icon: ''\n",
        encoding="utf-8")
    return {"MYPI_ROOT": str(root / ".mypi"), "DBX_TFC_CONNECTORS": str(root / "connectors.yaml")}


def tree_snapshot(folder: Path) -> dict:
    out = {}
    if folder.is_dir():
        for p in sorted(folder.rglob("*")):
            if p.is_file():
                st = p.stat()
                out[str(p.relative_to(folder))] = (st.st_size, int(st.st_mtime))
    return out


class NoteAppendTests(unittest.TestCase):
    """POST /api/cab-note as the phone sends it, against a real scratch server whose pocket root is scratch too."""
    @classmethod
    def setUpClass(cls):
        cls.real_blotters = Path(S.notes_lib.blotters())
        cls.real_before = tree_snapshot(cls.real_blotters)
        cls.root = TMP / "pnotes"
        (cls.root / "store").mkdir(parents=True)
        cls.inside = cls.root / "decks" / "inside"
        cls.outside = cls.root / "elsewhere" / "quiet"
        for d in (cls.inside / "inbox", cls.outside / "inbox"):
            d.mkdir(parents=True)
        rows = ["schema: cc.dbx.decks.v1", "sku: cc.dbx", "decks:",
                '- id: "n-in"', '  name: "INSIDE"', "  path: " + json.dumps(str(cls.inside)),
                '- id: "n-out"', '  name: "OUTSIDE"', "  path: " + json.dumps(str(cls.outside))]
        (cls.root / "store" / "decks.yaml").write_text("\n".join(rows) + "\n", encoding="utf-8")
        env = scratch_pocket(cls.root, cls.root / "decks")
        env.update({"DBX_STORE": str(cls.root / "store"), "DBX_DECKS_HOME": str(cls.root / "decks")})
        cls.port = free_port()
        cls.proc = spawn("127.0.0.1", cls.port, env)

    @classmethod
    def tearDownClass(cls):
        stop(cls.proc)

    def get(self, path):
        return call("127.0.0.1", self.port, "GET", path)

    def post(self, path, body):
        return call("127.0.0.1", self.port, "POST", path, body)

    def card(self, deck, text):
        st, _h, raw = self.post("/api/pocket/capture", {"d": deck, "p": "inbox", "text": text})
        self.assertEqual(st, 200, raw)
        return json.loads(raw)["p"]

    def crate(self, deck, rel):
        st, _h, raw = self.get("/api/crate?d=%s&p=%s" % (deck, urllib.parse.quote(rel)))
        self.assertEqual(st, 200, raw)
        return json.loads(raw)

    def chips_under(self, folder: Path):
        return sorted(p for p in folder.rglob("*.chip"))

    def test_the_phone_adds_a_note_as_a_chip_and_a_second_one_appends(self):
        rel = self.card("n-in", "Night watch\nThe wall is quiet.")
        folder = self.inside / rel
        before = self.crate("n-in", rel)
        self.assertTrue(before.get("chips"), "a card inside a connector takes chips")
        self.assertEqual(before["view"]["notes"], [])
        note = {"house": "ab", "title": "Who lit the fifth lamp", "body": "Marrow says nobody.\nSecond line.", "classification": "lead", "author": "owner"}
        st, _h, raw = self.post("/api/cab-note", {"d": "n-in", "p": rel, "note": note})
        self.assertEqual(st, 200, raw)
        one = json.loads(raw)
        self.assertTrue(one["ok"])
        self.assertTrue(one["note"]["id"])
        self.assertEqual([n["title"] for n in one["view"]["notes"]], ["Who lit the fifth lamp"])
        self.assertEqual(one["view"]["notes"][0]["body"], "Marrow says nobody.\nSecond line.")
        self.assertEqual(one["view"]["notes"][0]["house"], "ab")
        self.assertEqual(one["view"]["notes"][0]["classification"], "lead")
        carbons = self.chips_under(folder / "notes")
        self.assertEqual(len(carbons), 1, "one carbon chip beside the card")
        text = carbons[0].read_text(encoding="utf-8")
        self.assertIn("author: owner", text)
        self.assertIn("Who lit the fifth lamp", text)
        masters = [p for p in self.chips_under(self.root / ".mypi" / "blotters") if "Who lit the fifth lamp" in p.read_text(encoding="utf-8")]
        self.assertEqual(len(masters), 1, "the master is in the SCRATCH blotters")
        first_bytes = {p.name: p.read_bytes() for p in carbons + masters}
        # a second note appends: the first is untouched, byte for byte
        st, _h, raw = self.post("/api/cab-note", {"d": "n-in", "p": rel, "note": {"house": "io", "title": "A plain fact", "body": "The wall is stone.", "author": "owner"}})
        self.assertEqual(st, 200, raw)
        two = json.loads(raw)
        self.assertEqual(sorted(n["title"] for n in two["view"]["notes"]), ["A plain fact", "Who lit the fifth lamp"])
        for p in carbons + masters:
            self.assertEqual(p.read_bytes(), first_bytes[p.name], "an earlier note is never rewritten")
        self.assertEqual(len(self.chips_under(folder / "notes")), 2)
        # the page itself was not touched by adding notes
        card = json.loads(self.get("/api/card?d=n-in&p=" + urllib.parse.quote(rel))[2])
        self.assertEqual(card["body"], "The wall is quiet.\n")

    def test_a_deck_outside_every_connector_takes_no_note_from_the_phone(self):
        rel = self.card("n-out", "Quiet shelf\nnothing filed here")
        folder = self.outside / rel
        doc = self.crate("n-out", rel)
        self.assertFalse(doc.get("chips"), "no chips flag: the phone shows this card's notes read-only")
        before = {p.name: p.read_bytes() for p in folder.iterdir() if p.is_file()}
        st, _h, raw = self.post("/api/cab-note", {"d": "n-out", "p": rel, "note": {"house": "ab", "title": "Should not land", "body": "x", "author": "owner"}})
        self.assertEqual(st, 400, raw)
        self.assertIn("not inside a cabinet", json.loads(raw)["error"])
        after = {p.name: p.read_bytes() for p in folder.iterdir() if p.is_file()}
        self.assertEqual(before, after, "nothing was written")
        self.assertFalse((folder / "notes").exists())

    def test_a_note_needs_a_title_and_a_real_house(self):
        rel = self.card("n-in", "Needs both\nfor the refusals")
        folder = self.inside / rel
        st, _h, raw = self.post("/api/cab-note", {"d": "n-in", "p": rel, "note": {"house": "ab", "title": "   ", "body": "no title", "author": "owner"}})
        self.assertEqual(st, 400, raw)
        st, _h, raw = self.post("/api/cab-note", {"d": "n-in", "p": rel, "note": {"house": "zz", "title": "Bad house", "body": "x", "author": "owner"}})
        self.assertEqual(st, 400, raw)
        self.assertEqual(self.chips_under(folder / "notes"), [])

    def test_zz_the_real_blotters_were_not_touched(self):
        self.assertEqual(tree_snapshot(self.real_blotters), self.real_before, "scratch notes must never land in the real blotters")


class LastSavedTests(Base):
    """Newest-first across every visible deck, keyed by the newest page or cabinet sidecar mtime."""

    def touch(self, rel, when, deck=None, name=None):
        folder = (deck or self.main) / rel
        names = (name,) if name else ("file.md", "meta.yaml", "cu-tags.yaml", "cabinet.notes")
        for n in names:
            path = folder / n
            if path.is_file():
                os.utime(path, (when, when))

    def test_newest_saved_cards_come_first_across_decks(self):
        a = mk_card(self.main, "inbox", "Older one", "a")
        mid = S.new_card("t-other", "notes", "Middle one")
        self.assertTrue(mid["ok"], mid)
        b = mid["rel"]
        c = mk_card(self.main, "ideas/night", "Newest one", "c")
        self.touch(a, 1_700_000_000)
        self.touch(b, 1_700_000_100, self.other)
        self.touch(c, 1_700_000_200)
        code, doc = P.last_saved(20, 0)
        self.assertEqual(code, 200)
        self.assertTrue(doc["ok"])
        titles = [r["title"] for r in doc["results"]]
        self.assertEqual(titles[:3], ["Newest one", "Middle one", "Older one"])
        self.assertEqual(doc["results"][0]["bin"], "ideas/night")
        self.assertEqual(doc["results"][0]["deck_name"], "MAIN BOX")
        self.assertEqual(doc["results"][1]["d"], "t-other")
        self.assertEqual(doc["results"][1]["bin"], "notes")
        self.assertEqual(doc["results"][0]["at"], 1_700_000_200)
        self.assertFalse(doc["more"])

    def test_hidden_decks_are_left_out_of_last_saved(self):
        vis = mk_card(self.main, "inbox", "Visible saved")
        hid = S.new_card("t-hid", "x", "Hidden saved")
        self.assertTrue(hid["ok"])
        self.touch(vis, 1_700_000_500)
        self.touch(hid["rel"], 1_700_000_900, self.hid)
        titles = [r["title"] for r in P.last_saved()[1]["results"]]
        self.assertIn("Visible saved", titles)
        self.assertNotIn("Hidden saved", titles)

    def test_cabinet_mark_and_a_save_moves_a_card_to_the_top(self):
        older = mk_card(self.main, "inbox", "Sat still", "old")
        newer = mk_card(self.main, "inbox", "Harbor watch", "The wall is quiet tonight.")
        fill_cabinet(self.main / newer)
        self.touch(older, 1_700_000_800)
        self.touch(newer, 1_700_000_100)  # older mtime than Sat still, until we save
        rows = {r["title"]: r for r in P.last_saved()[1]["results"]}
        self.assertTrue(rows["Harbor watch"]["has_cab"])
        self.assertFalse(rows["Sat still"]["has_cab"])
        self.assertEqual([r["title"] for r in P.last_saved()[1]["results"][:2]], ["Sat still", "Harbor watch"])
        card = S.read_card("t-main", newer)
        code, _ = S.save_card({"d": "t-main", "p": newer, "title": "Harbor watch", "body": "saved later", "stamp": card["stamp"]})
        self.assertEqual(code, 200)
        titles = [r["title"] for r in P.last_saved()[1]["results"]]
        self.assertEqual(titles[0], "Harbor watch")
        self.assertGreater(P.last_saved()[1]["results"][0]["at"], 1_700_000_800)

    def test_cabinet_sidecar_mtime_bumps_last_saved(self):
        older = mk_card(self.main, "inbox", "Sat still", "old")
        newer = mk_card(self.main, "inbox", "Harbor watch", "The wall is quiet tonight.")
        fill_cabinet(self.main / newer)
        self.touch(older, 1_700_000_800)
        self.touch(newer, 1_700_000_100)
        self.assertEqual([r["title"] for r in P.last_saved()[1]["results"][:2]], ["Sat still", "Harbor watch"])
        self.assertEqual(P.last_saved()[1]["results"][1]["at"], 1_700_000_100)
        # A cabinet save writes meta.yaml (and may write cu-tags.yaml). file.md stays old.
        self.touch(newer, 1_700_000_900, name="meta.yaml")
        rows = P.last_saved()[1]["results"]
        self.assertEqual(rows[0]["title"], "Harbor watch")
        self.assertEqual(rows[0]["at"], 1_700_000_900)
        self.assertEqual((self.main / newer / "file.md").stat().st_mtime, 1_700_000_100)
        # A cabinet note write also bumps, and is newer than the meta.yaml save.
        self.touch(newer, 1_700_001_000, name="cabinet.notes")
        self.assertEqual(P.last_saved()[1]["results"][0]["at"], 1_700_001_000)
        # cu-tags.yaml is the third sidecar write_cabinets may touch.
        self.touch(newer, 1_700_001_100, name="cu-tags.yaml")
        self.assertEqual(P.last_saved()[1]["results"][0]["at"], 1_700_001_100)
        # rosedoc.yaml is not a cabinet-save target; its mtime alone must not win.
        os.utime(self.main / newer / "rosedoc.yaml", (1_700_002_000, 1_700_002_000))
        self.assertEqual(P.last_saved()[1]["results"][0]["at"], 1_700_001_100)

    def test_limit_offset_and_junk_values(self):

        rels = [mk_card(self.main, "inbox", f"Card {i:02d}") for i in range(5)]
        for i, rel in enumerate(rels):
            self.touch(rel, 1_700_001_000 + i)
        code, doc = P.last_saved(2, 0)
        self.assertEqual([r["title"] for r in doc["results"]], ["Card 04", "Card 03"])
        self.assertEqual(doc["total"], 5)
        self.assertTrue(doc["more"])
        code, doc = P.last_saved(2, 2)
        self.assertEqual([r["title"] for r in doc["results"]], ["Card 02", "Card 01"])
        self.assertTrue(doc["more"])
        code, doc = P.last_saved(2, 4)
        self.assertEqual([r["title"] for r in doc["results"]], ["Card 00"])
        self.assertFalse(doc["more"])
        self.assertEqual(len(P.last_saved("junk", "nope")[1]["results"]), 5)
        self.assertEqual(len(P.last_saved(99, -3)[1]["results"]), 5)


class ConflictTests(Base):
    def test_a_stale_pocket_save_is_refused_and_the_desk_version_survives(self):
        rel = mk_card(self.main, "inbox", "Shared card", "original words")
        phone = S.read_card("t-main", rel)                     # the phone opens it
        desk = S.read_card("t-main", rel)                      # the desk saves first
        code, _ = S.save_card({"d": "t-main", "p": rel, "title": "Shared card", "body": "desk edit\n", "stamp": desk["stamp"]})
        self.assertEqual(code, 200)
        code, r = S.save_card({"d": "t-main", "p": rel, "title": "Shared card", "body": "phone edit\n", "stamp": phone["stamp"]})
        self.assertEqual(code, 409, r)
        self.assertTrue(r.get("stale"))
        self.assertEqual(S.read_card("t-main", rel)["body"], "desk edit\n")

    def test_a_fresh_stamp_saves(self):
        rel = mk_card(self.main, "inbox", "Mine", "one")
        c = S.read_card("t-main", rel)
        code, r = S.save_card({"d": "t-main", "p": rel, "title": "Mine", "body": "two", "stamp": c["stamp"]})
        self.assertEqual(code, 200, r)
        self.assertEqual(S.read_card("t-main", rel)["body"], "two\n")


class BindGuardTests(unittest.TestCase):
    def test_pure_guard(self):
        self.assertEqual(S.bind_refusal("127.0.0.1", ""), "")
        self.assertEqual(S.bind_refusal("localhost", ""), "")
        self.assertEqual(S.bind_refusal("0.0.0.0", "secret"), "")
        why = S.bind_refusal("0.0.0.0", "")
        self.assertIn("refusing to bind 0.0.0.0", why)
        self.assertNotIn("secret", why)
        self.assertTrue(S.bind_refusal("192.168.4.28", ""))
        self.assertTrue(S.bind_refusal("::", ""))

    def _run(self, env_extra: dict, seconds: float = 6.0):
        env = dict(os.environ)
        for k in ("DBX_LAN_FILE", "DBX_HOST", "DBX_PORT"):
            env.pop(k, None)
        env.update(env_extra)
        p = subprocess.Popen([sys.executable, "server.py"], cwd=str(HERE), env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            out, err = p.communicate(timeout=seconds)
            return p.returncode, out, err
        except subprocess.TimeoutExpired:
            p.kill()
            out, err = p.communicate()
            return None, out, err

    def test_server_refuses_to_bind_off_loopback_without_a_passphrase(self):
        port = free_port()
        rc, out, err = self._run({"DBX_HOST": "0.0.0.0", "DBX_PORT": str(port)})
        self.assertEqual(rc, 2, (out, err))
        self.assertIn("refusing to bind", err)
        s = socket.socket()
        self.assertNotEqual(s.connect_ex(("127.0.0.1", port)), 0, "nothing is listening")
        s.close()

    def test_a_lan_file_with_no_passphrase_also_refuses(self):
        lan = TMP / "empty-lan" / "lan.local"
        lan.parent.mkdir(exist_ok=True)
        lan.write_text("# nothing here\nSURFACE_LAN=1\n", encoding="utf-8")
        port = free_port()
        rc, out, err = self._run({"DBX_HOST": "0.0.0.0", "DBX_PORT": str(port), "DBX_LAN_FILE": str(lan)})
        self.assertEqual(rc, 2, (out, err))
        self.assertIn("refusing to bind", err)


# ---------- a real scratch server, plain and behind the gate ----------

def can_bind(host: str) -> bool:
    s = socket.socket()
    try:
        s.bind((host, 0))
        return True
    except OSError:
        return False
    finally:
        s.close()


def spawn(host: str, port: int, extra_env: dict, cwd: Path = HERE):
    env = dict(os.environ)
    for k in ("DBX_LAN_FILE", "DBX_HOST", "DBX_PORT"):
        env.pop(k, None)
    env.update({"DBX_HOST": host, "DBX_PORT": str(port)})
    env.update(extra_env)
    p = subprocess.Popen([sys.executable, "server.py"], cwd=str(cwd), env=env,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    end = time.time() + 20
    while time.time() < end:
        if p.poll() is not None:
            raise RuntimeError("scratch server exited: " + (p.stdout.read() if p.stdout else ""))
        try:
            c = http.client.HTTPConnection(host, port, timeout=1, source_address=(("127.0.0.1", 0) if host != "127.0.0.1" else None))
            c.request("GET", "/api/health")
            c.getresponse().read()
            c.close()
            return p
        except OSError:
            time.sleep(0.2)
    p.kill()
    raise RuntimeError("scratch server did not come up")


def stop(p):
    if p and p.poll() is None:
        p.terminate()
        try:
            p.wait(timeout=5)
        except subprocess.TimeoutExpired:
            p.kill()


def call(host, port, method, path, body=None, headers=None, source=None):
    c = http.client.HTTPConnection(host, port, timeout=15, source_address=(source, 0) if source else None)
    h = dict(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        h["Content-Type"] = "application/json"
    c.request(method, path, data, h)
    r = c.getresponse()
    raw = r.read()
    out = (r.status, dict(r.getheaders()), raw)
    c.close()
    return out


class HttpTests(unittest.TestCase):
    """The pocket page and its calls over real HTTP, loopback, scratch store."""
    @classmethod
    def setUpClass(cls):
        cls.root = TMP / "http"
        (cls.root / "store").mkdir(parents=True)
        cls.deck = cls.root / "decks" / "d1"
        (cls.deck / "inbox").mkdir(parents=True)
        (cls.root / "decks").mkdir(exist_ok=True)
        rows = ['schema: cc.dbx.decks.v1', 'sku: cc.dbx', 'decks:',
                '- id: "h-1"', '  name: "HTTP"', '  path: ' + json.dumps(str(cls.deck)), '  title: "HTTP DECK"']
        (cls.root / "store" / "decks.yaml").write_text("\n".join(rows) + "\n", encoding="utf-8")
        cls.port = free_port()
        cls.proc = spawn("127.0.0.1", cls.port, {
            "DBX_STORE": str(cls.root / "store"), "DBX_DECKS_HOME": str(cls.root / "decks"),
            "DBX_TFC_CONNECTORS": str(cls.root / "store" / "connectors.yaml")})

    @classmethod
    def tearDownClass(cls):
        stop(cls.proc)

    def get(self, path):
        return call("127.0.0.1", self.port, "GET", path)

    def post(self, path, body):
        return call("127.0.0.1", self.port, "POST", path, body)

    def test_page_files_and_types(self):
        st, h, raw = self.get("/pocket")
        self.assertEqual(st, 200)
        self.assertIn("text/html", h["Content-Type"])
        self.assertIn(b'id="b-add"', raw)
        self.assertEqual(self.get("/pocket/")[0], 200)
        st, h, raw = self.get("/pocket/manifest.webmanifest")
        self.assertEqual(st, 200)
        self.assertIn("application/manifest+json", h["Content-Type"])
        m = json.loads(raw)
        self.assertEqual((m["display"], m["orientation"], m["start_url"], m["scope"]), ("standalone", "portrait", "/pocket/", "/pocket/"))
        self.assertEqual(m["name"], "Pocket DATBOX")
        self.assertEqual((m["theme_color"], m["background_color"]), ("#0a0c12", "#0e1016"))
        for name in ("icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon.svg", "app.css", "app.js", "md.js"):
            self.assertEqual(self.get("/pocket/" + name)[0], 200, name)
        st, h, raw = self.get("/pocket/icon-192.png")
        self.assertEqual(h["Content-Type"], "image/png")
        self.assertEqual(raw[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(struct.unpack(">II", raw[16:24]), (192, 192))
        self.assertIn("public", h.get("Cache-Control", ""))
        st, h, raw = self.get("/pocket/apple-touch-icon.png")
        self.assertEqual(struct.unpack(">II", raw[16:24]), (180, 180))
        st, h, raw = self.get("/pocket/icon-512.png")
        self.assertEqual(struct.unpack(">II", raw[16:24]), (512, 512))
        st, h, raw = self.get("/pocket/favicon.svg")
        self.assertIn("image/svg+xml", h["Content-Type"])
        self.assertIn(b"<svg", raw)
        self.assertIn(b"#6a8cff", raw)
        self.assertIn("public", h.get("Cache-Control", ""))

    def test_nothing_else_is_served_from_the_pocket_door(self):
        for path in ("/pocket/../server.py", "/pocket/..%2fserver.py", "/pocket/server.py", "/pocket/nope", "/pocket/%2e%2e/app.js"):
            self.assertEqual(self.get(path)[0], 404, path)

    def test_desk_page_is_still_the_desk_page(self):
        st, _h, raw = self.get("/")
        self.assertEqual(st, 200)
        self.assertIn(b"<title>datBOX</title>", raw)
        self.assertNotIn(b"viewport", raw, "the desk page is untouched")

    def test_capture_find_open_save_and_the_stale_refusal(self):
        st, _h, raw = self.post("/api/pocket/capture", {"d": "h-1", "p": "inbox", "text": "Over the wire\nbody line", "client_id": "http-test-0001"})
        r = json.loads(raw)
        self.assertEqual(st, 200, r)
        st, _h, raw = self.get("/api/pocket/find?q=" + urllib.parse.quote("wire over"))
        found = json.loads(raw)["results"]
        self.assertEqual([x["title"] for x in found], ["Over the wire"])
        st, _h, raw = self.get("/api/card?d=h-1&p=" + urllib.parse.quote(found[0]["p"]))
        card = json.loads(raw)
        self.assertEqual(card["body"], "body line\n")
        # the phone saves with the stamp it opened
        st, _h, raw = self.post("/api/save", {"d": "h-1", "p": found[0]["p"], "title": "Over the wire", "body": "phone one", "stamp": card["stamp"]})
        self.assertEqual(st, 200, raw)
        # a second, older stamp (the desk had it open) is refused and nothing is overwritten
        st, _h, raw = self.post("/api/save", {"d": "h-1", "p": found[0]["p"], "title": "Over the wire", "body": "late desk", "stamp": card["stamp"]})
        self.assertEqual(st, 409)
        self.assertTrue(json.loads(raw)["stale"])
        st, _h, raw = self.get("/api/card?d=h-1&p=" + urllib.parse.quote(found[0]["p"]))
        self.assertEqual(json.loads(raw)["body"], "phone one\n")

    def test_capture_bad_input_over_http(self):
        st, _h, raw = self.post("/api/pocket/capture", {"d": "h-1", "p": "inbox", "text": ""})
        self.assertEqual(st, 400)
        self.assertFalse(json.loads(raw)["ok"])
        st, _h, _raw = self.post("/api/pocket/capture", {"d": "nope", "p": "", "text": "hi"})
        self.assertEqual(st, 400)

    def test_cabinet_is_readable_and_find_marks_it_and_gets_do_not_write(self):
        st, _h, raw = self.post("/api/pocket/capture", {"d": "h-1", "p": "inbox", "text": "Harbor watch\nThe wall is quiet tonight."})
        self.assertEqual(st, 200, raw)
        rel = json.loads(raw)["p"]
        folder = self.deck / rel
        fill_cabinet(folder)
        planted = {n: (folder / n).read_bytes() for n in ("meta.yaml", "cu-tags.yaml", "cabinet.notes", "file.md")}
        st, _h, raw = self.get("/api/crate?d=h-1&p=" + urllib.parse.quote(rel))
        self.assertEqual(st, 200, raw)
        doc = json.loads(raw)
        self.assertTrue(doc.get("ok") and doc.get("view"))
        view = doc["view"]
        self.assertTrue(P.cabinet_has(view))
        self.assertEqual(view["io"][0]["value"], "Marrow")
        self.assertTrue(any(n.get("title") == "Fog came early" for n in view["notes"]))
        st, _h, raw = self.get("/api/pocket/find?q=" + urllib.parse.quote("harbor watch"))
        rows = json.loads(raw)["results"]
        self.assertTrue(rows and rows[0]["has_cab"] and rows[0]["p"] == rel)
        for n, data in planted.items():
            self.assertEqual((folder / n).read_bytes(), data, n + " must be unchanged by a read")

    def test_last_saved_over_http_is_newest_first(self):
        st, _h, raw = self.post("/api/pocket/capture", {"d": "h-1", "p": "inbox", "text": "Older http card"})
        self.assertEqual(st, 200, raw)
        older = json.loads(raw)["p"]
        st, _h, raw = self.post("/api/pocket/capture", {"d": "h-1", "p": "inbox", "text": "Newer http card"})
        self.assertEqual(st, 200, raw)
        newer = json.loads(raw)["p"]
        base = time.time()
        for name in ("file.md", "meta.yaml", "cu-tags.yaml", "cabinet.notes"):
            op = self.deck / older / name
            np = self.deck / newer / name
            if op.is_file():
                os.utime(op, (base - 100, base - 100))
            if np.is_file():
                os.utime(np, (base, base))
        st, _h, raw = self.get("/api/pocket/last?limit=10")
        self.assertEqual(st, 200, raw)
        doc = json.loads(raw)
        self.assertTrue(doc.get("ok"))
        titles = [r["title"] for r in doc["results"]]
        self.assertEqual(titles[0], "Newer http card")
        self.assertLess(titles.index("Newer http card"), titles.index("Older http card"))
        self.assertIn("at", doc["results"][0])
        self.assertIn("has_cab", doc["results"][0])


@unittest.skipUnless(can_bind("127.0.0.2") and can_bind("127.0.0.3"), "needs the 127.0.0.x loopback range")
class GateTests(unittest.TestCase):
    """The LAN gate, without any LAN: the server binds 127.0.0.2 and the 'phone' connects from 127.0.0.3 (not 127.0.0.1)."""
    @classmethod
    def setUpClass(cls):
        cls.root = TMP / "gate"
        (cls.root / "store").mkdir(parents=True)
        cls.deck = cls.root / "decks" / "g1"
        (cls.deck / "inbox").mkdir(parents=True)
        rows = ['schema: cc.dbx.decks.v1', 'sku: cc.dbx', 'decks:',
                '- id: "g-1"', '  name: "GATE"', '  path: ' + json.dumps(str(cls.deck))]
        (cls.root / "store" / "decks.yaml").write_text("\n".join(rows) + "\n", encoding="utf-8")
        # A look-alike of the Surface folder: it has its own server.py. DATBOX must not put this folder on sys.path.
        cls.fake_surface = cls.root / "fake-surface"
        cls.fake_surface.mkdir()
        (cls.fake_surface / "server.py").write_text('raise RuntimeError("the Surface server.py must never be imported by DATBOX")\n', encoding="utf-8")
        (cls.fake_surface / "lan.local").write_text("# scratch\nSURFACE_LAN=1\nSURFACE_LAN_PASS=" + PASS + "\n", encoding="utf-8")
        cls.port = free_port()
        cls.proc = spawn("127.0.0.2", cls.port, {
            "DBX_STORE": str(cls.root / "store"), "DBX_DECKS_HOME": str(cls.root / "decks"),
            "DBX_TFC_CONNECTORS": str(cls.root / "store" / "connectors.yaml"),
            "DBX_LAN_FILE": str(cls.fake_surface / "lan.local")})

    @classmethod
    def tearDownClass(cls):
        stop(cls.proc)

    def phone(self, method, path, body=None, headers=None):
        return call("127.0.0.2", self.port, method, path, body, headers, source="127.0.0.3")

    def login(self, passphrase):
        data = urllib.parse.urlencode({"name": "owner-phone", "pass": passphrase, "next": "/pocket/"})
        c = http.client.HTTPConnection("127.0.0.2", self.port, timeout=15, source_address=("127.0.0.3", 0))
        c.request("POST", "/__lan/login", data, {"Content-Type": "application/x-www-form-urlencoded"})
        r = c.getresponse()
        r.read()
        out = (r.status, dict(r.getheaders()))
        c.close()
        return out

    def test_no_cookie_gets_the_lock_page_not_the_app(self):
        for path in ("/pocket/", "/pocket", "/", "/pocket/app.js", "/pocket/app.css", "/pocket/manifest.webmanifest"):
            st, h, raw = self.phone("GET", path)
            self.assertEqual(st, 200, path)
            self.assertIn(b"passphrase", raw.lower(), path)
            self.assertNotIn(b'id="b-add"', raw, path)
            self.assertNotIn(b"/api/pocket", raw, path)
        self.assertNotIn(PASS.encode(), raw)

    def test_icons_are_served_without_a_cookie(self):
        """iOS may fetch the home-screen icon with no passphrase cookie. Only those files open."""
        kinds = (
            ("favicon.svg", "image/svg+xml"),
            ("apple-touch-icon.png", "image/png"),
            ("icon-192.png", "image/png"),
            ("icon-512.png", "image/png"),
        )
        for name, ctype in kinds:
            st, h, raw = self.phone("GET", "/pocket/" + name)
            self.assertEqual(st, 200, name)
            self.assertIn(ctype, h["Content-Type"], name)
            self.assertNotIn(b"passphrase", raw.lower(), name)
            if name.endswith(".png"):
                self.assertEqual(raw[:8], b"\x89PNG\r\n\x1a\n", name)
            else:
                self.assertIn(b"<svg", raw)
        st, _h, raw = self.phone("GET", "/pocket/favicon.svg?v=3")
        self.assertEqual(st, 200)
        self.assertIn(b"<svg", raw)

    def test_no_cookie_api_calls_are_refused_and_write_nothing(self):
        st, _h, _raw = self.phone("GET", "/api/decks")
        self.assertEqual(st, 401)
        st, _h, _raw = self.phone("POST", "/api/pocket/capture", {"d": "g-1", "p": "inbox", "text": "should not land"})
        self.assertEqual(st, 401)
        st, _h, _raw = self.phone("GET", "/api/pocket/find?q=x")
        self.assertEqual(st, 401)
        st, _h, _raw = self.phone("GET", "/api/pocket/last")
        self.assertEqual(st, 401)
        self.assertEqual([p for p in (self.deck / "inbox").iterdir()], [])

    def test_wrong_passphrase_gets_no_cookie_right_one_opens_the_pocket(self):
        st, h = self.login("not-the-passphrase")
        self.assertEqual(st, 401)
        self.assertNotIn("Set-Cookie", h)
        st, h = self.login(PASS)
        self.assertEqual(st, 303)
        cookie = h["Set-Cookie"]
        self.assertTrue(cookie.startswith("dbx_lan="), "DATBOX's own cookie name")
        self.assertIn("HttpOnly", cookie)
        self.assertIn("Max-Age=2592000", cookie, "30 days")
        ck = {"Cookie": cookie.split(";")[0]}
        st, _h, raw = self.phone("GET", "/pocket/", headers=ck)
        self.assertEqual(st, 200)
        self.assertIn(b'id="b-add"', raw)
        st, _h, raw = self.phone("POST", "/api/pocket/capture", {"d": "g-1", "p": "inbox", "text": "from the gated phone\nhello"}, ck)
        self.assertEqual(st, 200, raw)
        st, _h, raw = self.phone("GET", "/api/pocket/find?q=gated", headers=ck)
        self.assertEqual([x["title"] for x in json.loads(raw)["results"]], ["from the gated phone"])

    def test_the_note_call_is_behind_the_passphrase_too(self):
        st, _h, _raw = self.phone("POST", "/api/cab-note", {"d": "g-1", "p": "inbox", "note": {"house": "ab", "title": "x", "body": "y", "author": "owner"}})
        self.assertEqual(st, 401)

    def test_this_pc_over_loopback_still_walks_straight_in(self):
        st, _h, raw = call("127.0.0.2", self.port, "GET", "/pocket/", source="127.0.0.1")
        self.assertEqual(st, 200)
        self.assertIn(b'id="b-add"', raw)


class PageFileTests(unittest.TestCase):
    def read(self, name):
        return (HERE / "pocket" / name).read_text(encoding="utf-8")

    def test_phone_page_basics(self):
        html = self.read("index.html")
        self.assertIn('name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"', html)
        self.assertIn('rel="manifest" href="/pocket/manifest.webmanifest"', html)
        self.assertIn("Pocket DATBOX", html)
        self.assertIn("pk-wordmark", html)
        self.assertIn('id="r-cab"', html)
        self.assertIn('class="pk-brand-name">DATBOX', html)
        self.assertIn('rel="apple-touch-icon"', html)
        self.assertIn('rel="icon" type="image/svg+xml" href="/pocket/favicon.svg"', html)
        self.assertIn('name="theme-color" content="#0a0c12"', html)
        self.assertIn('name="color-scheme" content="dark"', html)
        self.assertIn("apple-touch-icon.png?v=3", html)
        self.assertIn("app.css?v=6", html)
        self.assertIn("md.js?v=5", html)
        self.assertIn("app.js?v=7", html)
        self.assertIn("Last saved", html)
        self.assertIn("On this phone", html)
        self.assertIn('id="last"', html)
        self.assertIn("apple-mobile-web-app-capable", html)
        self.assertIn("127.0.0.1:43170/skins/dsc-load.js", html)
        self.assertRegex(html, r'h !== "127\.0\.0\.1" && h !== "localhost"\) return', "skin loader only on this computer")

    def test_no_lookbehind_no_red_no_bom(self):
        for name in ("app.js", "app.css", "index.html", "md.js"):
            raw = (HERE / "pocket" / name).read_bytes()
            self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), name)
            self.assertNotIn(b"\r\n", raw, name)
            txt = raw.decode("utf-8")
            self.assertNotIn("(?<=", txt, name)
            self.assertNotIn("(?<!", txt, name)
        css = self.read("app.css")
        self.assertIsNone(re.search(r":\s*red\b|#f00\b|#ff0000|crimson|tomato", css, re.I))
        for hexv in re.findall(r"#([0-9a-fA-F]{6})\b", css):
            r, g, b = int(hexv[0:2], 16), int(hexv[2:4], 16), int(hexv[4:6], 16)
            self.assertFalse(r > 170 and g < 100 and b < 100, "a red-ish colour: #" + hexv)
        self.assertNotIn("prefers-color-scheme", css)
        self.assertNotIn("#181d2a", css)
        self.assertNotIn("#fffdf8", css)
        self.assertNotIn("#c42b1c", css)
        self.assertNotIn("#e07a7a", css)
        self.assertNotIn("#c4202a", css)
        self.assertIn("#0e1016", css)
        self.assertIn("#6a8cff", css)
        self.assertIn("--pk-go: var(--dex-role-cta-bg,", css)
        self.assertRegex(css, r"--pk-bg:\s*var\(--dex-role-app,\s*#0e1016\)")
        self.assertIn(".pk-body.pk-md", css)
        self.assertIn(".pk-tabs", css)
        man = self.read("manifest.webmanifest")
        self.assertIn('"theme_color": "#0a0c12"', man)
        self.assertIn('"background_color": "#0e1016"', man)

    def test_only_the_icon_files_are_public(self):
        for path in (
            "/pocket/favicon.svg",
            "/pocket/apple-touch-icon.png",
            "/pocket/icon-192.png",
            "/pocket/icon-512.png",
            "/pocket/favicon.svg?v=3",
            "/pocket/icon-192.png?v=3",
        ):
            self.assertTrue(P.is_public_icon(path), path)
        for path in (
            "/pocket/",
            "/pocket",
            "/pocket/index.html",
            "/pocket/app.css",
            "/pocket/app.js",
            "/pocket/md.js",
            "/pocket/manifest.webmanifest",
            "/pocket/app.css?v=3",
            "/favicon.svg",
            "/pocket/../server.py",
            "/pocket/icon-192.png/../app.js",
            "/pocket/icon-192.png/../../store/decks.yaml",
            "/api/pocket/find",
            "/api/pocket/last",
            "/pocket/favicon.svg.bak",
            "",
        ):
            self.assertFalse(P.is_public_icon(path), path)
        sizes = {"icon-192.png": (192, 192), "icon-512.png": (512, 512), "apple-touch-icon.png": (180, 180)}
        sig = b"\x89PNG\r\n\x1a\n"
        for name, wh in sizes.items():
            raw = (HERE / "pocket" / name).read_bytes()
            self.assertEqual(raw[:8], sig, name)
            self.assertEqual(struct.unpack(">II", raw[16:24]), wh, name)

    def test_the_note_form_is_in_the_page_code(self):
        js = self.read("app.js")
        css = self.read("app.css")
        for name in ("Librarian", "Gamemaker", "Detective", "Developer", "Stamps"):
            self.assertIn('name: "' + name + '"', js)
        self.assertIn('var KINDS = ["fact", "lore", "lead", "tech", "when", "research"];', js)
        self.assertIn('var DEFAULT_HOUSE = "ab";', js)
        self.assertIn("Notes on this deck are read-only on the phone", js)
        self.assertIn("Cabinet notes", js)
        self.assertIn('role", "radiogroup"', js)
        for sel in (".pk-nform", ".pk-segb", ".pk-nadd-open", ".pk-cab-ro"):
            self.assertIn(sel, css)
        self.assertNotIn("innerHTML", js[js.index("  function noteForm("):js.index("  function recheckNote(")], "her words go in with textContent / value only")

    def test_every_field_is_16px_or_bigger(self):
        css = self.read("app.css")
        self.assertRegex(css, r"\.pk-text, \.pk-input \{[^}]*font-size: 18px")
        self.assertNotRegex(css, r"(input|textarea)[^{]*\{[^}]*font-size:\s*1[0-5]px")

    def test_desk_files_are_not_changed_by_this_slice_markers(self):
        # The desk page must not have grown pocket bits.
        for name in ("index.html", "app.js", "app.css"):
            txt = (HERE / name).read_text(encoding="utf-8")
            self.assertNotIn("/api/pocket", txt, name)


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
