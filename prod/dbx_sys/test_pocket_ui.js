"use strict";
/* DATBOX pocket UI check: headless Edge at phone size (390x844) against a SCRATCH server (scratch store, scratch decks,
   scratch port). Takes the screenshots, checks the page is portrait-sound (no sideways scroll, 16px+ fields, 44px+
   tap targets, no red), and walks the real flows: pick a box, write, add, search, read, edit, a stale-save refusal, and adding cabinet notes
   (one chip each, append only; a deck outside every connector stays read-only). The cabinet notes run on a SCRATCH pocket root:
   its own mypi.yaml, connectors list, copy of the cabinet library and blotters, never the real .mypi.
   Env: DBXP_SHOTS (output folder), EDGE (browser exe), PYTHON. It never talks to the live desk ports. */
const fs = require("fs"), path = require("path"), os = require("os"), http = require("http"), net = require("net");
const { spawn } = require("child_process");

const SHOTS = process.env.DBXP_SHOTS || path.join(os.tmpdir(), "dbxp_shots");
const EDGE = process.env.EDGE || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PY = process.env.PYTHON || "python";
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "dbxp-ui-"));
const NEVER = [43186, 43192, 43191, 43179, 43177, 43170];
const res = [];
const ok = (c, m) => { res.push(c); console.log((c ? "ok   " : "FAIL ") + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}
function req(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request({ host: "127.0.0.1", port, path: p, method, headers: data ? { "Content-Type": "application/json", "Content-Length": data.length } : {} }, (s) => {
      const ch = []; s.on("data", (c) => ch.push(c)); s.on("end", () => { let j = {}; try { j = JSON.parse(Buffer.concat(ch).toString("utf8")); } catch (e) { /* not json */ } resolve({ status: s.statusCode, j }); });
    });
    r.on("error", reject); if (data) r.write(data); r.end();
  });
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const port = await freePort();
  if (NEVER.includes(port)) throw new Error("refusing a live port");
  const store = path.join(ROOT, "store"), decks = path.join(ROOT, "decks");
  fs.mkdirSync(store, { recursive: true }); fs.mkdirSync(decks, { recursive: true });
  // a scratch pocket root: the connector is the scratch decks folder, the blotters are scratch too
  const PK = path.join(ROOT, "pk");
  const REAL_LIBS = process.env.DBXP_LIBS || path.join(__dirname, "vendor", "cabs");
  const REAL_BLOTTERS = process.env.DBXP_REAL_BLOTTERS || path.join(ROOT, "no-real-blotters");
  const snap = (dir) => { const out = []; const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { const st = fs.statSync(f); out.push(path.relative(dir, f) + ":" + st.size + ":" + Math.floor(st.mtimeMs)); } } }; walk(dir); return out.sort().join("|"); };
  const realBefore = snap(REAL_BLOTTERS);
  fs.cpSync(REAL_LIBS, path.join(PK, ".mypi", "libs", "cabs"), { recursive: true, filter: (s) => !/__pycache__/.test(s) });
  fs.writeFileSync(path.join(PK, "mypi.yaml"), "root: .mypi\nconnectors: connectors.yaml\n");
  fs.writeFileSync(path.join(PK, "connectors.yaml"), "schema: cc.tfc.connectors.v1\nsku: cc.tfc\nconnectors:\n- id: sc01\n  name: Scratch\n  path: '" + decks + "'\n  icon: ''\n");
  const env = Object.assign({}, process.env, { DBX_HOST: "127.0.0.1", DBX_PORT: String(port), DBX_STORE: store, DBX_DECKS_HOME: decks, DBX_TFC_CONNECTORS: path.join(PK, "connectors.yaml"), MYPI_ROOT: path.join(PK, ".mypi") });
  delete env.DBX_LAN_FILE;
  const srv = spawn(PY, ["server.py"], { cwd: __dirname, env, stdio: "ignore" });
  let edge = null, ws = null;
  const cleanup = () => { try { if (ws) ws.close(); } catch (e) { /* */ } try { if (edge) edge.kill(); } catch (e) { /* */ } try { srv.kill(); } catch (e) { /* */ } };
  try {
    for (let i = 0; i < 80; i++) { try { const h = await req(port, "GET", "/api/health"); if (h.j.ok) break; } catch (e) { /* wait */ } await sleep(250); }

    // ---- scratch decks, friendly fake content ----
    const mk = async (name, title, bins) => {
      const dir = path.join(decks, name.toLowerCase().replace(/\W+/g, "-"));
      const r = await req(port, "POST", "/api/decks", { name, path: dir }); if (!r.j.ok) throw new Error(JSON.stringify(r.j));
      if (title) await req(port, "POST", "/api/title-deck", { d: r.j.id, title });
      for (const b of bins) await req(port, "POST", "/api/new-bin", { d: r.j.id, p: b.parent || "", name: b.name });
      return r.j.id;
    };
    const d1 = await mk("night-notebook", "NIGHT NOTEBOOK", [{ name: "thoughts" }, { name: "little-ideas" }, { name: "poems" }, { name: "dreams" }]);
    const d2 = await mk("story-sketches", "STORY SKETCHES", [{ name: "harbor" }, { name: "lighthouse" }]);
    const cap = (d, p, text) => req(port, "POST", "/api/pocket/capture", { d, p, text });
    await cap(d1, "thoughts", "Lanterns at dusk\nThe lamplighter walks the harbor wall before the fog comes in, and every lamp he lights is a small promise.");
    await cap(d1, "thoughts", "Soft things to remember\nTea is allowed. Rest is allowed. A small task is still a task.");
    await cap(d1, "little-ideas", "A map made of moths");
    await cap(d2, "harbor", "Marrow keeps the lanterns\nOnly one of the five wardens has been written down so far.");
    const mdText = "Night notes\n\n## A heading\n\nA **calm** line and a [link](https://example.com) and a bad [x](javascript:alert(1)).\n\n- [ ] wick\n- [x] lamp\n\n> keep the fifth lamp\n\n```\ncode <script>alert(1)</script>\n```\n";
    const mdCap = await cap(d1, "thoughts", mdText);
    ok(mdCap.j && mdCap.j.ok, "a markdown card is captured for the read-view check");
    const touchSaved = (folder, when) => {
      for (const name of ["file.md", "meta.yaml", "cu-tags.yaml", "cabinet.notes"]) {
        const p = path.join(folder, name);
        if (fs.existsSync(p)) fs.utimesSync(p, when, when);
      }
    };
    for (let i = 0; i < 16; i++) {
      const r = await cap(d1, "thoughts", "Filler card " + String(i).padStart(2, "0"));
      const when = (Date.now() / 1000) - (86400 * (17 - i));
      touchSaved(path.join(decks, "night-notebook", r.j.p), when);
    }

    // plant cabinet data on Lanterns at dusk (scratch only) so the read view has something real to show
    const lantern = (await req(port, "GET", "/api/pocket/find?q=lanterns+dusk")).j.results[0];
    ok(lantern && lantern.has_cab === false, "a freshly captured card is not marked as having cabinet data");
    const cabFolder = path.join(decks, "night-notebook", lantern.p);
    const created = 1795900000, walked = 1795903600;
    fs.writeFileSync(path.join(cabFolder, "meta.yaml"),
      "io:\n  fields:\n    - { type: input, label: Witness, value: Marrow }\n" +
      "ab:\n  fields:\n    - { type: textbox, label: Open question, value: Who keeps the fifth lamp? }\n" +
      "dx:\n  fields: []\n" +
      "cu:\n  fields:\n    - { type: input, label: Mood, value: quiet }\n" +
      "tps:\n  stamps:\n" +
      "    - { id: created-" + created + ", title: created, at: " + created + ", grain: day }\n" +
      "    - { id: walked-" + walked + ", title: walked the wall, at: " + walked + ", grain: clock }\n");
    fs.writeFileSync(path.join(cabFolder, "cu-tags.yaml"),
      "next: 3\nthoughts:\n  - { id: moth, at: " + created + ", leaf: moth }\n" +
      "threads:\n  - { id: t1, at: " + created + ", from: lanterns, rel: remembers, to: harbor }\n" +
      "  - { id: t2, at: " + created + ", from: crate.AABBCCDDEEFF0011, rel: cites, to: crate.1122334455667788 }\n");
    fs.writeFileSync(path.join(cabFolder, "cabinet.notes"),
      "---\nhouse: ab\ntitle: Fog came early\nclassification: blotter\n---\n" +
      "The fog came in earlier than the chart said. The fifth lamp was still dark.\n");
    const planted = (await req(port, "GET", "/api/pocket/find?q=lanterns+dusk")).j.results[0];
    ok(planted && planted.has_cab === true, "find marks a card that has cabinet data");
    const crate = await req(port, "GET", "/api/crate?d=" + encodeURIComponent(d1) + "&p=" + encodeURIComponent(lantern.p));
    ok(crate.j.ok && crate.j.view && crate.j.view.io && crate.j.view.io[0].value === "Marrow", "the desk crate view reads the planted cabinet");

    // ---- browser ----
    const dbgPort = await freePort();
    const profile = path.join(ROOT, "edge");
    edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--remote-debugging-port=" + dbgPort, "--user-data-dir=" + profile, "--no-first-run",
      "--host-resolver-rules=MAP phone.test 127.0.0.1", "about:blank"], { stdio: "ignore" });
    let tabs = null;
    for (let i = 0; i < 60 && !tabs; i++) { await sleep(250); tabs = await new Promise((r) => http.get("http://127.0.0.1:" + dbgPort + "/json", (s) => { const ch = []; s.on("data", (x) => ch.push(x)); s.on("end", () => { try { r(JSON.parse(Buffer.concat(ch))); } catch (e) { r(null); } }); }).on("error", () => r(null))); }
    const page = tabs.find((t) => t.type === "page");
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const waiting = new Map();
    ws.onmessage = (m) => { const o = JSON.parse(m.data); if (o.id && waiting.has(o.id)) { waiting.get(o.id)(o); waiting.delete(o.id); } };
    const send = (method, params) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
    const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error("page error: " + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
    const waitFor = async (expr, what, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { try { if (await ev(expr)) return true; } catch (e) { /* page busy */ } await sleep(120); } console.log("   (timed out waiting for " + what + ")"); return false; };
    const shot = async (name) => { await sleep(250); const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(r.result.data, "base64")); };
    const nav = async (url) => { await send("Page.navigate", { url }); await sleep(600); await waitFor("document.readyState==='complete'", "load"); };
    const click = (sel) => ev("document.querySelector(" + JSON.stringify(sel) + ").click(), true");
    const type = async (sel, text) => { await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + ");e.focus();return true})()"); await send("Input.insertText", { text }); };

    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });

    // ---- 1. the phone's first look (a host name that is not this computer: the calm fallback palette) ----
    const base = "http://phone.test:" + port + "/pocket/";
    await nav(base);
    await waitFor("!!document.getElementById('b-add')", "page");
    ok(await ev("document.title") === "Pocket DATBOX", "page loads at /pocket/");
    ok(await ev("(document.querySelector('.pk-brand-name')||{}).textContent==='DATBOX' && (document.querySelector('.pk-brand-kicker')||{}).textContent==='Pocket'"), "header wordmark is Pocket DATBOX");
    ok(await ev("!!document.querySelector('.pk-wordmark .pk-mark')"), "a small SVG mark sits with the wordmark");
    ok(await ev("document.documentElement.scrollWidth <= window.innerWidth"), "no sideways scroll at 390 wide");
    ok(await ev("innerWidth") === 390, "viewport is 390 wide (meta viewport honoured)");
    ok(await ev("!document.querySelector('script[src*=\"dsc-load\"]')"), "off the computer: no skin loader is even tried");
    ok(await ev("document.getElementById('b-add').textContent") === "Pick a box to add", "Add asks for a box until one is picked");
    const fields = await ev("Array.from(document.querySelectorAll('input,textarea')).map(function(e){return parseFloat(getComputedStyle(e).fontSize)})");
    ok(fields.length >= 5 && fields.every((f) => f >= 16), "every input and textarea is 16px or bigger (" + fields.join(",") + ")");
    const small = await ev("Array.from(document.querySelectorAll('#v-write button, .pk-top button')).filter(function(b){var r=b.getBoundingClientRect();return r.width>0&&(r.height<44||r.width<44)}).map(function(b){return b.id||b.className})");
    ok(small.length === 0, "tap targets are 44px or bigger " + JSON.stringify(small));
    const m = await ev("fetch('/pocket/manifest.webmanifest').then(function(r){return r.json()})");
    ok(m.display === "standalone" && m.orientation === "portrait", "manifest reachable: standalone, portrait");
    ok(m.theme_color === "#0a0c12" && m.background_color === "#0e1016", "manifest colours match DEX DARK chrome and well");
    ok(await ev("fetch('/pocket/apple-touch-icon.png').then(function(r){return r.status})") === 200, "home-screen icon reachable");
    ok(await ev("fetch('/pocket/favicon.svg').then(function(r){return r.ok && r.headers.get('content-type').indexOf('svg')>=0})") === true, "svg favicon reachable");
    ok(await ev("document.querySelector('meta[name=theme-color]').content") === "#0a0c12", "theme-color is DEX DARK chrome");
    ok(await ev("getComputedStyle(document.body).backgroundColor") === "rgb(14, 16, 22)", "write screen well is baked DEX DARK #0e1016");
    await shot("01-write-empty-dark");
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    ok(await ev("getComputedStyle(document.body).backgroundColor") === "rgb(14, 16, 22)", "light colour-scheme preference still keeps the DEX DARK well");
    await shot("01b-write-empty-light");
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    ok(await ev("document.getElementById('tab-last').getAttribute('aria-selected')") === "true", "Last saved is the default tab");
    ok(await ev("document.getElementById('panel-phone').hidden") === true, "On this phone is not showing at first");
    await waitFor("document.querySelectorAll('#last .pk-item').length>=1", "last saved rows");
    const lastTitles = await ev("Array.from(document.querySelectorAll('#last .pk-item-t')).map(function(e){return e.textContent})");
    ok(lastTitles.indexOf("Lanterns at dusk") >= 0 && lastTitles.indexOf("Night notes") >= 0, "last saved lists cards from the decks: " + lastTitles.slice(0, 6).join(", "));
    ok(await ev("!!document.querySelector('#last .pk-cab-flag')"), "last saved shows a cabinet mark when the card has one");
    ok(await ev("document.querySelector('#last .pk-item-s').textContent.indexOf('NIGHT NOTEBOOK')>=0"), "last saved rows show the deck path");
    ok(await ev("/(\\d+m ago|\\d+h ago|just now|yesterday|\\d+d ago)/.test(document.querySelector('#last .pk-item-s').textContent)"), "last saved rows show a relative time");
    ok(await ev("document.getElementById('b-more').hidden") === false, "More is offered once there are more than twenty saved cards");
    await shot("18-last-saved");
    await click("#b-more");
    await waitFor("document.querySelectorAll('#last .pk-item').length>20", "more rows appended");

    // ---- 2. pick a box in two taps ----
    await click("#b-target");
    await waitFor("document.querySelectorAll('#sheet-body .pk-row').length>=2", "decks");
    ok(await ev("document.getElementById('sheet').hidden") === false, "tapping the box opens the picker");
    ok((await ev("Array.from(document.querySelectorAll('#sheet-body .pk-row-t')).map(function(e){return e.textContent})")).join("|") === "NIGHT NOTEBOOK|STORY SKETCHES", "decks listed by their titles, hidden ones left out");
    await shot("02-picker-decks");
    await click("#sheet-body .pk-row");
    await waitFor("document.querySelectorAll('#sheet-body .pk-row').length>=4", "bins");
    await shot("03-picker-bins");
    await ev("Array.from(document.querySelectorAll('#sheet-body .pk-row')).filter(function(b){return b.textContent.indexOf('thoughts')===0})[0].click(),true");
    await waitFor("document.getElementById('sheet').hidden", "sheet closes");
    ok((await ev("document.getElementById('t-val').textContent")).indexOf("NIGHT NOTEBOOK") === 0 && (await ev("document.getElementById('t-val').textContent")).indexOf("thoughts") > 0, "the box is chosen: " + await ev("document.getElementById('t-val').textContent"));
    ok(await ev("document.getElementById('b-add').textContent") === "Add", "Add is ready");
    ok(await ev("document.querySelectorAll('#chips .pk-chip').length") === 1, "it shows up as a recent box chip");

    // second box so there are chips to tap
    await click("#b-target");
    await waitFor("document.querySelectorAll('#sheet-body .pk-row').length>=2", "decks again");
    await click("#sheet-body .pk-row");
    await waitFor("document.querySelectorAll('#sheet-body .pk-row').length>=4", "bins again");
    await ev("Array.from(document.querySelectorAll('#sheet-body .pk-row')).filter(function(b){return b.textContent.indexOf('little-ideas')===0})[0].click(),true");
    await waitFor("document.getElementById('sheet').hidden", "sheet closes 2");
    ok(await ev("document.querySelectorAll('#chips .pk-chip').length") === 2, "two recent boxes now");
    await ev("document.querySelectorAll('#chips .pk-chip')[1].click(),true");
    ok((await ev("document.getElementById('t-val').textContent")).indexOf("thoughts") > 0, "one tap on a chip switches boxes");

    // ---- 3. write and add ----
    await type("#text", "Rain on the roof tonight\nThe house sounds like it is breathing out. I do not have to fix anything before morning.");
    await sleep(300);
    ok(await ev("document.getElementById('text').value.indexOf('Rain on the roof')===0"), "typing lands in the big box");
    await shot("05-writing");
    await click("#b-add");
    await waitFor("!document.getElementById('toast').hidden", "added toast");
    ok((await ev("document.getElementById('toast').textContent")).indexOf("Rain on the roof tonight") > 0, "toast says what was added");
    ok(await ev("document.getElementById('text').value") === "", "the box is clear again");
    ok(await ev("localStorage.getItem('dbxp.draft')") === null, "the draft is cleared once it is safe");
    const first = await req(port, "GET", "/api/pocket/find?q=rain");
    ok(first.j.results && first.j.results.length === 1 && first.j.results[0].bin === "thoughts", "the card is on disk in the chosen bin");
    await shot("06-added");
    ok(await ev("document.querySelectorAll('#recent li').length") >= 1, "it is in Recently");

    // ---- 4. draft survives a reload ----
    await type("#text", "half a thought I did not send");
    await sleep(500);
    await nav(base);
    await waitFor("!!document.getElementById('b-add')", "page again");
    ok(await ev("document.getElementById('text').value") === "half a thought I did not send", "an unsent draft is still there after a reload");
    ok((await ev("document.getElementById('t-val').textContent")).indexOf("thoughts") > 0, "and so is the chosen box");
    await ev("(function(){var t=document.getElementById('text');t.value='';t.dispatchEvent(new Event('input'));return true})()");

    // ---- 5. search ----
    await click("#b-search");
    await waitFor("!document.getElementById('v-search').hidden", "search view");
    await shot("07a-search-empty");
    await type("#q", "lant");
    await waitFor("document.querySelectorAll('#results li').length>=1", "results");
    ok((await ev("Array.from(document.querySelectorAll('#results .pk-item-t')).map(function(e){return e.textContent})")).indexOf("Lanterns at dusk") >= 0, "title search finds it");
    ok(await ev("!!document.querySelector('#results .pk-cab-flag')"), "search shows a quiet cabinet mark on that hit");
    await shot("07-search");
    await shot("12-search-cabinet");

    // ---- 6. read ----
    await ev("document.querySelector('#results .pk-item').click(),true");
    await waitFor("!document.getElementById('v-read').hidden && document.getElementById('r-title').textContent!==''", "read view");
    ok(await ev("document.getElementById('r-title').textContent") === "Lanterns at dusk", "read view shows the title");
    ok((await ev("document.getElementById('r-body').textContent")).indexOf("lamplighter") > 0, "and the words");
    ok(await ev("document.getElementById('r-cab').hidden") === false, "cabinet data is shown under the body");
    ok((await ev("document.getElementById('r-cab').textContent")).indexOf("Witness") >= 0 && (await ev("document.getElementById('r-cab').textContent")).indexOf("Marrow") >= 0, "cabinet meta shows Witness: Marrow");
    ok((await ev("document.getElementById('r-cab').textContent")).indexOf("Fog came early") >= 0, "cabinet notes show the blotter slip");
    ok((await ev("document.getElementById('r-cab').textContent")).indexOf("remembers") >= 0, "threads are listed");
    ok((await ev("document.getElementById('r-cab').textContent")).indexOf("moth") >= 0, "pins show as chips");
    ok(await ev("document.querySelectorAll('#r-cab input, #r-cab textarea, #r-cab [contenteditable], #r-cab select').length") === 0, "the cabinet block has no inputs until Add note is opened");
    ok(await ev("Array.from(document.querySelectorAll('#r-cab button')).map(function(b){return b.id}).join(',')") === "b-nadd", "the only cabinet control is Add note");
    ok(await ev("document.querySelectorAll('#r-cab details').length") >= 3, "cabinet sections are collapsible");
    await shot("08-read");
    await shot("13-read-cabinet");
    await ev("(function(){var d=document.querySelectorAll('#r-cab details'); if(d.length>3) d[3].scrollIntoView(); return true})()");
    await shot("16-cabinet-notes");
    await ev("window.scrollTo(0,0), true");

    // ---- 7. fix a line ----
    const cardRel = (await req(port, "GET", "/api/pocket/find?q=lanterns+dusk")).j.results[0].p;
    await click("#b-edit");
    ok(await ev("document.getElementById('r-edit').hidden") === false, "Edit opens the plain editor");
    ok(await ev("document.getElementById('r-cab').hidden") === false, "cabinet stays visible while the body is being edited");
    ok(await ev("document.querySelectorAll('#r-cab input, #r-cab textarea, #r-cab [contenteditable], #r-cab select').length") === 0, "no cabinet inputs open during body edit");
    await shot("09-edit");
    await shot("14-edit-cabinet");
    await ev("(function(){var t=document.getElementById('e-body');t.focus();t.setSelectionRange(t.value.length,t.value.length);return true})()");
    await send("Input.insertText", { text: " I wrote this from bed." });
    await click("#b-save");
    await waitFor("!document.getElementById('toast').hidden && document.getElementById('toast').textContent.indexOf('Saved')>=0", "saved");
    ok((await ev("document.getElementById('r-body').textContent")).indexOf("from bed.") > 0, "a light edit saves and shows");
    const disk = await req(port, "GET", "/api/card?d=" + encodeURIComponent(d1) + "&p=" + encodeURIComponent(cardRel));
    ok(disk.j.ok && disk.j.body.indexOf("from bed.") > 0, "and it is on disk");

    // ---- 8. the desk changed it while she was editing: refuse, keep her words ----
    await click("#b-edit");
    await ev("(function(){var t=document.getElementById('e-body');t.focus();t.setSelectionRange(t.value.length,t.value.length);return true})()");
    await send("Input.insertText", { text: " PHONE EDIT THAT MUST NOT WIN." });
    const cur = await req(port, "GET", "/api/card?d=" + encodeURIComponent(d1) + "&p=" + encodeURIComponent(cardRel));
    const deskSave = await req(port, "POST", "/api/save", { d: d1, p: cardRel, title: "Lanterns at dusk", body: "Desk version, saved at the computer.", stamp: cur.j.stamp });
    ok(deskSave.status === 200, "(the desk saves first)");
    await click("#b-save");
    await waitFor("!document.getElementById('kept').hidden", "kept panel");
    ok(await ev("document.getElementById('kept').hidden") === false, "a stale save shows the 'not saved' panel");
    ok((await ev("document.getElementById('kept-text').value")).indexOf("PHONE EDIT THAT MUST NOT WIN") > 0, "her words are kept in view");
    ok((await ev("document.getElementById('r-body').textContent")).indexOf("Desk version") === 0, "the page now shows the latest desk version");
    const after = await req(port, "GET", "/api/card?d=" + encodeURIComponent(d1) + "&p=" + encodeURIComponent(cardRel));
    ok(after.j.body === "Desk version, saved at the computer.\n", "the desk's text on disk was NOT overwritten");
    await shot("10-conflict");
    await ev("document.querySelector('#v-read [data-back]').click(), true");
    await waitFor("!document.getElementById('v-search').hidden", "back to search");
    await ev("document.querySelector('#v-search [data-back]').click(), true");
    await waitFor("!document.getElementById('v-write').hidden", "back to write");
    ok(await ev("!!document.querySelector('#recent .pk-cab-flag')"), "recents show the cabinet mark after the card was opened");
    await shot("15-recents-cabinet");

    // ---- 11. markdown read view (raw text still in Edit) ----
    await ev("Array.from(document.querySelectorAll('#last .pk-item')).filter(function(b){return (b.querySelector('.pk-item-t')||{}).textContent==='Night notes'})[0].click(),true");
    await waitFor("!document.getElementById('v-read').hidden && document.getElementById('r-title').textContent==='Night notes'", "markdown card");
    ok(await ev("document.getElementById('r-body').className.indexOf('pk-md')>=0"), "read body uses the markdown class");
    ok(await ev("document.querySelector('#r-body h2') && document.querySelector('#r-body h2').textContent==='A heading'"), "heading renders");
    ok(await ev("!!document.querySelector('#r-body strong')"), "bold renders");
    ok(await ev("document.querySelector('#r-body a') && document.querySelector('#r-body a').href.indexOf('https://example.com')===0 && document.querySelector('#r-body a').target==='_blank'"), "safe link opens in a new tab");
    ok(await ev("Array.from(document.querySelectorAll('#r-body a')).every(function(a){return (a.getAttribute('href')||'').indexOf('javascript:')<0})"), "javascript: links are not hrefs");
    ok(await ev("document.querySelectorAll('#r-body input[type=checkbox][disabled]').length===2"), "checkboxes are read-only");
    ok(await ev("!!document.querySelector('#r-body blockquote') && !!document.querySelector('#r-body pre')"), "blockquote and fenced code render");
    ok(await ev("document.querySelector('#r-body pre').textContent.indexOf('<script>')>=0 && !document.querySelector('#r-body pre script')"), "fenced HTML stays text");
    await shot("19-read-markdown");
    await click("#b-edit");
    ok(await ev("document.getElementById('e-body').value.indexOf('**calm**')>=0 && document.getElementById('e-body').value.indexOf('## A heading')>=0"), "edit mode still shows the raw markdown");
    await click("#b-cancel");

    await ev("document.querySelector('#v-read [data-back]').click(), true");
    await waitFor("!document.getElementById('v-write').hidden", "back to write after markdown");

    // ---- 12. add a cabinet note from the phone: one chip each, append only ----
    const reds2 = "(function(){var bad=[];Array.from(document.querySelectorAll('#r-cab, #r-cab *')).forEach(function(e){var cs=getComputedStyle(e);['color','backgroundColor','borderTopColor','outlineColor'].forEach(function(k){var m=cs[k].match(/rgba?\\((\\d+), (\\d+), (\\d+)/);if(m&&+m[1]>170&&+m[2]<100&&+m[3]<100)bad.push(e.tagName+'.'+e.className+':'+k)})});return bad})()";
    const openFromLast = async (title) => {
      await nav(base);
      await waitFor("document.querySelectorAll('#last .pk-item').length>=1", "last rows");
      await ev("(function(){var b=Array.from(document.querySelectorAll('#last .pk-item')).filter(function(x){return (x.querySelector('.pk-item-t')||{}).textContent===" + JSON.stringify(title) + "})[0];if(!b)return false;b.click();return true})()");
      await waitFor("!document.getElementById('v-read').hidden && document.getElementById('r-title').textContent===" + JSON.stringify(title), "card " + title);
      await ev("(function(){window.__calls=[];window.__mode='normal';if(!window.__of)window.__of=window.fetch;window.fetch=function(u,o){var m=(o&&o.method)||'GET';window.__calls.push(m+' '+u+((o&&o.body)?' '+o.body:''));if(m==='POST'&&String(u).indexOf('/api/cab-note')>=0){if(window.__mode==='fail')return Promise.reject(new Error('offline'));if(window.__mode==='lose')return window.__of.apply(this,arguments).then(function(){throw new Error('lost reply')})}return window.__of.apply(this,arguments)};return true})()");
    };
    const liveNotes = async (d, rel) => ((await req(port, "GET", "/api/crate?d=" + encodeURIComponent(d) + "&p=" + encodeURIComponent(rel))).j.view.notes || []).filter((n) => !n.old);
    const notePosts = () => ev("window.__calls.filter(function(c){return c.indexOf('POST /api/cab-note')===0}).length");

    await openFromLast("Lanterns at dusk");
    ok(await ev("!!document.getElementById('cab-notes') && document.getElementById('cab-notes').open"), "the Cabinet notes fold is there and open");
    ok(await ev("document.getElementById('r-cab').textContent.indexOf('Fog came early')>=0 && !!document.querySelector('#cab-notes .pk-cab-blot')"), "her earlier notes still show, with the blotter mark");
    ok(await ev("!!document.getElementById('b-nadd') && document.getElementById('b-nadd').textContent.trim()==='Add note' && !!document.querySelector('#b-nadd svg')"), "an Add note button with an SVG plus");
    ok(await ev("document.querySelectorAll('#r-cab input, #r-cab textarea').length") === 0, "nothing to type into until she opens it");
    await shot("20-notes-fold");
    await click("#b-nadd");
    ok(await ev("!!document.getElementById('n-form') && !document.getElementById('b-nadd')"), "Add note opens the form");
    ok(await ev("document.activeElement && document.activeElement.id==='n-title'"), "the title box is ready to type");
    ok((await ev("Array.from(document.querySelectorAll('#n-house .pk-segb')).map(function(b){return b.textContent}).join('|')")) === "Librarian|Gamemaker|Detective|Developer|Stamps", "house picker uses the desk's names");
    ok(await ev("document.querySelector('#n-house [aria-checked=true]').getAttribute('data-house')") === "ab", "Detective is picked by default");
    ok((await ev("Array.from(document.querySelectorAll('#n-kind .pk-chip')).map(function(b){return b.textContent}).join('|')")) === "fact|lore|lead|tech|when|research", "a short list of kinds, none picked");
    ok(await ev("document.querySelectorAll('#n-kind [aria-pressed=true]').length") === 0, "no kind is picked by default");
    ok(await ev("document.documentElement.scrollWidth <= window.innerWidth"), "no sideways scroll with the form open");
    const small2 = await ev("Array.from(document.querySelectorAll('#r-cab button')).filter(function(b){var r=b.getBoundingClientRect();return r.width>0&&(r.height<44||r.width<44)}).map(function(b){return b.id||b.className})");
    ok(small2.length === 0, "every cabinet tap target is 44px or bigger " + JSON.stringify(small2));
    const f2 = await ev("Array.from(document.querySelectorAll('#n-form input,#n-form textarea')).map(function(e){return parseFloat(getComputedStyle(e).fontSize)})");
    ok(f2.length === 2 && f2.every((f) => f >= 16), "note fields are 16px or bigger so iOS never zooms (" + f2.join(",") + ")");
    ok((await ev(reds2)).length === 0, "no red in the note form");
    await shot("21-note-form");
    // required: title and body
    await click("#b-nsave");
    ok((await ev("document.getElementById('n-msg').textContent")) === "Give the note a title.", "empty: asks for a title");
    await type("#n-title", "   Who lit the fifth lamp   ");
    await click("#b-nsave");
    ok((await ev("document.getElementById('n-msg').textContent")) === "Write the note itself.", "title only: asks for the note");
    ok(await notePosts() === 0, "nothing was sent yet");
    const before1 = (await liveNotes(d1, cardRel)).length;
    // pick Gamemaker + lore, write the body
    await click('#n-house [data-house="cu"]');
    await click('#n-kind [data-kind="lore"]');
    ok(await ev("document.querySelector('#n-house [aria-checked=true]').getAttribute('data-house')") === "cu" && await ev("document.querySelector('#n-kind [aria-pressed=true]').getAttribute('data-kind')") === "lore", "house and kind can be picked");
    await type("#n-body", "Marrow swears nobody did.\nThe wick was still warm.");
    ok(await ev("JSON.parse(localStorage.getItem('dbxp.note')).title") === "   Who lit the fifth lamp   ".replace(/^\s+|\s+$/g, "") || await ev("JSON.parse(localStorage.getItem('dbxp.note')).body.indexOf('wick')>0"), "her words are kept on the phone as she types");
    // first the connection is down: nothing is sent, her words stay
    await ev("window.__mode='fail', true");
    await click("#b-nsave");
    await waitFor("document.getElementById('n-msg').textContent.length>0", "offline message");
    ok((await ev("document.getElementById('n-msg').textContent")).indexOf("Your words are still here") >= 0, "offline: says her words are still here");
    ok(await ev("document.getElementById('n-title').value.trim()==='Who lit the fifth lamp' && document.getElementById('n-body').value.indexOf('wick was still warm')>0"), "and they are still in the boxes");
    ok(await ev("document.getElementById('b-nsave').disabled") === false, "Save is ready to try again");
    ok((await liveNotes(d1, cardRel)).length === before1, "offline: nothing was written");
    // then the note lands but the reply is lost: she sees the error
    await ev("window.__mode='lose', true");
    await click("#b-nsave");
    await waitFor("document.getElementById('b-nsave') && !document.getElementById('b-nsave').disabled", "lost-reply message");
    ok((await liveNotes(d1, cardRel)).length === before1 + 1, "the note did land on disk (only the reply was lost)");
    ok(!!(await ev("document.getElementById('n-form')")), "she still sees the form with her words");
    // then the retry looks first and does not file it twice
    await ev("window.__mode='normal', true");
    const postsBefore = await notePosts();
    await click("#b-nsave");
    await waitFor("!document.getElementById('toast').hidden && document.getElementById('toast').textContent.indexOf('Note added')>=0", "note added toast");
    ok(await notePosts() === postsBefore, "the retry found the note and did not send it again");
    const after1 = await liveNotes(d1, cardRel);
    ok(after1.length === before1 + 1, "exactly one new note, not two");
    const mine = after1.filter((n) => n.title === "Who lit the fifth lamp")[0];
    ok(mine && mine.house === "cu" && mine.classification === "lore" && mine.body === "Marrow swears nobody did.\nThe wick was still warm.", "filed in Gamemaker as lore, her words intact");
    const carbons = [];
    const walkC = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walkC(f); else if (/[\\/]notes[\\/]/.test(f) && fs.readFileSync(f, "utf8").indexOf("Who lit the fifth lamp") >= 0) carbons.push(fs.readFileSync(f, "utf8")); } };
    walkC(decks);
    ok(carbons.length === 1 && /author: ['"]?owner/.test(carbons[0]), "the chip's carbon on disk says author: owner " + carbons.length);
    ok(await ev("!document.getElementById('n-form') && !!document.getElementById('b-nadd')"), "the form closes after a save");
    ok(await ev("document.querySelector('#cab-notes .pk-cab-note.is-new .pk-cab-note-t').textContent")  === "Who lit the fifth lamp", "the new note shows in the list, marked as new");
    ok(await ev("localStorage.getItem('dbxp.note')") === null, "the kept draft is cleared once it is safe");
    ok(await ev("!!document.querySelector('#cab-notes .pk-cab-blot') && document.getElementById('cab-notes').textContent.indexOf('Fog came early')>=0"), "her old note is still listed beside it");
    await shot("22-note-added");
    // the next note starts back at Detective, with no kind
    await click("#b-nadd");
    ok(await ev("document.querySelector('#n-house [aria-checked=true]').getAttribute('data-house')") === "ab" && await ev("document.querySelectorAll('#n-kind [aria-pressed=true]').length") === 0, "the next note starts at Detective with no kind");
    await type("#n-title", "A plain fact");
    await type("#n-body", "The wall is stone.");
    await click('#n-house [data-house="io"]');
    await click("#b-nsave");
    await waitFor("!document.getElementById('toast').hidden && document.getElementById('toast').textContent.indexOf('Note added')>=0 && !document.getElementById('n-form')", "second note");
    const after2 = await liveNotes(d1, cardRel);
    ok(after2.length === before1 + 2 && after2.some((n) => n.title === "Who lit the fifth lamp" && n.body === mine.body && n.id === mine.id && n.rev === mine.rev), "a second note appends; the first is unchanged (same id, same rev)");
    // what the page sent: only the one-note call, never a list, never an id, never the desk window
    const calls = await ev("window.__calls");
    ok(calls.every((c) => c.indexOf("/api/here") < 0 && c.indexOf("/api/view") < 0 && c.indexOf("/api/cabinets") < 0), "the page never called /api/here, /api/view or /api/cabinets");
    const sent = calls.filter((c) => c.indexOf("POST /api/cab-note ") === 0).map((c) => JSON.parse(c.slice("POST /api/cab-note ".length)));
    ok(sent.length >= 3 && sent.every((b) => Object.keys(b).sort().join() === "d,note,p" && Object.keys(b.note).every((k) => ["house", "title", "body", "author", "classification"].indexOf(k) >= 0) && b.note.author === "owner"), "every note call is {d, p, note:{house, title, body, author, kind?}}: no id, no rev, no reply link");
    // the page itself was not touched
    const pg = await req(port, "GET", "/api/card?d=" + encodeURIComponent(d1) + "&p=" + encodeURIComponent(cardRel));
    ok(pg.j.body === "Desk version, saved at the computer.\n", "adding notes left the page text alone");

    // a deck outside every connector: notes show, but the phone cannot add
    const outDir = path.join(ROOT, "outside", "quiet-shelf");
    fs.mkdirSync(outDir, { recursive: true });
    const dq = await req(port, "POST", "/api/decks", { name: "quiet-shelf", path: outDir });
    ok(dq.j.ok, "(a scratch deck outside every connector)");
    await req(port, "POST", "/api/new-bin", { d: dq.j.id, p: "", name: "inbox" });
    const cq = await cap(dq.j.id, "inbox", "Held in the quiet\nNothing to file here.");
    ok(cq.j && cq.j.ok, "(a card in it)");
    await openFromLast("Held in the quiet");
    ok(await ev("!!document.getElementById('cab-notes')"), "the Cabinet notes fold shows here too");
    ok((await ev("document.getElementById('cab-notes').textContent")).indexOf("No notes on this card yet.") >= 0, "an empty card says so");
    ok((await ev("document.getElementById('cab-notes').textContent")).indexOf("Notes on this deck are read-only on the phone. Add them at the computer.") >= 0, "a quiet line says the deck is read-only on the phone");
    ok(await ev("!document.getElementById('b-nadd') && document.querySelectorAll('#r-cab input, #r-cab textarea, #r-cab button').length===0"), "no Add note and no form on a read-only deck");
    await shot("23-note-readonly");
    ok((await ev(reds2)).length === 0, "no red in the notes block");
    ok(snap(REAL_BLOTTERS) === realBefore, "the real blotters were not touched by any of this");
    await ev("document.querySelector('#v-read [data-back]').click(), true");
    await waitFor("!document.getElementById('v-write').hidden", "back to write after notes");

    // ---- 9. no red anywhere, in any view ----
    const reds = await ev("(function(){var bad=[];Array.from(document.querySelectorAll('*')).forEach(function(e){var cs=getComputedStyle(e);['color','backgroundColor','borderTopColor','outlineColor'].forEach(function(k){var m=cs[k].match(/rgba?\\((\\d+), (\\d+), (\\d+)/);if(m&&+m[1]>170&&+m[2]<100&&+m[3]<100)bad.push(e.tagName+'.'+e.className+':'+k)})});return bad})()");
    ok(reds.length === 0, "no red anywhere " + JSON.stringify(reds));

    // ---- 10. the same page on the computer, wearing her desk skin ----
    await nav("http://127.0.0.1:" + port + "/pocket/");
    await waitFor("!!document.getElementById('b-add')", "page on loopback");
    await sleep(1800);
    ok(await ev("!!document.querySelector('script[src*=\"dsc-load\"]')"), "on the computer the desk skin loader is tried");
    await shot("11-write-desk-skin");
    ok(await ev("document.documentElement.scrollWidth <= window.innerWidth"), "still no sideways scroll with the skin on");

    // ---- 11. the home-screen mark, rendered large on the DEX DARK ground ----
    await ev("(function(){document.documentElement.style.background='#0a0c12';document.body.innerHTML='';document.body.style.cssText='margin:0;background:#0a0c12;display:flex;align-items:center;justify-content:center;min-height:100vh';var i=document.createElement('img');i.id='mark';i.src='/pocket/icon-512.png';i.width=280;i.height=280;i.alt='Pocket DATBOX';document.body.appendChild(i);return true})()");
    await waitFor("document.getElementById('mark')&&document.getElementById('mark').complete", "icon img");
    await shot("17-icon-large");
  } finally {
    cleanup();
    await sleep(500);
    try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch (e) { /* edge may still hold the profile */ }
  }
  const bad = res.filter((x) => !x).length;
  console.log(bad ? ("\n" + bad + " FAILED") : "\nall ok");
  process.exit(bad ? 1 : 0);
}
main().catch((e) => { console.error("pocket UI test crashed:", e); process.exit(1); });
