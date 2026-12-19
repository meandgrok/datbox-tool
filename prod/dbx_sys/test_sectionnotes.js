"use strict";
/* Node checks for DBX_SECTIONNOTES 20261126 (step 8): Cabinet notes on the section engine.
   Add / edit / remove one note at a time, undo, the bodies (api/cab-note with base_rev for an edit; remove
   sends the kept list with notes_sig only), 409 merge once (field by field) then Yours/Theirs, old notes
   read-only, legacy cards keep Edit all. Runs against a fake server; no live server is touched. */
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
const names = ["clone", "cabPath", "adoptCrate", "sameVal", "noteId", "houseBits", "fieldList", "when", "ledVal", "guessHouse",
  "cabFoldOpen", "cabSecCounts", "cabSec", "cabMark", "houseLetter", "cabTagChips", "noteIsLegacy", "noteContentKey", "visibleNotes", "headerTagList", "cabTagKey", "tagSlug",
  "isCrateThread", "xlNorm", "ownCrate", "crateLinkCount", "tagsThreadsOf",
  "notesChips", "notesLive", "notesFind", "noteBits", "noteFull", "noteTitleClean", "noteBodyClean", "noteSel", "notesOpCheck",
  "invertNotesOp", "notesOpLabel", "notesOpBody", "notesRebase", "notesSaved", "sendNotesOp", "saveNotesPicks", "dropNotesPicks",
  "notesUndo", "noteKicker", "cabNotesReadRowsHTML", "cabNotesEditRowsHTML", "cabNotesAddHTML", "cabNotesClashHTML", "cabNotesSecHTML",
  "secOn", "cabSecBtnHTML", "cabSecNoteHTML", "secState", "secReset", "secNoteSet", "secEnqueue", "secSaved",
  "metaOpLabel", "invertMetaOp", "tagsOpLabel", "invertTagsOp", "linksOpLabel", "invertLinksOp", "secClashId"];
const painted = [];
const sandbox = {
  st: { deck: "scratch", path: ["_scratch"], pick: "x.rosedoc", cabGuess: {}, cabGuessFocus: {}, crate: null, xidx: [], cab: null, cabEdit: false },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  ico: (name) => '<svg class="ico" data-name="' + name + '"></svg>',
  q: (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"),
  paintSection: (id, focus) => { painted.push({ id, focus }); },
  paintCabChrome: () => {}, drawCard: () => {}, console,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
};
vm.runInNewContext(names.map(grab).join("\n"), sandbox);
const S = sandbox, st = S.st;
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }
const J = (x) => JSON.stringify(x);
const clone = (x) => JSON.parse(J(x));

const n1 = { id: "N1AAAA", rev: 2, house: "ab", title: "Owl at dusk", body: "it watched\nthe moth", classification: "sighting", pins: ["moth"], created: 5 };
const n2 = { id: "N2BBBB", rev: 1, house: "dx", title: "Clue", body: "", classification: "" , on: "N1AAAA", rel: "follows" };
const old = { id: "old-1", old: true, house: "io", title: "Old slip", body: "from cabinet.notes" };
const base = { headers: { title: "Me" }, io: [], ab: [], dx: [], cu: { fields: [{ label: "mood", value: "grey" }], pins: [], threads: [] },
  notes: [n1, n2, old], tps: [] };

