"use strict";
/* Node checks for DBX_SECTIONSTAMPS 20261126 (step 9): Stamps on the section engine. Add / edit / remove one
   stamp, undo, the body (meta_sig + tps.stamps only, never cu), the created stamp protected and sent back
   as it is, 409 merge once (field by field) then Yours/Theirs. Fake server only; nothing live is touched. */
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
const names = ["clone", "cabPath", "adoptCrate", "sameVal", "noteId", "houseBits", "fieldList", "when", "ledVal",
  "cabFoldOpen", "cabSecCounts", "cabSec", "cabMark", "houseLetter", "cabTagChips", "noteIsLegacy", "noteContentKey", "visibleNotes",
  "headerTagList", "cabTagKey", "tagSlug", "isCrateThread", "xlNorm", "ownCrate", "crateLinkCount", "tagsThreadsOf",
  "stampGrains", "stampsList", "stampHasWhen", "stampWhenShown", "stampRow", "stampBits", "stampIsCreated", "stampFind", "stampPad", "stampLocal", "stampAt",
  "applyStampsOp", "stampsOpCheck", "invertStampsOp", "stampsOpLabel", "stampsOpBody", "stampsRebase", "stampsSaved",
  "sendStampsOp", "saveStampsPicks", "dropStampsPicks", "stampsUndo", "stampGrainOptions", "stampWhenText",
  "cabStampsReadRowsHTML", "cabStampsEditRowsHTML", "cabStampsAddHTML", "cabStampsClashHTML", "cabStampsSecHTML",
  "secOn", "cabSecBtnHTML", "cabSecNoteHTML", "secState", "secReset", "secNoteSet", "secEnqueue", "secSaved",
  "metaOpLabel", "invertMetaOp", "tagsOpLabel", "invertTagsOp", "linksOpLabel", "invertLinksOp", "notesOpLabel", "invertNotesOp", "secClashId"];
const painted = [];
const sandbox = {
  st: { deck: "scratch", path: ["_scratch"], pick: "x.rosedoc", cabGuess: {}, cabGuessFocus: {}, crate: null, xidx: [], cab: null, cabEdit: false },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  ico: (name) => '<svg class="ico" data-name="' + name + '"></svg>',
  q: (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"),
  paintSection: (id, focus) => { painted.push({ id, focus }); },
  paintCabChrome: () => {}, drawCard: () => {}, console, Date,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
};
vm.runInNewContext(names.map(grab).join("\n"), sandbox);
const S = sandbox, st = S.st;
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }
const J = (x) => JSON.stringify(x);
const clone = (x) => JSON.parse(J(x));

const CREATED = { id: "created-1764100000", title: "created", at: 1764100000, grain: "day" };
const SEEN = { id: "seen-1764200000", title: "seen", at: 1764200000, grain: "clock" };
const base = { headers: { title: "Me" }, io: [{ label: "witness", value: "owl" }], ab: [], dx: [], cu: { fields: [], pins: [{ id: "moth", leaf: "moth" }], threads: [] },
  notes: [], tps: [CREATED, SEEN] };

/* ---- pure ---- */
ok(S.stampIsCreated(CREATED) && S.stampIsCreated({ title: " Created " }) && S.stampIsCreated({ id: "created-9", title: "x" }) && !S.stampIsCreated(SEEN), "created stamp is recognised by title or id");
const at0 = 1764200000;
ok(S.stampAt(S.stampLocal(at0 - 7), at0 - 7) === at0 - 7 && S.stampAt("2026-11-26T17:05") === Math.floor(new Date(2026, 10, 26, 17, 5).getTime() / 1000) && S.stampAt("2026-11-26") > 0 && S.stampAt("nope") === 0, "when converts both ways; unchanged minutes keep seconds");
ok(S.stampsOpCheck(base, { t: "sadd", stamp: { title: "", at: 5 } }) === "title" && S.stampsOpCheck(base, { t: "sadd", stamp: { title: "x", at: 0 } }) === "when", "add needs title and when");
ok(S.stampsOpCheck(base, { t: "sadd", stamp: { title: "Created", at: 5 } }) === "locked", "nobody can add a second created stamp");
ok(S.stampsOpCheck(base, { t: "sadd", stamp: { title: "seen", at: 1764200000 } }) === "dupe", "same title and when is a duplicate");
ok(S.stampsOpCheck(base, { t: "sset", id: CREATED.id, from: S.stampBits(CREATED), to: Object.assign(S.stampBits(CREATED), { at: 5 }) }) === "locked"
  && S.stampsOpCheck(base, { t: "sdel", id: CREATED.id }) === "locked", "created stamp cannot be edited or removed");
