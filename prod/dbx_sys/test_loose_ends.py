# Loose ends: CU threads and explicit metadata links. Scratch store only.
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROM = HERE.parents[1]

PROBE = """
import json, sys
sys.path.insert(0, sys.argv[1])
import server
print(json.dumps({"api": server.loose_ends(sys.argv[2]),
                  "wiki": server.wiki_index(sys.argv[2])["loose"] if sys.argv[2] else None}))
"""


class LooseEndsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="dbx-loose-ends-"))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.store = self.tmp / "store"
        self.store.mkdir()
        self.env = dict(os.environ)
        for k in ("DBX_LAN_FILE", "DBX_HOST", "DBX_PORT", "MYPI_ROOT", "ROSEWOOD_MY_FILES_DIR", "ROSEWOOD_APP_DATA_DIR"):
            self.env.pop(k, None)
        self.env.update(DBX_STORE=str(self.store), DBX_DECKS_HOME=str(self.tmp / "decks"),
                        DBX_TFC_CONNECTORS=str(self.store / "connectors.yaml"),
                        DBX_TFC_URL="http://127.0.0.1:9",
                        CAB_BAK_DIR=str(self.tmp / "bak"),
                        CAB_SUGGEST_FILE=str(self.tmp / "suggest.yaml"),
                        PYTHONDONTWRITEBYTECODE="1")
        self.decks = {}
        for did, name in (("a", "Alpha deck"), ("b", "Beta deck")):
            path = self.tmp / did
            path.mkdir()
            self.decks[did] = path
        decks = "schema: cc.dbx.decks.v1\nsku: cc.dbx\ndecks:\n"
        for did, path in self.decks.items():
            name = "Alpha deck" if did == "a" else "Beta deck"
            decks += f"  - id: {did}\n    name: {json.dumps(name)}\n    path: {json.dumps(str(path))}\n"
        (self.store / "decks.yaml").write_text(decks, encoding="utf-8")
        self.n = 0

    def card(self, title, threads=(), fields=(), deck="a", body="", folder=None):
        self.n += 1
        crate = "crate.%016X" % self.n
        d = self.decks[deck] / ((folder or title.lower().replace(" ", "-")) + ".rosedoc")
        d.mkdir(parents=True)
        (d / "rosedoc.yaml").write_text(f"rosedoc: 1\ncrate: {crate}\ntitle: {json.dumps(title)}\n", encoding="utf-8")
        (d / "file.md").write_text(f"---\ntitle: {json.dumps(title)}\nhouse: io\n---\n\n{body}\n", encoding="utf-8")
        cu = "next: 1\nthoughts: []\n"
        if threads:
            cu += "threads:\n"
            for i, to in enumerate(threads):
                cu += f'  - id: "t{i}"\n    at: 1\n    from: {crate}\n    rel: mentions\n    to: {json.dumps(to)}\n'
        (d / "cu-tags.yaml").write_text(cu, encoding="utf-8")
        meta = ""
        for h in ("io", "cu", "ab", "dx"):
            own = [f for f in fields if f[0] == h]
            if not own:
                continue
            meta += f"{h}:\n  fields:\n"
            for i, f in enumerate(own):
                kind = f[2] if len(f) > 2 else "input"
                meta += f"    - type: {kind}\n      label: field{i}\n      value: {json.dumps(f[1])}\n"
        (d / "meta.yaml").write_text(meta or "io:\n  fields: []\n", encoding="utf-8")
        return d

    def run_cmd(self, *args):
        p = subprocess.run([sys.executable, *args], env=self.env, cwd=str(ROM),
                           text=True, capture_output=True, timeout=60)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        return p.stdout

    def cli(self, *args):
        return self.run_cmd(str(ROM / "dbx.py"), "--no-focus", *args)

    def collect(self, did="a"):
        cli = json.loads(self.cli("loose-ends", "--deck", did, "--json"))
        probe = json.loads(self.run_cmd("-c", PROBE, str(HERE), did))
        api = probe["api"]
        self.assertEqual(probe["wiki"], {"called_for": api["called_for"], "single": api["single"]})
        for group in ("called_for", "single"):
            self.assertEqual(
                [(w["word"], w["source"], w["cards"]) for w in cli[group]],
                [(w["word"], w["source"], [f"{c['title']} ({c['deck_name']})" for c in w["cards"]]) for w in api[group]])
            for c, s in zip(cli[group], api[group]):
                self.assertEqual([r["sources"] for r in c["references"]], [r["sources"] for r in s["cards"]])
        return api

    def one(self, data, group, word):
        hits = [w for w in data[group] if w["word"].lower() == word.lower()]
        self.assertEqual(len(hits), 1, data)
        return hits[0]

    def test_metadata_only(self):
        self.card("First", fields=[("io", "[[Lighthouse keeper]]"), ("ab", "[[Old harbour|the harbour]]")])
        self.card("Second", fields=[("cu", "Morning, [[lighthouse   KEEPER]]"),
                                    ("dx", "See [[Textbox reference]] here.", "textbox")])
        data = self.collect()
        w = self.one(data, "called_for", "Lighthouse keeper")
        self.assertEqual(w["source"], "metadata")
        self.assertEqual(sorted(c["title"] for c in w["cards"]), ["First", "Second"])
        self.assertEqual(self.one(data, "single", "Old harbour")["source"], "metadata")
        self.assertEqual(self.one(data, "single", "Textbox reference")["source"], "metadata")
        self.assertEqual(len(data["called_for"]) + len(data["single"]), 3)
        self.assertIn("[metadata]", self.cli("loose-ends", "--deck", "a"))

    def test_thread_only_preserves_plain_metadata_and_body(self):
        self.card("First", threads=["Winter seeds"], fields=[("io", "Plain value, Another value")],
                  body="A page mention of [[Body only]].")
        data = self.collect()
        self.assertEqual(data["called_for"], [])
        self.assertEqual([w["word"] for w in data["single"]], ["Winter seeds"])
        self.assertEqual(data["single"][0]["source"], "thread")
        self.assertEqual([c["title"] for c in data["single"][0]["cards"]], ["First"])

    def test_both_sources_merge_and_count_distinct_cards(self):
        self.card("First", threads=["Moon garden"], fields=[("io", "[[Shared name]]")])
        self.card("Second", threads=["[[SHARED   NAME|alias]]"], fields=[("ab", "[[shared name]]")])
        self.card("Third", threads=["One card twice"], fields=[("io", "[[One card twice]], [[one card twice]]")])
        self.card("Fourth", fields=[("dx", "[[Shared name]]")])
        data = self.collect()
        w = self.one(data, "called_for", "Shared name")
        self.assertEqual(w["source"], "both")
        self.assertEqual(w["sources"], ["thread", "metadata"])
        self.assertEqual(sorted((c["title"], c["sources"]) for c in w["cards"]),
                         [("First", ["metadata"]), ("Fourth", ["metadata"]), ("Second", ["thread", "metadata"])])
        twice = self.one(data, "single", "One card twice")
        self.assertEqual(twice["source"], "both")
        self.assertEqual(len(twice["cards"]), 1)
        self.assertIn("[thread + metadata]", self.cli("loose-ends", "--deck", "a"))

    def test_cross_source_references_make_called_for(self):
        self.card("First", threads=["Bridge crossing"])
        self.card("Second", fields=[("io", "[[BRIDGE  crossing]]")])
        w = self.one(self.collect(), "called_for", "Bridge crossing")
        self.assertEqual(w["source"], "both")
        self.assertEqual(len(w["cards"]), 2)

    def test_resolved_links_and_crate_ids_do_not_count(self):
        self.card("First", threads=["existing"], fields=[
            ("io", "[[Existing card]], [[EXISTING   CARD|alias]], [[other-name]], [[Other name]]"),
            ("cu", "[[crate.1111111111111111]], [[2222222222222222]], [[ ]]")])
        self.assertEqual(len(self.collect()["single"]), 4)
        self.card("Existing card", deck="b")
        self.card("Renamed", deck="b", folder="other-name")
        data = self.collect()
        self.assertEqual([w["word"] for w in data["single"]], ["existing"])
        self.card("Third", threads=["[[Existing card]]", "[[Going to exist]]"], fields=[("io", "[[Going to exist]]")])
        data = self.collect()
        self.assertNotIn("Existing card", [w["word"] for w in data["called_for"] + data["single"]])
        self.one(data, "single", "Going to exist")
        self.card("Going to exist")
        data = self.collect()
        self.assertEqual([w["word"] for w in data["called_for"] + data["single"]], ["existing"])

    def test_deck_filter_and_trash(self):
        self.card("First", fields=[("io", "[[Across decks]]")])
        self.card("Second", threads=["across decks"], deck="b")
        trashed = self.decks["a"] / "_trash"
        trashed.mkdir()
        d = self.card("Deleted", fields=[("io", "[[Trashed reference]]")])
        d.rename(trashed / d.name)
        self.assertEqual(self.collect("a")["called_for"], [])
        both = json.loads(self.cli("loose-ends", "--deck", "a", "--deck", "b", "--json"))
        self.assertEqual([w["word"] for w in both["called_for"]], ["Across decks"])
        self.assertEqual(both["single"], [])
        self.assertEqual(both["called_for"][0]["source"], "both")

    def test_help_describes_both_sources(self):
        for args in (("--help",), ("loose-ends", "--help")):
            text = self.run_cmd(str(ROM / "dbx.py"), *args)
            self.assertIn("metadata", text)
            self.assertIn("[[links]]", text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
