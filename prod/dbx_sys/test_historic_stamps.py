"""Historical TPS stamps (DBX_HISTORICSTAMPS 20261228).

Dates before 1970 are negative epoch seconds. They used to be refused with
"a stamp needs a when" and dropped on read. Scratch folders only.
"""
from __future__ import annotations

import datetime as dt
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "vendor" / "cabs"))

import rosedoc_cabs  # noqa: E402


def local_midnight(y: int, m: int, d: int) -> int:
    return int(time.mktime((y, m, d, 0, 0, 0, 0, 0, -1)))


class CleanStampsTests(unittest.TestCase):
    def test_negative_epoch_is_kept_on_write_and_read(self):
        at = local_midnight(1940, 7, 1)
        self.assertLess(at, 0)
        rows, err = rosedoc_cabs._clean_stamps([{"title": "Bridge opened", "at": at, "grain": "day"}])
        self.assertEqual(err, "")
        self.assertEqual(rows[0]["at"], at)
        out = rosedoc_cabs._stamps_out({"stamps": rows})
        self.assertEqual([r["at"] for r in out], [at])

    def test_zero_and_missing_still_need_a_when(self):
        for bad in (0, None, "", "soon"):
            rows, err = rosedoc_cabs._clean_stamps([{"title": "x", "at": bad}])
            self.assertEqual(err, "a stamp needs a when", bad)
        self.assertEqual(rosedoc_cabs._stamps_out({"stamps": [{"title": "x", "at": 0}]}), [])


class CliStampTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.env = dict(os.environ, DBX_STORE=str(base / "store"), DBX_DECKS_HOME=str(base / "decks"))
        (base / "store").mkdir()
        (base / "decks").mkdir()
        self.dbx("newdeck", "--name", "Scratch")
        self.dbx("new", "", "--title", "Bridge")
        found = json.loads(self.dbx("find", "Bridge", "--json").stdout)
        self.crate = found[0]["crate"]

    def tearDown(self):
        self.tmp.cleanup()

    def dbx(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, str(ROOT / "dbx.py"), "--no-focus", *args],
                              env=self.env, capture_output=True, text=True)

    def stamps(self) -> dict[str, int]:
        shown = json.loads(self.dbx("show", self.crate, "--json").stdout)
        view = shown.get("cabinet") or shown.get("view") or shown
        rows = view.get("tps") or []
        if isinstance(rows, dict):
            rows = rows.get("stamps") or []
        return {r["title"]: int(r["at"]) for r in rows}

    def test_historical_dates_are_accepted(self):
        for title, day, ymd in (
            ("opened 1940", "1940-07-01", (1940, 7, 1)),
            ("last day 1969", "1969-12-31", (1969, 12, 31)),
            ("year one", "0001-01-01", (1, 1, 1)),
            ("far future", "9999-12-31", (9999, 12, 31)),
            ("modern", "1999-07-01", (1999, 7, 1)),
        ):
            r = self.dbx("stamp", self.crate, "--title", title, "--at", day, "--grain", "day")
            self.assertEqual(r.returncode, 0, r.stderr)
        got = self.stamps()
        for title, ymd in (("opened 1940", (1940, 7, 1)), ("last day 1969", (1969, 12, 31)),
                           ("year one", (1, 1, 1)), ("far future", (9999, 12, 31)), ("modern", (1999, 7, 1))):
            self.assertEqual(got.get(title), local_midnight(*ymd), title)
        text = self.dbx("show", self.crate).stdout
        self.assertIn("opened 1940 @ 1940-07-01 00:00", text)

    def test_negative_epoch_seconds_are_accepted(self):
        at = local_midnight(1940, 7, 1)
        r = self.dbx("stamp", self.crate, "--title", "epoch", "--at", str(at))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.stamps().get("epoch"), at)

    def test_bad_dates_are_refused(self):
        for bad in ("1940-13-01", "1940-02-30", "soon", "0", "0000-01-01"):
            r = self.dbx("stamp", self.crate, "--title", "bad", "--at", bad)
            self.assertEqual(r.returncode, 2, bad)
        self.assertNotIn("bad", self.stamps())

    def test_local_midnight_matches_mktime(self):
        spec = importlib.util.spec_from_file_location("dbx_cli", ROOT / "dbx.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        for y in range(1, 10000, 11):
            for m, d in ((1, 1), (3, 10), (7, 1), (11, 3)):
                self.assertEqual(mod._local_midnight(y, m, d), local_midnight(y, m, d), (y, m, d))


if __name__ == "__main__":
    unittest.main()
