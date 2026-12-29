"""Ordinary cards, sibling files, refusals and round trips. Scratch data only."""
from __future__ import annotations

import copy
import json
import random
import unittest
from pathlib import Path
from unittest import mock

import test_meta_roundtrip as base
from test_meta_roundtrip import C, ROOT, load, yaml

ORDINARY = """---
# card heading
io: # librarian
  custom: keep this
  fields:
  - type: textbox
    label: Summary
    value: |-
      first line

      # this is text, not a comment
      last line
  - type: textbox
    label: Folded
    value: >-
      folded one
      folded two
  - type: input
    label: Quoted
    value: 'it''s a "quote": yes' # trailing comment
  - type: input
    label: Continued
    value: plain
      continuation
  - type: input
    label: Number
    value: 12
  - type: custom-kind
    label: Other
    value: false
    extra: [one, two]
ab:
  fields: []
tps:
  eras: [early, late]
  stamps:
  - id: s1
    title: created
    at: 1700000000
    grain: day
    color: rose
  - undated entry
"custom: section":
  nested:
    - - one
      - two
    - {a: 1, b: [3, 4]}
empty_values: [null, '', 0, false]
...
# card footer
"""


def field(label="Added", value="new"):
    return {"type": "input", "label": label, "value": value}


class OrdinaryCardTests(base.RoundTripBase):
    def test_adding_fields_keeps_every_other_value_and_comment(self):
        for eol in ("\n", "\r\n"):
            for bom in (b"", b"\xef\xbb\xbf"):
                with self.subTest(eol=repr(eol), bom=bool(bom)):
                    raw = bom + ORDINARY.replace("\n", eol).encode("utf-8")
                    self.put("meta.yaml", raw)
                    before = yaml.safe_load(raw.decode("utf-8-sig"))
                    current = C.read_cabinets(self.card)
                    r = C.write_cabinets(self.card, {"io": {"fields": current["io"]["fields"] + [field()]}})
                    self.assertTrue(r["ok"], r)
                    after_raw = self.get()
                    after = yaml.safe_load(after_raw.decode("utf-8-sig"))
                    self.assertEqual(after["io"]["fields"].pop(), field())
                    self.assertEqual(after, before)
                    self.assertTrue(after_raw.startswith(bom))
                    text = after_raw.decode("utf-8-sig")
                    # Everything original remains, byte for byte.
                    added = [ln for ln in text.splitlines(keepends=True)]
                    original_lines = raw.decode("utf-8-sig").splitlines(keepends=True)
                    if eol == "\r\n":
                        self.assertNotIn("\n", text.replace("\r\n", ""))
                    for comment in ("# card heading", "# librarian", "# trailing comment", "# card footer", "---", "..."):
                        self.assertIn(comment, text)
                    it = iter(added)
                    self.assertTrue(all(any(line == x for x in it) for line in original_lines))

    def test_edit_and_remove_only_the_requested_field(self):
        self.put("meta.yaml", ORDINARY.replace("---\n# card heading", "# card heading").replace("...\n# card footer\n", ""))
        before = load(self.card / "meta.yaml")
        self.cli("field", self.card.name, "--house", "io", "--label", "Quoted", "--value", "changed")
        expected = copy.deepcopy(before)
        expected["io"]["fields"][2]["value"] = "changed"
        self.assertEqual(load(self.card / "meta.yaml"), expected)
        self.cli("field", self.card.name, "--house", "io", "--label", "Other", "--remove")
        expected["io"]["fields"].pop()
        self.assertEqual(load(self.card / "meta.yaml"), expected)

    def test_window_edit_and_rename_keep_extra_field_keys(self):
        self.put("meta.yaml", "io:\n  fields:\n    - type: input\n      label: One\n      value: a\n      color: blue\n"
                 "    - type: input\n      label: Two\n      value: b\n")
        self.ok_window(body={"io": {"fields": [
            {"type": "input", "label": "Renamed", "value": "a"},
            {"type": "input", "label": "Two", "value": "b"}]}})
        rows = load(self.card / "meta.yaml")["io"]["fields"]
        self.assertEqual(rows[0], {"type": "input", "label": "Renamed", "value": "a", "color": "blue"})

    def test_stamps_keep_extras_hidden_entries_and_allow_removal(self):
        self.put("meta.yaml", ORDINARY)
        self.cli("stamp", self.card.name, "--title", "new stamp", "--at", "2026-12-28")
        data = load(self.card / "meta.yaml")
        self.assertEqual(data["tps"]["stamps"][0]["color"], "rose")
        self.assertIn("undated entry", data["tps"]["stamps"])
        self.cli("stamp", self.card.name, "--title", "new stamp", "--remove")
        self.assertEqual(load(self.card / "meta.yaml"), yaml.safe_load(ORDINARY))

    def test_diary_stamp_can_be_edited_in_the_window(self):
        self.put("meta.yaml", base.CONVERTED)
        self.ok_window(edit={"tps": {"replace_stamp": {"title": "Late night"}}})
        rows = load(self.card / "meta.yaml")["tps"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["title"], "Late night")
        self.assertEqual(rows[0]["at"], "2026-12-27")
        self.assertTrue(rows[0]["id"])

    def test_unexpected_sections_refuse_or_remain_untouched(self):
        for section in ("io: [one, two]\n", "io: just text\n", "io:\n  fields: just text\n"):
            with self.subTest(section=section):
                self.put("meta.yaml", section)
                r = self.cli("field", self.card.name, "--house", "io", "--label", "x", "--value", "y", ok=False)
                self.assertNotEqual(r.returncode, 0)
                self.assertIn("Scratch night", r.stdout + r.stderr)
                self.assertEqual(self.get(), section.encode())
                self.ok_window(body={"io": {"fields": []}, "dx": {"fields": [field()]}})
                self.assertTrue(self.get().decode().startswith(section))

    def test_unreadable_files_refuse_every_write_and_stay_identical(self):
        bad = [
            b"io:\n  fields: [\n",
            b"io: {}\nio: {fields: []}\n",
            b"- a list\n- not a card\n",
            b"io: \xff\xfe\n",
            b"a: &x {fields: []}\nio: *x\n",
            b"io: {}\n---\nab: {}\n",
            b"!!python/object:bad {}\n",
            b"io:\n\tfields: []\n",
        ]
        for raw in bad:
            for house in ("cli", "window"):
                with self.subTest(raw=raw, via=house):
                    self.put("meta.yaml", raw)
                    cu = self.get("cu-tags.yaml")
                    if house == "cli":
                        r = self.cli("field", self.card.name, "--house", "io", "--label", "x", "--value", "y", ok=False)
                        self.assertNotEqual(r.returncode, 0)
                        message = r.stdout + r.stderr
                    else:
                        r = self.window(body={"io": {"fields": [field()]},
                                              "cu": {"thoughts": [{"id": "p", "leaf": "p", "at": 1700000000}]}})
                        self.assertEqual(r["code"], 400, r)
                        message = r["result"]["error"]
                    self.assertIn("Scratch night", message)
                    self.assertIn("Nothing was saved", message)
                    self.assertEqual(self.get(), raw)
                    self.assertEqual(self.get("cu-tags.yaml"), cu)
                    self.assertFalse(list(self.card.glob("*.tmp-*")))

    def test_unrelated_bad_sibling_does_not_block_a_write(self):
        self.put("cu-tags.yaml", "broken: [\n")
        self.cli("field", self.card.name, "--house", "dx", "--label", "x", "--value", "y")
        self.assertEqual(self.get("cu-tags.yaml"), b"broken: [\n")

    def test_noop_save_does_not_create_or_change_files(self):
        self.put("meta.yaml", ORDINARY)
        current = C.read_cabinets(self.card)
        r = C.write_cabinets(self.card, {"io": {"fields": current["io"]["fields"]},
                                        "tps": {"stamps": current["tps"]["stamps"]}})
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.get(), ORDINARY.encode())

    def test_new_and_empty_files_still_work(self):
        for raw in (None, b"", b"# only a comment\n", b"{}\n", b"io:\n"):
            with self.subTest(raw=raw):
                path = self.card / "meta.yaml"
                if raw is None:
                    path.unlink(missing_ok=True)
                else:
                    self.put("meta.yaml", raw)
                r = C.write_cabinets(self.card, {"io": {"fields": [field()]}})
                self.assertTrue(r["ok"], r)
                self.assertEqual(load(path)["io"]["fields"], [field()])

    def test_external_change_before_replace_is_refused(self):
        path = self.card / "meta.yaml"
        original = path.read_bytes()
        prepared = C._exact("io: {}\n", original)
        path.write_bytes(b"ab: {}\n")
        with self.assertRaises(ValueError):
            C._atomic(path, prepared)
        self.assertEqual(path.read_bytes(), b"ab: {}\n")
        self.assertFalse(list(self.card.glob("*.tmp-*")))

    def test_failed_atomic_replace_keeps_original(self):
        path = self.card / "meta.yaml"
        original = path.read_bytes()
        with mock.patch.object(C.os, "replace", side_effect=OSError("disk error")):
            with self.assertRaises(OSError):
                C.write_cabinets(self.card, {"io": {"fields": [field()]}})
        self.assertEqual(path.read_bytes(), original)
        self.assertFalse(list(self.card.glob("*.tmp-*")))


    def test_editing_value_keeps_its_inline_comment_in_place(self):
        original = """# card heading
io:
  fields:
  - type: textbox
    label: Summary
    value: >-
      A folded first line
      and a second line.
  - type: input
    label: Status
    value: 'draft' # status comment
custom_section: # another app
  date: 2026-12-27
  flag: yes
"""
        self.put("meta.yaml", original)
        self.ok_window(edit={"io": {"set": ["Status", "changed"]}})
        self.assertEqual(self.get().decode(), original.replace("'draft'", "changed"))

