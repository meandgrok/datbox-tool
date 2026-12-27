"use strict";
/* Node checks for WWW_HOUSES 20261213: whole house codes with system names, line-only meta in the four field
   houses, window-scoped keys for the second window (?win=win2), and the label/value memory lookup. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
function grab(name) {
  const at = src.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (at < 0) { console.error("missing " + name + " in app.js"); process.exit(1); }
  const rest = src.slice(at + 1);
  const next = rest.slice(1).search(/\n(async function|function|const|let|\/\*|document\.|\$\(|drag\()/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}
const escSrc = src.match(/\nconst esc = [^\n]+/)[0];
const winSrc = src.match(/\nconst DBX_WIN = [^\n]+/)[0];
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }

const sb = { st: {}, location: { search: "" }, URLSearchParams };
vm.runInNewContext(escSrc + "\n" + ["houseLetter", "houseName", "cabMark", "houseSwapHTML", "metaKindOptions", "sugBank", "sugValues"].map(grab).join("\n")
  + "\nthis.R = { houseLetter, houseName, cabMark, houseSwapHTML, metaKindOptions, sugValues };", sb);
const R = sb.R;
ok(["io", "ab", "cu", "dx", "tps"].map(R.houseLetter).join(" ") === "IO AB CU DX TPS", "every house shows its whole code");
ok(!/>[IACDT]</.test(["io", "ab", "cu", "dx", "tps"].map(R.cabMark).join("")), "no single-letter marks");
ok(/data-tip="IO · Librarian">IO</.test(R.cabMark("io")) && /data-tip="TPS · Stamps">TPS</.test(R.cabMark("tps")), "marks carry the system name");
const opts = R.metaKindOptions("cu|input");
const vals = [...opts.matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
ok(vals.join(",") === "io|input,cu|input,ab|input,dx|input", "meta dropdown: IO CU AB DX, line only, no TPS");
ok(/selected>CU · Gamemaker</.test(opts) && /AB · Detective/.test(opts) && /DX · Developer/.test(opts) && /IO · Librarian/.test(opts), "dropdown labels are code · system name");
ok(!/Yes or no|When|Text|optgroup/.test(opts), "the 20-option kind list is gone");
ok(/selected>IO · Librarian</.test(R.metaKindOptions("io|textbox")), "an old non-line pick still lands on its house as a line");
ok(/>CU</.test(R.houseSwapHTML("tags", "cu")) && /CU · Gamemaker/.test(R.houseSwapHTML("notes", "cu")), "house swap buttons show codes and names");
sb.st.sug = { io: { labels: ["kind"], values: { kind: ["map", "lantern"], shelf: ["B2"] } } };
ok(R.sugValues("io", "kind").join() === "map,lantern" && R.sugValues("io", "KIND").join() === "map,lantern", "values follow the label being typed");
ok(R.sugValues("io", "").length === 3 && R.sugValues("io", "nope").length === 0 && R.sugValues("dx", "kind").length === 0, "no label: every value in the house; unknown label: none");

function winOf(search) {
  const w = { location: { search }, URLSearchParams };
  vm.runInNewContext(winSrc + "\n" + grab("wk") + "\nthis.R = { DBX_WIN, wk };", w);
  return w.R;
}
const one = winOf(""), two = winOf("?win=win2&mindset=m1"), bad = winOf("?win=<x>");
ok(one.wk("dbx.deck") === "dbx.deck" && one.wk("dbx.split") === "dbx.split", "window 1 keeps the keys it always had");
ok(two.wk("dbx.deck") === "dbx.deck~win2" && two.wk("dbx.w.0") === "dbx.w.0~win2", "window 2 keeps its own deck and columns");
ok(bad.DBX_WIN === "x", "window tag is cleaned");
["dbx.deck", "dbx.split", "dbx.follow"].forEach((k) => ok(!new RegExp("(get|set)Item\\(\"" + k.replace(".", "\\.") + "\"").test(src), k + " is always window-scoped"));
ok(/sessionStorage\.getItem\(wk\("dbx\.navhist\./.test(src) && /function histKey\(\) \{ return wk\(/.test(src), "history is window-scoped (Surface pop-outs share one sessionStorage)");
ok(/<button id="newwinbtn" type="button"[^>]*data-ico="pop"[^>]*aria-label="New window"[^>]*><\/button>/.test(html), "New window button in the sidebar");
ok(/t: "popout", url, key: "win2", title: "DATBOX 2", w: 1100, h: 700/.test(src), "desk pop-out is cc.dbx~win2 at full size");
ok(/host\.new_window\(url, 0, 0, 0, 0, "DATBOX 2", ""\)/.test(src), "Deck Host window has no house key, so it is not a locked rail");
ok(/window\.open\(url, "_blank"\)/.test(src) && /\?win=win2/.test(src), "browser fallback opens ?win=win2");
if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all www houses checks passed");
