"use strict";
/* Node checks for DBX_SECTIONS 20261126 (step 5): the per-section engine and the Cabinet meta section.
   Pure op helpers, the save body (never tps), rebase on 409, the Yours / Theirs picks, and the engine
   against a fake /api/cabinets that keeps meta_sig the way the server does. No live server is touched. */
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
const names = ["clone", "cabPath", "adoptCrate", "fieldKey", "sameVal", "makeClash", "indexBy", "mergeList",
  "when", "ledVal", "houseBits", "fieldList", "splitFieldChips", "joinFieldChips", "rvFieldValue", "houseLetter", "cabMark", "guessHouse",
  "cabFoldOpen", "cabSecCounts", "cabSec", "isCrateThread", "xlNorm", "cabTagChips", "cabTagKey", "tagSlug", "headerTagList",
  "noteIsLegacy", "noteContentKey", "visibleNotes", "crateLinkCount", "incomingLinkRows",
  "metaFieldText", "metaOpFind", "applyMetaOp", "metaOpCheck", "invertMetaOp", "metaOpLabel", "metaFieldsBody", "metaOpBody",
  "metaRebase", "applyFieldPicks", "metaEditedField", "metaKindOptions", "secOn", "cabSecBtnHTML", "cabSecNoteHTML",
  "cabMetaClashHTML", "cabMetaReadRowsHTML", "metaValueControl", "cabMetaEditRowsHTML", "cabMetaAddHTML", "cabMetaSecHTML",
  "secState", "secReset", "secNoteSet", "secEnqueue", "secSaved", "sendMetaOp", "saveMetaPicks", "dropMetaPicks", "metaUndo", "metaCrateKnown", "metaCrateNorm", "metaCrateIds", "cratePathBins", "crateLocFromRow", "crateIdCopyHTML", "crateLocHTML", "crateLocText", "metaCrateChipHTML", "metaCrateValHTML", "metaCratePreviewHTML", "metaCratePrevBox", "metaCrateReady", "xlExtract", "ownCrate"];
const foldMem = {};
const painted = [];
const sandbox = {
  st: { deck: "scratch", path: ["_scratch"], pick: "x.rosedoc", tab: "all", cabGuess: {}, cabGuessFocus: {}, back: null, crate: null, xidx: [], cab: null, cabEdit: false },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  ico: (name) => '<svg class="ico" data-name="' + name + '"></svg>',
  q: (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"),
  paintSection: (id, focus) => { painted.push({ id, focus }); },
  paintCabChrome: () => {},
  drawCard: () => {},
  console,
  localStorage: {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(foldMem, k) ? foldMem[k] : null),
    setItem: (k, v) => { foldMem[k] = String(v); },
    removeItem: (k) => { delete foldMem[k]; }
  }
};
vm.runInNewContext(names.map(grab).join("\n"), sandbox);
const S = sandbox;
const st = S.st;
let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }
const J = (x) => JSON.stringify(x);

/* ---- pure ops ---- */
const L = [{ type: "input", label: "type", value: "concept" }, { type: "input", label: "who", value: ["owner", "editor"] }];
const add = { t: "add", h: "io", field: { type: "input", label: "mood", value: "cosy" }, at: 2 };
const a1 = S.applyMetaOp(L, add);
ok(a1.length === 3 && a1[2].label === "mood" && L.length === 2, "add appends and never mutates the base");
ok(J(S.applyMetaOp(a1, S.invertMetaOp(add))) === J(L), "add then its inverse is the base again");
const del = { t: "del", h: "io", key: S.fieldKey(L[0]), at: 0, field: L[0] };
const d1 = S.applyMetaOp(L, del);
ok(d1.length === 1 && d1[0].label === "who", "del removes by key");
ok(J(S.applyMetaOp(d1, S.invertMetaOp(del))) === J(L), "del inverse puts it back in place");
const to = S.metaEditedField(L[0], "kind", "concept", null);
ok(to.label === "kind" && to.value === "concept", "relabel keeps the value");
const keepArr = S.metaEditedField(L[1], "who", "owner, editor", null);
ok(Array.isArray(keepArr.value) && S.sameVal(keepArr, L[1]), "untouched list value stays a list (no rewrite)");
ok(S.metaEditedField({ type: "bool", label: "done", value: false }, "done", "", true).value === true, "bool reads the checkbox");
const set = { t: "set", h: "io", key: S.fieldKey(L[0]), at: 0, from: L[0], to };
const s1 = S.applyMetaOp(L, set);
ok(s1[0].label === "kind" && s1.length === 2, "set replaces in place");
ok(J(S.applyMetaOp(s1, S.invertMetaOp(set))) === J(L), "set inverse swaps back");
ok(S.metaOpCheck(s1, set) === "skip" && S.metaOpCheck(L, add) === "" && S.metaOpCheck(a1, add) === "dupe", "no-op and duplicate checks");
ok(S.metaOpCheck(L, { t: "set", h: "io", key: S.fieldKey(L[0]), at: 0, from: L[0], to: { type: "input", label: "who", value: "x" } }) === "dupe", "relabel onto an existing label is a dupe");
ok(S.metaOpLabel(add) === "Added “mood”" && S.metaOpLabel(del) === "Removed “type”" && S.metaOpLabel(set) === "Saved “kind”", "toast labels");

