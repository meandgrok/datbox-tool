"use strict";
/* Node checks for DBX_SECTIONTAGS 20261126 (step 6): Cabinet tags and threads on the section engine.
   Pure ops, the cu_sig body (one list, crate links verbatim), 409 set-merge and the one real clash, and the
   engine against a fake /api/cabinets that keeps cu_sig the way the server does. No live server is touched. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
function grab(name) {
  const at = src.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (at < 0) { console.error("missing " + name + " in app.js"); process.exit(1); }
  const rest = src.slice(at + 1);
  const next = rest.slice(1).search(/\n(async function|function|const|let|\/\*|document\.|\$\(|drag\()/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}
const names = ["clone", "cabPath", "adoptCrate", "pinKey", "threadKey", "sameVal",
  "when", "ledVal", "houseBits", "fieldList", "houseLetter", "cabMark", "isCrateThread", "xlNorm", "xlNode",
  "cabFoldOpen", "cabSecCounts", "cabSec", "cabTagChips", "cabTagKey", "tagSlug", "headerTagList", "cabTagsViewHTML",
  "noteIsLegacy", "noteContentKey", "visibleNotes", "crateLinkCount", "incomingLinkRows", "splitChipWords", "chipDupeKind",
  "tagsThreadText", "tagsPinsOf", "tagsThreadsOf", "tagsThreadNorm", "tagsThreadFind", "applyTagsOp", "tagsOpCheck",
  "invertTagsOp", "tagsOpLabel", "tagsPinsPayload", "tagsListsBody", "tagsOpBody", "tagsRebase",
  "cabTagsTrayHTML", "cabTagsThreadRowsHTML", "cabTagsAddHTML", "cabTagsClashHTML", "cabTagsSecHTML",
  "secOn", "cabSecBtnHTML", "cabSecNoteHTML", "secState", "secReset", "secNoteSet", "secEnqueue", "secSaved",
  "metaOpLabel", "invertMetaOp", "cuSpec", "sendCuOp", "sendTagsOp", "saveTagsPicks", "dropTagsPicks", "tagsUndo", "secClashId"];
const painted = [];
const sandbox = {
  st: { deck: "scratch", path: ["_scratch"], pick: "x.rosedoc", cabGuess: {}, cabGuessFocus: {}, back: null, crate: null, xidx: [], cab: null, cabEdit: false },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  ico: (name) => '<svg class="ico" data-name="' + name + '"></svg>',
  q: (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"),
  paintSection: (id, focus) => { painted.push({ id, focus }); },
  paintCabChrome: () => {}, drawCard: () => {}, console,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
};
vm.runInNewContext(names.map(grab).join("\n"), sandbox);
const S = sandbox, st = S.st;
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }
const J = (x) => JSON.stringify(x);
const clone = (x) => JSON.parse(J(x));

const A = "crate.AAAAAAAAAAAAAAAA", B = "crate.BBBBBBBBBBBBBBBB";
const crateLink = { id: A + "*related to>" + B, at: 1700000001, from: A, rel: "related to", to: B };
const nat = { id: "misery*sounds like>oasis", at: 1700000002, from: "misery", rel: "sounds like", to: "oasis" };
const crateLink2 = { id: "x", at: 1700000003, from: A, rel: "mentions", to: "crate.CCCCCCCCCCCCCCCC" };
const base = { headers: { title: "X", tags: "#alice" }, io: [], ab: { fields: [] }, dx: [],
  cu: { fields: [], pins: [{ id: "moth", leaf: "moth", at: 1700000000 }], threads: [crateLink, nat, crateLink2] }, notes: [], tps: [{ title: "created", at: 1 }] };

/* ---- pure ---- */
const add = { t: "pinadd", pins: [{ id: "owl", leaf: "owl", at: 5 }] };
let r = S.applyTagsOp(base, add);
ok(J(r.pins.map((p) => p.leaf)) === J(["moth", "owl"]) && base.cu.pins.length === 1, "pin add appends, base untouched");
ok(J(S.applyTagsOp({ cu: { pins: r.pins, threads: [] } }, S.invertTagsOp(add)).pins) === J(base.cu.pins), "pin add inverse removes it");
ok(S.tagsOpCheck(base, { t: "pinadd", pins: [{ id: "moth", leaf: "moth" }] }) === "dupe" && S.tagsOpCheck(base, add) === "", "pin dupe check");
ok(S.tagsOpCheck(base, { t: "pindel", pins: [{ leaf: "nope" }] }) === "skip", "removing a missing pin is a no-op");
const pinBody = S.tagsOpBody(base, add, "c1", "d", "p");
ok(J(Object.keys(pinBody).sort()) === J(["cu", "cu_sig", "d", "p"]) && J(Object.keys(pinBody.cu)) === J(["thoughts"]), "pin body: cu_sig + cu.thoughts only (threads not sent)");
ok(J(pinBody.cu.thoughts[0]) === J({ id: "moth", leaf: "moth", at: 1700000000 }), "existing pin keeps its at");
ok(!("meta_sig" in pinBody) && !("tps" in pinBody) && !("fields" in pinBody.cu), "pin body never touches meta.yaml");

