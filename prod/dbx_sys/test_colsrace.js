"use strict";
/* DBX_COLSRACE 20261210: overlapping column loads (saved-position restore, Follow, deck switch, reload) must
   leave exactly the columns of the newest place, rebuilt from the root, never appended or left over. */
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
const turnDecl = (src.match(/\nlet colsTurn = 0;\n/) || [""])[0];

const TREE = {
  "D1|": ["cast", "storybooks"],
  "D1|storybooks": ["considerations", "worlds"],
  "D1|storybooks/worlds": [],
  "D1|cast": ["inner"],
  "D1|cast/inner": [],
  "D2|": ["notes"],
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = [];
const sandbox = {
  st: { decks: [{ id: "D1", name: "SOPER-CAT" }, { id: "D2", name: "BETA" }], deck: "D1", path: [], pick: null, cols: [], colHeads: [] },
  deckOf: () => sandbox.st.decks.find((d) => d.id === sandbox.st.deck),
  deckLabel: (d) => (d && d.name) || "",
  q: (o) => "d=" + o.d + "&p=" + encodeURIComponent(o.p),
  api: async (url) => {
    const u = new URL("http://x/" + url);
    const d = u.searchParams.get("d"), p = u.searchParams.get("p") || "";
    calls.push(d + "|" + p);
    await delay(5 + Math.floor(Math.random() * 25));
    const items = TREE[d + "|" + p];
    if (!items) return { ok: false };
    return { ok: true, items: items.map((n) => ({ name: n, kind: "bin" })), title: "" };
  },
};
vm.runInNewContext(turnDecl + "\n" + grab("loadCols"), sandbox);

let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }
const heads = () => sandbox.st.colHeads.map((h) => String(h.title).toUpperCase()).join(" | ");
function reset(deck, p) { sandbox.st.deck = deck; sandbox.st.path = p.slice(); sandbox.st.pick = null; sandbox.st.cols = []; sandbox.st.colHeads = []; }

(async () => {
  reset("D1", ["storybooks", "worlds"]);
  await sandbox.loadCols();
  ok(heads() === "SOPER-CAT | STORYBOOKS | WORLDS", "one load rebuilds from the root: " + heads());

  // saved-position restore racing a Follow restore of the same place, plus a plain reload
  reset("D1", []);
  const a = sandbox.loadCols();
  await delay(3);
  sandbox.st.path = ["storybooks", "worlds"];
  const b = sandbox.loadCols();
  await delay(3);
  const c = sandbox.loadCols();
  await Promise.all([a, b, c]);
  ok(heads() === "SOPER-CAT | STORYBOOKS | WORLDS", "three overlapping loads of the nested bin: " + heads());
  ok(sandbox.st.cols.length === 3, "st.cols has 3 columns, got " + sandbox.st.cols.length);

  // deck switch overlapping a restore into the other deck
  for (let i = 0; i < 8; i++) {
    reset("D2", []);
    const p1 = sandbox.loadCols();
    await delay(2);
    sandbox.st.deck = "D1"; sandbox.st.path = ["storybooks", "worlds"];
    const p2 = sandbox.loadCols();
    await Promise.all([p1, p2]);
    if (heads() !== "SOPER-CAT | STORYBOOKS | WORLDS") break;
  }
  ok(heads() === "SOPER-CAT | STORYBOOKS | WORLDS", "deck switch racing a restore: " + heads());

  // an older, deeper load finishing last must not win over a newer shallower one
  reset("D1", ["storybooks", "worlds"]);
  const deep = sandbox.loadCols();
  await delay(1);
  sandbox.st.path = ["cast"];
  const shallow = sandbox.loadCols();
  await Promise.all([deep, shallow]);
  ok(heads() === "SOPER-CAT | CAST", "newest (shallower) place wins: " + heads());

  // Design read: a restore "injects itself at the depth left behind" instead of rebuilding. The only place
  // that ever wrote columns was loadCols, appending to the shared st.cols that a second load had just emptied.
  // Keep it that way: only loadCols may assign st.cols / st.colHeads, nothing may push onto them, and no
  // saved depth, column count or column list is kept in localStorage to restore from.
  const outside = src.replace(grab("loadCols"), "");
  ok(!/st\.cols\.push|st\.colHeads\.push|st\.cols\.splice|st\.colHeads\.splice|st\.cols\.length\s*=/.test(src), "nothing appends to or trims st.cols / st.colHeads");
  ok(!/st\.cols\s*=[^=]/.test(outside) && !/st\.colHeads\s*=[^=]/.test(outside), "only loadCols assigns st.cols / st.colHeads");
  ok(!/localStorage\.(get|set)Item\(\s*["'`]dbx\.(cols|depth|colheads|path|heads)/i.test(src), "no saved column depth or heads in localStorage");

  // a load that starts while an older, deeper one is mid-flight must not receive the older one's columns
  reset("D1", []);
  const old1 = sandbox.loadCols();
  await delay(8);
  sandbox.st.path = ["storybooks", "worlds"];
  await sandbox.loadCols();
  await old1;
  ok(heads() === "SOPER-CAT | STORYBOOKS | WORLDS" && sandbox.st.cols.length === 3, "a restore started over a half-built load starts again from the root: " + heads());
  await sandbox.loadCols(); await sandbox.loadCols();
  ok(sandbox.st.cols.length === 3, "restoring again and again stays at 3 columns, got " + sandbox.st.cols.length);
  console.log(fails ? fails + " FAILED" : "all ok");
  process.exit(fails ? 1 : 0);
})();