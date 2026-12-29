"""Writes to cabinet files keep everything they were not asked to change.

Diary fixtures are invented roseDIARY nights (old and converted formats), with
hand-written fields. Everything runs in scratch folders.
"""
from __future__ import annotations

import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE / "vendor" / "cabs"))
sys.path.append(str(HERE / "vendor" / "cabs" / "vendor"))

import rosedoc_cabs as C  # noqa: E402
import yaml  # noqa: E402

OLD = "---\n# a comment she wrote\nio:\n  fields:\n    diary.date: '2026-12-27'\n    diary.moon: Waning Gibbous\n    diary.moon_illum: 84%\n    diary.volume: vol-01-winter-2026\n    diary.volume_title: Winter 2026\n    diary.era: 2026 · Nightly\n    diary.page: '5'\n    diary.source: typed\n    diary.photos: '0'\n    diary.transcription: none\n    diary.prompt: none\n    diary.privacy: private · clasped\ntps: [{title: night, at: '2026-12-27', grain: day}]\nnote_block: |\n  first line\n  second line\n"
CONVERTED = "io:\n  fields:\n  - type: input\n    label: diary.date\n    value: '2026-12-27'\n  - type: input\n    label: diary.moon\n    value: Waning Gibbous\n  - type: input\n    label: diary.moon_illum\n    value: 84%\n  - type: input\n    label: diary.volume\n    value: vol-01-winter-2026\n  - type: input\n    label: diary.volume_title\n    value: Winter 2026\n  - type: input\n    label: diary.era\n    value: 2026 · Nightly\n  - type: input\n    label: diary.page\n    value: '5'\n  - type: input\n    label: diary.source\n    value: typed\n  - type: input\n    label: diary.photos\n    value: '0'\n  - type: input\n    label: diary.transcription\n    value: none\n  - type: input\n    label: diary.prompt\n    value: none\n  - type: input\n    label: diary.privacy\n    value: private · clasped\ntps:\n- title: night\n  at: '2026-12-27'\n  grain: day\nnote_block: 'first line\n\n  second line\n\n  '\n"

SERVER = r"""
import json, sys
sys.path.insert(0, sys.argv[1])
import server
for line in sys.stdin:
    req = json.loads(line)
    try:
        folder = server.card_folder("a", "night.rosedoc")
        view = server.cabs_lib.read_cabinets(folder, server._cabinet_root_of(folder))
        body = req.get("body") or {}
        if "edit" in req:
            for house, op in req["edit"].items():
                key = "stamps" if house == "tps" else "fields"
                rows = json.loads(json.dumps(view[house][key]))
                if "set" in op:
                    label, value = op["set"]
                    for row in rows:
                        if row.get("label") == label:
                            row["value"] = value
                if "replace_stamp" in op:
                    rows[0].update(op["replace_stamp"])
                if "append" in op:
                    rows.append(op["append"])
                body[house] = {key: rows}
            body["meta_sig"] = view["meta_sig"]
        code, result = server.save_cabinets({"d": "a", "p": "night.rosedoc", **body})
        out = {"code": code, "result": result}
    except Exception as e:
        out = {"code": 500, "result": {"ok": False, "error": repr(e)}}
    print(json.dumps(out, default=str), flush=True)
"""


def load(path):
    return yaml.safe_load(Path(path).read_bytes().decode("utf-8-sig"))