/* ---- pure ---- */
ok(S.notesLive(base).length === 2 && S.notesFind(base, "N2BBBB").title === "Clue" && !S.notesFind(base, "old-1"), "live notes skip old ones");
ok(J(S.noteBits(n1)) === J({ house: "ab", title: "Owl at dusk", body: "it watched\nthe moth", classification: "sighting" }), "note bits");
ok(J(S.noteFull(n2)) === J({ house: "dx", title: "Clue", body: "", classification: "", on: "N1AAAA", rel: "follows" }), "full note keeps on/rel");
ok(S.notesOpCheck(base, { t: "nadd", note: { title: "  " } }) === "title" && S.notesOpCheck(base, { t: "nadd", note: { title: "x" } }) === "", "add needs a title");
ok(S.notesOpCheck(base, { t: "nset", id: "N1AAAA", from: S.noteBits(n1), to: S.noteBits(n1) }) === "skip", "unchanged edit skips");
ok(S.notesOpCheck(base, { t: "nset", id: "gone", from: {}, to: { title: "x" } }) === "gone" && S.notesOpCheck(base, { t: "nset", id: "N1AAAA", from: {}, to: Object.assign(S.noteBits(n1), { title: "" }) }) === "title", "gone and blank title");
ok(S.notesOpCheck(base, { t: "ndel", id: "zz" }) === "skip" && S.notesOpCheck(base, { t: "ndel", id: "N1AAAA" }) === "", "remove of a gone note is a no-op");
ok(S.invertNotesOp({ t: "nadd", id: "Q", note: { title: "a" } }).t === "ndel" && S.invertNotesOp({ t: "ndel", id: "Q", note: { title: "a" } }).restore === true, "add <-> remove invert");
const set1 = { t: "nset", id: "N1AAAA", from: S.noteBits(n1), to: Object.assign(S.noteBits(n1), { title: "Owl at dawn" }) };
ok(J(S.invertNotesOp(set1).to) === J(set1.from), "edit inverts to the saved text");
ok(S.notesOpLabel({ t: "nadd", note: { title: "A" } }) === "Added note “A”" && S.notesOpLabel({ t: "nadd", restore: true, note: { title: "A" } }) === "Restored note “A”"
  && S.notesOpLabel(set1) === "Edited note “Owl at dawn”" && S.notesOpLabel({ t: "ndel", note: { title: "A" } }) === "Removed note “A”", "toast labels");
let r = S.notesOpBody(base, set1, "sig", "d", "p");
ok(r.url === "api/cab-note" && J(Object.keys(r.body).sort()) === J(["base_rev", "d", "note", "p"]) && r.body.base_rev === 2
  && J(Object.keys(r.body.note).sort()) === J(["body", "classification", "house", "id", "title"]), "edit body: cab-note with base_rev, text keys only (pins/threads/on kept by server)");
r = S.notesOpBody(base, { t: "nadd", note: S.noteFull(n2) }, "sig", "d", "p");
ok(r.url === "api/cab-note" && !("base_rev" in r.body) && !("id" in r.body.note) && r.body.note.on === "N1AAAA", "add body: no id, no base_rev; a restore carries on/rel");
r = S.notesOpBody(base, { t: "ndel", id: "N1AAAA", note: S.noteFull(n1) }, "sig7", "d", "p");
ok(r.url === "api/cabinets" && J(Object.keys(r.body).sort()) === J(["d", "notes", "notes_sig", "p"]) && J(r.body.notes) === J([{ id: "N2BBBB", rev: 1, title: "Clue", house: "dx" }]),
  "remove body: notes + notes_sig only, kept notes by id+rev, old notes never sent, no meta or cu");

/* ---- rebase ---- */
const freshBody = clone(base); freshBody.notes[0].body = "it watched the moth closely"; freshBody.notes[0].rev = 3;
let rb = S.notesRebase(set1, freshBody);
ok(!rb.clashes.length && rb.op.to.title === "Owl at dawn" && rb.op.to.body === "it watched the moth closely", "they changed text, you changed title: merged");
const freshTitle = clone(base); freshTitle.notes[0].title = "Owl at noon"; freshTitle.notes[0].rev = 3;
rb = S.notesRebase(set1, freshTitle);
ok(rb.clashes.length === 1 && rb.clashes[0].yours.title === "Owl at dawn" && rb.clashes[0].theirs.title === "Owl at noon", "same field both ways: clash");
const freshGone = clone(base); freshGone.notes.splice(0, 1);
rb = S.notesRebase(set1, freshGone);
ok(rb.clashes.length === 1 && rb.clashes[0].theirs === null, "edited a note removed elsewhere: clash");
ok(S.notesRebase({ t: "ndel", id: "N1AAAA", note: S.noteFull(n1) }, freshGone).done === true, "remove of a note already removed: done");
ok(S.notesRebase({ t: "ndel", id: "N1AAAA", note: S.noteFull(n1) }, freshTitle).clashes.length === 1, "remove of a note changed elsewhere: clash");
ok(S.notesRebase({ t: "ndel", id: "N2BBBB", note: S.noteFull(n2) }, freshTitle).op.t === "ndel", "remove while another note changed: merge");

