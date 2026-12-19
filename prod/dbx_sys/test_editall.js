"use strict";
/* Node checks for DBX_EDITALL 20261126 (step 10): Edit all stays as the quiet safety net. It closes open
   sections (committing typed text), waits for every queued section save, refuses while a Yours/Theirs
   picker is up, cancels if the card changes while waiting, and the head button is quiet "Edit all". */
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
const log = [];
const sandbox = {
  st: { deck: "scratch", path: ["_scratch"], pick: "x.rosedoc", cab: { view: {} }, cabEdit: false },
  paintSection: (id, f) => log.push("paint:" + id), drawCard: () => log.push("draw"), console,
  wait: (ms) => new Promise((r) => setTimeout(r, ms))
};
vm.runInNewContext(["cabPath", "secOn", "secState", "secReset", "secNoteSet", "secEnqueue", "secClashId", "cabSecIds", "editAllBtnBusy", "cabEnterEdit"].map(grab).join("\n")
  + `
async function secDone(id) {
  log.push("done:" + id);
  secEnqueue(id, async () => { await wait(30); log.push("saved:" + id); return true; });
  await st.secQueue;
  delete st.secEdit[id];
}`, Object.assign(sandbox, { log }));
const S = sandbox, st = S.st;
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }
(async () => {
  S.secReset();
  await S.cabEnterEdit();
  ok(st.cabEdit === true && log.includes("draw"), "with nothing open, Edit all opens at once");
  st.cabEdit = false; log.length = 0; S.secReset();
  st.secEdit.meta = true; st.secEdit.notes = true;
  S.secEnqueue("tags", async () => { await S.wait(50); log.push("saved:tags"); return true; });
  const run = S.cabEnterEdit();
  await S.wait(5);
  ok(st.cabEdit === false && st.editAllBusy === true, "while sections save, Edit all waits");
  await run;
  ok(st.cabEdit === true && log.indexOf("saved:tags") >= 0 && log.indexOf("saved:meta") >= 0 && log.indexOf("saved:notes") >= 0
    && log.indexOf("draw") > log.indexOf("saved:notes") && !S.secOn("meta") && !S.secOn("notes"), "open sections commit and close; every save lands before Edit all opens");
  st.cabEdit = false; log.length = 0; S.secReset();
  st.secClash.stamps = { clashes: [{}] }; st.secEdit.stamps = true;
  await S.cabEnterEdit();
  ok(st.cabEdit === false && /pick yours or theirs/.test(st.secNote.stamps.msg) && !log.includes("done:stamps"), "a Yours/Theirs picker blocks Edit all");
  S.secReset(); log.length = 0;
  st.secEdit.meta = true;
  const run2 = S.cabEnterEdit();
  await S.wait(5); st.pick = "other.rosedoc";
  await run2;
  ok(st.cabEdit === false, "switching cards while waiting cancels Edit all");
  st.pick = "x.rosedoc";
  st.editAllBusy = true; await S.cabEnterEdit(); ok(st.cabEdit === false, "a second press while waiting does nothing"); st.editAllBusy = false;
  ok(/class="cab-editbtn is-quiet" id="cabeditbtn"[^>]*aria-label="Edit all sections at once"><span class="cab-editbtn-t">Edit all<\/span>/.test(src), "head button is a quiet “Edit all”");
  ok(/if \(st\.cabEdit\) cabDone\(\); else cabEnterEdit\(\);/.test(src) && /editBtn\.onclick = \(\) => cabEnterEdit\(\);/.test(src), "Ctrl+Shift+E and the button still reach Edit all");
  ok(/chips: j\.chips != null \? !!j\.chips : hadChips/.test(src), "an Edit all save keeps the notechips flag (Notes pencil stays)");
  const blk = css.slice(css.indexOf("DBX_EDITALL 20261126"));
  ok(/\.cab-editbtn\.is-quiet \{[^}]*background: transparent/.test(blk) && /:hover \{ background: var\(--dbx-act-hover\)/.test(blk) && !/#[0-9a-f]{3}/i.test(blk), "quiet look, neutral hover, tokens only");
  console.log(fails ? fails + " failed" : "all editall checks passed");
  process.exit(fails ? 1 : 0);
})();