class RoundTripBase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="dbx-roundtrip-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.deck = self.tmp / "deck"
        self.card = self.deck / "night.rosedoc"
        self.card.mkdir(parents=True)
        store = self.tmp / "store"
        store.mkdir()
        (store / "decks.yaml").write_text(
            "schema: cc.dbx.decks.v1\nsku: cc.dbx\ndecks:\n  - id: a\n    name: Scratch\n"
            f"    path: {json.dumps(str(self.deck))}\n", encoding="utf-8")
        self.put("rosedoc.yaml", 'rosedoc: 1\ncrate: crate.00000000000000A1\ntitle: "Scratch night"\nkind: diary\n')
        self.put("file.md", '---\ntitle: "Scratch night"\n---\n\nScratch page.\n')
        self.put("cu-tags.yaml", "tags:\n- '#moon-waning'\n")
        self.put("cabinet.notes", "")
        self.put("meta.yaml", CONVERTED)
        self.env = dict(os.environ)
        for k in ("DBX_LAN_FILE", "DBX_HOST", "DBX_PORT", "MYPI_ROOT", "ROSEWOOD_MY_FILES_DIR", "ROSEWOOD_APP_DATA_DIR"):
            self.env.pop(k, None)
        self.env.update(DBX_STORE=str(store), DBX_DECKS_HOME=str(self.tmp / "decks"),
                        DBX_TFC_CONNECTORS=str(store / "connectors.yaml"),
                        DBX_TFC_URL="http://127.0.0.1:9", CAB_BAK_DIR=str(self.tmp / "bak"),
                        CAB_SUGGEST_FILE=str(self.tmp / "suggest.yaml"), PYTHONDONTWRITEBYTECODE="1")
        self.worker = None
        self.addCleanup(self.stop_worker)

    def stop_worker(self):
        if self.worker is not None:
            self.worker.stdin.close()
            try:
                self.worker.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.worker.kill()
                self.worker.wait()
            self.worker.stdout.close()
            self.worker = None

    def put(self, name, data):
        (self.card / name).write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))

    def get(self, name="meta.yaml"):
        return (self.card / name).read_bytes()

    def cli(self, *args, ok=True):
        p = subprocess.run([sys.executable, str(ROOT / "dbx.py"), "--no-focus", *args],
                           env=self.env, cwd=str(self.tmp), capture_output=True, text=True, timeout=60)
        if ok:
            self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        return p

    def window(self, body=None, edit=None):
        if self.worker is None:
            self.worker = subprocess.Popen([sys.executable, "-c", SERVER, str(HERE)], env=self.env,
                                           cwd=str(self.tmp), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                           stderr=subprocess.DEVNULL, text=True)
        req = {"body": body or {}}
        if edit is not None:
            req["edit"] = edit
        self.worker.stdin.write(json.dumps(req) + "\n")
        self.worker.stdin.flush()
        line = self.worker.stdout.readline()
        self.assertTrue(line, "server worker stopped")
        return json.loads(line)

    def ok_window(self, body=None, edit=None):
        r = self.window(body, edit)
        self.assertEqual(r["code"], 200, r)
        return r

    def action(self, name):
        """Run one everyday action; return None."""
        c = self.card.name
        if name == "field set":
            self.cli("field", c, "--house", "io", "--label", "diary.era", "--value", "changed")
        elif name == "field add":
            self.cli("field", c, "--house", "io", "--label", "my.label", "--value", "new")
        elif name == "note":
            self.cli("note", c, "--house", "io", "--title", "A note", "--body", "note body")
        elif name == "stamp":
            self.cli("stamp", c, "--title", "opened 1940", "--at", "1940-07-01", "--grain", "day")
        elif name == "write":
            self.cli("write", c, "--append", "more #hashtag")
        elif name == "pin":
            self.cli("pin", c, "rose")
        elif name == "window field":
            self.ok_window(edit={"io": {"set": ["diary.era", "changed"]}})
        elif name == "window add":
            self.ok_window(edit={"io": {"append": {"type": "input", "label": "my.label", "value": "new"}}})
        elif name == "window stamp":
            self.ok_window(edit={"tps": {"append": {"title": "opened 1940", "at": -931032000, "grain": "day"}}})
        else:
            raise AssertionError(name)


ALL_ACTIONS = ("field set", "field add", "note", "stamp", "write", "pin",
               "window field", "window add", "window stamp")


