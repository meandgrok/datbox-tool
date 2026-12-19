"""ROSEIMG1 20261125: DATBOX /api/picture?crate= resolves a still through the shared image library and
fetches the bytes from File Cabinet raw over loopback. Scratch only: a temp connection, a scratch
connectors.yaml (server.CONNECTORS override), scratch words, and a stand-in cabinet on a free port.
    python test_picture_route.py
"""

from __future__ import annotations

import hashlib
import json
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402

P = server.pic_lib
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000d4944415478da63f8cfc0f01f0005000201a1e0d2d80000000049454e44ae426082")
CRATE = "crate.0123456789ABCDEF"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else ""


REAL = [server.CONNECTORS, P.words_file()]
BEFORE = {str(p): sha(p) for p in REAL}
ASKED: list[dict] = []


class FakeCabinet(BaseHTTPRequestHandler):
    def log_message(self, *a) -> None:  # quiet
        pass

    def do_GET(self) -> None:
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        ASKED.append(q)
        if u.path == "/api/raw" and q.get("p") == "sub/leaf.roseimg/leaf.png":
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(PNG)))
            self.end_headers()
            self.wfile.write(PNG)
            return
        self.send_response(404)
        self.end_headers()


def serve(handler) -> ThreadingHTTPServer:
    h = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=h.serve_forever, daemon=True).start()
    return h


class PictureRoute(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="dbx-pic-"))
        self.saved = (server.CONNECTORS, server.TFC_URL, list(P._WF))
        words = self.tmp / "names.yaml"
        words.write_text("kinds:\n  still: roseimg\n", encoding="utf-8")
        P._WF[:] = [words]
        P.set_cache_dir(self.tmp / "cache")
        home = self.tmp / "pics"
        pkg = home / "sub" / "leaf.roseimg"
        pkg.mkdir(parents=True)
        (pkg / "leaf.png").write_bytes(PNG)
        (pkg / "rosedoc.yaml").write_text(
            f'rosedoc: 1\ncrate: {CRATE}\nkind: still\ntitle: "leaf"\npicture: "leaf.png"\ncaption: ""\n', encoding="utf-8")
        conn = self.tmp / "connectors.yaml"
        server.conn_lib.save([{"id": "5c7a0003", "name": "Scratch", "path": str(home)}], conn)
        server.CONNECTORS = conn
        self.cab = serve(FakeCabinet)
        server.TFC_URL = f"http://127.0.0.1:{self.cab.server_address[1]}"
        self.dbx = serve(server.Handler)
        self.base = f"http://127.0.0.1:{self.dbx.server_address[1]}"
        P.forget()
        ASKED.clear()

    def tearDown(self) -> None:
        for h in (self.dbx, self.cab):
            h.shutdown()
            h.server_close()
        server.CONNECTORS, server.TFC_URL, wf = self.saved
        P._WF[:] = wf
        P.set_cache_dir(None)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def get(self, crate: str) -> tuple[int, str, bytes]:
        try:
            with urllib.request.urlopen(self.base + "/api/picture?crate=" + crate, timeout=20) as r:
                return r.status, r.headers.get("Content-Type", ""), r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Type", ""), e.read()

    def test_crate_serves_the_picture(self) -> None:
        code, ctype, data = self.get(CRATE)
        self.assertEqual((code, ctype, data), (200, "image/png", PNG))
        self.assertEqual(ASKED[-1], {"c": "5c7a0003", "p": "sub/leaf.roseimg/leaf.png"})
        self.assertEqual(self.get("crate.0123456789abcdef")[0], 200)  # case does not matter

    def test_unknown_crate_is_a_quiet_404(self) -> None:
        code, ctype, data = self.get("crate.FFFFFFFFFFFFFFFF")
        self.assertEqual(code, 404)
        self.assertFalse(json.loads(data)["ok"])
        self.assertEqual(ASKED, [])  # never guessed at the cabinet
        self.assertEqual(self.get("../../etc")[0], 404)

    def test_unknown_crates_answer_fast(self) -> None:
        import time
        self.get(CRATE)
        t = time.perf_counter()
        for i in range(10):
            self.assertEqual(self.get("crate.FFFFFFFFFFFFFF%02d" % i)[0], 404)
        self.assertLess((time.perf_counter() - t) / 10, 0.5)

    def test_cabinet_closed_is_502(self) -> None:
        server.TFC_URL = "http://127.0.0.1:9"
        code, _, data = self.get(CRATE)
        self.assertEqual(code, 502)
        self.assertTrue(json.loads(data).get("offline"))

    def test_zz_real_files_untouched(self) -> None:
        self.assertEqual({str(p): sha(p) for p in REAL}, BEFORE)


if __name__ == "__main__":
    unittest.main(verbosity=2)