/* ---- markup ---- */
st.cab = { view: clone(base), base: { chips: true, view: clone(base) }, notes_sig: "x" };
let h = S.cabNotesSecHTML(base);
ok(/data-sec-btn="notes"/.test(h) && /data-name="pencil"/.test(h) && /class="rv-note h-ab" data-ed="note" data-i="0" data-nid="N1AAAA"/.test(h), "read: slip cards, pencil in the fold head");
ok(/<div class="rv-note h-io"><span/.test(h) || !/data-nid="old-1"/.test(h), "read: old note has no edit hook");
st.secEdit = { notes: true };
h = S.cabNotesSecHTML(base);
ok(/is-editing/.test(h) && /data-name="check"/.test(h) && /class="rv-note cab-nrow h-ab" data-nid="N1AAAA"/.test(h)
  && /data-nf="title" data-nid="N1AAAA"[^>]*value="Owl at dusk"/.test(h) && /<textarea[^>]*data-nf="body" data-nid="N1AAAA"[^>]*>it watched\nthe moth<\/textarea>/.test(h), "edit: same slip, title input, text area");
ok(/class="ico-btn cab-sx cab-nx" data-nx="1" data-nid="N1AAAA"/.test(h) && /rv-note is-ro h-io/.test(h) && !/data-nid="old-1"/.test(h), "edit: quiet x per note; old note read-only");
ok(/data-sec-add="notes"/.test(h), "edit: Add note ghost");
st.secAdd = { notes: { title: "draft" } };
h = S.cabNotesSecHTML(base);
ok(/form class="cab-addrow cab-nadd rv-note h-(io|ab)" data-add="secnote"/.test(h) && /id="secaddntitle"[^>]*value="draft"/.test(h) && /id="secaddnbody"/.test(h) && /id="secaddnhouse"/.test(h), "add card is a slip too");
st.secAdd = {};
st.cab.base.chips = false;
h = S.cabNotesSecHTML(base);
ok(!/data-sec-btn/.test(h) && !/cab-nrow/.test(h), "a legacy (cabinet.notes) card gets no pencil; Edit all still handles it");
st.cab = null; st.secEdit = {};

