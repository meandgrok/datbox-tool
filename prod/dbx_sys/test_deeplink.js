"use strict";
/* Node checks for DATBOX's deep link and the quiet look at a picture (STEP4D1/4D, 20261125): ?crate= / #crate= and the
   desk's "open-path" open a card through goCrate (never a picture); openInRom picks the desk door, then a host window, then
   a tab; the look is escaped text, appears under a picture or as a popover, and "Open in File Cabinet" goes to the plate.
   No server needed. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
function grab(name) {
  const at = src.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (at < 0) { console.error("missing " + name + " in app.js"); process.exit(1); }
  const rest = src.slice(at + 1);
  const next = rest.slice(1).search(/\n(async function|function|const|let|\/\*|document\.|\$\(|drag\(|if \(|window\.)/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}
function line(name) { const m = src.match(new RegExp("\\nconst " + name + " = [^\\n]+")); if (!m) { console.error("missing const " + name); process.exit(1); } return m[0]; }
let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }
const A = "crate.AAAAAAAAAAAAAAAA", S = "crate.5111111111111111";

class Node {
  constructor(tag) { this.tagName = tag; this.cls = new Set(); this.attrs = {}; this.innerHTML = ""; this.style = {}; this.next = null; this.prev = null; this.isConnected = true; this.textContent = ""; this.offsetWidth = 320; this.offsetHeight = 120; }
  get className() { return [...this.cls].join(" "); } set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() { const c = this.cls; return { add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x) }; }
  get previousElementSibling() { return this.prev; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } setAttribute(k, v) { this.attrs[k] = String(v); }
  after(n) { n.prev = this; this.next = n; world.inline.push(n); }
  remove() { world.inline = world.inline.filter((x) => x !== this); if (world.pop === this) world.pop = null; }
  getBoundingClientRect() { return { left: 100, right: 500, top: 80, bottom: 300 }; }
}
const world = { inline: [], pop: null, opened: [], desk: [], hostWin: [] };
const sandbox = {
  st: { xidx: [{ crate: A, title: "Alpha", kind: "", deck: "d1", path: "x/a.rosedoc" }, { crate: S, title: "Leaf", kind: "still", caption: "After rain.", deck: "c1", path: "g/l.roseimg" }] },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))
};
sandbox.q = (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
sandbox.$ = (id) => (id === "piclook" ? world.pop : null);
sandbox.document = {
  createElement: (t) => new Node(t),
  querySelectorAll: () => world.inline.slice(),
  body: { appendChild: (n) => { world.pop = n; } }
};
sandbox.window = { innerWidth: 1200, innerHeight: 800, open: (...a) => { world.opened.push(a); return {}; }, pywebview: null };
sandbox.location = { pathname: "/" };
sandbox.URLSearchParams = URLSearchParams; sandbox.URL = URL;
let apiAnswer = null, bootGate = null, went = [];
sandbox.api = async () => apiAnswer;
sandbox.loadXidx = async () => {};
sandbox.goCrate = async (id) => { went.push(id); };
sandbox.bootReady = new Promise((r) => { bootGate = r; });
vm.runInNewContext(line("LOOK") + "\n" + ["xlNorm", "deepCrate", "jumpCrate", "openInRom", "lookSize", "lookFacts", "lookHTML", "fetchLook", "closeLookInline", "closeLookPop", "showLookPop", "toggleLook", "openLookPop", "lookOpen", "armPic"].map(grab).join("\n"), sandbox);

// deep link parsing
ok(sandbox.deepCrate("?crate=crate.aaaaaaaaaaaaaaaa", "") === A, "?crate= is normalised");
ok(sandbox.deepCrate("", "#crate=AAAAAAAAAAAAAAAA") === A, "#crate= works, with or without the prefix");
ok(sandbox.deepCrate("?mindset=x&crate=" + A, "") === A, "other params are left alone");
ok(sandbox.deepCrate("?crate=nope", "#crate=zzz") === "" && sandbox.deepCrate("", "") === "", "anything that is not a crate is ignored");
ok(sandbox.deepCrate("?crate=" + A, "#crate=" + S) === A, "the query wins over the hash");

(async () => {
  // the jump waits for boot and opens cards only
  const p1 = sandbox.jumpCrate(A.toLowerCase());
  await new Promise((r) => setTimeout(r, 20));
  ok(went.length === 0, "a jump waits for the usual boot to finish");
  bootGate();
  ok((await p1) === true && went[0] === A, "a card crate opens through goCrate");
  went = [];
  ok((await sandbox.jumpCrate(S)) === false && went.length === 0, "a picture crate is not a card: left alone");
  ok((await sandbox.jumpCrate("crate.9999999999999999")) === false && (await sandbox.jumpCrate("junk")) === false && went.length === 0, "an unknown or bad crate does nothing");

  // jumping between roms
  let called = [];
  sandbox.window.pywebview = { api: { open_rom: (...a) => called.push(a) } };
  ok(sandbox.openInRom("cc.tfc", S, "http://127.0.0.1:43179") === true && called.length === 1 && called[0][0] === "cc.tfc" && called[0][1] === S && world.opened.length === 0, "inside the desk, open_rom(sku, crate) is used");
  sandbox.window.pywebview = null; sandbox.location.pathname = "/rom/cc.dbx/";
  ok(sandbox.openInRom("cc.tfc", S, "http://127.0.0.1:43179") === true && world.opened[0][0] === "/rom/cc.tfc/?crate=" + S, "under the Surface /rom/ door the sibling is /rom/<sku>/");
  world.opened = []; sandbox.location.pathname = "/";
  ok(sandbox.openInRom("cc.tfc", S, "http://127.0.0.1:43179/") === true && world.opened[0][0] === "http://127.0.0.1:43179/?crate=" + S && world.opened[0][2] === "noopener", "outside the desk a tab opens on ?crate=");
  world.opened = []; const wins = [];
  sandbox.window.pywebview = { api: { new_window: (...a) => { wins.push(a); return "ok"; } } };
  ok(sandbox.openInRom("cc.tfc", S, "http://127.0.0.1:43179") === true && wins.length === 1 && world.opened.length === 0 && wins[0][0].endsWith("/?crate=" + S), "a host window is preferred to a tab");
  sandbox.window.pywebview = { api: { new_window: () => "err: refused" } };
  ok(sandbox.openInRom("cc.tfc", S, "http://127.0.0.1:43179") === true && world.opened.length === 1, "a refused host window falls back to a tab");
  world.opened = []; sandbox.window.pywebview = null;
  ok(sandbox.openInRom("cc.tfc", S, "") === false && world.opened.length === 0, "with nowhere to go it says no and opens nothing");

  // the look: escaped text, quiet when empty
  ok(sandbox.lookSize(512) === "512 B" && sandbox.lookSize(8000) === "8 KB" && sandbox.lookSize(2 * 1048576) === "2.0 MB", "sizes read like the plate's");
  ok(sandbox.lookFacts({ format: "PNG", width: 960, height: 540, bytes: 8000 }) === "PNG \u00b7 960 \u00d7 540 \u00b7 8 KB" && sandbox.lookFacts(null) === "" && sandbox.lookFacts({}) === "", "one mono line of facts, or none");
  const h = sandbox.lookHTML({ crate: S, title: "A <b>leaf</b>", caption: "Say \"hi\" & go", tags: ["oak", "<x>"], facts: { format: "PNG", width: 10, height: 20, bytes: 100 }, tfc_url: "http://127.0.0.1:43179" });
  ok(!/<b>|<x>/.test(h) && /A &lt;b&gt;leaf&lt;\/b&gt;/.test(h) && /Say &quot;hi&quot; &amp; go/.test(h) && /class="pl-tag">&lt;x&gt;</.test(h), "title, caption and tags are escaped");
  ok(/class="pl-open" data-crate="crate.5111111111111111" data-tfc="http:\/\/127.0.0.1:43179">Open in File Cabinet/.test(h), "open carries the crate and the cabinet's address");
  const bare = sandbox.lookHTML({ crate: S, title: "", caption: "  ", tags: [], facts: null });
  ok(!/pl-cap|pl-tags/.test(bare) && />crate.5111111111111111<\/span>/.test(bare) && /class="pl-title">crate.5111111111111111</.test(bare), "no caption or tags adds no lines; the crate stands in for missing words");
  ok((sandbox.lookHTML({ crate: S, tags: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] }).match(/class="pl-tag"/g) || []).length === 8, "at most eight tags");

  // fetching: the live answer, else the catalog row, else nothing
  apiAnswer = { ok: true, crate: S, title: "T" };
  ok((await sandbox.fetchLook(S)).title === "T", "the picture-look answer is used");
  apiAnswer = { ok: false };
  const fb = await sandbox.fetchLook(S);
  ok(fb && fb.title === "Leaf" && fb.caption === "After rain." && fb.tags.length === 0, "without an answer the catalog's title and caption still show");
  ok((await sandbox.fetchLook(A)) === null, "a card (not a picture) has no look");

  // toggling under a figure
  apiAnswer = { ok: true, crate: S, title: "Leaf", caption: "c", tags: [], facts: null, tfc_url: "" };
  const fig = new Node("figure"); fig.className = "md-pic is-block"; fig.attrs["data-crate"] = S; fig.attrs["data-look"] = "1";
  fig.querySelector = (sel) => (sel === "figcaption" ? { textContent: "Leaf  rain" } : null);
  await sandbox.toggleLook(fig);
  ok(world.inline.length === 1 && world.inline[0].className === "pic-look" && fig.classList.contains("is-looked") && /Leaf/.test(world.inline[0].innerHTML) && world.pop === null, "a click puts the look under the picture");
  await sandbox.toggleLook(fig);
  ok(world.inline.length === 0 && !fig.classList.contains("is-looked"), "a second click puts it away");
  // a caption the figure already prints is not repeated under it
  ok(/class="pl-cap"/.test(sandbox.lookHTML({ crate: S, title: "T", caption: "After rain." })), "the caption shows when nothing else prints it");
  ok(!/pl-cap/.test(sandbox.lookHTML({ crate: S, title: "T", caption: "After  Rain." }, "after rain.")), "the same caption under a figure that prints it is left out");
  ok(/pl-cap/.test(sandbox.lookHTML({ crate: S, title: "T", caption: "After rain." }, "Another line")), "a different caption still shows");
  // inline picture and chip: a popover
  const sp = new Node("span"); sp.className = "md-pic"; sp.attrs["data-crate"] = S;
  await sandbox.toggleLook(sp);
  ok(world.inline.length === 0 && world.pop && world.pop.attrs.id === undefined && world.pop.id === "piclook" && world.pop.style.left === "510px" && world.pop.style.top === "80px", "a picture inside a sentence gets a popover beside it");
  const chip = new Node("a");
  await sandbox.openLookPop(S.toLowerCase(), chip);
  ok(world.pop && /Leaf/.test(world.pop.innerHTML), "a picture chip opens the same label as a popover");
  sandbox.window.innerWidth = 560;
  await sandbox.openLookPop(S, chip);
  ok(world.pop.style.top === "308px" && parseInt(world.pop.style.left, 10) <= 560 - 320, "with no room beside it, the popover goes below and stays on screen");
  sandbox.closeLookPop();
  ok(world.pop === null, "closing removes it");
  // a slow answer never lands after a newer click
  let release; apiAnswer = null;
  sandbox.api = () => new Promise((r) => { release = () => r({ ok: true, crate: S, title: "Slow" }); });
  const slow = sandbox.toggleLook(fig);
  sandbox.api = async () => ({ ok: true, crate: S, title: "Fast", caption: "", tags: [], facts: null });
  await sandbox.toggleLook(sp);
  release(); await slow;
  ok(world.pop && /Fast/.test(world.pop.innerHTML) && world.inline.length === 0, "only the latest click's look is shown");
  // open goes to the plate
  const btn = new Node("button"); btn.attrs["data-crate"] = S.toLowerCase(); btn.attrs["data-tfc"] = "http://127.0.0.1:43179";
  called = []; sandbox.window.pywebview = { api: { open_rom: (...a) => called.push(a) } };
  sandbox.lookOpen(btn);
  ok(called.length === 1 && called[0][0] === "cc.tfc" && called[0][1] === S, "'Open in File Cabinet' asks the desk for cc.tfc at the picture's crate");
  sandbox.window.pywebview = null; btn.attrs["data-tfc"] = ""; sandbox.lookOpen(btn);
  ok(/did not open/.test(btn.textContent), "if nothing can open File Cabinet the button says so");
  // arming
  const f2 = new Node("figure"); f2.className = "md-pic is-block"; f2.nodeType = 1; f2.matches = (s) => s === ".md-pic"; f2.tabIndex = -1;
  sandbox.armPic(f2);
  ok(f2.tabIndex === 0 && f2.getAttribute("data-look") === "1" && /details/.test(f2.getAttribute("data-tip")), "a picture on a card can be focused and says it opens details");
  const miss = new Node("figure"); miss.className = "md-pic is-miss"; miss.nodeType = 1; miss.matches = (s) => s === ".md-pic"; miss.tabIndex = -1;
  sandbox.armPic(miss);
  ok(miss.tabIndex === -1 && miss.getAttribute("data-look") === null, "a picture that was not found is left alone");

  // wiring
  ok(/if \(a\.classList\.contains\("xl-still"\)\) \{ if \(\$\("piclook"\) && LOOK\.at === a\) closeLookPop\(\); else \{ LOOK\.at = a; openLookPop\(a\.dataset\.crate, a\); \} \} else goCrate/.test(src), "a picture chip opens the look; a card chip still goes to the card");
  ok(/d\.desk !== "cc\.srf" \|\| d\.t !== "open-path"/.test(src) && /e\.source !== window\.parent \|\| e\.origin !== window\.__DESK_EMBED\.desk/.test(src), "the desk's open-path is accepted only from the desk frame");
  ok(/const bootReady = \(async/.test(src) && /try \{ await bootReady; \} catch \(e\) \{ return; \}\n  const want = deepCrate\(location\.search, location\.hash\)/.test(src), "the deep link runs after the usual boot settles");
  ok(/e\.key === "Escape" && \$\("piclook"\)/.test(src), "Esc puts the popover away");
  ok(src.indexOf("(?<!") < 0 && src.indexOf("(?<=") < 0, "app.js has no lookbehind (iOS Safari can parse it)");
  // the look's CSS may only use tokens that exist both plain (:root:not([data-dsc-skin])) and painted (:root[data-dsc-skin])
  const css = fs.readFileSync(path.join(__dirname, "app.css"), "utf8");
  const plain = css.slice(css.indexOf(":root:not([data-dsc-skin]) {"), css.indexOf(":root[data-dsc-skin] {"));
  const painted = css.slice(css.indexOf(":root[data-dsc-skin] {"));
  const used = Array.from(new Set(css.slice(css.indexOf("/* STEP4D")).match(/--dbx-[a-z0-9-]+/g) || []));
  const lacking = used.filter((v) => plain.indexOf("  " + v + ":") < 0 || painted.indexOf("  " + v + ":") < 0);
  ok(used.length > 8 && lacking.length === 0, "every --dbx token the look uses is defined plain and painted" + (lacking.length ? " (missing: " + lacking.join(", ") + ")" : ""));
  if (fails) { console.error(fails + " failed"); process.exit(1); }
  console.log("deep link and look tests passed");
})();
