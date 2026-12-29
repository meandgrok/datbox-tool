"use strict";
/* Node checks for DATBOX cabinet add-form Enter-to-commit (DBX_ENTERCOMMIT 20261126).
   Helpers decide next vs submit vs ignore (IME, textarea newline, Ctrl/Cmd+Enter).
   Add rows are forms with display:contents; view mode still has none of them. */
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
const names = [
  "isImeEvent", "isAddRowField", "addRowFields", "addRowStartField",
  "addFormEnterAction", "addFormNextField",
  "when", "ledVal", "houseBits", "fieldList", "guessHouse", "houseSwapHTML",
  "cabAddBtn", "cabAddMetaHTML", "cabAddTagsHTML", "cabAddNotesHTML",
  "cabTagKey", "cabTagChips", "cabTagsViewHTML",
  "cabFoldOpen", "cabSecCounts", "cabSec", "cabCounts", "headerTagList",
  "splitFieldChips", "joinFieldChips", "rvFieldValue", "isCrateThread",
  "houseLetter", "cabMark", "crateLinkCount", "incomingLinkRows",
  "tagSlug", "crateAddBtn", "cabReadHTML", "xlNorm", "xlNode", "ownCrate",
  "secOn", "cabSecBtnHTML", "cabSecNoteHTML", "cabMetaReadRowsHTML", "cabMetaSecHTML", "cabTagsSecHTML",
  "cabLine", "noteIsLegacy", "noteContentKey", "visibleNotes",
  "cratePathBins", "crateLocFromRow", "crateIdCopyHTML", "crateLocHTML", "crateLocText", "crateRowOf", "crateScanTitle", "crateScanPeer", "cabCratesSecHTML", "cabNotesSecHTML", "cabStampsSecHTML", "cabStampsReadRowsHTML", "cabStampsEditRowsHTML", "cabStampsAddHTML", "cabStampsClashHTML", "stampGrains", "stampsList", "stampHasWhen", "stampWhenShown", "stampRow", "stampBits", "stampIsCreated", "stampFind", "stampPad", "stampLocal", "stampGrainOptions", "stampWhenText", "cabNotesReadRowsHTML", "cabNotesEditRowsHTML", "cabNotesAddHTML", "cabNotesClashHTML", "notesChips", "notesLive", "noteKicker", "noteId", "cabCratesReadRowsHTML", "metaCrateKnown", "metaCrateNorm", "metaCrateIds", "metaCrateChipHTML", "metaCrateValHTML", "metaCratePreviewHTML", "metaCratePrevBox", "metaCrateReady", "xlExtract"];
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

function ev(opts) {
  const e = {
    key: "Enter",
    keyCode: 13,
    isComposing: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false
  };
  return Object.assign(e, opts || {});
}

function fakeForm(spec) {
  const els = spec.map((item) => {
    const s = typeof item === "string" ? { id: item } : item;
    const tag = (s.tag || (s.sel ? "SELECT" : s.ta ? "TEXTAREA" : s.btn ? "BUTTON" : "INPUT")).toUpperCase();
    const typ = s.type || (s.hidden ? "hidden" : s.btn ? (s.submit ? "submit" : "button") : s.sel ? "select-one" : s.ta ? "textarea" : "text");
    return { id: s.id || "", tagName: tag, type: typ, disabled: !!s.disabled };
  });
  return { elements: els };
}

const { isImeEvent, isAddRowField, addRowFields, addRowStartField, addFormEnterAction, addFormNextField } = sandbox;

ok(isImeEvent(ev({ isComposing: true })) === true, "IME isComposing is ignored");
ok(isImeEvent(ev({ keyCode: 229, isComposing: false })) === true, "IME keyCode 229 is ignored");
ok(isImeEvent(ev()) === false, "a normal Enter is not IME");

ok(addFormEnterAction([], { tagName: "INPUT" }, ev({ isComposing: true })) === "ignore", "composing Enter does not submit");
ok(addFormEnterAction([], { tagName: "INPUT" }, ev({ keyCode: 229 })) === "ignore", "keyCode 229 does not submit");
ok(addFormEnterAction([], { tagName: "INPUT" }, ev({ key: "Tab" })) === "ignore", "Tab is ignored");
ok(addFormEnterAction([], { tagName: "INPUT" }, ev({ key: "a" })) === "ignore", "letters are ignored");
ok(addFormEnterAction([], { tagName: "INPUT" }, ev({ altKey: true })) === "ignore", "Alt+Enter is ignored");
ok(addFormEnterAction([], { tagName: "INPUT" }, ev({ shiftKey: true })) === "ignore", "Shift+Enter is ignored");

