"use strict";
/* Node checks for DBX_METACRATE 20261126: a Cabinet meta value can be a crate reference, stored in meta.yaml
   as the plain crate.HEX string. Parser, read chips (each comma item on its own), editor preview, the save
   body (meta only, never cu-tags.yaml), unknown ids kept as text, and the engine against a fake server. */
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
const names = ["clone", "cabPath", "adoptCrate", "fieldKey", "sameVal", "makeClash", "indexBy", "mergeList",
  "when", "ledVal", "houseBits", "fieldList", "splitFieldChips", "joinFieldChips", "rvFieldValue", "houseLetter", "cabMark", "guessHouse",
  "cabFoldOpen", "cabSecCounts", "cabSec", "isCrateThread", "xlNorm", "cabTagChips", "cabTagKey", "tagSlug", "headerTagList",
  "noteIsLegacy", "noteContentKey", "visibleNotes", "crateLinkCount", "incomingLinkRows",
  "metaFieldText", "metaOpFind", "applyMetaOp", "metaOpCheck", "invertMetaOp", "metaOpLabel", "metaFieldsBody", "metaOpBody",
  "metaRebase", "applyFieldPicks", "metaEditedField", "metaKindOptions", "secOn", "cabSecBtnHTML", "cabSecNoteHTML",
  "cabMetaClashHTML", "cabMetaReadRowsHTML", "metaValueControl", "cabMetaEditRowsHTML", "cabMetaAddHTML", "cabMetaSecHTML",
  "secState", "secReset", "secNoteSet", "secEnqueue", "secSaved", "sendMetaOp", "saveMetaPicks", "dropMetaPicks", "metaUndo", "metaCrateKnown", "metaCrateNorm", "metaCrateIds", "cratePathBins", "crateLocFromRow", "crateIdCopyHTML", "crateLocHTML", "crateLocText", "metaCrateChipHTML", "metaCrateValHTML", "metaCratePreviewHTML", "metaCratePrevBox", "metaCrateReady", "xlExtract", "ownCrate", "crateRowOf", "linksPick", "linksHas", "tagsThreadsOf", "threadKey", "crateScanTitle", "crateScanPeer", "cabCratesReadRowsHTML", "cabCratesEditRowsHTML"];
const foldMem = {};
const painted = [];
const sandbox = {
  st: { deck: "scratch", path: ["_scratch"], pick: "x.rosedoc", tab: "all", cabGuess: {}, cabGuessFocus: {}, back: null, crate: null, xidx: [], cab: null, cabEdit: false },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  ico: (name) => '<svg class="ico" data-name="' + name + '"></svg>',
  q: (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"),
  paintSection: (id, focus) => { painted.push({ id, focus }); },
  paintCabChrome: () => {},
  drawCard: () => {},
  console,
  localStorage: {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(foldMem, k) ? foldMem[k] : null),
    setItem: (k, v) => { foldMem[k] = String(v); },
    removeItem: (k) => { delete foldMem[k]; }
  }
};
vm.runInNewContext(names.map(grab).join("\n"), sandbox);
const S = sandbox, st = S.st;
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }
const J = (x) => JSON.stringify(x);
const clone = (x) => JSON.parse(J(x));
const ME = "crate.AAAAAAAAAAAAAAAA", C = "crate.CA5410254BCB56CD", D = "crate.DDDDDDDDDDDDDDDD";
st.crate = { crate: ME };
st.xidx = [
  { crate: ME, title: "Me", house: "cu", deck: "d1", deck_name: "Deck", path: "me.rosedoc" },
  { crate: C, title: "Carrie", house: "ab", deck: "d2", deck_name: "Kingdom", path: "c.rosedoc" },
  { crate: D, title: "Carrion moth", house: "dx", deck: "d3", deck_name: "Moths", path: "d.rosedoc", kind: "still" }];
st.xidxAt = Date.now();

/* ---- normalise on save ---- */
ok(S.metaCrateNorm("input", "crate.CA5410254BCB56CD") === C, "canonical id unchanged");
ok(S.metaCrateNorm("input", "ca5410254bcb56cd") === C && S.metaCrateNorm("input", " crate . ca5410254BCB56cd ") === C, "bare hex, case, spaces → crate.HEX");
ok(S.metaCrateNorm("input", "see crate.ca5410254bcb56cd in Kingdom") === C, "pasted line → crate.HEX");
ok(S.metaCrateNorm("input", "red, ca5410254bcb56cd, dddddddddddddddd") === "red, " + C + ", " + D, "multi-value: each item resolves on its own");
ok(S.metaCrateNorm("input", "see EEEEEEEEEEEEEEEE here") === "see EEEEEEEEEEEEEEEE here", "unknown id stays plain text, as typed");
ok(S.metaCrateNorm("input", "red,  blue") === "red,  blue" && S.metaCrateNorm("input", "") === "", "values without ids untouched byte for byte");
ok(S.metaCrateNorm("textbox", "ca5410254bcb56cd") === "ca5410254bcb56cd" && S.metaCrateNorm("time", C) === C, "only input fields convert");
ok(J(S.metaCrateIds("input", "a, crate.ca5410254bcb56cd, EEEEEEEEEEEEEEEE")) === J([C, "crate.EEEEEEEEEEEEEEEE"]), "ids per item");

