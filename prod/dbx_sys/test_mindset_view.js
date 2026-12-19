/* DBX_MINDSET 20261120: static checks that DATBOX and the Surface handshake a mindset id. */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const dbxApp = path.join(__dirname, "app.js");
const dbxIdx = path.join(__dirname, "index.html");
const surfaceApp = path.join(__dirname, "..", "..", "..", "ROM_DECK", "rom-surface", "rom", "app.js");
const surfaceIdx = path.join(__dirname, "..", "..", "..", "ROM_DECK", "rom-surface", "rom", "index.html");
const embed = path.join(__dirname, "..", "..", "..", "ROM_DECK", "rom-surface", "rom", "desk-embed.js");

const dbx = fs.readFileSync(dbxApp, "utf8");
const dbxHtml = fs.readFileSync(dbxIdx, "utf8");
const app = fs.readFileSync(surfaceApp, "utf8");
const idx = fs.readFileSync(surfaceIdx, "utf8");
const shim = fs.readFileSync(embed, "utf8");

assert.ok(dbx.indexOf("mindset: \"\"") >= 0, "st.mindset");
assert.ok(dbx.indexOf("if (st.mindset) body.mindset = st.mindset;") >= 0, "hereBody sends mindset");
assert.ok(dbx.indexOf("function restoreMindsetView()") >= 0, "restoreMindsetView");
assert.ok(dbx.indexOf("function onDeskMindset(id)") >= 0, "onDeskMindset");
assert.ok(dbx.indexOf("await waitMindset(500);") >= 0, "boot waits for mindset");
assert.ok(+((dbxHtml.match(/app\.js\?v=(\d{8})-/) || [])[1] || 0) >= 20261124, "DATBOX cache bust");

assert.ok(app.indexOf("var activeMindset = \"\";") >= 0, "Surface activeMindset");
assert.ok(app.indexOf("function withMindset(url)") >= 0, "withMindset");
assert.ok(app.indexOf("function tellMindset(w)") >= 0, "tellMindset");
assert.ok(app.indexOf("tell(w, { t: \"mindset\", id: activeMindset })") >= 0, "posts mindset");
assert.ok(app.indexOf("w.frame.src = withMindset(spec.url)") >= 0, "iframe url gets mindset");
assert.ok(app.indexOf("if (c && c.accounts && c.profile) tellAllMindsets(c.profile);") >= 0, "config tells mindset");
assert.ok(app.indexOf("tellMindset(w);") >= 0, "frame load tells mindset");
assert.ok(idx.indexOf("app.js?v=20261120-mindset-view") >= 0, "Surface cache bust");

assert.ok(shim.indexOf("mindset: seedMindset") >= 0, "embed seeds mindset");
assert.ok(shim.indexOf("d.t === \"mindset\"") >= 0, "embed listens for mindset");
assert.ok(shim.indexOf("desk-mindset") >= 0, "embed dispatches desk-mindset");

console.log("test_mindset_view.js ok");
