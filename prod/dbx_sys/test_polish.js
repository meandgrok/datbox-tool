"use strict";
/* Node checks for DBX_POLISH 20261126 (step 11): names and roles on pencils, chips, toasts and pickers, one
   focus ring for every cabinet control, an even rhythm across the five sections, and the AGENTS.md section. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "app.css"), "utf8");
function grab(name) {
  const at = src.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (at < 0) { console.error("missing " + name + " in app.js"); process.exit(1); }
  const rest = src.slice(at + 1);
  const next = rest.slice(1).search(/\n(async function|function|const|let|\/\*|document\.|\$\(|drag\()/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}
const escSrc = src.match(/\nconst esc = [^\n]+/)[0];
const icoAt = src.indexOf("var DBX_ICO = {");
const icoSrc = src.slice(icoAt, src.indexOf("\n};", icoAt) + 3);
const sb = { st: { cab: { view: {} }, cabEdit: false, secEdit: {}, secNote: {} }, localStorage: { getItem: () => null } };
vm.runInNewContext(escSrc + "\n" + icoSrc + "\n" + ["ico", "cabFoldOpen", "secOn", "cabSec", "cabSecBtnHTML", "cabSecNoteHTML", "houseLetter", "cabMark", "stampIsCreated", "stampPad", "when", "stampHasWhen", "stampWhenShown", "stampWhenText", "houseBits", "cabErasHTML", "cabStampsReadRowsHTML"].map(grab).join("\n")
  + "\nthis.R = { cabSec, cabSecBtnHTML, cabSecNoteHTML, cabStampsReadRowsHTML };", sb);
const R = sb.R, st = sb.st;
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }

const pen = R.cabSecBtnHTML("stamps", "Stamps", false);
const fold = R.cabSec("stamps", "Stamps", "<span>x</span>", pen, "rv-row rv-stamps", "", 1);
ok(/aria-label="Edit Stamps" aria-controls="cabsec-stamps"/.test(pen) && /data-fold-tog="stamps"[^>]*aria-controls="cabsec-stamps"/.test(fold) && /class="cab-fold-body" id="cabsec-stamps"/.test(fold), "pencil and fold toggle are named and point at the section body");
ok(/aria-label="Done editing Stamps" aria-controls="cabsec-stamps"/.test(R.cabSecBtnHTML("stamps", "Stamps", true)), "the check (Done) is named too");
ok(/<div class="rv-row rv-stamps" role="list">/.test(fold) && /<div class="rv-notes" role="list">/.test(R.cabSec("notes", "Cabinet notes", "<div></div>", "", "rv-notes", "", 1)), "stamps and notes read as lists");
ok(!/role="list"/.test(R.cabSec("notes", "Cabinet notes", "<div></div>", "", "rv-notes cab-notes-edit", "", 1, " is-editing")) && !/role="list"/.test(R.cabSec("meta", "Cabinet meta", "<span></span>", "", "rv-row", "", 1)), "edit rows and mixed rows are not lists");
st.secNote.stamps = { msg: "Edited stamp “seen”", kind: "ok", inv: { t: "sset" } };
const okT = R.cabSecNoteHTML("stamps");
ok(/role="status" aria-live="polite" aria-atomic="true"/.test(okT) && /aria-label="Undo: Edited stamp “seen”" data-sec-undo="stamps">Undo</.test(okT), "toast is a polite status; Undo says what it undoes");
st.secNote.meta = { msg: "a field needs a label", kind: "err" };
ok(/role="alert" aria-live="assertive"/.test(R.cabSecNoteHTML("meta")), "error toast is an alert");
const rows = R.cabStampsReadRowsHTML({ tps: [{ id: "created-1764100000", title: "created", at: 1764100000, grain: "day" }, { id: "seen-1", title: "seen", at: 1764200000, grain: "clock" }] }, "");
ok(/is-created"[^>]*role="listitem" aria-label="Stamp created, [^"]+, protected"/.test(rows) && /role="listitem" aria-label="Stamp seen, [^",]+[^"]*"/.test(rows) && !/seen, [^"]*protected/.test(rows), "stamp chips are named; created says protected");
const eraRows = R.cabStampsReadRowsHTML({ tps: [], eras: [{ id: "e1", code: "EV-0001", title: "The flood", perspective: "the inn", body: "water rose", at: 1764100000 }] }, "");
ok(/class="era-slips"[^>]*>[\s\S]*worldline[\s\S]*class="era-slip era-slip-n1"[\s\S]*The flood[\s\S]*EV-0001[\s\S]*era-sit">the inn/.test(eraRows), "eras show as worldline slips on the TPS sheet");
ok(/class="tps-when"/.test(rows) && /class="tps-unix">1764100000/.test(rows), "stamps are small rows: when, then unix");
ok(/data-nid="\$\{esc\(noteId\(x\)\)\}"\$\{hint\}`\} role="listitem">/.test(src), "note cards are list items");
ok((src.match(/aria-label="#\$\{esc\(c\.leaf\)\}, from the page text, read-only"/g) || []).length === 3, "page-hashtag chips say read-only (read, tray, Edit all)");
ok((src.match(/tabindex="0" aria-label="Tag #\$\{esc\(c\.leaf\)\}; Delete removes it"/g) || []).length === 2, "focusable tag chips say Delete removes them");
for (const [fn, name] of [["cabMetaClashHTML", "Cabinet meta"], ["cabTagsClashHTML", "Tags and threads"], ["cabLinksClashHTML", "Linked Crates"], ["cabNotesClashHTML", "Cabinet notes"], ["cabStampsClashHTML", "Stamps"]]) {
  const body = grab(fn);
  ok(body.includes(`role="group" aria-label="${name} changed elsewhere"`) && /class="cab-sec-pick" data-sec-clash="\$\{i\}" role="group" aria-label="\$\{esc\(x\.label \|\| "[a-z]+"\)\}: yours or theirs"/.test(body) && /aria-pressed=/.test(body), "picker named for " + name);
}
ok(/role="listbox" aria-label="Matching cards"/.test(src), "link search results are a named listbox");
ok(/aria-label="\$\{esc\(f\.label \|\| "field"\)\} value"/.test(src) && /rows="2" aria-label="Note text"/.test(src), "Edit all field and note inputs are named");
const blk = css.slice(css.indexOf("DBX_POLISH 20261126"));
ok(/html \.pc \.cab :is\(button, a, select, \[tabindex\]\):focus-visible,\nhtml \.pc \.cab-head :is\(button, a\):focus-visible \{\n  outline: 2px solid var\(--dbx-ghost-focus\)/.test(blk), "one focus ring for every cabinet control");
ok(/\.cab-fold-line:focus-visible \{ outline-offset: -2px; \}/.test(blk), "fold toggles keep their ring inside the fold");
ok(/\.cab-read \.cab-tags-body \{ gap: 10px; \}/.test(blk) && /\.cab-read \.rv-notes \{ gap: 10px; \}/.test(blk) && /\.cab-fold-body > \.cab-sec-note, \.cab-fold-body > \.cab-sec-clash \{ margin-top: 10px; \}/.test(blk), "one 10px rhythm between groups, toasts and pickers");
ok(!/#[0-9a-f]{3,8}\b|rgb\(|hsl\(|dashed/i.test(blk) && !/:hover/.test(blk), "tokens only, no dashed outlines, no new hovers");
const agents = path.join(__dirname, "..", "..", "AGENTS.md");
if (fs.existsSync(agents)) {
  const a = fs.readFileSync(agents, "utf8");
  ok(/## 10\. The window's cabinet sections/.test(a) && /`meta_sig`/.test(a) && /`cu_sig`/.test(a) && /`notes_sig`/.test(a) && /`base_rev`/.test(a) && /secEnqueue/.test(a) && /Edit all/.test(a) && !/\r/.test(a), "AGENTS.md describes the section engine, save paths and sigs");
} else console.log("skip AGENTS.md (not beside this copy)");
console.log(fails ? fails + " failed" : "all polish checks passed");
process.exit(fails ? 1 : 0);
