"use strict";
/* Node checks for DBX_SECTIONLINKS 20261126 (step 7): Linked crates on the section engine.
   Crate id parsing (crate.HEX, bare hex, case, whitespace, a pasted line), resolve / miss / self / dupe,
   the cu_sig + cu.threads body (plain threads verbatim, pins and meta.yaml never sent), 409 set-merge, the
   clash, and the engine against a fake /api/cabinets. No live server is touched. */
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
const names = ["clone", "cabPath", "adoptCrate", "threadKey", "isCrateThread", "xlNorm", "xlNode", "ownCrate",
  "cratePathBins", "crateLocFromRow", "crateIdCopyHTML", "crateLocHTML", "crateLocText", "crateRowOf", "crateScanTitle", "crateScanPeer", "crateLinkCount", "incomingLinkRows", "houseBits", "fieldList", "when", "ledVal",
  "cabFoldOpen", "cabSecCounts", "cabSec", "cabTagKey", "cabTagChips", "tagSlug", "headerTagList",
  "noteIsLegacy", "noteContentKey", "visibleNotes",
  "tagsThreadsOf", "tagsThreadFind", "tagsOpCheck", "tagsOpBody", "tagsRebase", "tagsListsBody", "applyTagsOp", "tagsPinsOf", "tagsPinsPayload",
  "xlExtract", "linksHas", "linksPick", "linksThreadsBody", "applyLinksOp", "linksOpCheck", "invertLinksOp", "linksPeerTitle",
  "linksOpLabel", "linksOpBody", "linksListsBody", "linksRebase", "cuSpec", "sendCuOp", "sendLinksOp", "saveLinksPicks",
  "dropLinksPicks", "linksUndo", "cabCratesReadRowsHTML", "cabCratesEditRowsHTML", "linksPreviewHTML", "cabLinksAddHTML",
  "cabLinksClashHTML", "cabCratesSecHTML",
  "secOn", "cabSecBtnHTML", "cabSecNoteHTML", "secState", "secReset", "secNoteSet", "secEnqueue", "secSaved",
  "metaOpLabel", "invertMetaOp", "tagsOpLabel", "invertTagsOp", "secClashId"];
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

const ME = "crate.AAAAAAAAAAAAAAAA", B = "crate.BBBBBBBBBBBBBBBB", C = "crate.CA5410254BCB56CD", D = "crate.DDDDDDDDDDDDDDDD";
st.crate = { crate: ME };
st.xidx = [
  { crate: ME, title: "Me", house: "cu", deck: "d1", deck_name: "Deck", path: "me.rosedoc" },
  { crate: B, title: "Beta", house: "io", deck: "d1", deck_name: "Deck", path: "b.rosedoc" },
  { crate: C, title: "Carrie", house: "ab", deck: "d2", deck_name: "Kingdom", path: "c.rosedoc" },
  { crate: D, title: "Carrion moth", house: "dx", deck: "d2", deck_name: "Kingdom", path: "d.rosedoc", kind: "still" }];
const link = { id: ME + "*related to>" + B, at: 1700000001, from: ME, rel: "related to", to: B };
const nat = { id: "misery*sounds like>oasis", at: 1700000002, from: "misery", rel: "sounds like", to: "oasis" };
const base = { headers: { title: "Me" }, io: [], ab: { fields: [] }, dx: [],
  cu: { fields: [{ label: "mood", value: "grey" }], pins: [{ id: "moth", leaf: "moth", at: 1700000000 }], threads: [link, nat] }, notes: [], tps: [{ title: "created", at: 1 }] };

/* ---- id parsing ---- */
ok(S.xlExtract("crate.CA5410254BCB56CD") === C, "crate.HEX");
ok(S.xlExtract("CA5410254BCB56CD") === C && S.xlExtract("ca5410254bcb56cd") === C, "bare hex, any case");
ok(S.xlExtract("  crate . ca5410254BCB56cd \n") === C && S.xlExtract("Crate.ca5410254bcb56cd") === C, "whitespace and case around crate.");
ok(S.xlExtract("see Carrie (crate.CA5410254BCB56CD) deck Kingdom") === C && S.xlExtract("id: CA5410254BCB56CD, ok") === C, "a pasted line holding the id");
ok(S.xlExtract("CA5410254BCB56CD0") === "" && S.xlExtract("xCA5410254BCB56CD") === "" && S.xlExtract("CA5410254BCB56") === "" && S.xlExtract("Carrie") === "", "17 hex, glued text, short hex and words are not ids");

