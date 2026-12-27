"use strict";
/* Node checks for DATBOX crate links (DBX_XLINK 20261119): inline ^crate / [[crate]] / [[Title]] chips,
   unresolved = dim chip, thread nodes with crate ids become chips, text is not rewritten. No server needed. */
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
const A = "crate.AAAAAAAAAAAAAAAA", B = "crate.BBBBBBBBBBBBBBBB";
const sandbox = {
  st: { xidx: [{ crate: A, title: "Alpha Inn", house: "io", deck: "d1", deck_name: "D", path: "x/alpha.rosedoc" },
               { crate: B, title: "Beta <World>", house: "", deck: "d2", deck_name: "E", path: "beta.rosedoc" }],
        crate: { crate: A } },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))
};
const unesc = src.match(/\nconst unesc = [^\n]+/)[0];
vm.runInNewContext(unesc + "\n" + ["tagSlug", "mdInline", "xlNorm", "xlWiki", "xlFind", "xlChip", "xlNode", "ownCrate"].map(grab).join("\n") + "\nthis.unesc = unesc;", sandbox);
let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }
const h1 = sandbox.mdInline("see ^crate.aaaaaaaaaaaaaaaa and [[" + B + "]] and [[beta <world>]] and [[Nope]] and [[" + A + "|the inn]] #tag");
ok(/<a href="#" class="xl h-io" data-crate="crate.AAAAAAAAAAAAAAAA"[^>]*>Alpha Inn<\/a>/.test(h1), "^crate cite becomes a titled chip (case-insensitive id)");
ok((h1.match(/data-crate="crate.BBBBBBBBBBBBBBBB"/g) || []).length === 2, "[[crate.id]] and [[Title]] both resolve");
ok(/Beta &lt;World&gt;/.test(h1) && !/<World>/.test(h1), "titles stay escaped");
ok(/class="xl xl-miss"[^>]*>Nope<\/span>/.test(h1), "unresolved [[Title]] is a dim chip, not an error");
ok(/>the inn<\/a>/.test(h1), "[[id|alias]] shows the alias");
ok(/class="md-tag">tag</.test(h1), "tags still render");
const h2 = sandbox.mdInline("plain ^code.cite stays a cite and x^crate.AAAAAAAAAAAAAAAA is not a link");
ok(/md-cite">\^code.cite/.test(h2) && !/data-crate/.test(h2), "ordinary cites and glued ^ are left alone");
ok(/class="xl xl-self/.test(sandbox.xlNode(A)) && !/<a /.test(sandbox.xlNode(A)), "own crate in a thread is not a link");
ok(/data-crate="crate.BBBBBBBBBBBBBBBB"/.test(sandbox.xlNode("crate.bbbbbbbbbbbbbbbb")), "thread node with crate id is a chip");
ok(/^<span class="rv-node">oasis<\/span>$/.test(sandbox.xlNode("oasis")), "word thread nodes unchanged");
ok(/class="xl xl-miss xl-red"[^>]*>No Such Page</.test(sandbox.xlNode("[[No Such Page]]")), "a [[word]] with no page yet is a red link");
ok(/data-crate="crate.BBBBBBBBBBBBBBBB"/.test(sandbox.xlNode("[[beta <world>]]")), "a red link turns into a real link once a page has that title");
ok(src.indexOf("(?<!") < 0 && src.indexOf("(?<=") < 0, "app.js has no lookbehind (iOS Safari can parse it)");
const h3 = sandbox.mdInline("a &#39; x #keep and foo#bar and /#nope and #c0ffee");
ok(/class="md-tag">keep</.test(h3), "tag after punctuation still renders");
ok(!/md-tag">bar</.test(h3) && !/md-tag">nope</.test(h3), "glued and slash-prefixed hashes are left alone");
ok(/#c0ffee/.test(h3) && !/md-tag">c0ffee</.test(h3), "hex colors are not turned into tags");
ok(/xl-miss/.test(sandbox.xlNode("crate.CCCCCCCCCCCCCCCC")), "unknown crate id is a dim chip");
// STEP4C 20261125: a still is in the index; its chip says so, never joins by title, and opens the picture instead of a card
const S1 = "crate.5111111111111111";
sandbox.st.xidx.push({ crate: S1, title: "Leaf study <wet>", house: "", deck: "c1", deck_name: "Sketchbook", path: "garden/leaf-study.roseimg", kind: "still", caption: "After rain." });
const h4 = sandbox.mdInline("a [[" + S1 + "]] b ^" + S1 + " c [[leaf study <wet>]]");
ok(/<a href="#" class="xl xl-still h-none" data-crate="crate.5111111111111111" data-tip="crate.5111111111111111 · picture|<a href="#" class="xl xl-still h-none" data-crate="crate.5111111111111111" data-tip="crate.5111111111111111 · picture · Sketchbook">Leaf study &lt;wet&gt;<\/a>/.test(h4), "a still shows as a titled picture chip");
ok((h4.match(/xl-still/g) || []).length === 2, "[[crate]] and ^crate both resolve to the still");
ok(/class="xl xl-miss"[^>]*>leaf study &lt;wet&gt;<\/span>/.test(h4), "a picture's title is a name, not a key: [[title]] does not join it");
ok(/class="xl xl-still h-none"/.test(sandbox.xlNode(S1)), "a thread to a still is a picture chip");
ok(/class="xl h-io" data-crate="crate.AAAAAAAAAAAAAAAA"/.test(sandbox.mdInline("[[" + A + "]]")) && !/xl-still/.test(sandbox.mdInline("[[" + A + "]]")), "a card chip is unchanged");
const opened = [];
const go = { st: sandbox.st, xlNorm: sandbox.xlNorm, loadXidx: async () => {}, window: { open: (...a) => opened.push(a) },
             pageDirty: () => { throw new Error("must not ask about edits"); }, cabLeaveOk: () => { throw new Error("must not leave the card"); } };
vm.runInNewContext(grab("goCrate"), go);
go.goCrate(S1.toLowerCase()).then(() => {
  ok(opened.length === 1 && opened[0][0] === "api/picture?crate=" + S1 && opened[0][2] === "noopener", "clicking a still chip opens the picture and leaves the card alone");
  if (fails) { console.error(fails + " failed"); process.exit(1); }
  console.log("crate link tests passed");
});
