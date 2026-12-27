"use strict";
/* Node checks for DATBOX edit-mode tag chip tray (DBX_CHIPINPUT 20261126). */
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
  "isImeEvent", "tagSlug", "headerTagList", "cabTagKey", "cabTagChips",
  "splitChipWords", "chipDupeKind", "lastRemovableChip", "chipInputKeyAction",
  "applyPinWords", "cabTagsEditHTML", "cabTagsViewHTML", "cabAddTagsHTML",
  "houseBits", "guessHouse", "houseSwapHTML", "houseLetter", "cabAddBtn",
  "cabMark", "isCrateThread", "xlNorm"
];
const sandbox = {
  st: { tab: "all", cabGuess: {}, crate: null, xidx: [] },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  ico: (name) => '<svg class="ico" data-name="' + name + '"></svg>'
};
vm.runInNewContext(names.map(grab).join("\n"), sandbox);

let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }

function ev(opts) {
  return Object.assign({
    key: "Enter", keyCode: 13, isComposing: false,
    ctrlKey: false, metaKey: false, altKey: false, shiftKey: false
  }, opts || {});
}

const view = {
  headers: { title: "X", tags: "#alice, time" },
  cu: { pins: [{ id: "moth", leaf: "moth" }, { id: "alice", leaf: "alice" }], threads: [] },
  io: [], ab: {}, dx: [], notes: []
};

ok(sandbox.tagSlug("Hello World") === "hello-world", "spaces become hyphens");
ok(sandbox.tagSlug("#Alice") === "alice", "hash prefix is stripped");
ok(sandbox.tagSlug("  Foo--Bar!! ") === "foo-bar", "punctuation is dropped");
ok(sandbox.tagSlug("@@@") === "", "junk does not become a tag");
ok(sandbox.splitChipWords("a, b, c").join("|") === "a|b|c", "paste splits on commas");
ok(sandbox.splitChipWords("  moth , , owl ").join("|") === "moth|owl", "split skips blanks");

ok(sandbox.chipDupeKind(view, "alice") === "lock", "a page hashtag is a locked dupe");
ok(sandbox.chipDupeKind(view, "Alice") === "lock", "dupe is case-insensitive");
ok(sandbox.chipDupeKind(view, "moth") === "pin", "an existing pin is a pin dupe");
ok(sandbox.chipDupeKind(view, "owl") === "", "a new word is not a dupe");

const chips = sandbox.cabTagChips(view);
ok(chips[0].kind === "lock" && sandbox.cabTagKey(chips[0].leaf) === "alice", "locked page tag comes first");
ok(chips.some((c) => c.kind === "lock" && sandbox.cabTagKey(c.leaf) === "time"), "second page tag is locked");
ok(chips.filter((c) => c.kind === "pin").length === 1 && chips.some((c) => c.leaf === "moth"), "alice pin is folded into the locked chip");
ok(sandbox.lastRemovableChip(chips).leaf === "moth", "last removable chip is the last pin");
ok(sandbox.lastRemovableChip(chips.filter((c) => c.kind === "lock")) === null, "locked-only list has no removable chip");

ok(sandbox.chipInputKeyAction("moth", false, ev({ isComposing: true }), true) === "ignore", "IME Enter does not add");
ok(sandbox.chipInputKeyAction("moth", false, ev({ keyCode: 229 }), true) === "ignore", "IME keyCode 229 does not add");
ok(sandbox.chipInputKeyAction("moth", false, ev(), true) === "add", "Enter adds a typed tag");
ok(sandbox.chipInputKeyAction("moth", false, ev({ key: "," }), true) === "add", "comma adds a typed tag");
ok(sandbox.chipInputKeyAction("  ", false, ev(), true) === "ignore", "Enter on empty input is a no-op");
ok(sandbox.chipInputKeyAction("", false, ev({ key: "Backspace" }), true) === "arm", "Backspace on empty arms the last chip");
ok(sandbox.chipInputKeyAction("", true, ev({ key: "Backspace" }), true) === "remove", "second Backspace removes the armed chip");
ok(sandbox.chipInputKeyAction("", false, ev({ key: "Delete" }), true) === "arm", "Delete on empty input arms");
ok(sandbox.chipInputKeyAction("", true, ev({ key: "Delete" }), true) === "remove", "Delete on an armed chip removes it");
ok(sandbox.chipInputKeyAction("", false, ev({ key: "Backspace" }), false) === "ignore", "Backspace does not arm a locked-only tray");
ok(sandbox.chipInputKeyAction("moth", false, ev({ key: "Backspace" }), true) === "ignore", "Backspace in typed text stays a normal edit");
ok(sandbox.chipInputKeyAction("", true, ev({ key: "Escape" }), true) === "disarm", "Escape clears the arm");
ok(sandbox.chipInputKeyAction("moth", false, ev({ altKey: true }), true) === "ignore", "Alt+Enter does not add");