const type = { id: "addftype", tagName: "SELECT", type: "select-one" };
const label = { id: "addflabel", tagName: "INPUT", type: "text" };
const val = { id: "addfval", tagName: "INPUT", type: "text" };
const fieldRow = [type, label, val];
ok(addFormEnterAction(fieldRow, type, ev()) === "next", "field: Enter on type moves to label");
ok(addFormEnterAction(fieldRow, label, ev()) === "next", "field: Enter on label moves to value");
ok(addFormEnterAction(fieldRow, val, ev()) === "submit", "field: Enter on value commits");
ok(addFormNextField(fieldRow, type) === label, "field next from type is label");
ok(addFormNextField(fieldRow, label) === val, "field next from label is value");
ok(addFormNextField(fieldRow, val) === null, "field has no next after value");

const pin = { id: "addpin", tagName: "INPUT", type: "text" };
ok(addFormEnterAction([pin], pin, ev()) === "submit", "pin: Enter on the only field commits");

const from = { id: "addfrom", tagName: "INPUT", type: "text" };
const rel = { id: "addrel", tagName: "INPUT", type: "text" };
const to = { id: "addto", tagName: "INPUT", type: "text" };
const thr = [from, rel, to];
ok(addFormEnterAction(thr, from, ev()) === "next", "thread: Enter on from moves to rel");
ok(addFormEnterAction(thr, rel, ev()) === "next", "thread: Enter on rel moves to to");
ok(addFormEnterAction(thr, to, ev()) === "submit", "thread: Enter on to commits");

const title = { id: "addntitle", tagName: "INPUT", type: "text" };
const body = { id: "addnbody", tagName: "TEXTAREA", type: "textarea" };
const note = [title, body];
ok(addFormEnterAction(note, title, ev()) === "next", "note: Enter on title moves to body");
ok(addFormEnterAction(note, body, ev()) === "ignore", "note: plain Enter in the body stays a newline");
ok(addFormEnterAction(note, body, ev({ ctrlKey: true })) === "submit", "note: Ctrl+Enter in the body commits");
ok(addFormEnterAction(note, body, ev({ metaKey: true })) === "submit", "note: Cmd+Enter in the body commits");
ok(addFormEnterAction(note, title, ev({ ctrlKey: true })) === "submit", "note: Ctrl+Enter on the title commits");
ok(addFormEnterAction(note, title, ev({ metaKey: true })) === "submit", "note: Cmd+Enter on the title commits");
ok(addFormEnterAction(note, body, ev({ key: "NumpadEnter", ctrlKey: true })) === "submit", "note: Ctrl+NumpadEnter in the body commits");

const formField = fakeForm([
  { id: "swap", btn: true },
  { id: "addfhouse", hidden: true },
  { id: "addftype", sel: true },
  { id: "addflabel" },
  { id: "addfval" },
  { id: "addfield", btn: true, submit: true }
]);
const fields = addRowFields(formField);
ok(fields.map((el) => el.id).join(",") === "addftype,addflabel,addfval", "field form skips hidden and buttons");
ok(addRowStartField(formField).id === "addflabel", "field start field is the label, not the type select");

const formPin = fakeForm([{ id: "addpin" }, { id: "addpinbtn", btn: true, submit: true }]);
ok(addRowStartField(formPin).id === "addpin", "pin start field is the pin input");
ok(!isAddRowField(formField.elements[0]), "house-swap button is not a field");
ok(!isAddRowField(formField.elements[1]), "hidden house is not a field");
ok(!isAddRowField(formField.elements[5]), "submit button is not a field");
ok(isAddRowField(formField.elements[2]), "select is a field");

const formNote = fakeForm([
  { id: "addnhouse", hidden: true },
  { id: "addntitle" },
  { id: "addnbody", ta: true },
  { id: "addnote", btn: true, submit: true }
]);
ok(addRowStartField(formNote).id === "addntitle", "note start field is the title");
ok(addRowFields(formNote).map((el) => el.id).join(",") === "addntitle,addnbody", "note form fields are title then body");