const tadd = { t: "thradd", thread: { from: "moth", rel: "is", to: "flame" }, at: 3 };
const tb = S.tagsOpBody(base, tadd, "c1", "d", "p");
ok(J(Object.keys(tb.cu)) === J(["threads"]) && tb.cu.threads.length === 4, "thread body: cu.threads only, full list");
ok(J(tb.cu.threads.filter((t) => S.isCrateThread(t))) === J([crateLink, crateLink2]), "crate links sent verbatim (id, at, order)");
const tdel = { t: "thrdel", key: S.threadKey(nat), at: 1, thread: nat };
const db = S.tagsOpBody(base, tdel, "c1", "d", "p");
ok(db.cu.threads.length === 2 && J(db.cu.threads) === J([crateLink, crateLink2]), "removing a thread keeps both crate links");
ok(S.tagsOpCheck(base, { t: "thrdel", key: S.threadKey(crateLink), at: 0, thread: crateLink }) === "locked", "a crate link cannot be removed here");
ok(J(S.applyTagsOp(base, { t: "thrdel", key: S.threadKey(crateLink), at: 0 }).threads) === J(base.cu.threads), "apply refuses to touch a crate link");
const to = { from: "misery", rel: "rhymes with", to: "oasis" };
const tset = { t: "thrset", key: S.threadKey(nat), at: 1, from: nat, to };
const sb = S.tagsOpBody(base, tset, "c1", "d", "p");
ok(J(sb.cu.threads[1]) === J(to) && J(sb.cu.threads[0]) === J(crateLink) && J(sb.cu.threads[2]) === J(crateLink2), "edit replaces in place; links untouched");
ok(J(S.applyTagsOp({ cu: { threads: sb.cu.threads } }, S.invertTagsOp(tset)).threads[1]) === J(nat), "edit inverse restores the old thread");
ok(S.tagsOpLabel(add) === "Added #owl" && S.tagsOpLabel(tdel) === "Removed “misery › sounds like › oasis”" && S.tagsOpLabel(tset) === "Saved “misery › rhymes with › oasis”", "toast labels");

/* rebase */
const fresh = clone(base);
fresh.cu.pins.push({ id: "bee", leaf: "bee", at: 9 });
fresh.cu.threads.push({ id: "n", at: 77, from: A, rel: "new link", to: B });
let rb = S.tagsRebase(add, fresh);
ok(rb.clashes.length === 0 && J(rb.lists.pins.map((p) => p.leaf)) === J(["moth", "bee", "owl"]), "pin rebase keeps their pin and adds mine");
rb = S.tagsRebase(tdel, fresh);
ok(rb.clashes.length === 0 && rb.lists.threads.length === 3 && rb.lists.threads.some((t) => t.rel === "new link" && t.at === 77), "thread rebase keeps their new crate link verbatim");
const gone = clone(base); gone.cu.threads.splice(1, 1, { from: "misery", rel: "echoes", to: "oasis", id: "q", at: 3 });
rb = S.tagsRebase(tset, gone);
ok(rb.clashes.length === 1 && rb.clashes[0].yours.rel === "rhymes with" && rb.clashes[0].theirs === null, "edited thread changed elsewhere is a real clash");