const baseView = { io: clone(L), cu: { fields: [{ type: "textbox", label: "summary", value: "s" }], pins: [{ id: "moth" }] }, ab: { fields: [] }, dx: [], tps: [{ title: "created", at: 1 }] };
function clone(x) { return JSON.parse(JSON.stringify(x)); }
const body = S.metaOpBody(baseView, add, "sig1", "scratch", "_scratch/x.rosedoc");
ok(J(Object.keys(body).sort()) === J(["d", "io", "meta_sig", "p"]) && body.io.fields.length === 3, "body is d, p, meta_sig and one house");
ok(!("tps" in body) && !("cu" in body) && !("notes" in body), "meta body never carries tps, cu or notes");
const cuBody = S.metaOpBody(baseView, { t: "add", h: "cu", field: { type: "input", label: "x", value: "1" }, at: 1 }, "s", "d", "p");
ok(J(Object.keys(cuBody.cu)) === J(["fields"]) && cuBody.cu.fields.length === 2, "cu ops send cu:{fields} only (pins untouched)");

const freshOther = clone(baseView); freshOther.io.push({ type: "input", label: "era", value: "1990s" });
const rb1 = S.metaRebase(baseView, add, freshOther);
ok(rb1.clashes.length === 0 && rb1.merged.length === 4 && rb1.merged.some((f) => f.label === "era") && rb1.merged.some((f) => f.label === "mood"), "rebase keeps their new field and mine");
const freshSame = clone(baseView); freshSame.io[0].value = "theory";
const mySet = { t: "set", h: "io", key: S.fieldKey(L[0]), at: 0, from: L[0], to: { type: "input", label: "type", value: "myth" } };
const rb2 = S.metaRebase(baseView, mySet, freshSame);
ok(rb2.clashes.length === 1 && rb2.clashes[0].yours.value === "myth" && rb2.clashes[0].theirs.value === "theory", "same field changed both sides is a clash");
rb2.clashes[0].pick = "theirs";
ok(S.applyFieldPicks(rb2.merged, rb2.clashes)[0].value === "theory", "pick theirs");
rb2.clashes[0].pick = "yours";
ok(S.applyFieldPicks(rb2.merged, rb2.clashes)[0].value === "myth", "pick yours");

/* ---- fake server: meta_sig per write, 409 on stale, stamps live beside meta ---- */
const server = { view: clone(baseView), sig: 1, writes: [], bodies: [] };
server.view.headers = { title: "X", status: "draft" };
function pack() { return { ok: true, crate: "crate.T", view: clone(server.view), meta_sig: "m" + server.sig, cu_sig: "c1", notes_sig: "n1", stashes: [], chips: true }; }
function other(fn) { fn(server.view); server.sig++; }
S.api = async (url, b) => {
  if (url.startsWith("api/crate?")) return Object.assign(pack(), { status: 200 });
  if (url === "api/cabinets") {
    server.bodies.push(clone(b));
    if (b.meta_sig !== "m" + server.sig) return { ok: false, stale: true, error: "changed elsewhere", status: 409 };
    for (const h of ["io", "ab", "dx"]) if (b[h]) { if (Array.isArray(server.view[h])) server.view[h] = clone(b[h].fields); else server.view[h] = { fields: clone(b[h].fields) }; }
    if (b.cu && b.cu.fields) server.view.cu.fields = clone(b.cu.fields);
    if (b.tps) server.view.tps = clone(b.tps);
    server.sig++;
    server.writes.push(clone(b));
    return Object.assign(pack(), { status: 200 });
  }
  return { ok: false, status: 404 };
};

