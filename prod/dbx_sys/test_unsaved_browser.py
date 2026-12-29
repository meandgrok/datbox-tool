"""Refused field edits and unsaved page edits in a real browser. Scratch data only."""
from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

NORMAL = """io:
  fields:
  - type: input
    label: mood
    value: calm
"""
DUP = NORMAL + "duplicate: one\nduplicate: two\n"
ANCHOR = NORMAL + "first: &shared one\nsecond: *shared\n"
ROUTES = ("card", "deck", "bin", "new", "reload", "close")


@unittest.skipIf(sync_playwright is None, "Playwright is not installed")
class UnsavedBrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="dbx-unsaved-"))
        cls.addClassCleanup(shutil.rmtree, cls.tmp, True)
        for name in ("home", "store", "deck/Shelf", "other"):
            (cls.tmp / name).mkdir(parents=True)
        cls.alpha = cls.tmp / "deck" / "alpha.rosedoc"
        cards = [
            (cls.alpha, "Alpha card", 1),
            (cls.tmp / "deck/bravo.rosedoc", "Bravo card", 2),
            (cls.tmp / "deck/charlie.rosedoc", "Charlie card", 3),
            (cls.tmp / "other/delta.rosedoc", "Delta card", 4),
        ]
        for folder, title, n in cards:
            folder.mkdir()
            (folder / "rosedoc.yaml").write_text(
                f'rosedoc: 1\ncrate: crate.{n:016X}\ntitle: "{title}"\nkind: note\n')
            (folder / "file.md").write_text(f'---\ntitle: "{title}"\n---\nOriginal page.\n')
            (folder / "meta.yaml").write_text(NORMAL)
            (folder / "cu-tags.yaml").write_text("next: 1\nthoughts: []\n")
            (folder / "cabinet.notes").write_text("")
        (cls.tmp / "store/decks.yaml").write_text(
            "schema: cc.dbx.decks.v1\nsku: cc.dbx\ndecks:\n"
            f"  - id: a\n    name: UI\n    path: {json.dumps(str(cls.tmp / 'deck'))}\n"
            f"  - id: b\n    name: Other\n    path: {json.dumps(str(cls.tmp / 'other'))}\n")
        while True:
            with socket.socket() as s:
                s.bind(("127.0.0.1", 0))
                port = s.getsockname()[1]
            if port not in range(43186, 43190):
                break
        env = {k: v for k, v in os.environ.items()
               if not k.startswith(("DBX_", "CAB_", "MYPI_", "ROSEWOOD_"))}
        env.update(HOME=str(cls.tmp / "home"), DBX_HOST="127.0.0.1", DBX_PORT=str(port),
                   DBX_STORE=str(cls.tmp / "store"), DBX_DECKS_HOME=str(cls.tmp / "decks"),
                   DBX_TFC_CONNECTORS=str(cls.tmp / "store/connectors.yaml"),
                   DBX_TFC_URL="http://127.0.0.1:9", CAB_BAK_DIR=str(cls.tmp / "bak"),
                   CAB_SUGGEST_FILE=str(cls.tmp / "suggest.yaml"), PYTHONDONTWRITEBYTECODE="1")
        cls.proc = subprocess.Popen([sys.executable, str(HERE / "server.py")], cwd=str(cls.tmp),
                                    env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.addClassCleanup(cls.stop_server)
        for _ in range(100):
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    break
            except OSError:
                time.sleep(.1)
        cls.origin = f"http://127.0.0.1:{port}"
        cls.pw = sync_playwright().start()
        cls.addClassCleanup(cls.pw.stop)
        try:
            cls.browser = cls.pw.chromium.launch(headless=True)
        except Exception:
            if not Path("/usr/bin/google-chrome").exists():
                raise
            cls.browser = cls.pw.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome")
        cls.addClassCleanup(cls.browser.close)

    @classmethod
    def stop_server(cls):
        if cls.proc.poll() is None:
            cls.proc.terminate()
            try:
                cls.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                cls.proc.kill()
                cls.proc.wait()

    def setUp(self):
        (self.alpha / "meta.yaml").write_text(NORMAL)
        self.ctx = self.browser.new_context(viewport={"width": 1400, "height": 1000})
        self.addCleanup(self.ctx.close)
        self.pg = self.ctx.new_page()
        self.pg.set_default_timeout(5000)
        self.native = []
        self.accept_native = False

        def dialog(d):
            self.native.append(d.type)
            if self.accept_native:
                d.accept()
            else:
                d.dismiss()

        self.ctx.on("page", lambda p: p.on("dialog", dialog))
        self.pg.on("dialog", dialog)

    def open_alpha(self):
        # Reopening through the UI also avoids relying on reload while dirty.
        pg = self.pg
        self.accept_native = True
        pg.goto(self.origin + "/")
        if pg.url.startswith(self.origin):
            pg.reload()
        self.accept_native = False
        pg.wait_for_function("() => typeof st !== 'undefined' && st.decks && st.decks.length > 0")
        self.deck("a")
        pg.locator("#cols").get_by_text("Bravo card", exact=True).first.click()
        pg.wait_for_function("() => st.pick === 'bravo.rosedoc' && st.card")
        pg.locator("#cols").get_by_text("Alpha card", exact=True).first.click()
        pg.wait_for_function("() => st.pick === 'alpha.rosedoc' && st.card && st.cab")
        pg.wait_for_timeout(150)

    def deck(self, did):
        self.pg.locator("#deckbtn").click()
        self.pg.locator(f'#menu .d[data-id="{did}"]').click()

    def edit(self):
        self.pg.locator("#ce").click()
        self.pg.locator("#ebody").fill("Original page.\nUnsaved orange kite\n")

    def act(self, route):
        pg = self.pg
        if route == "card":
            pg.locator("#cols").get_by_text("Bravo card", exact=True).first.click()
        elif route == "deck":
            self.deck("b")
        elif route == "bin":
            pg.locator("#cols").get_by_text("Shelf", exact=True).first.click()
        elif route == "new":
            if not pg.locator("#newname").count():
                pg.locator("#luxnewcard").click()
            self.new_name = f"Created {time.time_ns()}"
            pg.locator("#newname").fill(self.new_name)
            pg.locator("#newname").press("Enter")
        elif route == "search":
            pg.locator("#luxq").fill("Bravo")
            pg.locator("#luxhits").get_by_text("Bravo card", exact=True).click()
        elif route == "back":
            pg.locator("#navback").click()
        elif route == "forward":
            pg.locator("#navfwd").click()
        elif route == "reload":
            try:
                pg.reload(timeout=3000)
            except Exception:
                if self.accept_native:
                    raise
        elif route == "close":
            pg.close(run_before_unload=True)
        time.sleep(.25)
        if not self.pg.is_closed():
            self.pg.wait_for_timeout(1)

    def prompts(self):
        return self.pg.locator("dialog[open]").all_inner_texts()

    def assert_left(self, route):
        pg = self.pg
        if route == "close":
            self.assertTrue(pg.is_closed())
            return
        if route == "reload":
            pg.wait_for_function("() => typeof st !== 'undefined' && !st.edit")
            self.assertEqual(pg.locator("#ebody").count(), 0)
            return
        self.assertEqual(self.prompts(), [])
        if route in ("card", "search", "back", "forward"):
            pg.wait_for_function("() => st.pick && st.pick !== 'alpha.rosedoc'")
        elif route == "deck":
            pg.wait_for_function("() => st.deck === 'b'")
        elif route == "bin":
            pg.wait_for_function("() => st.path.length === 1 && st.path[0] === 'Shelf'")
        elif route == "new":
            pg.wait_for_function("() => st.pick && st.pick.startsWith('created')")

    def prepare(self, route):
        self.open_alpha()
        if route == "forward":
            self.pg.locator("#cols").get_by_text("Charlie card", exact=True).first.click()
            self.pg.wait_for_function("() => st.pick === 'charlie.rosedoc' && st.card")
            self.pg.locator("#navback").click()
            self.pg.wait_for_function("() => st.pick === 'alpha.rosedoc' && st.card && st.cab")
            self.pg.wait_for_timeout(150)

    def decide(self, route, leave):
        pg = self.pg
        if route in ("reload", "close"):
            return
        prompts = self.prompts()
        self.assertEqual(len(prompts), 1, prompts)
        pg.locator("dialog[open]").get_by_role(
            "button", name="Drop edits" if leave else "Keep editing", exact=True).click()
        pg.wait_for_timeout(250)

    def test_unsaved_pages_ask_before_every_exit(self):
        for route in ROUTES + ("search", "back", "forward"):
            with self.subTest(route=route):
                if self.pg.is_closed():
                    self.pg = self.ctx.new_page()
                self.prepare(route)
                self.edit()
                self.native.clear()
                before_cards = sorted(p.name for p in (self.tmp / "deck").iterdir())
                self.act(route)
                if route in ("reload", "close"):
                    self.assertEqual(self.native, ["beforeunload"])
                else:
                    self.decide(route, False)
                self.assertFalse(self.pg.is_closed())
                self.assertEqual(self.pg.evaluate("() => st.pick"), "alpha.rosedoc")
                self.assertIn("Unsaved orange kite", self.pg.locator("#ebody").input_value())
                self.assertEqual(self.prompts(), [])
                self.assertEqual(sorted(p.name for p in (self.tmp / "deck").iterdir()), before_cards)

                self.native.clear()
                if route in ("reload", "close"):
                    self.accept_native = True
                    # Closing the last page: keep another page so the browser remains.
                    if route == "close":
                        self.ctx.new_page()
                    self.act(route)
                    self.assertEqual(self.native, ["beforeunload"])
                else:
                    self.act(route)
                    self.decide(route, True)
                self.assert_left(route)
                self.assertNotIn("Unsaved orange kite", (self.alpha / "file.md").read_text())
                self.accept_native = False

    def test_clean_card_leaves_without_asking(self):
        for route in ROUTES + ("search", "back", "forward"):
            with self.subTest(route=route):
                if self.pg.is_closed():
                    self.pg = self.ctx.new_page()
                self.prepare(route)
                self.pg.locator("#ce").click()
                body = self.pg.locator("#ebody")
                original = body.input_value()
                body.fill(original + "changed")
                body.fill(original)
                self.native.clear()
                self.accept_native = True
                if route == "close":
                    self.ctx.new_page()
                self.act(route)
                self.assertEqual(self.native, [])
                self.assert_left(route)
                self.accept_native = False

    def test_saved_page_does_not_warn_on_reload(self):
        self.open_alpha()
        page = self.alpha / "file.md"
        original = page.read_bytes()
        self.addCleanup(page.write_bytes, original)
        self.edit()
        self.pg.locator("#cs").click()
        self.pg.wait_for_function("() => !pageDirty()")
        self.native.clear()
        self.accept_native = True
        self.pg.reload()
        self.pg.wait_for_timeout(250)
        self.assertEqual(self.native, [])

    def test_refused_inline_edit_keeps_text_and_dirty_state(self):
        for kind, text in (("duplicate", DUP), ("anchor", ANCHOR)):
            with self.subTest(kind=kind):
                meta = self.alpha / "meta.yaml"
                meta.write_text(text)
                self.open_alpha()
                before = meta.read_bytes()
                pg = self.pg
                pg.get_by_label("Edit Cabinet meta").click()
                field = pg.get_by_label("Value of mood", exact=True)
                typed = f"Typed {kind} purple lantern"
                field.fill(typed)
                with pg.expect_response(lambda r: r.url.endswith("/api/cabinets")) as response:
                    field.press("Tab")
                self.assertEqual(response.value.status, 400)
                pg.get_by_role("alert").filter(has_text="can't safely change").wait_for()
                field = pg.get_by_label("Value of mood", exact=True)
                self.assertTrue(field.is_visible())
                self.assertEqual(field.input_value(), typed)
                self.assertTrue(pg.evaluate("() => driveDirtyState().dirty"))
                self.assertEqual(meta.read_bytes(), before)

                pg.get_by_label("Done editing Cabinet meta").click()
                pg.wait_for_timeout(200)
                self.assertEqual(pg.get_by_label("Value of mood", exact=True).input_value(), typed)
                self.assertEqual(meta.read_bytes(), before)

                self.act("card")
                self.assertEqual(len(self.prompts()), 1)
                pg.locator("dialog[open]").get_by_role("button", name="Keep editing").click()
                self.assertEqual(pg.get_by_label("Value of mood", exact=True).input_value(), typed)

                # Once the file is repaired, the retained text can be saved.
                meta.write_text(NORMAL)
                field = pg.get_by_label("Value of mood", exact=True)
                field.click()
                field.press("Enter")
                pg.wait_for_function("() => !driveDirtyState().dirty")
                self.assertIn(typed, meta.read_text())


if __name__ == "__main__":
    unittest.main()
