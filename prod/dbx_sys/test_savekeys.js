"use strict";
/* Source checks for Ctrl+Enter save and Ctrl+E / Ctrl+Shift+E (DBX_SAVEKEYS 20261122). */
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }

ok(src.includes('e.key.toLowerCase() === "s" || e.key === "Enter"') && src.includes('const b = $("cs")'), "card editor Save accepts Ctrl/Cmd+Enter");
ok(src.includes('e.key.toLowerCase() === "s" || e.key === "Enter"') && src.includes('const b = $("ms")'), "markdown editor Save accepts Ctrl/Cmd+Enter");
ok(src.includes("!e.shiftKey") === false || src.includes("|| !e.shiftKey || !e.key || e.key.toLowerCase() !== \"e\")"), "cabinet shortcut requires Shift");
ok(src.includes("if (!(e.ctrlKey || e.metaKey) || e.altKey || !e.shiftKey || !e.key || e.key.toLowerCase() !== \"e\") return;"), "Ctrl+Shift+E is the cabinet shortcut");
ok(src.includes("if (st.cabEdit) cabDone(); else cabEnterEdit();"), "Ctrl+Shift+E still toggles cabinet edit/Done");
ok(src.includes('data-tip="Edit every section at once (Ctrl+Shift+E).'), "cabinet Edit all tooltip names Ctrl+Shift+E");
ok(src.includes('data-tip="Save and go back to the chips (Ctrl+Shift+E)"'), "cabinet Done tooltip names Ctrl+Shift+E");
ok(src.includes('id="ce" data-tip="Edit (Ctrl+E)"'), "card Edit button names Ctrl+E");
ok(src.includes('t.tagName === "TEXTAREA"') && src.includes("t.isContentEditable"), "Ctrl+E does not steal a focused field");
ok(src.includes('const b = $("ce")') && src.includes("st.mdEdit = true"), "Ctrl+E edits a card or a markdown file");
ok(!src.includes('data-tip="Edit the cabinet (Ctrl+E)"'), "old cabinet Ctrl+E tooltip is gone");

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all ok");