const meta = sandbox.cabAddMetaHTML({});
ok(/<form class="cab-addrow" data-add="field">/.test(meta), "field add is a cab-addrow form");
ok(/id="addfield"/.test(meta) && /cabAddBtn|Add field/.test(meta), "field add keeps addfield id");
ok(/type="submit" class="ico-text" id="addfield"/.test(meta), "Add field is a submit button");
ok((meta.match(/<form /g) || []).length === 1 && (meta.match(/<\/form>/g) || []).length === 1, "field add is one form");
ok(/<button type="button" class="cab-swap-btn/.test(meta), "house-swap stays type=button");
ok(/id="addftype"/.test(meta) && /id="addflabel"/.test(meta) && /id="addfval"/.test(meta), "field inputs keep their ids");

const tags = sandbox.cabAddTagsHTML();
ok(!/<form class="cab-addrow" data-add="pin">/.test(tags), "pin add form is gone (chips live in the tray)");
ok(/<form class="cab-addrow" data-add="thread">/.test(tags), "thread add is still a form");
ok((tags.match(/<form /g) || []).length === 1, "tags add is the thread form only");
ok(!/id="addpinbtn"/.test(tags) && !/id="addpin"/.test(tags), "thread add row has no pin input");
ok(/type="submit" class="ico-text" id="addthr"/.test(tags), "Add thread is a submit button");
ok(/id="addfrom"/.test(tags) && /id="addrel"/.test(tags) && /id="addto"/.test(tags), "thread inputs keep their ids");
ok(tags.indexOf("cab-swap") < tags.indexOf('data-add="thread"'), "locked CU swap sits outside the thread form");

const notes = sandbox.cabAddNotesHTML({});
ok(/<form class="cab-addrow" data-add="note">/.test(notes), "note add is a cab-addrow form");
ok(/type="submit" class="ico-text" id="addnote"/.test(notes), "Add note is a submit button");
ok(/<textarea id="addnbody"/.test(notes) && /id="addntitle"/.test(notes), "note title and body keep their ids");
ok(/<button type="button" class="cab-swap-btn/.test(notes), "note house-swap stays type=button");

const view = {
  path: "_scratch/x.rosedoc",
  headers: { title: "X", tags: "#scratch" },
  io: [{ type: "input", label: "type", value: "concept" }],
  cu: { fields: [], pins: [{ id: "moth", leaf: "moth" }], threads: [] },
  ab: { fields: [] },
  dx: [],
  notes: [{ id: "n1", house: "ab", title: "a note", body: "folk" }],
  tps: []
};
sandbox.st.crate = { crate: "crate.AAAAAAAAAAAAAAAA" };
sandbox.st.xidx = [];
sandbox.st.back = { crate: "crate.AAAAAAAAAAAAAAAA", links: [] };
const html = sandbox.cabReadHTML(view);
ok(!/cab-addrow/.test(html) && !/id="addfield"/.test(html) && !/id="addpin"/.test(html) && !/id="addnote"/.test(html) && !/cab-add/.test(html), "view mode still has no add forms");

ok(/function bindAddForms/.test(src), "bindAddForms is in app.js");
ok(/st\.cabAddFocus = "field"/.test(src) && /st\.cabAddFocus = "pin"/.test(src) && /st\.cabAddFocus = "thread"/.test(src) && /st\.cabAddFocus = "note"/.test(src), "each add commits a refocus kind");
ok(/focusAddRow\(addKind\)/.test(src), "drawCard refocuses the first add input after a commit");
ok(/isImeEvent\(e\)/.test(src) && src.indexOf("xlrel") > 0, "link picker uses the IME guard");
ok(/e\.target && e\.target.id === "xlrel"/.test(src), "Enter in the picker relation moves to search");
ok(/addField\.onclick/.test(src) === false && /addNote\.onclick/.test(src) === false, "add rows no longer use button onclick");
ok(/data-act=addchip/.test(src) && /commitChipAdd/.test(src), "edit chip-add (step 4) is untouched");
ok(/data-act=addchip/.test(src) && /led-chip/.test(src), "field comma-list chips in edit are still led-chip");

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all entercommit checks passed");