class SiblingFileTests(base.RoundTripBase):
    CU = """# pin heading
next: 4
tags: ['#moon', '#stars']  # diary tags
thoughts:
  - id: first
    leaf: first
    at: 1700000000
    note: |
      own note
      second line
  - unrecognised pin
  - {id: undated, leaf: undated, at: 0}
threads:
  - id: t1
    at: 1700000000
    from: first
    rel: knows
    to: second
    weight: 3
"""

    NOTES = """---
# note heading
note_id: n-io.1111
house: io
title: 'First note' # title comment
date: 1700000000
custom: {a: [1, 2]}
mood: >
  calm and
  quiet
---
First body.
=====
---
note_id: n-xx.2222
house: unknown-house
title: Hidden note
---
Keep me.
"""

    def test_pins_threads_and_hashtags_keep_cu_data(self):
        for eol in ("\n", "\r\n"):
            with self.subTest(eol=repr(eol)):
                raw = self.CU.replace("\n", eol).encode()
                self.put("cu-tags.yaml", raw)
                before = yaml.safe_load(self.CU)
                self.cli("pin", self.card.name, "rose")
                self.cli("write", self.card.name, "--append", "tagged #second")
                self.cli("thread", self.card.name, "--from", "second", "--rel", "knows", "--to", "third")
                after = load(self.card / "cu-tags.yaml")
                self.assertEqual(after["thoughts"][:3], before["thoughts"])
                self.assertEqual([t["leaf"] for t in after["thoughts"][3:]], ["rose", "second"])
                self.assertEqual(after["threads"][0], before["threads"][0])
                self.assertEqual(len(after["threads"]), 2)
                self.assertEqual(after["tags"], before["tags"])
                self.assertIn(b"# pin heading", self.get("cu-tags.yaml"))
                self.cli("pin", self.card.name, "rose", "--remove")
                self.cli("pin", self.card.name, "second", "--remove")
                self.cli("thread", self.card.name, "--from", "second", "--rel", "knows", "--to", "third", "--remove")
                after = load(self.card / "cu-tags.yaml")
                self.assertEqual(after["thoughts"], before["thoughts"])
                self.assertEqual(after["threads"], before["threads"])
                if eol == "\r\n":
                    self.assertNotIn(b"\n", self.get("cu-tags.yaml").replace(b"\r\n", b""))

    def test_bad_cu_file_is_refused(self):
        for raw in (b"thoughts: [broken\n", b"- list\n", b"thoughts: not a list\n"):
            with self.subTest(raw=raw):
                self.put("cu-tags.yaml", raw)
                r = self.cli("pin", self.card.name, "rose", ok=False)
                self.assertNotEqual(r.returncode, 0)
                self.assertIn("Scratch night", r.stdout + r.stderr)
                self.assertEqual(self.get("cu-tags.yaml"), raw)
                r = C.add_missing_pins(self.card, ["rose"])
                self.assertFalse(r["ok"])
                self.assertEqual(self.get("cu-tags.yaml"), raw)

    def test_cabinet_notes_keep_other_notes_and_comments(self):
        for eol in ("\n", "\r\n"):
            with self.subTest(eol=repr(eol)):
                raw = self.NOTES.replace("\n", eol).encode()
                self.put("cabinet.notes", raw)
                self.cli("note", self.card.name, "--house", "ab", "--title", "Second", "--body", "two\n=====\nthree")
                after = self.get("cabinet.notes")
                self.assertTrue(after.startswith(raw), after.decode())
                notes = C.read_cabinets(self.card)["notes"]
                self.assertEqual([n["title"] for n in notes], ["First note", "Second"])
                self.assertEqual(notes[1]["body"], "two\n=====\nthree")

                notes[0] = {**notes[0], "title": "Renamed", "body": "Changed body"}
                r = C.write_cabinets(self.card, {"notes": notes})
                self.assertTrue(r["ok"], r)
                text = self.get("cabinet.notes").decode().replace("\r\n", "\n")
                self.assertIn("# note heading", text)
                parsed = C.parse_notes_full(text)
                self.assertEqual(parsed[0]["title"], "Renamed")
                self.assertEqual(parsed[0]["body"], "Changed body")
                self.assertEqual(parsed[0]["custom"], {"a": [1, 2]})
                self.assertEqual(parsed[0]["mood"], "calm and quiet\n")
                self.assertEqual(parsed[1]["title"], "Hidden note")

                r = C.write_cabinets(self.card, {"notes": [parsed[2]]})
                self.assertTrue(r["ok"], r)
                self.assertEqual([n["title"] for n in C.parse_notes_full(self.get("cabinet.notes").decode())],
                                 ["Second", "Hidden note"])

    def test_unreadable_cabinet_notes_refuse_without_partial_write(self):
        for raw in (b"plain text without a header\n", b"---\nhouse: io\ntitle: [broken\n---\nbody\n"):
            with self.subTest(raw=raw):
                self.put("cabinet.notes", raw)
                meta = self.get()
                r = self.window(body={"io": {"fields": [field()]},
                                      "notes": [{"house": "io", "title": "New", "body": "x"}]})
                self.assertEqual(r["code"], 400, r)
                self.assertIn("Scratch night", r["result"]["error"])
                self.assertEqual(self.get("cabinet.notes"), raw)
                self.assertEqual(self.get(), meta)

    def chip_setup(self):
        import notechips
        root = self.deck
        blot = self.tmp / "blotters"
        patch = mock.patch.object(notechips, "blotters", return_value=blot)
        patch.start()
        self.addCleanup(patch.stop)
        saved = notechips.save(root, self.card, {"house": "io", "title": "Chip note", "body": "hello"}, None)
        master = next(blot.rglob("*.chip"))
        carbon = next((self.card / "notes").glob("*.chip"))
        return notechips, root, saved, master, carbon

    def test_chips_keep_unknown_fields_and_comments(self):
        nc, root, saved, master, carbon = self.chip_setup()
        data = yaml.safe_load(master.read_text())
        data["custom"] = {"lines": "one\ntwo\n"}
        data["threads"] = [{"rel": "sees", "word": "moon", "color": "red"}]
        data["pins"] = ["one", {"unexpected": "pin"}]
        n = nc.norm(data)
        data["hash"] = nc.content_hash(n)
        text = "# chip comment\n" + yaml.safe_dump(data, sort_keys=False, allow_unicode=True)
        for p in (master, carbon):
            p.write_text(text, encoding="utf-8")
        nc.read_doc(root, self.card)
        self.assertEqual(master.read_text(), text)
        nc.save(root, self.card, {"id": saved["id"], "title": "Renamed chip"}, None)
        for p in list(master.parent.glob("*.chip")) + list(carbon.parent.glob("*.chip")):
            got = yaml.safe_load(p.read_text())
            self.assertEqual(got["title"], "Renamed chip")
            self.assertEqual(got["custom"], data["custom"])
            self.assertEqual(got["threads"], data["threads"])
            self.assertEqual(got["pins"], data["pins"])
            self.assertIn("# chip comment", p.read_text())

    def test_ambiguous_chip_refuses_edit(self):
        nc, root, saved, master, carbon = self.chip_setup()
        raw = master.read_bytes() + b"custom: one\ncustom: two\n"
        master.write_bytes(raw)
        carbon.write_bytes(raw)
        with self.assertRaises(ValueError) as cm:
            nc.save(root, self.card, {"id": saved["id"], "title": "Changed"}, None)
        self.assertIn("Scratch night", str(cm.exception))
        self.assertEqual(master.read_bytes(), raw)
        self.assertEqual(carbon.read_bytes(), raw)


    def test_reading_unsafe_chip_without_crate_shows_it_and_writes_nothing(self):
        nc, root, saved, master, carbon = self.chip_setup()
        data = yaml.safe_load(master.read_text())
        data["crate"] = ""
        data["body"] = "Read me as written"
        plain = "# hand-written note\r\n" + yaml.safe_dump(data, sort_keys=False).replace("\n", "\r\n")
        variants = {
            "duplicate keys": plain + "custom: one\r\ncustom: two\r\n",
            "anchors": plain + "custom: &shared [one, two]\r\nalso: *shared\r\n",
        }

        def snapshot():
            return {str(p.relative_to(self.tmp)): p.read_bytes()
                    for folder in (self.deck, self.tmp / "blotters")
                    for p in folder.rglob("*") if p.is_file()}

        for name, text in variants.items():
            for layout in ("both", "different carbon"):
                with self.subTest(name=name, layout=layout):
                    master.write_bytes(text.encode("utf-8"))
                    if layout == "different carbon":
                        carbon.write_bytes(plain.encode("utf-8"))
                    else:
                        carbon.write_bytes(text.encode("utf-8"))
                    before = snapshot()
                    notes, warnings = nc.read_doc(root, self.card)
                    self.assertEqual(snapshot(), before)
                    shown = next(n for n in notes if n["id"] == saved["id"])
                    self.assertEqual(shown["title"], "Chip note")
                    self.assertEqual(shown["body"].strip(), "Read me as written")
                    self.assertEqual(shown["crate"], "")
                    self.assertTrue(warnings)


    def test_chip_edits_keep_crlf_and_bom(self):
        nc, root, saved, master, carbon = self.chip_setup()
        for bom in (b"", b"\xef\xbb\xbf"):
            for eol in ("\n", "\r\n"):
                with self.subTest(bom=bool(bom), eol=repr(eol)):
                    master = nc.find_master(root, saved["id"])
                    carbon = nc._carbons(self.card)[saved["id"]]
                    text = master.read_bytes().decode("utf-8-sig").replace("\r\n", "\n")
                    raw = bom + text.replace("\n", eol).encode("utf-8")
                    master.write_bytes(raw)
                    carbon.write_bytes(raw)
                    nc.read_doc(root, self.card)
                    nc.save(root, self.card, {"id": saved["id"],
                            "body": "Edited " + str(len(bom)) + repr(eol)}, None)
                    nc.save(root, self.card, {"id": saved["id"],
                            "title": "Renamed " + str(len(bom)) + ("windows" if eol == "\r\n" else "unix")}, None)
                    for path in (nc.find_master(root, saved["id"]), nc._carbons(self.card)[saved["id"]]):
                        got = path.read_bytes()
                        self.assertEqual(got.startswith(b"\xef\xbb\xbf"), bool(bom))
                        self.assertIn(b"Edited", got)
                        if eol == "\r\n":
                            self.assertNotIn(b"\n", got.replace(b"\r\n", b""))
                        else:
                            self.assertNotIn(b"\r\n", got)


