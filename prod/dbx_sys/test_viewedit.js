"use strict";
/* Node checks for the DATBOX cabinet's two sides (DBX_VIEWEDIT 20261112 / DBX_CABSECTIONS 20261123):
   the committed side renders kind sections as independent folds with read-only chips and small add forms, and
   double-click focus targets map to edit-side inputs. */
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
const names = ["when", "ledVal", "houseBits", "fieldList", "cabCounts", "headerTagList", "splitFieldChips",
  "joinFieldChips", "rvFieldValue", "isCrateThread", "houseLetter", "cabMark", "guessHouse", "houseSwapHTML",
  "crateLinkCount", "incomingLinkRows", "cabAddBtn", "cabAddMetaHTML", "cabAddTagsHTML", "cabAddNotesHTML",
  "tagSlug", "cabTagKey", "cabTagChips", "cabTagsViewHTML",
  "cabFoldOpen", "cabSecCounts", "cabSec", "crateAddBtn", "cabReadHTML", "secOn", "cabSecBtnHTML", "cabSecNoteHTML", "cabMetaReadRowsHTML", "cabMetaSecHTML", "cabTagsSecHTML", "cabFocusSelector", "xlNorm", "xlNode", "ownCrate", "cabLine",
  "noteIsLegacy", "noteContentKey", "visibleNotes", "cratePathBins", "crateLocFromRow", "crateIdCopyHTML", "crateLocHTML", "crateLocText", "crateRowOf", "crateScanTitle", "crateScanPeer", "cabCratesSecHTML", "cabNotesSecHTML", "cabStampsSecHTML", "cabStampsReadRowsHTML", "cabStampsEditRowsHTML", "cabStampsAddHTML", "cabStampsClashHTML", "stampGrains", "stampsList", "stampHasWhen", "stampWhenShown", "stampRow", "stampBits", "stampIsCreated", "stampFind", "stampPad", "stampLocal", "stampGrainOptions", "stampWhenText", "cabNotesReadRowsHTML", "cabNotesEditRowsHTML", "cabNotesAddHTML", "cabNotesClashHTML", "notesChips", "notesLive", "noteKicker", "noteId", "cabCratesReadRowsHTML", "metaCrateKnown", "metaCrateNorm", "metaCrateIds", "metaCrateChipHTML", "metaCrateValHTML", "metaCratePreviewHTML", "metaCratePrevBox", "metaCrateReady", "xlExtract"];
const foldMem = {};
const sandbox = {
  st: { tab: "all", cabGuess: {}, cabGuessFocus: {}, back: null, crate: null, xidx: [] },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  ico: (name) => '<svg class="ico" data-name="' + name + '"></svg>',
  localStorage: {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(foldMem, k) ? foldMem[k] : null),
    setItem: (k, v) => { foldMem[k] = String(v); },
    removeItem: (k) => { delete foldMem[k]; }
  }
};
vm.runInNewContext(names.map(grab).join("\n"), sandbox);

let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }

const A = "crate.AAAAAAAAAAAAAAAA", B = "crate.BBBBBBBBBBBBBBBB";
const view = {
  path: "_scratch/x.rosedoc",
  headers: { title: "X", tags: "#scratch" },
  io: [{ type: "input", label: "type", value: "concept" }, { type: "input", label: "written-by", value: "owner, editor" }],
  cu: { fields: [{ type: "textbox", label: "summary", value: "line one\nline two" }],
    pins: [{ id: "moth", leaf: "moth" }],
    threads: [
      { from: "misery", rel: "sounds like", to: "oasis" },
      { from: A, rel: "related to", to: B }
    ] },
  ab: { fields: [{ type: "bool", label: "checked", value: true }] },
  dx: [],
  notes: [{ id: "n1", house: "ab", title: "look up <thorn>", body: "folk" }, { id: "old-1", house: "io", title: "legacy" }, { id: "old-0", house: "ab", title: "look up <thorn>", body: "folk" }],
  tps: [{ title: "minted", at: 1762900000, grain: "day" }]
};
sandbox.st.xidx = [
  { crate: A, title: "Alpha", house: "cu", deck: "d1", deck_name: "D", path: "x.rosedoc" },
  { crate: B, title: "Beta", house: "io", deck: "d2", deck_name: "E", path: "y.rosedoc" }
];
sandbox.st.crate = { crate: A };
sandbox.st.back = { crate: A, links: [{ crate: B, title: "Beta", house: "io", kind: "thread", rel: "mentions" }] };

