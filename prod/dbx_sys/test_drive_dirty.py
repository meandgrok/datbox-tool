"""datBOX answers the Rosewood desk's save-state query. Scratch data only."""
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
try:
    from playwright.sync_api import sync_playwright
    HAVE_PW = True
except ImportError:
    HAVE_PW = False


class CacheVersionTests(unittest.TestCase):
    def test_drive_dirty_script_has_new_cache_version(self):
        html = (HERE / "index.html").read_text(encoding="utf-8")
        m = re.search(r'<script src="app\.js\?v=([^"]+)"', html)
        self.assertIsNotNone(m)
        self.assertNotIn(m.group(1), ("20261227-lux", "20261120-mindset-view"))


@unittest.skipUnless(HAVE_PW, "Playwright is not installed")
class DriveDirtyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="dbx-drive-dirty-"))
        cls.proc = None
        cls.pw = None
        cls.addClassCleanup(cls.cleanup)
        while True:
            with socket.socket() as s:
                s.bind(("127.0.0.1", 0))
                port = s.getsockname()[1]
            if not (43186 <= port <= 43189 or 45177 <= port <= 46189):
                break
        store = cls.tmp / "store"
        store.mkdir()
        home = cls.tmp / "home"
        home.mkdir()
        env = dict(os.environ)
        for k in ("DBX_LAN_FILE", "DBX_HOST"):
            env.pop(k, None)
        env.update(HOME=str(home), DBX_PORT=str(port), DBX_STORE=str(store),
                   DBX_DECKS_HOME=str(cls.tmp / "decks"),
                   DBX_TFC_CONNECTORS=str(store / "connectors.yaml"),
                   DBX_TFC_URL="http://127.0.0.1:9",
                   CAB_BAK_DIR=str(cls.tmp / "bak"), CAB_SUGGEST_FILE=str(cls.tmp / "suggest.yaml"),
                   ROSEWOOD_MY_FILES_DIR=str(cls.tmp / "files"),
                   ROSEWOOD_APP_DATA_DIR=str(cls.tmp / "app-data"),
                   PYTHONDONTWRITEBYTECODE="1")
        env.pop("MYPI_ROOT", None)
        deck = cls.tmp / "garden"

        def cli(*args):
            r = subprocess.run([sys.executable, str(ROOT / "dbx.py"), "--no-focus", *args],
                               env=env, text=True, capture_output=True, timeout=30)
            if r.returncode:
                raise RuntimeError(r.stdout + r.stderr)

        cli("newdeck", "--name", "Garden", "--path", str(deck))
        cli("new", "", "--title", "Spring beds", "--house", "io", "--body", "Original card text.")
        cli("field", "Spring beds", "--house", "io", "--label", "keeper", "--value", "Rose")
        cli("thread", "Spring beds", "--from", "Spring beds", "--to", "Winter seeds")
        cli("stamp", "Spring beds", "--title", "First planting", "--at", "2026-03-01")
        (deck / "reading.md").write_text("Original markdown.\n", encoding="utf-8")
        cls.md = deck / "reading.md"
        cls.log = open(cls.tmp / "server.log", "w+")
        cls.proc = subprocess.Popen([sys.executable, str(HERE / "server.py")], cwd=str(HERE),
                                    env=env, stdout=cls.log, stderr=subprocess.STDOUT)
        for _ in range(100):
            if cls.proc.poll() is not None:
                cls.log.seek(0)
                raise RuntimeError(cls.log.read())
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=.2):
                    break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError("datBOX did not start")

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)
        cls.origin = f"http://127.0.0.1:{port}"

    @classmethod
    def cleanup(cls):
        if cls.pw:
            try:
                if getattr(cls, "browser", None):
                    cls.browser.close()
            finally:
                cls.pw.stop()
        if cls.proc and cls.proc.poll() is None:
            cls.proc.terminate()
            try:
                cls.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                cls.proc.kill()
                cls.proc.wait(timeout=5)
        if getattr(cls, "log", None):
            cls.log.close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.context = self.browser.new_context(viewport={"width": 1400, "height": 1000})
        self.addCleanup(self.context.close)
        self.context.add_init_script("""
          if (window.parent === window) {
            window.messages = [];
            window.addEventListener('message', e => {
              if (e.data && ['dirty','dirty-state'].includes(e.data.t)) window.messages.push(e.data);
            });
          } else {
            window.__DESK_EMBED = {desk: location.origin, id:'cc.dbx', mindset:'',
              post(t,o){o=o||{};o.desk='cc.srf';o.t=t;window.parent.postMessage(o,location.origin);}};
          }
        """)
        self.context.route(self.origin + "/__parent", lambda route: route.fulfill(
            content_type="text/html",
            body="<!doctype html><html><body><iframe src='/' style='width:1350px;height:950px'></iframe></body></html>"))
        self.page = self.context.new_page()
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.goto(self.origin + "/__parent")
        self.f = None
        for _ in range(100):
            frames = [f for f in self.page.frames if f != self.page.main_frame]
            if frames:
                self.f = frames[0]
                try:
                    if self.f.evaluate("() => typeof st !== 'undefined' && !!st.deck && document.querySelectorAll('#cols .it').length > 0"):
                        break
                except Exception:
                    pass
            self.page.wait_for_timeout(100)
        self.assertIsNotNone(self.f)
        self.f.locator("#cols").get_by_text("Spring beds", exact=True).first.click()
        self.f.wait_for_function("() => st.card && st.cab && document.querySelector('.pc .cab-body')")
        self.page.wait_for_timeout(300)

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def query(self):
        return self.page.evaluate("""() => new Promise((resolve,reject) => {
          const id='test-'+Math.random(), fr=document.querySelector('iframe');
          const timer=setTimeout(()=>{removeEventListener('message',got);reject(new Error('no dirty-state reply'));},800);
          function got(e){
            const d=e.data||{};
            if(e.source===fr.contentWindow && d.desk==='cc.srf' && d.t==='dirty-state' && d.query_id===id){
              clearTimeout(timer);removeEventListener('message',got);resolve(d);
            }
          }
          addEventListener('message',got);
          fr.contentWindow.postMessage({desk:'cc.srf',t:'query-dirty',query_id:id},location.origin);
        })""")

    def expect(self, dirty):
        reply = self.query()
        self.assertIs(reply["dirty"], dirty, reply)
        self.page.wait_for_function("""d => {
          const m=window.messages.filter(x=>x.t==='dirty');
          return m.length && m[m.length-1].dirty===d;
        }""", arg=dirty)
        self.assertEqual(self.f.evaluate("() => [document.documentElement.dataset.dirty,window.__rosewoodDirty]"),
                         ["true" if dirty else "false", dirty])
        return reply

    def test_card_and_markdown_edits_and_saving(self):
        initial = self.expect(False)
        self.assertEqual(initial["title"], "Spring beds")
        self.assertTrue(initial["item"].endswith("spring-beds.rosedoc"), initial)
        self.f.locator("#ce").click()
        self.expect(False)
        original = self.f.locator("#ebody").input_value()
        self.f.locator("#ebody").fill("Changed card text.")
        self.expect(True)
        self.f.locator("#ebody").fill(original)
        self.expect(False)
        self.f.locator("#etitle").fill("Changed title")
        self.expect(True)
        self.f.locator("#etitle").fill("Spring beds")
        self.f.locator("#ebody").fill("Saved by the dirty-state test.")
        self.expect(True)
        self.f.locator("#cs").click()
        self.f.wait_for_function("() => !st.edit && !driveSaves.count")
        self.expect(False)

        self.f.evaluate("() => pickItem(0,'reading.md','md')")
        self.f.locator("#me").click()
        md = self.f.locator("#mbody").input_value()
        self.expect(False)
        self.f.locator("#mbody").fill(md + "Unsaved markdown.")
        self.assertEqual(self.expect(True)["title"], "reading.md")
        self.f.locator("#mbody").fill(md)
        self.expect(False)

    def test_cabinet_and_inline_drafts(self):
        self.f.evaluate("""() => {
          secState();
          st.cab.base.chips=true;
          for (const id of ['meta','tags','crates','notes','stamps']) {
            st.secEdit[id]=true;st.secAdd[id]={};paintSection(id);
          }
        }""")
        self.expect(False)
        selectors = ["#secaddlab", "#secaddval", "#secaddfrom", "#secaddrel", "#secaddto",
                     "#secaddlrel", "#secaddcrate", "#secaddntitle", "#secaddnbody",
                     "#secaddstitle", "#secaddpin", "[data-sf='lab']", "[data-sf='val']",
                     "[data-tf='from']", "[data-tsf='title']"]
        for sel in selectors:
            with self.subTest(selector=sel):
                field = self.f.locator(sel).first
                old = field.input_value()
                field.evaluate("""(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));}""", old + " draft")
                self.expect(True)
                field.evaluate("""(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));}""", old)
                self.expect(False)

        # Existing notes use the saved note as their baseline.
        self.f.evaluate("""() => {
          st.cab.base.view.notes=[{id:'NTEST',house:'io',title:'Saved note',body:'Saved body',old:false}];
        }""")
        self.f.evaluate("""() => {
          const n=document.createElement('input');n.id='test-note';
          n.dataset.nf='body';n.dataset.nid='NTEST';n.value='Saved body';
          document.body.appendChild(n);
        }""")
        self.expect(False)
        self.f.locator("#test-note").fill("Changed body")
        self.expect(True)
        self.f.evaluate("() => document.getElementById('test-note').remove()")

        self.f.locator("#secaddsgrain").select_option("month")
        self.expect(True)
        self.f.locator("#secaddsgrain").select_option("day")
        self.expect(False)
        self.f.locator("#secaddstitle").fill("Harvest")
        self.f.evaluate("() => paintSection('stamps')")
        self.expect(True)
        self.f.evaluate("() => {delete st.secAdd.stamps;paintSection('stamps');}")
        self.expect(False)

        self.f.evaluate("() => {st.cab.dirty=true;reportDriveDirty();}")
        self.expect(True)
        self.f.evaluate("() => {st.cab.dirty=false;reportDriveDirty();}")
        self.expect(False)

    def test_pending_writes_failures_and_presence(self):
        self.f.evaluate("""() => {
          window.__origFetch=window.fetch;
          window.fetch=(url,opt)=>new Promise((resolve,reject)=>{
            window.__finish=()=>resolve(new Response(JSON.stringify({ok:true}),{status:200}));
            window.__fail=()=>reject(new Error('network failed'));
          });
        }""")
        try:
            self.f.evaluate("() => {window.__p=api('api/here',{d:st.deck});}")
            self.expect(False)
            self.f.evaluate("() => {__finish();return __p.then(()=>true);}")

            self.f.evaluate("() => {window.__p=api('api/cabinets',{d:st.deck});}")
            self.expect(True)
            self.f.evaluate("() => {__finish();return __p.then(()=>true);}")
            self.expect(False)

            self.f.evaluate("() => {window.__p=api('api/save',{d:st.deck}).catch(()=>null);}")
            self.expect(True)
            self.f.evaluate("() => {__fail();return __p.then(()=>true);}")
            self.expect(False)

            self.f.evaluate("""() => {
              st.secPending=1;
              reportDriveDirty();
            }""")
            self.expect(True)
            self.f.evaluate("() => {st.secPending=0;reportDriveDirty();}")
            self.expect(False)
        finally:
            self.f.evaluate("() => {window.fetch=window.__origFetch;}")

    def test_only_parent_desk_queries_are_answered(self):
        self.f.evaluate("""() => {
          for (const e of [
            {source:window,origin:location.origin,data:{desk:'cc.srf',t:'query-dirty',query_id:'wrong-source'}},
            {source:window.parent,origin:'http://other.invalid',data:{desk:'cc.srf',t:'query-dirty',query_id:'wrong-origin'}},
            {source:window.parent,origin:location.origin,data:{desk:'other',t:'query-dirty',query_id:'wrong-desk'}}
          ]) window.dispatchEvent(new MessageEvent('message',e));
        }""")
        self.expect(False)
        self.page.wait_for_timeout(100)
        ids = self.page.evaluate("() => window.messages.filter(m=>m.t==='dirty-state').map(m=>m.query_id)")
        self.assertFalse(any(str(i).startswith("wrong-") for i in ids), ids)


if __name__ == "__main__":
    unittest.main()