ok(S.stampsOpCheck(base, { t: "sset", id: SEEN.id, from: S.stampBits(SEEN), to: Object.assign(S.stampBits(SEEN), { title: "created" }) }) === "locked", "nobody can rename a stamp to created");
ok(S.stampsOpCheck(base, { t: "sset", id: SEEN.id, from: S.stampBits(SEEN), to: S.stampBits(SEEN) }) === "skip", "unchanged edit skips");
const add = { t: "sadd", stamp: { title: "filed", at: 1764300000, grain: "day" } };
let b = S.stampsOpBody(base, add, "m1", "d", "p");
ok(J(Object.keys(b).sort()) === J(["d", "meta_sig", "p", "tps"]) && J(Object.keys(b.tps)) === J(["stamps"]), "body: meta_sig + tps.stamps only (no cu, no fields, no notes)");
ok(J(b.tps.stamps[0]) === J(CREATED) && b.tps.stamps.length === 3 && !("id" in b.tps.stamps[2]), "created stamp sent back exactly; new stamp lets the server mint its id");
b = S.stampsOpBody(base, { t: "sdel", id: SEEN.id, stamp: SEEN }, "m1", "d", "p");
ok(J(b.tps.stamps) === J([CREATED]), "remove keeps created");
ok(S.invertStampsOp({ t: "sdel", id: SEEN.id, stamp: SEEN }).stamp.id === SEEN.id, "undo of a remove brings the same id back");
ok(S.stampsOpLabel(add) === "Stamped “filed”" && S.stampsOpLabel({ t: "sadd", restore: true, stamp: SEEN }) === "Restored stamp “seen”" && S.stampsOpLabel({ t: "sdel", stamp: SEEN }) === "Removed stamp “seen”", "toast labels");

/* ---- rebase ---- */
const setT = { t: "sset", id: SEEN.id, from: S.stampBits(SEEN), to: Object.assign(S.stampBits(SEEN), { title: "seen at dusk" }) };
const fGrain = clone(base); fGrain.tps[1].grain = "hour";
let rb = S.stampsRebase(setT, fGrain);
ok(!rb.clashes.length && rb.op.to.title === "seen at dusk" && rb.op.to.grain === "hour", "they changed grain, you changed title: merged");
const fTitle = clone(base); fTitle.tps[1].title = "seen twice";
ok(S.stampsRebase(setT, fTitle).clashes.length === 1, "same field both ways: clash");
const fGone = clone(base); fGone.tps.splice(1, 1);
ok(S.stampsRebase(setT, fGone).clashes[0].theirs === null && S.stampsRebase({ t: "sdel", id: SEEN.id, stamp: SEEN }, fGone).done, "edit of a removed stamp clashes; remove of a removed one is done");
ok(S.stampsRebase(add, base).op === add && S.stampsRebase({ t: "sadd", stamp: { title: "seen", at: 1764200000 } }, base).done, "add rebases; an identical stamp elsewhere is done");