const html = sandbox.cabReadHTML(view);
ok(!/<input[^>]*data-act|<textarea[^>]*data-act/.test(html), "committed side has no edit inputs");
ok(!/data-sec-btn/.test(html) && !/data-sf=/.test(html), "no section pencil or section inputs without a loaded cabinet");
ok(!/id="addfield"/.test(html) && !/id="addpin"/.test(html) && !/id="addnote"/.test(html) && !/cab-add/.test(html) && !/cab-swap/.test(html) && !/data-xlpick/.test(html), "view mode has no add forms, hotswaps, or add-link");
ok(/rv-lab">Linked Crates</.test(html) && /rv-lab">Cabinet meta</.test(html) && /rv-lab">Cabinet tags and threads</.test(html) && /rv-lab">Cabinet notes</.test(html), "kind section labels");
ok(/data-fold="crates"/.test(html) && /data-fold="meta"/.test(html) && /data-fold="tags"/.test(html) && /data-fold="notes"/.test(html) && /data-fold="stamps"/.test(html), "five independent section folds");
ok(/rv-sec-crates open/.test(html) && /rv-sec-meta open/.test(html) && /rv-sec-tags open/.test(html) && /rv-sec-notes open/.test(html) && /rv-sec-stamps open/.test(html), "folds with items default open");
ok(/rv-sec-crates[\s\S]*?cab-fold-n">2</.test(html) && /rv-sec-meta[\s\S]*?cab-fold-n">4</.test(html) && /rv-sec-stamps[\s\S]*?cab-fold-n">1</.test(html), "fold headers show counts");
ok(/class="rv-f h-io"[^>]*data-ed="f" data-h="io" data-i="0"/.test(html), "IO field chip with edit target");
ok(/cab-mark h-io"[^>]*>I</.test(html) && /cab-mark h-cu"[^>]*>C</.test(html) && /cab-mark h-ab"[^>]*>A</.test(html), "house letters on rows");
ok(/<span class="rv-k">written-by<\/span><span class="rv-v"><span class="rv-sub">owner<\/span><span class="rv-sub">editor<\/span>/.test(html), "multi-value field shows sub-chips");
ok(/rv-f h-cu rv-long/.test(html), "textbox field is a long chip");
ok(/class="rv-f h-ab"[\s\S]*?<span class="rv-v">yes<\/span>/.test(html), "bool reads yes");
ok(/cab-chip is-pin h-cu" data-ed="pin"[^>]*>[\s\S]*#moth</.test(html), "pin tag chip");
ok(/<span class="rv-node">misery<\/span><span class="rv-rel">› sounds like ›<\/span><span class="rv-node">oasis<\/span>/.test(html), "natural thread from › rel › to");
ok(/rv-sec-tags[\s\S]*sounds like/.test(html) && /rv-sec-crates[\s\S]*related to/.test(html), "crate links sit in Linked Crates, natural threads in tags");
ok(/xl-loc-deck">E</.test(html) && /xl-loc-crate"[^>]*data-crate="crate.BBBBBBBBBBBBBBBB"[^>]*>Beta</.test(html) && /data-crate-copy="crate.BBBBBBBBBBBBBBBB"/.test(html) && !/xl-meta">crate.BBBBBBBBBBBBBBBB E</.test(html), "linked crate is a location chain with the id on the copy icon");
ok(/rv-k">related to<\/span><span class="rv-crate">/.test(html), "relation sits in the gutter, title is the value");
ok(/is-scan is-in[\s\S]*xl-loc-crate"[^>]*data-crate="crate.BBBBBBBBBBBBBBBB"/.test(html) && !/is-in[^>]*data-ed/.test(html), "incoming rows are read-only scan rows");
ok(!/xl-dir">from here</.test(html) && !/xl-dir">to here</.test(html), "view crate rows no longer use from here / to here chips");
ok(html.includes("look up &lt;thorn&gt;") && !html.includes("<thorn>"), "note title escaped");
ok((html.match(/look up &lt;thorn&gt;/g) || []).length === 1, "a leftover cabinet.notes copy of a live note is not shown twice");
ok(/rv-note h-ab" data-ed="note" data-i="0"/.test(html), "editable note card has edit target");
ok(/rv-note h-io"( role="listitem")?>/.test(html), "legacy note card has no edit target");
ok(/rv-stamp h-tps"[\s\S]*?<b>minted<\/b>/.test(html), "stamp rendered");
ok(/cab-chip is-lock"[\s\S]*#scratch</.test(html) && !/cab-chip is-lock[^>]*data-ed/.test(html), "header tags as locked chips");
ok(/rv-f h-io/.test(html) && /rv-f h-cu/.test(html) && /rv-note h-ab/.test(html), "all houses show together without a tab");

const savedBack = sandbox.st.back;
sandbox.st.back = null;
const empty = sandbox.cabReadHTML({});
ok(/Linked Crates/.test(empty) && /none yet/.test(empty) && !/id="addfield"/.test(empty) && !/cab-add/.test(empty), "empty cabinet still shows sections, without add forms");
ok(/rv-sec-crates"/.test(empty) && !/rv-sec-crates open/.test(empty) && !/rv-sec-meta open/.test(empty), "empty folds default closed");
sandbox.st.back = savedBack;
foldMem["dbx.cabfold.meta"] = "0";
const remembered = sandbox.cabReadHTML(view);
ok(/rv-sec-meta"/.test(remembered) && !/rv-sec-meta open/.test(remembered), "remembered closed fold stays closed");
delete foldMem["dbx.cabfold.meta"];
ok(sandbox.cabFoldOpen("notes", true) === true && sandbox.cabFoldOpen("stamps", false) === false, "fold default follows whether the section has items");
foldMem["dbx.cabfold.stamps"] = "1";
ok(sandbox.cabFoldOpen("stamps", false) === true, "remembered open wins over empty default");
delete foldMem["dbx.cabfold.stamps"];
ok(sandbox.cabSecCounts(view).crates === 2 && sandbox.cabSecCounts(view).meta === 4 && sandbox.cabSecCounts(view).tags === 3 && sandbox.cabSecCounts(view).notes === 2 && sandbox.cabSecCounts(view).stamps === 1, "section counts");
ok(sandbox.visibleNotes(view.notes).length === 2 && sandbox.visibleNotes(view.notes)[0].note.id === "n1" && sandbox.visibleNotes(view.notes)[1].note.id === "old-1", "visibleNotes drops leftover copies and keeps a distinct legacy note");

ok(sandbox.guessHouse("meta", []) === "io", "meta default is IO");
ok(sandbox.guessHouse("notes", []) === "ab", "notes default is AB");
ok(sandbox.guessHouse("tags", []) === "cu", "tags default is CU");
ok(sandbox.guessHouse("notes", ["io", "ab", "ab"]) === "ab", "dominant house wins when no memory");
sandbox.st.cabGuess = { notes: "dx" };
ok(sandbox.guessHouse("notes", ["ab", "ab"]) === "dx", "remembered guess wins");
sandbox.st.cabGuess = {};
sandbox.st.cabGuessFocus = { meta: "cu" };
ok(sandbox.guessHouse("meta", ["io"]) === "cu", "last focused house wins over majority");
sandbox.st.cabGuessFocus = {};
ok(sandbox.houseLetter("io") === "I" && sandbox.houseLetter("none") === "", "house letters");
ok(sandbox.isCrateThread({ from: A, to: B }) && !sandbox.isCrateThread({ from: "misery", to: "oasis" }), "crate vs natural threads");
ok(/cabinet · 2 links/.test(sandbox.cabLine({ ok: true, view })), "closed bar counts incoming and outgoing links");

ok(sandbox.cabFocusSelector({ ed: "f", h: "ab", i: "2" })[0] === '[data-act=fval][data-h=ab][data-i="2"]', "field focus targets the value input first");
ok(sandbox.cabFocusSelector({ ed: "f", h: "zz\"]", i: "x" })[0] === '[data-act=fval][data-h=io][data-i="0"]', "focus selector rejects odd house/index");
ok(sandbox.cabFocusSelector({ ed: "thr", i: "1" })[0] === '[data-act=tfrom][data-i="1"]', "thread focus");
ok(sandbox.cabFocusSelector({ ed: "note", i: "0" })[0] === '[data-act=ntitle][data-i="0"]', "note focus");
ok(sandbox.cabFocusSelector({ ed: "pin" })[0] === "#addpin", "pin focus goes to add pin");
ok(sandbox.cabFocusSelector(null).length === 0, "no focus target");

if (fails) { console.error(fails + " view/edit checks failed"); process.exit(1); }
console.log("view/edit tests passed");