/* ---- engine against a fake server ---- */
const server = { view: clone(base), sig: 1, bodies: [], writes: 0 };
function pack() { return { ok: true, crate: "crate.T", view: clone(server.view), meta_sig: "m1", cu_sig: "c" + server.sig, notes_sig: "n", stashes: [] }; }
function other(fn) { fn(server.view); server.sig++; }
S.api = async (url, b) => {
  if (url.startsWith("api/crate?")) return Object.assign(pack(), { status: 200 });
  server.bodies.push(clone(b));
  if (b.cu_sig !== "c" + server.sig) return { ok: false, stale: true, status: 409 };
  if (b.cu.thoughts) server.view.cu.pins = clone(b.cu.thoughts);
  if (b.cu.threads) server.view.cu.threads = clone(b.cu.threads).map((t) => Object.assign({ id: t.from + "*" + t.rel + ">" + t.to, at: t.at || 999 }, t));
  server.sig++; server.writes++;
  return Object.assign(pack(), { status: 200 });
};
const links = () => server.view.cu.threads.filter((t) => S.isCrateThread(t));
(async () => {
  S.adoptCrate(pack());
  st.secEdit = { tags: true };
  r = await S.secEnqueue("tags", () => S.sendTagsOp(add, {}));
  ok(r === true && server.view.cu.pins.some((p) => p.leaf === "owl") && st.cab.cu_sig === "c2", "pin add saves at once with cu_sig");
  ok(st.secNote.tags.msg === "Added #owl" && st.secNote.tags.inv.t === "pindel", "toast with undo");
  S.tagsUndo(); await st.secQueue;
  ok(!server.view.cu.pins.some((p) => p.leaf === "owl") && /^Undone/.test(st.secNote.tags.msg), "undo removes the pin");
  r = await S.secEnqueue("tags", () => S.sendTagsOp(tadd, {}));
  ok(r && server.view.cu.threads.some((t) => t.to === "flame") && J(links()) === J([crateLink, crateLink2]), "thread add saves, crate links identical");
  const nB = server.bodies.length;
  r = await S.secEnqueue("tags", () => S.sendTagsOp({ t: "thradd", thread: { from: "moth", rel: "is", to: "flame" }, at: 9 }, {}));
  ok(r === false && server.bodies.length === nB && st.secNote.tags.msg === "already there", "dupe thread sends nothing");
  other((v) => { v.cu.threads.push({ id: "z", at: 55, from: A, rel: "cites", to: B }); });
  r = await S.secEnqueue("tags", () => S.sendTagsOp({ t: "thrdel", key: S.threadKey(nat), at: 1, thread: nat }, {}));
  ok(r === true && !server.view.cu.threads.some((t) => t.from === "misery") && links().some((t) => t.rel === "cites" && t.at === 55) && /merged/.test(st.secNote.tags.msg), "409 merges once (their new link kept) and retries");
  ok(links().length === 3 && J(links().slice(0, 2)) === J([crateLink, crateLink2]), "older crate links never rewritten");
  const flame = server.view.cu.threads.find((t) => t.to === "flame");
  other((v) => { v.cu.threads = v.cu.threads.filter((t) => t.to !== "flame"); });
  const nW = server.writes;
  r = await S.secEnqueue("tags", () => S.sendTagsOp({ t: "thrset", key: S.threadKey(flame), at: 1, from: flame, to: { from: "moth", rel: "loves", to: "flame" } }, {}));
  ok(r === false && server.writes === nW && st.secClash.tags && /data-sec-clash-save="tags"/.test(S.cabTagsClashHTML()), "real clash: picker, nothing written");
  ok(S.secClashId() === "tags", "Edit all sees the open clash");
  r = await S.secEnqueue("tags", () => S.saveTagsPicks());
  ok(r === true && server.view.cu.threads.some((t) => t.rel === "loves") && !st.secClash.tags, "Save picks (yours) adds your thread");
  other((v) => { v.cu.pins.push({ id: "x1", leaf: "x1", at: 1 }); });
  const realApi = S.api; let bumps = 0;
  S.api = async (url, b) => { if (url === "api/cabinets" && bumps < 2) { bumps++; other(() => {}); } return realApi(url, b); };
  const nW2 = server.writes;
  r = await S.secEnqueue("tags", () => S.sendTagsOp({ t: "pinadd", pins: [{ id: "late", leaf: "late", at: 1 }] }, {}));
  ok(r === false && server.writes === nW2 && /changed again/.test(st.secNote.tags.msg), "second 409 stops with a note");
  S.api = realApi;
  ok(server.bodies.every((b) => !("meta_sig" in b) && !("tps" in b) && !("notes" in b) && !(b.cu.thoughts && b.cu.threads)), "every tags body is cu_sig + one list");
  ok(J(server.view.tps) === J([{ title: "created", at: 1 }]), "created stamp untouched");

  /* ---- markup ---- */
  st.secEdit = {}; st.secAdd = {}; st.secNote = {}; st.secClash = {};
  S.adoptCrate(pack());
  let h = S.cabTagsSecHTML(st.cab.view);
  ok(/data-sec-btn="tags"/.test(h) && /data-name="pencil"/.test(h) && /data-ed="pin"/.test(h) && !/is-editing/.test(h), "read: pencil, view chips");
  st.cabEdit = true; ok(!/data-sec-btn/.test(S.cabTagsSecHTML(st.cab.view)), "no pencil in Edit all"); st.cabEdit = false;
  st.secEdit.tags = true;
  h = S.cabTagsSecHTML(st.cab.view);
  ok(/is-editing/.test(h) && /is-done/.test(h) && /cab-subhead">Tags</.test(h) && /cab-subhead">Threads</.test(h), "editing: Done, two subheads");
  ok(/data-sec-tray="tags"/.test(h) && /id="secaddpin"/.test(h) && /data-sec-unpin="moth"/.test(h) && /cab-chip is-lock/.test(h), "chip tray with locked page tags");
  ok(!/data-act=|data-cab-tray|id="addpin"|data-add="thread"/.test(h), "no Edit-all hooks (staged handlers cannot grab it)");
  ok(/class="cab-srow cab-trow h-cu" data-i="\d"/.test(h) && /data-tf="rel"/.test(h) && !/crate\.AAAA/.test(h.split("cab-subhead\">Threads")[1] || ""), "thread rows only for natural threads (no crate links)");
  ok(/data-sec-add="tags"/.test(h) && !/<form/.test(h), "add thread is a ghost line");
  st.secAdd.tags = { from: "a" };
  h = S.cabTagsSecHTML(st.cab.view);
  ok(/data-add="secthread"/.test(h) && /id="secaddfrom"[^>]*value="a"/.test(h) && /id="secaddto"/.test(h), "open add row keeps its draft");

  /* ---- wiring ---- */
  ok(/\+ cabTagsSecHTML\(v, n\.tags\)/.test(src) && /bindTagsSection\(root\.querySelector\('\.cab-fold\[data-fold="tags"\]'\)\)/.test(src), "read view renders and binds the tags section");
  ok(/if \(id === "tags"\) bindTagsSection\(fresh\);/.test(src), "paintSection repaints only the tags fold");
  ok(/async function cabUnpinLeaf\(leaf\)/.test(src) && !/[^.\w]unpinLeaf\(leaf\)/.test(src.slice(src.indexOf("function bindCabChipTray"), src.indexOf("\nfunction bindCabinet"))), "Edit-all tray Backspace/Delete removal calls a real function");
  ok(/open\.length \|\| st\.secPending > 0[\s\S]*?await \(st\.secQueue \|\| Promise\.resolve\(\)\);[\s\S]*?const cid = secClashId\(\);/.test(src), "Edit all waits for any section");

  if (fails) { console.error(fails + " failed"); process.exit(1); }
  console.log("all sectiontags checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