class RoundTripTests(base.RoundTripBase):
    """Many real-shaped files, including the repository's example cards."""

    def corpus(self):
        out = []
        for p in sorted((ROOT / "examples").rglob("meta.yaml")):
            out.append((p.parent.name, p.read_bytes()))
        out.extend([("old diary", base.OLD.encode()), ("diary", base.CONVERTED.encode()),
                    ("ordinary", ORDINARY.encode())])
        rng = random.Random(351)
        values = [
            "plain", "yes", "2026-12-27", "0012", "", "a: b", "#hash", "trailing ",
            "line one\nline two", "line one\nline two\n", "line one\n\nline two\n\n",
            "quote ' and \"double\"", "comma, [bracket] {brace}", "日本語 · 🌙",
            0, -12, 3.5, True, False, None, [], {}, [1, "two", None],
            [[1, 2], [3]], {"deep": {"list": [{"x": "y"}, "z"]}},
        ]
        for i in range(80):
            doc = {}
            for h in rng.sample(["io", "ab", "dx", "cu"], rng.randint(1, 4)):
                rows = []
                for j in range(rng.randint(0, 4)):
                    row = {"type": rng.choice(["input", "textbox"]), "label": f"{h} field {j}",
                           "value": copy.deepcopy(rng.choice(values))}
                    if rng.random() < .5:
                        row["extra"] = copy.deepcopy(rng.choice(values))
                    rows.append(row)
                doc[h] = {"fields": rows}
            stamp = {"id": f"s-{i}", "title": "created", "at": 1700000000 + i, "grain": "day"}
            doc["tps"] = [stamp] if i % 2 else {"stamps": [stamp]}
            doc["unknown"] = {f"key {k}": copy.deepcopy(rng.choice(values)) for k in range(3)}
            style = i % 5
            if style == 0:
                text = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, width=40)
            elif style == 1:
                text = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, indent=4,
                                      default_style=None, default_flow_style=None)
            elif style == 2:
                text = json.dumps(doc, ensure_ascii=False) + "\n"
                text = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True, default_flow_style=True, width=100000)
            elif style == 3:
                text = C.dump_yaml({k: v for k, v in doc.items() if k != "unknown"}) + "\n"
                doc.pop("unknown")
            else:
                text = "---\n" + yaml.safe_dump(doc, sort_keys=False, allow_unicode=True,
                                               default_style=None) + "...\n"
            text = f"# generated card {i}\n" + text
            if i % 3 == 0:
                text = text.replace("\n", "\r\n")
            out.append((f"generated {i}", text.encode("utf-8")))
        return out

    def test_round_trip_many_files(self):
        count = 0
        for name, raw in self.corpus():
            with self.subTest(file=name):
                self.put("meta.yaml", raw)
                before = yaml.safe_load(raw.decode())
                view = C.read_cabinets(self.card)
                r = C.write_cabinets(self.card, {
                    "ab": {"fields": list(view["ab"]["fields"]) + [field("Round trip", "one\ntwo")]},
                })
                self.assertTrue(r["ok"], r)
                after = yaml.safe_load(self.get().decode())
                expected = copy.deepcopy(before)
                expected.setdefault("ab", {}).setdefault("fields", []).append(field("Round trip", "one\ntwo"))
                self.assertEqual(after, expected)

                view = C.read_cabinets(self.card)
                r = C.write_cabinets(self.card, {
                    "tps": {"stamps": list(view["tps"]["stamps"]) + [
                        {"title": "added stamp", "at": 1800000000, "grain": "day"}]}})
                self.assertTrue(r["ok"], r)
                view = C.read_cabinets(self.card)
                ab = [f for f in view["ab"]["fields"] if f["label"] != "Round trip"]
                stamps = [s for s in view["tps"]["stamps"] if s["title"] != "added stamp"]
                r = C.write_cabinets(self.card, {"ab": {"fields": ab}, "tps": {"stamps": stamps}})
                self.assertTrue(r["ok"], r)
                final = yaml.safe_load(self.get().decode())
                restored = copy.deepcopy(before)
                # An added-then-emptied section may remain as an empty list.
                if "ab" not in restored and final.get("ab") == {"fields": []}:
                    restored["ab"] = {"fields": []}
                if "ab" in restored and "fields" not in restored["ab"] and final["ab"].get("fields") == []:
                    restored["ab"]["fields"] = []
                self.assertEqual(final, restored)
                if b"\r\n" in raw:
                    self.assertNotIn(b"\n", self.get().replace(b"\r\n", b""))
                first_comment = raw.decode().replace("\r\n", "\n").split("\n")[0]
                if first_comment.startswith("#"):
                    self.assertIn(first_comment, self.get().decode())
                count += 1
        self.assertGreaterEqual(count, 80)


if __name__ == "__main__":
    unittest.main()