/* ---- resolve ---- */
let r = S.linksPick(base, "crate.ca5410254bcb56cd");
ok(r.id === C && r.row.title === "Carrie" && r.why === "", "an id resolves to its card");
ok(S.linksPick(base, "crate.EEEEEEEEEEEEEEEE").why === "miss", "unknown id is a miss");
ok(S.linksPick(base, ME).why === "self" && S.linksPick(base, B).why === "dupe", "self and duplicate flagged");
r = S.linksPick(base, "car");
ok(r.hits.length === 2 && r.id === C && r.why === "", "title search still works (first hit picked)");
ok(S.linksPick(base, "car", 1).id === D && S.linksPick(base, "me").hits.every((h) => h.crate !== ME), "arrow pick; own card never a hit");
ok(S.linksPick(base, "c").why === "none" && S.linksPick(base, "zzz").why === "nohit", "short query and no hit");
let h = S.linksPreviewHTML(S.linksPick(base, C));
ok(/cab-lchip/.test(h) && /xl-loc-crate[^>]*>Carrie</.test(h) && /xl-loc-deck">Kingdom</.test(h) && /data-crate-copy="crate.CA5410254BCB56CD"/.test(h) && /Enter links it/.test(h), "preview chip shows title, location chain, id on the copy icon");
ok(/no crate with that id/.test(S.linksPreviewHTML(S.linksPick(base, "EEEEEEEEEEEEEEEE"))) && /already linked/.test(S.linksPreviewHTML(S.linksPick(base, B))) && /already linked/.test(S.linksPreviewHTML(S.linksPick(base, ME))), "quiet miss, already linked");

/* ---- pure ops and bodies ---- */
const add = { t: "linkadd", thread: { from: ME, rel: "related to", to: C }, at: 2 };
const body = S.linksOpBody(base, add, "c1", "d", "p");
ok(J(Object.keys(body).sort()) === J(["cu", "cu_sig", "d", "p"]) && J(Object.keys(body.cu)) === J(["threads"]), "body: cu_sig + cu.threads only");
ok(J(body.cu.threads.slice(0, 2)) === J([link, nat]) && J(body.cu.threads[2]) === J(add.thread), "plain thread and old link verbatim, new link appended");
ok(!("meta_sig" in body) && !("fields" in body.cu) && !("thoughts" in body.cu) && !("tps" in body), "pins and meta.yaml never sent");
ok(S.linksOpCheck(base, add) === "" && S.linksOpCheck(base, { t: "linkadd", thread: { from: ME, rel: "cites", to: B } }) === "dupe", "same peer with another relation is still already linked");
ok(S.linksOpCheck(base, { t: "linkdel", key: S.threadKey(nat), at: 1 }) === "locked" && J(S.applyLinksOp(base, { t: "linkdel", key: S.threadKey(nat), at: 1 }).threads) === J(base.cu.threads), "plain threads cannot be touched here");
const del = { t: "linkdel", key: S.threadKey(link), at: 0, thread: link };
ok(J(S.linksOpBody(base, del, "c1").cu.threads) === J([nat]), "unlink keeps the plain thread");
ok(J(S.applyLinksOp({ cu: { threads: [nat] } }, S.invertLinksOp(del)).threads) === J([link, nat]), "unlink undo puts it back in place with id/at");
const to = { from: ME, rel: "sequel of", to: B };
const set = { t: "linkset", key: S.threadKey(link), at: 0, from: link, to };
ok(J(S.linksOpBody(base, set, "c1").cu.threads) === J([to, nat]), "relation edit in place");
ok(S.linksOpLabel(add) === "Linked “Carrie”" && S.linksOpLabel(del) === "Unlinked “Beta”" && S.linksOpLabel(set) === "Saved “sequel of” › Beta", "toast labels");
const fresh = clone(base);
fresh.cu.threads.push({ id: "z", at: 77, from: "owl", rel: "is", to: "night" });
fresh.cu.pins.push({ id: "bee", leaf: "bee", at: 9 });
let rb = S.linksRebase(add, fresh);
ok(rb.clashes.length === 0 && rb.lists.threads.length === 4 && rb.lists.threads.some((t) => t.from === "owl" && t.at === 77), "rebase keeps their new thread verbatim");
const gone = clone(base); gone.cu.threads.splice(0, 1, { id: "q", at: 3, from: ME, rel: "echoes", to: B });
rb = S.linksRebase(set, gone);
ok(rb.clashes.length === 1 && rb.clashes[0].yours.rel === "sequel of" && rb.clashes[0].theirs === null, "edited link changed elsewhere is a real clash");

/* ---- engine against a fake server ---- */
const server = { view: clone(base), sig: 1, bodies: [], writes: 0 };
function pack() { return { ok: true, crate: ME, view: clone(server.view), meta_sig: "m1", cu_sig: "c" + server.sig, notes_sig: "n", stashes: [] }; }
function other(fn) { fn(server.view); server.sig++; }
S.api = async (url, b) => {
  if (url.startsWith("api/crate?")) return Object.assign(pack(), { status: 200 });
  if (url === "api/crate-index") return { ok: true, crates: st.xidx };
  server.bodies.push(clone(b));
  if (b.cu_sig !== "c" + server.sig) return { ok: false, stale: true, status: 409 };
  if (b.cu.thoughts) server.view.cu.pins = clone(b.cu.thoughts);
  if (b.cu.threads) server.view.cu.threads = clone(b.cu.threads).map((t) => Object.assign({ id: t.from + "*" + t.rel + ">" + t.to, at: t.at || 999 }, t));
  server.sig++; server.writes++;
  return Object.assign(pack(), { status: 200 });
};
const plain = () => server.view.cu.threads.filter((t) => !S.isCrateThread(t));
(async () => {
  S.adoptCrate(pack());
  st.secEdit = { crates: true };
  r = await S.secEnqueue("crates", () => S.sendLinksOp(add, {}));
  ok(r === true && server.view.cu.threads.some((t) => t.to === C) && st.cab.cu_sig === "c2", "link saves at once with cu_sig");
  ok(st.secNote.crates.msg === "Linked “Carrie”" && st.secNote.crates.inv.t === "linkdel", "toast with undo");
  S.linksUndo(); await st.secQueue;
  ok(!server.view.cu.threads.some((t) => t.to === C) && /^Undone/.test(st.secNote.crates.msg), "undo unlinks");
  const nB = server.bodies.length;
  r = await S.secEnqueue("crates", () => S.sendLinksOp({ t: "linkadd", thread: { from: ME, rel: "x", to: B } }, {}));
  ok(r === false && server.bodies.length === nB && st.secNote.crates.msg === "already linked", "duplicate sends nothing");
  other((v) => { v.cu.threads.push({ id: "w", at: 55, from: "owl", rel: "hunts", to: "moth" }); v.cu.pins.push({ id: "bee", leaf: "bee", at: 9 }); });
  r = await S.secEnqueue("crates", () => S.sendLinksOp(add, {}));
  ok(r === true && server.view.cu.threads.some((t) => t.to === C) && /merged/.test(st.secNote.crates.msg), "409 merges once and retries");
  ok(J(plain()) === J([nat, { id: "w", at: 55, from: "owl", rel: "hunts", to: "moth" }]) && server.view.cu.pins.length === 2, "plain threads and pins exact after merge");
  const lk = server.view.cu.threads.find((t) => t.to === B);
  other((v) => { v.cu.threads = v.cu.threads.filter((t) => t.to !== B); });
  const nW = server.writes;
  r = await S.secEnqueue("crates", () => S.sendLinksOp({ t: "linkset", key: S.threadKey(lk), at: 0, from: lk, to: { from: ME, rel: "sequel of", to: B } }, {}));
  ok(r === false && server.writes === nW && st.secClash.crates && /data-sec-clash-save="crates"/.test(S.cabLinksClashHTML()), "real clash: Yours/Theirs picker, nothing written");
  ok(S.secClashId() === "crates", "Edit all sees the open clash");
  r = await S.secEnqueue("crates", () => S.saveLinksPicks());
  ok(r === true && server.view.cu.threads.some((t) => t.rel === "sequel of" && t.to === B) && !st.secClash.crates, "Save picks (yours) relinks");
  const realApi = S.api; let bumps = 0;
  S.api = async (url, b) => { if (url === "api/cabinets" && bumps < 2) { bumps++; other(() => {}); } return realApi(url, b); };
  const nW2 = server.writes;
  r = await S.secEnqueue("crates", () => S.sendLinksOp({ t: "linkadd", thread: { from: ME, rel: "is", to: D } }, {}));
  ok(r === false && server.writes === nW2 && /changed again/.test(st.secNote.crates.msg), "second 409 stops with a note");
  S.api = realApi;
  ok(server.bodies.every((b) => J(Object.keys(b).sort()) === J(["cu", "cu_sig", "d", "p"]) && J(Object.keys(b.cu)) === J(["threads"])), "every links body is cu_sig + cu.threads");
  ok(J(server.view.cu.fields) === J(base.cu.fields) && J(server.view.tps) === J(base.tps), "meta fields and stamps untouched");

  /* ---- markup ---- */
  st.secEdit = {}; st.secAdd = {}; st.secNote = {}; st.secClash = {};
  st.back = { crate: ME, links: [{ crate: D, title: "Carrion moth", house: "dx", kind: "thread", rel: "mentions" }] };
  S.adoptCrate(pack());
  h = S.cabCratesSecHTML(st.cab.view);
  ok(/data-sec-btn="crates"/.test(h) && /data-name="pencil"/.test(h) && /data-ed="thr"/.test(h) && !/is-editing/.test(h), "read: pencil, double-clickable rows");
  st.cabEdit = true; ok(!/data-sec-btn/.test(S.cabCratesSecHTML(st.cab.view)), "no pencil in Edit all"); st.cabEdit = false;
  st.secEdit.crates = true;
  h = S.cabCratesSecHTML(st.cab.view);
  ok(/is-editing/.test(h) && /is-done/.test(h) && /class="cab-srow cab-lrow" data-i="\d"/.test(h) && /data-lf="rel"/.test(h) && /data-lx="1"/.test(h), "editing: check, relation inputs, unlink buttons");
  ok(!/misery/.test(h) && /class="cab-lin"[\s\S]*is-in/.test(h), "no plain threads; incoming links dim and read-only");
  ok(/data-sec-add="crates"/.test(h) && !/<form/.test(h) && !/data-act=|id="addthr"/.test(h), "add is a ghost line, no Edit-all hooks");
  st.secAdd.crates = { q: "ca5410254bcb56cd" };
  h = S.cabCratesSecHTML(st.cab.view);
  ok(/data-add="seclink"/.test(h) && /id="secaddcrate"[^>]*value="ca5410254bcb56cd"/.test(h) && /xl-loc-crate[^>]*>Carrie</.test(h) && /data-crate-copy="crate.CA5410254BCB56CD"/.test(h), "open add row previews the pasted id");
  st.crate = { crate: "" }; st.cab.view.crate = "";
  ok(/cannot link/.test(S.cabLinksAddHTML(st.cab.view)) && !/<form/.test(S.cabLinksAddHTML(st.cab.view)), "a card with no crate id cannot link (nothing minted)");

  /* ---- wiring ---- */
  ok(/\+ cabCratesSecHTML\(v, n\.crates\)/.test(src) && /bindCratesSection\(root\.querySelector\('\.cab-fold\[data-fold="crates"\]'\)\)/.test(src), "read view renders and binds the crates section");
  ok(/if \(id === "crates"\) bindCratesSection\(fresh\);/.test(src) && /else if \(id === "crates"\) await linksFlush\(\);/.test(src), "paintSection and Done handle crates");
  ok(/async function sendTagsOp\(op, opts\) \{\n  return sendCuOp\("tags", op, opts\);\n\}/.test(src), "tags and links share one cu engine");
  ok(!/api\/crate-new|mintCrate|crate\/new/.test(src.slice(src.indexOf("function xlExtract"), src.indexOf("function cabReadHTML"))), "the links block never mints a crate");

  if (fails) { console.error(fails + " failed"); process.exit(1); }
  console.log("all sectionlinks checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