/* ---- markup ---- */
st.cab = { view: clone(base), base: { view: clone(base) }, meta_sig: "m1" };
let h = S.cabStampsSecHTML(base);
ok(/data-sec-btn="stamps"/.test(h) && /data-name="pencil"/.test(h) && /rv-stamp h-tps is-created" data-ed="stamp" data-sid="created-1764100000"/.test(h) && /data-sid="seen-1764200000"/.test(h), "read: stamp chips, pencil in the head");
st.secEdit = { stamps: true };
h = S.cabStampsSecHTML(base);
ok(/is-editing/.test(h) && /data-name="check"/.test(h) && /cab-strow is-ro h-tps/.test(h) && !/data-tsf="title" data-sid="created/.test(h) && /data-name="lock"/.test(h), "edit: created is a read-only row with a lock");
ok(/data-tsf="title" data-sid="seen-1764200000" type="text" value="seen"/.test(h) && /type="datetime-local"/.test(h) && /data-tsf="grain"/.test(h) && /data-stx="1" data-sid="seen-1764200000"/.test(h), "edit: title, when, grain, quiet x");
ok(/data-sec-add="stamps"/.test(h), "edit: Add stamp ghost");
st.secAdd = { stamps: {} };
ok(/form class="cab-addrow cab-gadd cab-sadd" data-add="secstamp"/.test(S.cabStampsSecHTML(base)) && /id="secaddswhen" type="datetime-local" value="\d{4}-\d\d-\d\dT\d\d:\d\d"/.test(S.cabStampsSecHTML(base)), "add row defaults its when to now");
st.cab = null; st.secEdit = {}; st.secAdd = {};

/* ---- engine against a fake server ---- */
const server = { view: clone(base), sig: 1, bodies: [] };
function pack() { return { ok: true, crate: "crate.AAAAAAAAAAAAAAAA", view: clone(server.view), meta_sig: "m" + server.sig, cu_sig: "c1", notes_sig: "n", stashes: [] }; }
S.api = async (url, body) => {
  if (url.startsWith("api/crate?")) return Object.assign(pack(), { status: 200 });
  server.bodies.push(clone(body));
  if (url !== "api/cabinets") return { ok: false, error: "?" };
  if (body.meta_sig !== "m" + server.sig) return { ok: false, stale: true, status: 409 };
  server.view.tps = body.tps.stamps.map((s) => Object.assign({ id: s.id || (s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + s.at) }, s));
  server.sig++;
  return pack();
};
const sv = (id) => server.view.tps.find((s) => s.id === id);
const createdSame = () => J(server.view.tps.find((s) => s.title === "created")) === J(CREATED);
(async () => {
  S.adoptCrate(pack()); S.secReset(); st.secEdit.stamps = true;
  let r = await S.sendStampsOp({ t: "sadd", stamp: { title: "filed", at: 1764300000, grain: "day" } }, {});
  ok(r && sv("filed-1764300000") && st.secNote.stamps.msg === "Stamped “filed”" && st.secNote.stamps.inv.id === "filed-1764300000" && createdSame(), "add saves at once with meta_sig; undo knows the minted id; created exact");
  S.stampsUndo(); await st.secQueue;
  ok(!sv("filed-1764300000") && /^Undone/.test(st.secNote.stamps.msg) && createdSame(), "undo removes it");
  r = await S.sendStampsOp({ t: "sset", id: SEEN.id, from: S.stampBits(SEEN), to: Object.assign(S.stampBits(SEEN), { at: 1764250000, grain: "day" }) }, {});
  ok(r && sv(SEEN.id).at === 1764250000 && sv(SEEN.id).grain === "day" && sv(SEEN.id).id === SEEN.id, "edit when and grain keeps the id");
  S.stampsUndo(); await st.secQueue;
  ok(J(sv(SEEN.id)) === J(SEEN), "undo restores it exactly");
  r = await S.sendStampsOp({ t: "sdel", id: SEEN.id, stamp: S.stampRow(SEEN) }, {});
  ok(r && !sv(SEEN.id) && createdSame() && /Removed stamp/.test(st.secNote.stamps.msg), "x removes; created stays");
  S.stampsUndo(); await st.secQueue;
  ok(J(sv(SEEN.id)) === J(SEEN) && /Restored stamp/.test(st.secNote.stamps.msg), "undo restores the removed stamp with its id");
  const nB = server.bodies.length;
  r = await S.sendStampsOp({ t: "sdel", id: CREATED.id, stamp: CREATED }, {});
  ok(r === false && server.bodies.length === nB && /created stamp is kept/.test(st.secNote.stamps.msg), "removing created sends nothing");
  // 409: meta field changed elsewhere (meta_sig moves) -> merge once
  server.view.io = [{ label: "witness", value: "owl, moth" }]; server.sig++;
  server.view.tps[1].grain = "hour"; server.sig++;
  const from = S.stampBits(S.stampFind(st.cab.base.view, SEEN.id));
  r = await S.sendStampsOp({ t: "sset", id: SEEN.id, from, to: Object.assign({}, from, { title: "seen at dusk" }) }, {});
  ok(r && sv(SEEN.id).title === "seen at dusk" && sv(SEEN.id).grain === "hour" && /merged/.test(st.secNote.stamps.msg), "409 merges field by field once");
  server.view.tps[1].title = "seen at noon"; server.sig++;
  const from2 = S.stampBits(S.stampFind(st.cab.base.view, SEEN.id));
  const nB2 = server.bodies.length;
  r = await S.sendStampsOp({ t: "sset", id: SEEN.id, from: from2, to: Object.assign({}, from2, { title: "seen at midnight" }) }, {});
  ok(r === false && st.secClash.stamps && server.bodies.length === nB2 + 1 && /Yours “seen at midnight”/.test(S.cabStampsClashHTML()) && S.secClashId() === "stamps", "real clash: Yours/Theirs picker, nothing written");
  r = await S.saveStampsPicks();
  ok(r && sv(SEEN.id).title === "seen at midnight" && !st.secClash.stamps, "Save picks (yours) saves");
  server.view.tps[1].title = "theirs"; server.sig++;
  const from3 = S.stampBits(S.stampFind(st.cab.base.view, SEEN.id));
  await S.sendStampsOp({ t: "sset", id: SEEN.id, from: from3, to: Object.assign({}, from3, { title: "mine" }) }, {});
  S.dropStampsPicks();
  ok(sv(SEEN.id).title === "theirs" && /kept theirs/.test(st.secNote.stamps.msg), "Keep theirs writes nothing");
  const realApi = S.api; let bumps = 0;
  S.api = async (url, body) => { if (url === "api/cabinets" && bumps < 2) { bumps++; server.sig++; } return realApi(url, body); };
  r = await S.sendStampsOp({ t: "sadd", stamp: { title: "late", at: 1764400000, grain: "day" } }, {});
  ok(r === false && /changed again/.test(st.secNote.stamps.msg), "second 409 stops with a note");
  S.api = realApi;
  ok(server.bodies.every((x) => J(Object.keys(x).sort()) === J(["d", "meta_sig", "p", "tps"]) && J(x.tps.stamps[0]) === J(CREATED)), "every stamps body is meta_sig + tps only, created first and exact");
  ok(J(server.view.cu) === J(base.cu) && J(server.view.io) === J([{ label: "witness", value: "owl, moth" }]), "cu and meta fields untouched by stamp saves");
  ok(/else if \(id === "stamps"\) await stampsFlush\(\);/.test(src) && /\^\(meta\|tags\|crates\|notes\|stamps\)\$/.test(src) && /cabStampsSecHTML\(v, n\.stamps\)/.test(src) && /bindStampsSection\(root\.querySelector/.test(src), "engine wiring");
  console.log(fails ? fails + " failed" : "all stamps checks passed");
  process.exit(fails ? 1 : 0);
})();
