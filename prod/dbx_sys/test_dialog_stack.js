"use strict";
/* DATBOX / DBX_DLGSTACK 20261122: prompts opened from the manager must be
   <dialog>.showModal() so they sit on the top layer, above the sheet. */
const fs = require("fs");
const path = require("path");
const idx = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "app.css"), "utf8");
function ok(cond, msg) { if (!cond) { console.error("FAIL " + msg); process.exit(1); } console.log("ok " + msg); }

function tagOf(id) {
  const re = new RegExp("<([a-z]+) id=\"" + id + "\"");
  const m = idx.match(re);
  return m ? m[1] : "";
}
ok(tagOf("namesheet") === "dialog", "namesheet is a <dialog>");
ok(tagOf("sheet") === "dialog", "new-deck sheet is a <dialog>");
ok(tagOf("movesheet") === "dialog", "movesheet is a <dialog>");
ok(tagOf("binsheet") === "div", "binsheet stays a regular overlay");
ok(idx.indexOf('id="namesheet" hidden') < 0, "namesheet is not hidden= behind the manager");
ok(app.indexOf("function openModal") >= 0 && app.indexOf("showModal") >= 0, "openModal uses showModal");
ok(app.indexOf("function closeModal") >= 0, "closeModal helper exists");
ok(app.indexOf("isModalOpen($(\"namesheet\"))") >= 0, "Escape checks namesheet with isModalOpen");
const esc = app.indexOf("isModalOpen($(\"namesheet\"))");
const escBin = app.indexOf("$(\"binsheet\") && !$(\"binsheet\").hidden");
ok(esc >= 0 && escBin > esc, "Escape closes the name prompt before the manager sheet");
ok(/decknew\)\)\s*\$\("decknew"\)\.onclick = \(\) => \{ openSheet\(\); \}/.test(app) || app.indexOf('onclick = () => { openSheet(); }') >= 0, "New deck keeps the manager open");
ok(app.indexOf('$("binsheet").hidden = true; openSheet()') < 0, "New deck does not hide the manager first");
ok(css.indexOf("#namesheet::backdrop") >= 0 && css.indexOf("var(--dbx-scrim)") >= 0, "dialog backdrop uses the scrim token");
ok(css.indexOf("DBX_DLGSTACK") >= 0, "shared dialog stack comment is present");
ok(app.indexOf("(?<!") < 0 && app.indexOf("(?<=") < 0, "no lookbehind in app.js");
ok(+((idx.match(/app\.js\?v=(\d{8})-/) || [])[1] || 0) >= 20261124, "app.js cache bust bumped");
console.log("test_dialog_stack: ok");