(async () => {
  S.adoptCrate(pack());
  st.secEdit = { meta: true };
  const io0 = () => S.fieldList(server.view, "io");
  // 1. instant set
  let r = await S.secEnqueue("meta", () => S.sendMetaOp(mySet, {}));
  ok(r === true && io0()[0].value === "myth" && st.cab.meta_sig === "m2", "set saves at once and adopts the new meta_sig");
  ok(st.secNote.meta && st.secNote.meta.msg === "Saved “type”" && st.secNote.meta.inv && st.secNote.meta.inv.to.value === "concept", "toast with an undo op");
  // 2. undo sends the inverse
  S.metaUndo();
  await st.secQueue;
  ok(io0()[0].value === "concept" && /^Undone/.test(st.secNote.meta.msg) && !st.secNote.meta.inv, "undo sends the inverse op");
  // 3. add
  r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "add", h: "io", field: { type: "input", label: "mood", value: "cosy" }, at: 2 }, {}));
  ok(r && io0().length === 3 && io0()[2].label === "mood", "add saves");
  // 4. duplicate add refused locally (no POST)
  const nPost = server.bodies.length;
  r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "add", h: "io", field: { type: "input", label: "mood", value: "x" }, at: 3 }, {}));
  ok(r === false && server.bodies.length === nPost && st.secNote.meta.msg === "already there", "dupe label says already there, sends nothing");
  // 5. 409 with a change elsewhere on another field: merge once, retry
  other((v) => { v.io.push({ type: "input", label: "era", value: "1990s" }); });
  r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "del", h: "io", key: "input\nmood", at: 2, field: { type: "input", label: "mood", value: "cosy" } }, {}));
  ok(r === true && io0().some((f) => f.label === "era") && !io0().some((f) => f.label === "mood"), "409 rebases with mergeList and retries");
  ok(/merged with a change from elsewhere/.test(st.secNote.meta.msg) && !st.secClash.meta, "merged note, no picker");
  // 6. 409 with the same field changed elsewhere: section picker, nothing written
  other((v) => { v.io[0].value = "theory"; });
  const nWrites = server.writes.length;
  r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "set", h: "io", key: "input\ntype", at: 0, from: { type: "input", label: "type", value: "concept" }, to: { type: "input", label: "type", value: "myth" } }, {}));
  ok(r === false && server.writes.length === nWrites && st.secClash.meta && st.secClash.meta.clashes.length === 1, "real clash shows the Yours / Theirs picker and writes nothing");
  const clashHtml = S.cabMetaClashHTML();
  ok(/data-sec-clash="0"/.test(clashHtml) && /Yours “myth”/.test(clashHtml) && /Theirs “theory”/.test(clashHtml) && /data-sec-clash-save/.test(clashHtml), "picker markup");
  r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "add", h: "io", field: { type: "input", label: "zzz", value: "" }, at: 9 }, {}));
  ok(r === false && /pick yours or theirs/.test(st.secNote.meta.msg), "new ops wait for the picker");
  r = await S.secEnqueue("meta", () => S.saveMetaPicks());
  ok(r === true && io0()[0].value === "myth" && !st.secClash.meta && /your picks were saved/.test(st.secNote.meta.msg), "Save picks writes yours");
  // 7. second 409 on retry: error, nothing written
  const realApi = S.api;
  let bumps = 0;
  S.api = async (url, b) => { if (url === "api/cabinets" && bumps < 2) { bumps++; other((v) => { v.ab.fields.push({ type: "input", label: "n" + bumps, value: "" }); }); } return realApi(url, b); };
  const nW2 = server.writes.length;
  r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "add", h: "io", field: { type: "input", label: "late", value: "" }, at: 9 }, {}));
  ok(r === false && server.writes.length === nW2 && /changed again elsewhere/.test(st.secNote.meta.msg), "a second 409 stops with a note");
  S.api = realApi;
  // 8. stamps and the created stamp are never sent or changed
  ok(server.bodies.every((b) => !("tps" in b) && !("notes" in b) && !(b.cu && (b.cu.pins || b.cu.threads))), "no section body ever carried tps, notes, pins or threads");
  ok(J(server.view.tps) === J([{ title: "created", at: 1 }]), "created stamp untouched");

  /* ---- markup ---- */
  st.secEdit = {}; st.secAdd = {}; st.secNote = {}; st.secClash = {};
  S.adoptCrate(pack());
  let h = S.cabMetaSecHTML(st.cab.view);
  ok(/data-sec-btn="meta"/.test(h) && /data-name="pencil"/.test(h) && !/is-editing/.test(h), "read: pencil in the fold head");
  ok(/data-ed="f" data-h="io"/.test(h) && !/data-sf=/.test(h), "read rows stay read rows");
  st.cabEdit = true;
  ok(!/data-sec-btn/.test(S.cabMetaSecHTML(st.cab.view)), "no pencils while Edit all is on");
  st.cabEdit = false;
  st.secEdit.meta = true;
  h = S.cabMetaSecHTML(st.cab.view);
  ok(/cab-fold rv-sec rv-sec-meta open is-editing/.test(h) && /is-done/.test(h) && /data-name="check"/.test(h), "editing: filled check (Done) and is-editing fold");
  ok(/class="cab-srow is-ro h-none"/.test(h) && /cab-srow-k">status</.test(h), "page header rows are read-only");
  ok(/<input class="cab-gin is-key" data-sf="lab" data-h="io" data-i="0"/.test(h) && /data-sf="val" data-h="io" data-i="0"/.test(h), "underline label + value inputs");
  ok(/<textarea class="cab-gin" data-sf="val" data-h="cu"/.test(h), "textbox value is a textarea");
  ok(/class="ico-btn cab-sx"[^>]*aria-label="Remove field type"/.test(h) && !/is-danger/.test(h), "quiet remove x, not danger");
  ok(/class="cab-ghost" data-sec-add="meta"/.test(h) && !/<form/.test(h), "add is a single ghost line until opened");
  st.secAdd.meta = { pick: "dx|bool", lab: "half", val: "" };
  h = S.cabMetaSecHTML(st.cab.view);
  ok(/<form class="cab-addrow cab-gadd" data-add="secfield"/.test(h) && /id="secaddkind"/.test(h) && /value="dx\|bool" selected/.test(h) && /id="secaddlab"[^>]*value="half"/.test(h), "open add row keeps its draft and kind");
  ok(/D · Yes or no/.test(h) && /I · Line/.test(h), "kind pill options name house and kind");
  st.secNote.meta = { msg: "Saved “x”", kind: "ok", inv: { t: "del" } };
  h = S.cabMetaSecHTML(st.cab.view);
  ok(/cab-sec-note" role="status" aria-live="polite"/.test(h) && /data-sec-undo="meta">Undo</.test(h), "undo toast");
  st.secEdit = {};
  ok(/data-sec-undo="meta"/.test(S.cabMetaSecHTML(st.cab.view)), "undo stays after Done");

  /* ---- wiring in app.js ---- */
  ok(/if \(!map\[form\.getAttribute\("data-add"\) \|\| ""\]\) return;/.test(src), "bindAddForms skips forms it has no handler for");
  ok(/closest\("\.cab-add, \.cab-fold\.is-editing"\)/.test(src), "section inputs never mark Edit all dirty");
  ok(/async function cabEnterEdit\(focus\) \{\n  if \(!st\.cab \|\| st\.editAllBusy\) return;[\s\S]*?await \(st\.secQueue \|\| Promise\.resolve\(\)\);/.test(src) && /secReset\(\);\n  st\.cabEdit = true;/.test(src), "Edit all waits for section saves and closes sections");
  ok(/\+ cabMetaSecHTML\(v, n\.meta\)/.test(src) && /bindMetaSection\(root\.querySelector\('\.cab-fold\[data-fold="meta"\]'\)\)/.test(src), "read view renders and binds the meta section");
  ok(/st\.cabAddFocus = null;\n  secReset\(\);/.test(src), "loading a card resets sections");
  ok((src.match(/data-sec-btn/g) || []).length >= 2 && !/cabSec\("(crates|notes|stamps)"[^\n]*cabSecBtnHTML/.test(src), "notes and stamps have no pencil yet (crates use cabCratesSecHTML)");

  if (fails) { console.error(fails + " failed"); process.exit(1); }
  console.log("all sectionmeta checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
