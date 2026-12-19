"""STEP4D 20261125: DATBOX's quiet look at a picture (api/picture-look). The catalog gives title and caption; File Cabinet's
plate (asked over loopback only, read-only) adds tags and facts; a closed cabinet leaves the look with title and caption.
Scratch only: a temp connection of stills, a scratch connectors.yaml and words file, a fake cabinet on 127.0.0.1.
    python test_picture_look.py
"""

from __future__ import annotations

import hashlib
import json
import shutil
import socket
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402

P = server.pic_lib
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000d4944415478da63f8cfc0f01f0005000201a1e0d2d80000000049454e44ae426082")
S1, SK, NOPE = "crate.5111111111111111", "crate.5333333333333333", "crate.9999999999999999"
PLATE = {"ok": True, "title": "Leaf study (edited)", "caption": "Newer caption.", "tags": ["oak", "  ", "wet"],
         "facts": {"format": "PNG", "width": 960, "height": 540, "bytes": 8000}}


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else ""


REAL = [server.CONNECTORS, P.words_file()]
BEFORE = {str(p): sha(p) for p in REAL}


class Fake(BaseHTTPRequestHandler):
    hits: list[str] = []

    def do_GET(self) -> None:  # noqa: N802
        Fake.hits.append(self.path)
        body = json.dumps(PLATE).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a) -> None:  # noqa: D401
        pass


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    n = s.getsockname()[1]
    s.close()
    return n


class PictureLook(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="dbx-look-"))
        self.saved = (server.CONNECTORS, server.TFC_URL, list(P._WF))
        words = self.tmp / "names.yaml"
        words.write_text("kinds:\n  still: roseimg\n  sketch: rosesketch\n", encoding="utf-8")
        P._WF[:] = [words]
        P.set_cache_dir(self.tmp / "cache")
        self.home = self.tmp / "pics"
        d = self.home / "garden/leaf.roseimg"
        d.mkdir(parents=True)
        (d / "pic.png").write_bytes(PNG)
        (d / "rosedoc.yaml").write_text(
            f'rosedoc: 1\ncrate: {S1}\nkind: still\ntitle: "Leaf study"\npicture: "pic.png"\ncaption: "After rain."\n', encoding="utf-8")
        sk = self.home / "m.rosesketch"
        sk.mkdir()
        (sk / "rosedoc.yaml").write_text(f'rosedoc: 1\ncrate: {SK}\nkind: sketch\ntitle: "sk"\npreview: "p.png"\n', encoding="utf-8")
        (sk / "p.png").write_bytes(PNG)
        conn = self.tmp / "connectors.yaml"
        server.conn_lib.save([{"id": "5c7a0009", "name": "Scratch pics", "path": str(self.home)}], conn)
        server.CONNECTORS = conn
        P.forget()
        P.refresh(server.conn_lib.rows(conn))
        Fake.hits = []
        self.fake = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=self.fake.serve_forever, daemon=True).start()
        server.TFC_URL = "http://127.0.0.1:%d" % self.fake.server_address[1]
        server._look_down_until = 0.0
        self.before = self.tree()

    def tearDown(self) -> None:
        self.fake.shutdown()
        self.fake.server_close()
        server.CONNECTORS, server.TFC_URL, wf = self.saved
        P._WF[:] = wf
        P.set_cache_dir(None)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def tree(self) -> dict[str, str]:
        return {str(f.relative_to(self.home)): sha(f) for f in sorted(self.home.rglob("*")) if f.is_file()}

    def test_the_plate_adds_tags_and_facts_and_wins_on_title_and_caption(self) -> None:
        code, j = server.picture_look(S1.lower())
        self.assertEqual(code, 200)
        self.assertEqual((j["crate"], j["kind"], j["live"]), (S1, "still", True))
        self.assertEqual((j["title"], j["caption"]), ("Leaf study (edited)", "Newer caption."))
        self.assertEqual(j["tags"], ["oak", "wet"])                    # a blank tag never shows
        self.assertEqual(j["facts"], PLATE["facts"])
        self.assertEqual((j["c"], j["p"]), ("5c7a0009", "garden/leaf.roseimg"))   # where "open" goes
        self.assertTrue(j["tfc_url"].startswith("http://127.0.0.1:"))
        self.assertEqual(len(Fake.hits), 1)
        self.assertTrue(Fake.hits[0].startswith("/api/pictures/plate?c=5c7a0009&p=garden/leaf.roseimg") or "garden%2Fleaf.roseimg" in Fake.hits[0])

    def test_a_closed_cabinet_leaves_the_catalog_title_and_caption(self) -> None:
        server.TFC_URL = "http://127.0.0.1:%d" % free_port()
        code, j = server.picture_look(S1)
        self.assertEqual(code, 200)
        self.assertEqual((j["title"], j["caption"], j["tags"], j["facts"], j["live"]), ("Leaf study", "After rain.", [], None, False))
        self.assertEqual((j["c"], j["p"]), ("5c7a0009", "garden/leaf.roseimg"))

    def test_a_closed_cabinet_is_left_alone_for_a_while_then_asked_again(self) -> None:
        live = server.TFC_URL
        server.TFC_URL = "http://127.0.0.1:%d" % free_port()
        server.picture_look(S1)                                   # the failed ask starts the rest
        self.assertGreater(server._look_down_until, 0)
        server.TFC_URL = live
        self.assertFalse(server.picture_look(S1)[1]["live"])      # resting: not asked
        self.assertEqual(Fake.hits, [])
        server._look_down_until = 0.0                             # the rest is over
        self.assertTrue(server.picture_look(S1)[1]["live"])
        self.assertEqual(len(Fake.hits), 1)

    def test_the_cabinet_is_only_asked_on_loopback(self) -> None:
        server.TFC_URL = "http://192.0.2.7:%d" % self.fake.server_address[1]
        code, j = server.picture_look(S1)
        self.assertEqual((code, j["live"], j["title"]), (200, False, "Leaf study"))
        self.assertEqual(Fake.hits, [])

    def test_a_sketch_has_no_plate_and_an_unknown_crate_is_a_clean_miss(self) -> None:
        code, j = server.picture_look(SK)
        self.assertEqual((code, j["kind"], j["live"], j["tags"]), (200, "sketch", False, []))
        self.assertEqual(Fake.hits, [])
        code, j = server.picture_look(NOPE)
        self.assertEqual((code, j["ok"]), (404, False))
        self.assertEqual(server.picture_look("not a crate")[0], 404)

    def test_the_route_is_wired_and_reads_only(self) -> None:
        src = (Path(__file__).resolve().parent / "server.py").read_text(encoding="utf-8")
        self.assertIn('if path == "/api/picture-look":', src)
        server.picture_look(S1)
        server.picture_look(SK)
        self.assertEqual(self.tree(), self.before)
        self.assertEqual({str(p): sha(p) for p in REAL}, BEFORE)  # the real connectors and words files were never touched


if __name__ == "__main__":
    unittest.main()