/* ---- engine against a fake server ---- */
const server = { notes: clone(base.notes), next: 1, bodies: [], writes: 0, dropped: [] };
const sigOf = () => server.notes.filter((n) => !n.old).map((n) => n.id + ":" + n.rev).sort().join(",");
function pack() { return { ok: true, crate: "crate.AAAAAAAAAAAAAAAA", chips: true, view: Object.assign(clone(base), { notes: clone(server.notes) }), meta_sig: "m1", cu_sig: "c1", notes_sig: sigOf(), stashes: [] }; }
function other(fn) { fn(server.notes); }
const content = (n) => J([n.house, n.title, n.body, n.classification]);
S.api = async (url, b) => {
  if (url.startsWith("api/crate?")) return Object.assign(pack(), { status: 200 });
  server.bodies.push({ url, b: clone(b) });
  if (url === "api/cab-note") {
    const it = b.note;
    if (it.id) {
      const cur = server.notes.find((n) => n.id === it.id);
      if (!cur) return { ok: false, status: 400, error: "no such note on this rosedoc" };
      if (b.base_rev != null && b.base_rev !== cur.rev) return { ok: false, stale: true, status: 409 };
      const before = content(cur);
      Object.assign(cur, it);
      if (content(cur) !== before) { cur.rev++; server.writes++; }
      return Object.assign(pack(), { note: clone(cur) });
    }
    const n = Object.assign({ id: "NEW" + (server.next++), rev: 1 }, it);
    server.notes.push(n); server.writes++;
    return Object.assign(pack(), { note: clone(n) });
  }
  if (url === "api/cabinets") {
    if (b.notes_sig && b.notes_sig !== sigOf()) return { ok: false, stale: true, status: 409 };
    const keep = new Set((b.notes || []).map((x) => x.id));
    server.notes = server.notes.filter((n) => { if (n.old || keep.has(n.id)) return true; server.dropped.push(n); return false; });
    server.writes++;
    return pack();
  }
  return { ok: false, error: "?" };
};
(async () => {
  S.adoptCrate(pack());
  S.secReset();
  st.secEdit.notes = true;
  r = await S.sendNotesOp({ t: "nadd", note: { house: "cu", title: "Moth list", body: "one\ntwo", classification: "" } }, { focus: { nadd: true } });
  const added = server.notes.find((n) => n.title === "Moth list");
  ok(r === true && added && added.body === "one\ntwo" && st.secNote.notes.msg === "Added note “Moth list”" && st.secNote.notes.inv.t === "ndel" && st.secNote.notes.inv.id === added.id, "add saves at once; toast with undo; newline kept");
  S.notesUndo(); await st.secQueue;
  ok(!server.notes.some((n) => n.title === "Moth list") && server.dropped.some((n) => n.title === "Moth list") && /^Undone/.test(st.secNote.notes.msg), "undo removes it again (moved, not erased)");
  const revN2 = server.notes.find((n) => n.id === "N2BBBB").rev;
  r = await S.sendNotesOp({ t: "nset", id: "N1AAAA", from: S.noteBits(n1), to: Object.assign(S.noteBits(n1), { body: "it watched\nthe moth\nand left" }) }, {});
  let cur = server.notes.find((n) => n.id === "N1AAAA");
  ok(r === true && cur.body === "it watched\nthe moth\nand left" && cur.rev === 3 && J(cur.pins) === J(["moth"]) && cur.created === 5, "edit text saves with base_rev; pins and created untouched");
  S.notesUndo(); await st.secQueue;
  cur = server.notes.find((n) => n.id === "N1AAAA");
  ok(cur.body === "it watched\nthe moth" && cur.rev === 4, "undo restores the text");
  r = await S.sendNotesOp({ t: "ndel", id: "N2BBBB", note: S.noteFull(server.notes.find((n) => n.id === "N2BBBB")) }, {});
  ok(r === true && !server.notes.some((n) => n.id === "N2BBBB") && st.secNote.notes.msg === "Removed note “Clue”" && server.notes.find((n) => n.id === "N1AAAA").rev === 4, "remove drops only that note; others keep their rev");
  ok(server.notes.some((n) => n.id === "old-1"), "old note untouched by a remove");
  S.notesUndo(); await st.secQueue;
  const back = server.notes.find((n) => n.title === "Clue");
  ok(back && back.house === "dx" && back.on === "N1AAAA" && back.rel === "follows" && /Restored note “Clue”/.test(st.secNote.notes.msg), "undo restores the removed note (new id, same text, cabinet and parent)");
  ok(revN2 === 1, "first revision seen");
  /* 409: they changed the text, you change the title -> merged once */
  S.adoptCrate(pack());
  other((ns) => { const x = ns.find((n) => n.id === "N1AAAA"); x.body = "changed elsewhere"; x.rev++; });
  const from1 = S.noteBits(S.notesFind(st.cab.base.view, "N1AAAA"));
  r = await S.sendNotesOp({ t: "nset", id: "N1AAAA", from: from1, to: Object.assign({}, from1, { title: "Owl at dawn" }) }, {});
  cur = server.notes.find((n) => n.id === "N1AAAA");
  ok(r === true && cur.title === "Owl at dawn" && cur.body === "changed elsewhere" && /merged/.test(st.secNote.notes.msg), "409 merges field by field once");
  /* clash: both changed the title */
  other((ns) => { const x = ns.find((n) => n.id === "N1AAAA"); x.title = "Owl at noon"; x.rev++; });
  const from2 = S.noteBits(S.notesFind(st.cab.base.view, "N1AAAA"));
  const nW = server.writes;
  r = await S.sendNotesOp({ t: "nset", id: "N1AAAA", from: from2, to: Object.assign({}, from2, { title: "Owl at midnight" }) }, {});
  ok(r === false && server.writes === nW && st.secClash.notes && /data-sec-clash-save="notes"/.test(S.cabNotesClashHTML()) && /Yours “Owl at midnight”/.test(S.cabNotesClashHTML()) && /Theirs “Owl at noon”/.test(S.cabNotesClashHTML()), "real clash: Yours/Theirs picker, nothing written");
  ok(S.secClashId() === "notes", "clash blocks Edit all");
  r = await S.sendNotesOp({ t: "nadd", note: { title: "blocked" } }, {});
  ok(r === false && /pick yours or theirs/.test(st.secNote.notes.msg), "no more saves until picked");
  r = await S.saveNotesPicks();
  ok(r === true && server.notes.find((n) => n.id === "N1AAAA").title === "Owl at midnight" && !st.secClash.notes, "Save picks (yours) saves");
  other((ns) => { const x = ns.find((n) => n.id === "N1AAAA"); x.title = "Theirs wins"; x.rev++; });
  const from3 = S.noteBits(S.notesFind(st.cab.base.view, "N1AAAA"));
  await S.sendNotesOp({ t: "nset", id: "N1AAAA", from: from3, to: Object.assign({}, from3, { title: "Mine" }) }, {});
  S.dropNotesPicks();
  ok(server.notes.find((n) => n.id === "N1AAAA").title === "Theirs wins" && !st.secClash.notes && /kept theirs/.test(st.secNote.notes.msg), "Keep theirs writes nothing");
  /* remove while a note was added elsewhere: merge once keeps theirs */
  other((ns) => ns.push({ id: "ELSE1", rev: 1, house: "io", title: "From elsewhere", body: "" }));
  const victim = server.notes.find((n) => n.title === "Clue");
  r = await S.sendNotesOp({ t: "ndel", id: victim.id, note: S.noteFull(victim) }, {});
  ok(r === true && !server.notes.some((n) => n.id === victim.id) && server.notes.some((n) => n.id === "ELSE1") && /merged/.test(st.secNote.notes.msg), "remove 409 merges once; the other new note is kept");
  /* second 409 stops */
  const realApi = S.api; let bumps = 0;
  S.api = async (url, b) => { if (url === "api/cab-note" && bumps < 2) { bumps++; other((ns) => { ns.find((n) => n.id === "ELSE1").rev++; }); } return realApi(url, b); };
  const f4 = S.noteBits(S.notesFind(st.cab.base.view, "ELSE1"));
  r = await S.sendNotesOp({ t: "nset", id: "ELSE1", from: f4, to: Object.assign({}, f4, { body: "mine" }) }, {});
  ok(r === false && /changed again/.test(st.secNote.notes.msg), "second 409 stops with a note");
  S.api = realApi;
  ok(server.bodies.every((x) => x.url === "api/cab-note" ? J(Object.keys(x.b).filter((k) => !["d", "p", "note", "base_rev"].includes(k))) === "[]"
    : J(Object.keys(x.b).sort()) === J(["d", "notes", "notes_sig", "p"])), "every notes body is cab-note or notes+notes_sig only (no meta, no cu)");
  /* source wiring */
  ok(/else if \(id === "notes"\) await notesFlush\(\);/.test(src) && /\^\(meta\|tags\|crates\|notes(\|stamps)?\)\$/.test(src) && /bindNotesSection\(root\.querySelector\('\.cab-fold\[data-fold="notes"\]'\)\)/.test(src), "engine wiring: flush, open/paint, bind");
  ok(/const cmd = !!\(e\.ctrlKey \|\| e\.metaKey\);\n      if \(ta && !cmd\) return;/.test(src), "Ctrl/Cmd+Enter commits a note; plain Enter in the text is a newline");
  ok(/cabNotesSecHTML\(v, n\.notes\)/.test(src) && !/cabSec\("notes", "Cabinet notes", nts, "", "rv-notes", "", n\.notes\)/.test(src), "read view uses the notes section");
  console.log(fails ? fails + " failed" : "all ok");
  process.exit(fails ? 1 : 0);
})();
