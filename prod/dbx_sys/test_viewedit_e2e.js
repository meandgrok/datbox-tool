"use strict";
/* Real-server E2E for DATBOX view/edit on a scratch deck + card. Headless Edge over CDP.
   Restores decks.yaml and deletes the scratch folder + temp Edge profile at the end. */
const fs = require("fs"), path = require("path"), os = require("os"), http = require("http");
const { spawn } = require("child_process");
const PORT = 43186;
const DECKS = process.env.DBX_STORE ? path.join(process.env.DBX_STORE, "decks.yaml") : path.join(__dirname, "..", "..", "store", "decks.yaml");
const SCRATCH = process.env.DBX_E2E_SCRATCH || path.join(os.tmpdir(), "_scratch_viewedit_qa");
const OUT = path.join(os.tmpdir(), "dbx_viewedit_shots");
const PROFILE = path.join(os.tmpdir(), "dbx_viewedit_edge");
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const res = [];
const ok = (c, m) => { res.push((c ? "ok " : "FAIL ") + m); console.log((c ? "ok " : "FAIL ") + m); };
function req(method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: data ? { "Content-Type": "application/json", "Content-Length": data.length } : {} }, (s) => {
      const ch = []; s.on("data", (c) => ch.push(c)); s.on("end", () => { try { resolve(JSON.parse(Buffer.concat(ch).toString("utf8"))); } catch (e) { resolve({}); } });
    });
    r.on("error", reject); if (data) r.write(data); r.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const original = fs.readFileSync(DECKS);
  fs.rmSync(SCRATCH, { recursive: true, force: true }); fs.mkdirSync(SCRATCH, { recursive: true });
  let edge = null;
  try {
    const deck = await req("POST", "/api/decks", { name: "_scratch_viewedit_qa", path: SCRATCH });
    if (!deck.ok) throw new Error("deck " + JSON.stringify(deck));
    const d = deck.id;
    const mint = await req("POST", "/api/new-card", { d, p: "", name: "scratch-viewedit" });
    if (!mint.ok) throw new Error("mint " + JSON.stringify(mint));
    const rel = mint.rel || "scratch-viewedit.rosedoc";
    if (/live-deck/i.test(rel)) throw new Error("refusing a protected live-deck path");
    let c = await req("GET", "/api/crate?d=" + d + "&p=" + encodeURIComponent(rel));
    c = await req("POST", "/api/cabinets", { d, p: rel, meta_sig: c.meta_sig, cu_sig: c.cu_sig,
      io: { fields: [{ type: "input", label: "type", value: "concept" }, { type: "input", label: "written-by", value: "owner, editor" }] },
      ab: { fields: [{ type: "bool", label: "checked", value: true }] },
      dx: { fields: [{ type: "input", label: "lookup", value: "thorn candles" }] },
      cu: { fields: [{ type: "textbox", label: "summary", value: "a throwaway card for testing the two sides" }],
        thoughts: [{ id: "lantern", leaf: "lantern", at: 1762900000 }, { id: "moth", leaf: "moth", at: 1762900000 }],
        threads: [{ id: "", at: 1762900000, from: "misery", rel: "sounds like", to: "oasis" }, { id: "", at: 1762900000, from: "lantern", rel: "connected to", to: "moth" }] } });
    ok(c.ok, "seeded scratch cabinet " + (c.ok ? "" : JSON.stringify(c).slice(0, 200)));
    const n1 = await req("POST", "/api/cab-note", { d, p: rel, note: { house: "ab", title: "look up thorn candle folklore", body: "on the AB cabinet" } });
    ok(n1.ok, "seeded scratch note");

    edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--remote-debugging-port=9333", "--user-data-dir=" + PROFILE, "--window-size=1100,1500", "--no-first-run", "about:blank"], { stdio: "ignore" });
    let tabs = null;
    for (let i = 0; i < 40 && !tabs; i++) { await sleep(250); tabs = await new Promise((r) => http.get("http://127.0.0.1:9333/json", (s) => { const ch = []; s.on("data", (x) => ch.push(x)); s.on("end", () => { try { r(JSON.parse(Buffer.concat(ch))); } catch (e) { r(null); } }); }).on("error", () => r(null))); }
    const page = tabs.find((t) => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r));
    let id = 0; const wait = {}; const errors = [];
    ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; } if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text + " " + ((m.params.exceptionDetails.exception || {}).description || "")); if (m.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true }); });
    const send = (method, params) => new Promise((r) => { const i = ++id; wait[i] = r; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
    const ev = async (expr) => { const m = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); return m.result && m.result.result ? m.result.result.value : undefined; };
    const until = async (expr, ms) => { for (let t = 0; t < (ms || 8000); t += 100) { if (await ev(expr)) return true; await sleep(100); } return false; };
    const shot = async (file, sel) => {
      let clip;
      if (sel) { const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView(); const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + scrollY, w: b.width, h: b.height }; })()`); clip = { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 }; }
      const m = await send("Page.captureScreenshot", clip ? { format: "png", clip, captureBeyondViewport: true } : { format: "png" });
      fs.writeFileSync(path.join(OUT, file), Buffer.from(m.result.data, "base64"));
    };
    await send("Runtime.enable"); await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 1500, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: "http://127.0.0.1:" + PORT + "/" });
    await until("document.readyState === 'complete' && !!document.getElementById('cols')");
    await ev(`localStorage.setItem("dbx.deck", ${JSON.stringify(d)}); localStorage.setItem("dbx.split", "260"); true`);
    await send("Page.navigate", { url: "http://127.0.0.1:" + PORT + "/?v=e2e" });
    ok(await until(`[...document.querySelectorAll('.it.card')].some(e => /scratch-viewedit/i.test(e.textContent))`), "scratch card listed");
    await ev(`[...document.querySelectorAll('.it.card')].find(e => /scratch-viewedit/i.test(e.textContent)).click(); true`);
    ok(await until(`!!document.getElementById('cabeditbtn')`), "Edit button on the cabinet strip");
    await ev(`document.getElementById('cabtog').click(); true`);
    ok(await until(`!!document.querySelector('.cab-read')`), "committed side shows");
    ok(await ev(`document.querySelectorAll('.cab-body [data-act=flabel], .cab-body [data-act=fval], .cab-body [data-act=tfrom], .cab-body [data-act=ntitle]').length === 0`), "committed side has no edit inputs");
    ok(await ev(`!!document.querySelector('.rv-sec-crates') && !!document.querySelector('.rv-sec-meta') && !document.querySelector('.cab-add') && !document.querySelector('.cab-swap') && !document.querySelector('[data-xlpick]')`), "view mode has folds but no add forms");
    ok(await ev(`document.querySelectorAll('.rv-sec-notes .rv-note').length === 1`), "seeded note is shown once in view");
    ok(await ev(`document.querySelectorAll('.cab-fold[data-fold]').length === 5`), "five cabinet folds");
    ok(await ev(`document.querySelector('.cab-fold[data-fold=meta]').classList.contains('open') && document.querySelector('.cab-fold[data-fold=notes]').classList.contains('open') && !document.querySelector('.cab-fold[data-fold=crates]').classList.contains('open')`), "folds with items start open, empty crates starts closed");
    await ev(`document.querySelector('[data-fold-tog=meta]').click(); true`);
    ok(await ev(`!document.querySelector('.cab-fold[data-fold=meta]').classList.contains('open') && localStorage.getItem('dbx.cabfold.meta') === '0'`), "fold toggle remembers closed");
    await ev(`document.querySelector('[data-fold-tog=meta]').click(); true`);
    ok(await ev(`document.querySelectorAll('.rv-f').length >= 5 && document.querySelectorAll('.rv-pin.h-cu').length === 2 && document.querySelectorAll('.rv-sec-tags .rv-thr').length === 2 && document.querySelectorAll('.rv-note').length >= 1 && document.querySelectorAll('.cab-mark').length >= 1`), "chips, pins, natural threads, notes and house letters render from the real crate");
    ok((await ev(`document.querySelector('.rv-sec-tags .rv-thr').innerText.replace(/\\s+/g,' ').trim()`) || "").replace(/^C\s+/, "") === "misery › sounds like › oasis", "thread line reads from › rel › to");
    await shot("committed-side-real.png", ".pc .cab");
    await shot("committed-side-real-full.png");
    await ev(`(() => { const e = [...document.querySelectorAll('.rv-thr')][1]; e.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return true; })()`);
    ok(await until(`!!document.querySelector('.cab-add')`), "double-click goes to edit side");
    ok(await ev(`!!document.querySelector('.cab-add-meta') && !!document.querySelector('.cab-add-tags') && !!document.querySelector('.cab-add-notes')`), "edit mode shows the add forms");
    ok(await ev(`document.activeElement && document.activeElement.dataset.act === 'tfrom' && document.activeElement.dataset.i === '1'`), "focus lands on that thread");
    await ev(`document.activeElement.blur(); true`);
    await shot("edit-side-real.png", ".pc .cab");
    // Cancel
    await ev(`(() => { const e = document.querySelector('[data-act=fval][data-h=io][data-i="0"]'); e.value = 'CANCELME'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await ev(`document.getElementById('cabcancel').click(); true`);
    ok(await until(`!!document.querySelector('.cab-read')`), "Cancel returns to chips");
    let v = (await req("GET", "/api/crate?d=" + d + "&p=" + encodeURIComponent(rel))).view;
    ok(JSON.stringify(v).indexOf("CANCELME") < 0, "Cancel wrote nothing to disk");
    // Done
    await ev(`document.getElementById('cabeditbtn').click(); true`);
    await until(`!!document.querySelector('.cab-add')`);
    await ev(`(() => { const e = document.querySelector('[data-act=fval][data-h=io][data-i="0"]'); e.value = 'concept-2'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await ev(`document.getElementById('addfrom').value='bramble'; document.getElementById('addrel').value='rhymes with'; document.getElementById('addto').value='wick'; document.getElementById('addthr').click(); true`);
    await sleep(200);
    ok(await ev(`document.getElementById('cabsave').textContent`) === "Unsaved", "staged edits show Unsaved");
    v = (await req("GET", "/api/crate?d=" + d + "&p=" + encodeURIComponent(rel))).view;
    ok(JSON.stringify(v).indexOf("bramble") < 0, "nothing written before Done");
    await ev(`document.getElementById('cabdone').click(); true`);
    ok(await until(`!!document.querySelector('.cab-read') && document.querySelector('.cab-read').innerText.includes('bramble')`), "Done returns to chips with the new thread");
    v = (await req("GET", "/api/crate?d=" + d + "&p=" + encodeURIComponent(rel))).view;
    const io = Array.isArray(v.io) ? v.io : (v.io && v.io.fields) || [];
    ok(io.some((f) => f.label === "type" && f.value === "concept-2"), "Done saved the field");
    ok(((v.cu || {}).threads || []).some((t) => t.from === "bramble" && t.rel === "rhymes with" && t.to === "wick"), "Done saved the thread");
    // 409: change on disk behind the page, then Done
    await ev(`document.getElementById('cabeditbtn').click(); true`); await until(`!!document.querySelector('.cab-add')`);
    const fresh = await req("GET", "/api/crate?d=" + d + "&p=" + encodeURIComponent(rel));
    const behind = await req("POST", "/api/cabinets", { d, p: rel, meta_sig: fresh.meta_sig, dx: { fields: [{ type: "input", label: "lookup", value: "changed elsewhere" }] } });
    ok(behind.ok, "outside change written");
    await ev(`(() => { const e = document.querySelector('[data-act=fval][data-h=io][data-i="0"]'); e.value = 'concept-3'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await ev(`document.getElementById('cabdone').click(); true`);
    ok(await until(`!!document.getElementById('cabreload')`), "409 shows Reload and stays on edit side");
    ok(await ev(`!!document.querySelector('.cab-add')`), "still editing after 409");
    await ev(`document.getElementById('cabreload').click(); true`); await sleep(800);
    await ev(`document.getElementById('cabdone').click(); true`);
    ok(await until(`!!document.querySelector('.cab-read')`), "Done after Reload returns to chips");
    v = (await req("GET", "/api/crate?d=" + d + "&p=" + encodeURIComponent(rel))).view;
    const io3 = Array.isArray(v.io) ? v.io : (v.io && v.io.fields) || [];
    const dx3 = Array.isArray(v.dx) ? v.dx : (v.dx && v.dx.fields) || [];
    ok(io3.some((f) => f.value === "concept-3"), "my edit kept after Reload");
    ok(dx3.some((f) => f.value === "changed elsewhere"), "outside change kept after Reload");
    // Ctrl+Shift+E
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "e", code: "KeyE", modifiers: 10, windowsVirtualKeyCode: 69 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "e", code: "KeyE", modifiers: 10, windowsVirtualKeyCode: 69 });
    ok(await until(`!!document.querySelector('.cab-add')`, 3000), "Ctrl+Shift+E flips to edit side");
    await ev(`document.getElementById('cabcancel').click(); true`);
    ok(errors.length === 0, "no page errors " + errors.join(" | "));
    ws.close();
  } finally {
    if (edge) { try { edge.kill(); } catch (e) {} await sleep(1200); }
    fs.writeFileSync(DECKS, original); console.log("ok restored decks.yaml");
    fs.rmSync(SCRATCH, { recursive: true, force: true }); console.log(fs.existsSync(SCRATCH) ? "FAIL scratch still there" : "ok deleted scratch folder");
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { console.log("note: temp Edge profile left at " + PROFILE); }
  }
  console.log(res.every((r) => r.startsWith("ok")) ? "E2E view/edit passed" : "E2E view/edit had failures");
  process.exit(res.every((r) => r.startsWith("ok")) ? 0 : 1);
}
main().catch((e) => { console.error("ERROR", e.stack || e); process.exit(2); });
