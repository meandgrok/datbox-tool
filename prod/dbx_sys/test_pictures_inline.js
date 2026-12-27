"use strict";
/* Node checks for DATBOX inline pictures (ROSEIMG1 20261125): ![caption](crate.HEX) becomes a live picture at its
   place in the text, any number per card; the card keeps only the crate (no path, no port); ordinary ![alt](url)
   is unchanged; an unresolved crate becomes a quiet placeholder. No server needed. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
function grab(name) {
  const at = src.search(new RegExp("\\n(async )?function " + name + "\\("));
  if (at < 0) { console.error("missing " + name + " in app.js"); process.exit(1); }
  const rest = src.slice(at + 1);
  const next = rest.slice(1).search(/\n(async function|function|const|let|\/\*|document\.|\$\(|drag\(|if \()/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}
function line(name) { const m = src.match(new RegExp("\\nconst " + name + " = [^\\n]+")); if (!m) { console.error("missing const " + name); process.exit(1); } return m[0]; }
const sandbox = {
  st: { xidx: [], crate: {} },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))
};
vm.runInNewContext([line("unesc"), line("PIC_LINE"), line("PIC_MISS_SVG")].join("\n") + "\n" +
  ["stripTokens", "tagSlug", "mdInline", "xlNorm", "xlFind", "xlChip", "xlNode", "ownCrate", "picHTML", "picMiss", "mdRender"].map(grab).join("\n"), sandbox);
let fails = 0;
function ok(cond, msg) { if (cond) console.log("ok " + msg); else { fails++; console.error("FAIL " + msg); } }
const A = "crate.0123456789ABCDEF", B = "crate.FEDCBA9876543210";
const body = "Opening words.\n![The oak <leaf>](" + A + ")\nMiddle words with _care_.\n\n![](crate.fedcba9876543210)\nClosing words.";
const h = sandbox.mdRender(body);
const figs = h.match(/<figure class="md-pic is-block"[^>]*>/g) || [];
ok(figs.length === 2, "two picture lines become two figures");
ok(h.indexOf("Opening words.") < h.indexOf(A) && h.indexOf(A) < h.indexOf("Middle words") && h.indexOf("Middle words") < h.indexOf(B) && h.indexOf(B) < h.indexOf("Closing words."), "each picture sits at its place in the text");
ok(/<p>Opening words.<\/p><figure/.test(h) && /<\/figure><p>Middle words with <em>care<\/em>.<\/p>/.test(h), "a picture line breaks the paragraph cleanly");
ok(h.indexOf('src="api/picture?crate=' + encodeURIComponent(A) + '"') >= 0, "the picture is fetched by crate through DATBOX (relative, proxy-safe)");
ok(!/127\.0\.0\.1|43179|:\\|[A-Za-z]:\//.test(h), "no path or port in the rendered card");
ok(/<figcaption class="md-pic-cap">The oak &lt;leaf&gt;<\/figcaption>/.test(h) && !/<leaf>/.test(h), "caption under the picture, escaped");
ok((h.match(/<figcaption/g) || []).length === 1, "an empty caption adds no caption line");
ok(/data-crate="crate.FEDCBA9876543210"/.test(h), "lower-case hex is normalised");
const i1 = sandbox.mdInline("see ![tiny](" + A + ") here");
ok(/^see <span class="md-pic" data-crate="crate.0123456789ABCDEF"><img class="md-pic-img"[^>]*><span class="md-pic-cap">tiny<\/span><\/span> here$/.test(i1), "a picture inside a sentence stays inline at its place");
const i2 = sandbox.mdInline("old ![alt](https://x.test/a.png) and ![x](crate.123) stay");
ok(/<span class="md-img">\[alt\]<\/span>/.test(i2) && /<span class="md-img">\[x\]<\/span>/.test(i2) && !/md-pic/.test(i2), "ordinary ![alt](url) and non-crates are unchanged");
ok(/^<p>a<br>b<\/p>$/.test(sandbox.mdRender("a\nb")), "plain paragraphs unchanged");
// placeholder
class El {
  constructor(tag) { this.tagName = tag; this.cls = new Set(); this.attrs = {}; this.innerHTML = ""; this.parent = null; this.title = ""; }
  get className() { return [...this.cls].join(" "); } set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() { const c = this.cls; return { add: (x) => c.add(x), contains: (x) => c.has(x) }; }
  getAttribute(k) { return this.attrs[k]; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  closest(sel) { let e = this; while (e) { if (sel === ".md-pic" && e.cls.has("md-pic")) return e; e = e.parent; } return null; }
  replaceWith(n) { this.parent.child = n; n.parent = this.parent; this.parent = null; }
}
sandbox.document = { createElement: (t) => new El(t) };
const box = new El("figure"); box.className = "md-pic is-block"; box.attrs["data-crate"] = A;
const img = new El("img"); img.className = "md-pic-img"; img.parent = box; box.child = img;
sandbox.picMiss(img);
ok(box.classList.contains("is-miss") && box.child.className === "md-pic-miss", "an unresolved crate swaps the broken frame for a placeholder");
ok(/<svg class="md-pic-ico"/.test(box.child.innerHTML) && /picture not found/.test(box.child.innerHTML) && box.child.innerHTML.indexOf(A) >= 0, "placeholder: quiet icon, words, and the crate");
const before = box.child; sandbox.picMiss(img); ok(box.child === before, "placeholder is made once");
ok(src.indexOf("(?<!") < 0 && src.indexOf("(?<=") < 0, "app.js has no lookbehind (iOS Safari can parse it)");
// STEP4C 20261125: an empty caption shows the picture's own; the card's caption wins; one space shows none
sandbox.st.xidx = [{ crate: A, kind: "still", title: "oak", caption: "From <the> picture." }];
const c1 = sandbox.mdRender("![](" + A + ")");
ok(/<figcaption class="md-pic-cap">From &lt;the&gt; picture\.<\/figcaption>/.test(c1) && /data-cap="picture"/.test(c1) && !/<the>/.test(c1), "an empty caption shows the picture's own caption, escaped, and says so");
const c2 = sandbox.mdRender("![Mine](" + A + ")");
ok(/>Mine<\/figcaption>/.test(c2) && !/From/.test(c2) && !/data-cap/.test(c2), "a caption on the card always wins");
const c3 = sandbox.mdRender("![ ](" + A + ")");
ok(!/From/.test(c3) && !/<figcaption/.test(c3), "a single space shows no caption at all");
ok(/alt="From &lt;the&gt; picture\./.test(c1), "the alt text follows the shown caption");
ok(!/data-cap/.test(sandbox.mdRender("![](crate.FEDCBA9876543210)")) && !/<figcaption/.test(sandbox.mdRender("![](crate.FEDCBA9876543210)")), "a picture that is not in the index, or has no caption, adds no caption");
sandbox.st.xidx = [{ crate: A, kind: "", title: "a card" , caption: "not a picture"}];
ok(!/not a picture/.test(sandbox.mdRender("![](" + A + ")")), "only a still lends a caption");
const i3 = (sandbox.st.xidx = [{ crate: A, kind: "still", caption: "tiny cap" }], sandbox.mdInline("see ![](" + A + ") here"));
ok(/<span class="md-pic-cap">tiny cap<\/span>/.test(i3), "inline pictures inherit too");
if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all inline picture checks passed");