class DiaryTests(RoundTripBase):
    def check(self, original, io_action):
        for name in ALL_ACTIONS:
            with self.subTest(action=name):
                self.put("meta.yaml", original)
                before = yaml.safe_load(original)
                self.action(name)
                after = load(self.card / "meta.yaml")
                self.assertEqual(after["note_block"], before["note_block"])
                # Every original field survives.
                if isinstance(before["io"]["fields"], dict):
                    got = after["io"]["fields"]
                    if isinstance(got, list):
                        got = {f["label"]: f.get("value") for f in got}
                    for k, v in before["io"]["fields"].items():
                        self.assertIn(k, got)
                        if k == "diary.era" and name in io_action:
                            self.assertEqual(got[k], "changed")
                        else:
                            self.assertEqual(got[k], v)
                    if name in ("field add", "window add"):
                        self.assertEqual(got["my.label"], "new")
                else:
                    got = {f["label"]: f for f in after["io"]["fields"]}
                    for f in before["io"]["fields"]:
                        self.assertIn(f["label"], got)
                        if f["label"] == "diary.era" and name in io_action:
                            self.assertEqual(got[f["label"]]["value"], "changed")
                        else:
                            self.assertEqual(got[f["label"]], f)
                stamps = after["tps"] if isinstance(after["tps"], list) else after["tps"]["stamps"]
                self.assertEqual(stamps[0], before["tps"][0])
                if name in ("stamp", "window stamp"):
                    self.assertIsInstance(after["tps"], list)
                    self.assertEqual([s["title"] for s in stamps], ["night", "opened 1940"])
                else:
                    self.assertEqual(after["tps"], before["tps"])
                if name in ("note", "write", "pin"):
                    self.assertEqual(self.get(), original.encode("utf-8"))

    def test_converted_night(self):
        self.check(CONVERTED, ("field set", "window field"))

    def test_old_format_night(self):
        self.check(OLD, ("field set", "window field"))


class StampIdTests(RoundTripBase):
    def test_new_stamp_gets_unique_id_after_rename_and_redate(self):
        self.put("meta.yaml", "tps:\n  stamps: []\n")
        self.ok_window(edit={"tps": {"append": {"title": "opened 1940", "at": -931032000, "grain": "day"}}})
        first = load(self.card / "meta.yaml")["tps"]["stamps"][0]["id"]
        self.assertEqual(first, "opened-1940--931032000")
        self.ok_window(edit={"tps": {"replace_stamp": {"title": "Bridge renamed", "at": 1700000000}}})
        self.cli("stamp", self.card.name, "--title", "opened 1940", "--at", str(-931032000), "--grain", "day")
        rows = load(self.card / "meta.yaml")["tps"]["stamps"]
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["id"], first)
        self.assertNotEqual(rows[1]["id"], first)
        self.ok_window(edit={"tps": {"append": {"title": "opened 1940", "at": -931032000, "grain": "day"}}})
        ids = [s["id"] for s in load(self.card / "meta.yaml")["tps"]["stamps"]]
        self.assertEqual(len(set(ids)), 3, ids)
        self.ok_window(edit={"tps": {"replace_stamp": {"title": "Only the first"}}})
        rows = load(self.card / "meta.yaml")["tps"]["stamps"]
        self.assertEqual([s["title"] for s in rows], ["Only the first", "opened 1940", "opened 1940"])

    def test_existing_duplicate_ids_are_not_rewritten(self):
        self.put("meta.yaml", "tps:\n  stamps:\n"
                 "    - {id: x-1, title: x, at: 1, grain: day}\n"
                 "    - {id: x-1, title: y, at: 2, grain: day}\n")
        self.cli("stamp", self.card.name, "--title", "x", "--at", "1", "--grain", "day")
        ids = [s["id"] for s in load(self.card / "meta.yaml")["tps"]["stamps"]]
        self.assertEqual(ids[:2], ["x-1", "x-1"])
        self.assertNotIn(ids[2], ids[:2])

    def test_long_titles_and_new_stamps_in_one_save(self):
        title = "a" * 120
        self.put("meta.yaml", "tps:\n  stamps: []\n")
        row = {"title": title, "at": 1700000000, "grain": "day"}
        self.ok_window(body={"tps": {"stamps": [dict(row), dict(row)]}})
        ids = [s["id"] for s in load(self.card / "meta.yaml")["tps"]["stamps"]]
        self.assertEqual(len(set(ids)), 2)
        self.assertTrue(all(len(i) <= 80 for i in ids))


if __name__ == "__main__":
    unittest.main()