const v2 = { headers: { tags: "#alice" }, cu: { pins: [{ leaf: "moth" }], threads: [] } };
const add = sandbox.applyPinWords(v2, ["Owl", "moth", "ALICE", "owl", "@@@"], 100);
ok(add.added.join("|") === "owl", "apply adds the new slug once");
ok(add.dupes.join("|") === "moth|alice|owl", "apply reports pin, lock, and in-batch dupes");
ok((v2.cu.pins || []).map((p) => p.leaf).join("|") === "moth|owl", "pins gained owl, kept moth");

const edit = sandbox.cabTagsEditHTML(view);
ok(/data-cab-tray="1"/.test(edit) && /class="cab-tray cab-chips"/.test(edit), "edit tags is one tray");
ok(/id="addpin"/.test(edit) && /class="cab-chip-in"/.test(edit) && /placeholder="add a tag"/.test(edit), "tray ends in the add-a-tag input");
ok(/cab-chip is-lock/.test(edit) && /data-tip="from a #hashtag in the page text; edit the page to remove it"/.test(edit), "locked chips have the page-hashtag tooltip");
ok(/data-name="lock"/.test(edit), "locked chips use the lock icon");
ok(/cab-chip is-pin/.test(edit) && /data-act="unpin"/.test(edit) && /cab-chip-x/.test(edit), "pin chips have a remove x");
ok(!/is-lock[\s\S]{0,200}data-act="unpin"/.test(edit), "locked chips have no remove x");
ok((edit.match(/data-act="unpin"/g) || []).length === 1, "only the moth pin has an x (alice is locked)");
ok(!/is-more/.test(edit), "edit tray shows every chip, no +N more");
ok(/data-name="hash"/.test(edit), "pin chips use the hash icon");

const read = sandbox.cabTagsViewHTML(view);
ok(/cab-chips/.test(read) && /cab-chip is-lock/.test(read) && /cab-chip is-pin/.test(read), "view chips are unchanged");
ok(!/cab-tray/.test(read) && !/cab-chip-x/.test(read) && !/id="addpin"/.test(read), "view has no tray, x, or add input");

const addRow = sandbox.cabAddTagsHTML();
ok(/data-add="thread"/.test(addRow) && /id="addthr"/.test(addRow), "thread add row is still a form");
ok(!/data-add="pin"/.test(addRow) && !/id="addpin"/.test(addRow), "thread add row does not include the pin box");

ok(/function cabTagsEditHTML/.test(src) && /function bindCabChipTray/.test(src), "tray helpers are in app.js");
ok(/cabTagsEditHTML\(v\)/.test(src), "the editor renders the tray");
ok(!/led-chip\$\{esc\(leaf\)\}/.test(src) && !/aria-label="Remove pin"/.test(src), "old led-chip pin row is gone");
ok(/data-act=addchip/.test(src), "field comma-list add is still step-4-later / unchanged");
ok(/isImeEvent\(e\)/.test(src) && /chipInputKeyAction/.test(src), "IME guard is on the tray keys");
ok(/flushAddPinIntoView\(\)/.test(src), "Done flushes a pending tag through readFieldInputsIntoView");

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all chipinput checks passed");