/* ---- location chain ---- */
st.xidx.push({ crate: "crate.EEEEEEEEEEEEEEE0", title: "The Invert Stone: OVERVIEW", house: "ab", deck: "det", deck_name: "THE DETECTIVE", path: "CASES/THE-INVERT-STONE.rosedoc" });
let chain = S.crateScanTitle(S.crateRowOf("crate.EEEEEEEEEEEEEEE0"));
ok(/xl-loc-deck">THE DETECTIVE</.test(chain) && /xl-loc-parent">CASES</.test(chain) && !/xl-loc-skip/.test(chain) && /xl-loc-crate"[^>]*>The Invert Stone: OVERVIEW</.test(chain) && /data-tip="THE DETECTIVE \| CASES \| The Invert Stone: OVERVIEW"/.test(chain) && /data-crate-copy="crate.EEEEEEEEEEEEEEE0"/.test(chain) && !/crate\.EEEEEEEEEEEEEEE0/.test(chain.replace(/<[^>]+>/g, " ")), "one folder deep: deck | parent | title, no ellipsis, full chain on hover, id only on the copy icon");
ok(S.crateLocText(S.crateRowOf("crate.EEEEEEEEEEEEEEE0")) === "THE DETECTIVE | CASES", "plain location text is deck | bins");
ok(S.crateLocText(S.crateRowOf("crate.EEEEEEEEEEEEEEE0"), true) === "THE DETECTIVE | CASES | The Invert Stone: OVERVIEW", "full chain text includes the crate name");
st.xidx.push({ crate: "crate.EEEEEEEEEEEEEEE1", title: "Quest Overview", house: "ab", deck: "det", deck_name: "THE DETECTIVE", path: "CASES/SEASON-1/quest-overview.rosedoc" });
let deep = S.crateScanTitle(S.crateRowOf("crate.EEEEEEEEEEEEEEE1"));
ok(/xl-loc-deck">THE DETECTIVE</.test(deep) && /xl-loc-skip"[^>]*>…</.test(deep) && /xl-loc-parent">SEASON-1</.test(deep) && /xl-loc-crate"[^>]*>Quest Overview</.test(deep) && /data-tip="THE DETECTIVE \| CASES \| SEASON-1 \| Quest Overview"/.test(deep) && !/>CASES</.test(deep) && !/xl-loc-mids/.test(deep), "deeper path: deck | … | parent | title; skipped folders only on hover");
ok(S.crateLocText(S.crateRowOf("crate.AAAAAAAAAAAAAAAA")) === "Deck", "deck-root location text is just the deck");
let root = S.crateScanTitle(S.crateRowOf("crate.AAAAAAAAAAAAAAAA"));
ok(/xl-loc-deck">Deck</.test(root) && !/xl-loc-parent/.test(root) && !/xl-loc-skip/.test(root) && /xl-loc-crate[^>]*>Me</.test(root), "deck root: deck | crate, no folder, no ellipsis");
let miss = S.crateScanTitle(S.crateRowOf("crate.FFFFFFFFFFFFFFFF"));
ok(/xl-loc is-miss/.test(miss) && /xl-miss/.test(miss) && /data-crate-copy="crate.FFFFFFFFFFFFFFFF"/.test(miss) && !/xl-loc-deck/.test(miss) && !/xl-loc-parent/.test(miss), "unknown crate: quiet name + copy icon, no invented path");
st.xidx = st.xidx.filter((x) => x.crate !== "crate.EEEEEEEEEEEEEEE0" && x.crate !== "crate.EEEEEEEEEEEEEEE1");

/* ---- read view ---- */
let h = S.rvFieldValue({ type: "input", label: "witness", value: C });
ok(/<a href="#" class="xl xl-title xl-loc-crate cab-mcrate-t" data-crate="crate.CA5410254BCB56CD"/.test(h) && /data-name="link"/.test(h) && /cab-mcrate-t"[^>]*>Carrie</.test(h) && /xl-loc-deck">Kingdom</.test(h) && /data-crate-copy="crate.CA5410254BCB56CD"/.test(h) && !/xl-meta">crate.CA5410254BCB56CD</.test(h), "known id reads as a chip: icon, location chain, copy-id, opens via data-crate");
h = S.rvFieldValue({ type: "input", label: "w", value: "red, " + C + ", crate.EEEEEEEEEEEEEEEE" });
ok(/rv-sub">red</.test(h) && /cab-mcrate-t"[^>]*>Carrie</.test(h) && /rv-sub">crate.EEEEEEEEEEEEEEEE</.test(h), "multi-value: chip for the known item, unknown and plain stay text");
ok(S.rvFieldValue({ type: "input", label: "w", value: "crate.EEEEEEEEEEEEEEEE" }) === "crate.EEEEEEEEEEEEEEEE", "unknown single id is plain text");
ok(S.rvFieldValue({ type: "input", label: "w", value: "plain" }) === "plain" && S.rvFieldValue({ type: "bool", value: true }) === "yes", "other values unchanged");
ok(/class="xl-loc cab-mcrate is-self"/.test(S.rvFieldValue({ type: "input", value: ME })) && !/data-crate="/.test(S.rvFieldValue({ type: "input", value: ME })), "own id shows as a non-link chip");
ok(/textarea|cab-mcrate/.test(S.rvFieldValue({ type: "textbox", value: C })) === false, "textbox values never chip");

/* ---- editor preview ---- */
h = S.metaCratePreviewHTML("input", "see ca5410254bcb56cd");
ok(/cab-lchip/.test(h) && /xl-loc-crate[^>]*>Carrie</.test(h) && /xl-loc-deck">Kingdom</.test(h) && /data-crate-copy="crate.CA5410254BCB56CD"/.test(h) && /Enter saves the crate id/.test(h) && !/Enter saves/.test(S.metaCratePreviewHTML("input", C)), "preview chip: title, location chain, id on the copy icon (hint only when it will convert)");
ok(/no crate with that id; saves as text/.test(S.metaCratePreviewHTML("input", "EEEEEEEEEEEEEEEE")), "unknown: quiet note, saves as text");
ok(S.metaCratePreviewHTML("input", "red") === "" && S.metaCratePreviewHTML("textbox", C) === "", "no preview without an id");
ok(/data-mprev="io:0"/.test(S.metaCratePrevBox("io", 0, { type: "input", value: C })) && S.metaCratePrevBox("io", 0, { type: "bool", value: true }) === "", "edit rows carry a preview box (input fields only)");

/* ---- engine: meta only ---- */
const baseV = { headers: { title: "Me" }, io: { fields: [{ type: "input", label: "witness", value: "" }] }, ab: { fields: [] }, dx: { fields: [] },
  cu: { fields: [], pins: [{ id: "moth", leaf: "moth", at: 1 }], threads: [{ id: "t", at: 2, from: "a", rel: "is", to: "b" }] }, notes: [], tps: [{ title: "created", at: 1 }] };
const server = { view: clone(baseV), sig: 1, bodies: [] };
function pack() { return { ok: true, crate: ME, view: clone(server.view), meta_sig: "m" + server.sig, cu_sig: "c1", notes_sig: "n1", stashes: [], chips: true }; }
S.api = async (url, b) => {
  if (url.startsWith("api/crate?")) return Object.assign(pack(), { status: 200 });
  if (url === "api/crate-index") return { ok: true, crates: st.xidx };
  server.bodies.push(clone(b));
  if (b.meta_sig !== "m" + server.sig) return { ok: false, stale: true, status: 409 };
  for (const hh of ["io", "ab", "dx"]) if (b[hh]) server.view[hh] = { fields: clone(b[hh].fields) };
  if (b.cu && b.cu.fields) server.view.cu.fields = clone(b.cu.fields);
  server.sig++;
  return Object.assign(pack(), { status: 200 });
};
(async () => {
  S.adoptCrate(pack());
  st.secEdit = { meta: true };
  const from = S.fieldList(st.cab.base.view, "io")[0];
  const to = S.metaEditedField(from, "witness", S.metaCrateNorm(from.type, "pasted: ca5410254bcb56cd"), null);
  let r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "set", h: "io", key: S.fieldKey(from), at: 0, from: clone(from), to }, {}));
  ok(r === true && S.fieldList(server.view, "io")[0].value === C, "Enter saves the plain crate.HEX string into meta");
  const b = server.bodies[0];
  ok(b && b.meta_sig && !("cu_sig" in b) && !(b.cu && (b.cu.threads || b.cu.thoughts)) && !("tps" in b), "body is meta only: no cu_sig, threads, pins or stamps");
  ok(J(server.view.cu.threads) === J(baseV.cu.threads) && J(server.view.cu.pins) === J(baseV.cu.pins), "Linked Crates and pins untouched");
  ok(!S.linksHas(server.view, C), "a meta crate ref is not a linked crate");
  const f2 = S.fieldList(st.cab.base.view, "io")[0];
  const to2 = S.metaEditedField(f2, "witness", S.metaCrateNorm(f2.type, "EEEEEEEEEEEEEEEE"), null);
  r = await S.secEnqueue("meta", () => S.sendMetaOp({ t: "set", h: "io", key: S.fieldKey(f2), at: 0, from: clone(f2), to: to2 }, {}));
  ok(r === true && S.fieldList(server.view, "io")[0].value === "EEEEEEEEEEEEEEEE", "unknown id saves as plain text");
  ok(!st.xidx.some((x) => x.crate === "crate.EEEEEEEEEEEEEEEE") && server.bodies.every((x) => !/crate-new|mint/.test(J(x))), "nothing minted");
  st.secEdit = {}; st.secAdd = { meta: {} };
  st.secEdit.meta = true;
  server.view.io.fields[0].value = C; S.adoptCrate(pack());
  h = S.cabMetaSecHTML(st.cab.view);
  ok(/data-mprev="io:0"[^>]*>[\s\S]*Carrie/.test(h) && /id="secaddmprev"/.test(h), "edit section previews saved refs and has an add preview");
  st.secEdit = {};
  h = S.cabMetaSecHTML(st.cab.view);
  ok(/rv-sec-meta[\s\S]*cab-mcrate[\s\S]*Carrie/.test(h), "read section shows the chip");

  /* ---- incoming meta refs (DBX_METAINCOMING): shown with incoming links, read-only ---- */
  st.back = { crate: ME, links: [
    { crate: C, title: "Carrie", house: "ab", deck: "d2", path: "c.rosedoc", kind: "meta", rel: "Witness" },
    { crate: D, title: "Carrion moth", house: "dx", deck: "d3", path: "d.rosedoc", kind: "thread", rel: "mentions" }] };
  h = S.incomingLinkRows(true);
  ok(/xl-row is-scan xl-metaref is-in"[^>]*><svg[^>]*data-name="link"[^>]*><\/svg><span class="rv-k">Witness · from<\/span><span class="rv-crate">[\s\S]*data-crate="crate.CA5410254BCB56CD"[^>]*>Carrie<\/a>/.test(h) && /data-crate-copy="crate.CA5410254BCB56CD"/.test(h), "incoming meta ref: “Witness · from Carrie”, opens the card, id on the copy icon");
  ok(/is-scan is-in"><svg[^>]*><\/svg><span class="rv-k">mentions</.test(h) && (h.match(/xl-metaref/g) || []).length === 1, "thread backlinks unchanged; only the meta row is marked");
  ok(!/data-ed=|data-lf=|data-lx=|<input/.test(h) && !/<button/.test(h.replace(/<button\b[^>]*data-crate-copy="[^"]*"[^>]*>[\s\S]*?<\/button>/g, "")), "incoming rows carry no edit hooks (copy-id is ok)");
  ok(/\? "meta ref" :/.test(src) && /· from" : \(l\.reverse/.test(src), "Edit-all incoming row labels meta refs too");
  ok(S.crateLinkCount({ cu: { threads: [] } }).inn === 2, "fold count includes incoming meta refs");
  st.secEdit = { crates: true }; st.secAdd = {};
  h = S.cabCratesEditRowsHTML(st.cab.view);
  ok(/class="cab-lin"[^>]*>[\s\S]*Witness · from[\s\S]*Carrie/.test(h) && !/data-lf="rel"[^>]*value="Witness/.test(h), "editing Linked Crates: meta refs stay dim in the incoming block, never inputs");
  st.secEdit = {}; st.back = null;

  /* ---- wiring ---- */
  ok(/metaCrateNorm\(from\.type, val\.value\)/.test(src) && /const raw = metaCrateNorm\(type,/.test(src), "row and add commits normalise known ids");
  ok(/bindMetaCrate\(fold\);\n\}/.test(src), "meta section binds the preview");
  const blk = src.slice(src.indexOf("DBX_METACRATE 20261126"), src.indexOf("\nfunction rvFieldValue("));
  ok(!/api\/cabinets|cu_sig|threads|crate-new/.test(blk), "the metacrate block never writes cu-tags or mints");

  if (fails) { console.error(fails + " failed"); process.exit(1); }
  console.log("all metacrate checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
