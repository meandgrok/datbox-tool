"use strict";
/* DATBOX / DBX_MGRCHROME 20261122: manager rows are not a spreadsheet;
   actions are ghost SVG buttons; menus share the same icon set. */
const fs = require("fs");
const path = require("path");
const idx = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "app.css"), "utf8");
function ok(cond, msg) { if (!cond) { console.error("FAIL " + msg); process.exit(1); } console.log("ok " + msg); }

ok(+((idx.match(/app\.js\?v=(\d{8})-/) || [])[1] || 0) >= 20261124, "app.js cache bust bumped");
ok(+((idx.match(/app\.css\?v=(\d{8})-/) || [])[1] || 0) >= 20261124, "app.css cache bust bumped");
ok(app.indexOf("var DBX_ICO") >= 0 && app.indexOf("viewBox=\"0 0 24 24\"") >= 0, "icon set uses a shared 24 viewBox");
ok(app.indexOf("stroke=\"currentColor\"") >= 0 && app.indexOf("stroke-width=\"1.75\"") >= 0, "icons use currentColor and one stroke weight");
["open","title","rename","move","up","down","hide","unhide","trash","reveal","folderPlus","deckPlus"].forEach((n) => {
  ok(app.indexOf(n + ":") >= 0 || app.indexOf("\"" + n + "\"") >= 0 || new RegExp(n + "\\s*:").test(app), "icon " + n + " is defined");
});
ok(app.indexOf("function icoBtn") >= 0 && app.indexOf("function appendMenuBtn") >= 0, "row and menu buttons share helpers");
ok(app.indexOf('aria-label="') >= 0 || app.indexOf("aria-label=\"") >= 0, "icon buttons carry aria-label");
ok(app.indexOf(">{Open}</button>") < 0 && app.indexOf(">Open</button><button type=\"button\" data-bact=\"title\"") < 0, "text action clusters are gone from binActs");
ok(app.indexOf("appendMenuBtn") >= 0 && app.indexOf("b.textContent = row[1]") < 0, "context menus use icons next to labels");
ok(css.indexOf("DBX_MGRCHROME") >= 0, "manager chrome comment is present");
ok(css.indexOf(".bin-row") >= 0 && css.indexOf("border: 0") >= 0, "rows are not boxed");
ok(!/\\.bin-row \\{[^}]*border:\\s*1px solid/.test(css), "no thin boxed border on .bin-row");
ok(css.indexOf(".bin-chip") >= 0 && css.indexOf("var(--dbx-chip)") >= 0, "counts use the MED-style chip tokens");
ok(css.indexOf(".ico-btn") >= 0 && css.indexOf("background: transparent") >= 0, "ghost icon buttons");
ok(css.indexOf("@media (pointer: coarse)") >= 0 && css.indexOf("44px") >= 0, "44px tap targets on touch");
ok(css.indexOf(".mgr-group") >= 0 && css.indexOf("letter-spacing: 0.14em") >= 0, "group headers in the shelf-h style");
ok(css.indexOf("pointer: fine") >= 0 && css.indexOf(".bin-acts { opacity: 0") >= 0, "row actions hide until hover or selected");
ok(app.indexOf("moreBtn") < 0, "no row ... button helper");
ok(app.indexOf("(?<!") < 0 && app.indexOf("(?<=") < 0, "no lookbehind in app.js");
ok(css.indexOf("#ctx button") >= 0 && css.indexOf("min-height: 44px") >= 0, "context menu items are 44px and flex with icons");
ok(app.indexOf("function mgrCountLabel") >= 0 && app.indexOf('mgrCountLabel(b.count || 0, "item")') >= 0, "counts pluralize via mgrCountLabel");
ok(app.indexOf('(b.count || 0) + " items"') < 0, "no hard-coded 1 items");
ok(app.indexOf("unfold:") >= 0 && app.indexOf("fold:") >= 0, "expand/collapse use unfold/fold icons");
ok(app.indexOf('decorateIcoText("mgrexpand", "unfold"') >= 0, "Expand all uses the unfold icon");
ok(idx.indexOf("Titles are display names. Rename changes the folder.") >= 0, "manager hint is one short line");
ok(css.indexOf(".mgr-switch") >= 0 && idx.indexOf("class=\"mgr-switch\"") >= 0, "Show hidden is a token-styled switch");
ok(css.indexOf(".mgr-bar .mgr-toggle input") >= 0 && css.indexOf("min-width: 0") >= 0, "switch thumb does not inherit the filter field size");
ok(app.indexOf("cardPlus:") >= 0, "cardPlus icon is in the set");
ok(app.indexOf('"new-card": "cardPlus"') >= 0, "new-card uses the cardPlus icon");
ok(app.indexOf('btns.push(["new-card", "New card"])') >= 0, "folder context menu offers New card");
ok(app.indexOf('if (act === "new-card")') >= 0 && app.indexOf('st.adding = { kind: "card", depth: parts.length }') >= 0, "New card uses the same inline + New card prompt");
console.log("test_mgr_chrome: ok");
