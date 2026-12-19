"use strict";
/* Scratch-only unit checks for the pocket markdown renderer. No server, no live ports. */
const path = require("path");
const { renderMd, safeUrl } = require(path.join(__dirname, "pocket", "md.js"));

const res = [];
const ok = (c, m, extra) => { res.push(!!c); console.log((c ? "ok   " : "FAIL ") + m); if (!c && extra) console.log("   ", extra); };

ok(safeUrl("https://example.com/x") === "https://example.com/x", "https is allowed");
ok(safeUrl("http://example.com") === "http://example.com", "http is allowed");
ok(safeUrl("mailto:a@b.com") === "mailto:a@b.com", "mailto is allowed");
ok(safeUrl("javascript:alert(1)") === "", "javascript: is rejected");
ok(safeUrl("data:text/html,x") === "", "data: is rejected");
ok(safeUrl("https://example.com/x y") === "", "whitespace in a URL is rejected");

let h = renderMd("# Hello\n\nA **bold** and *italic* word.\n");
ok(h.indexOf("<h1>Hello</h1>") >= 0, "heading");
ok(h.indexOf("<strong>bold</strong>") >= 0 && h.indexOf("<em>italic</em>") >= 0, "bold and italic");

h = renderMd("- one\n- two\n\n1. a\n2. b");
ok(h.indexOf("<ul><li>one</li><li>two</li></ul>") >= 0, "bullet list");
ok(h.indexOf("<ol><li>a</li><li>b</li></ol>") >= 0, "numbered list");

h = renderMd("- [ ] todo\n- [x] done\n- [X] also");
ok(h.indexOf("type=\"checkbox\"") >= 0 && h.indexOf("disabled") >= 0, "checkboxes are disabled");
ok((h.match(/checked/g) || []).length === 2, "checked items stay checked (read-only)");

h = renderMd("See [here](https://example.com/x) and [bad](javascript:alert(1)) and [data](data:text/html,x).");
ok(h.indexOf("<a href=\"https://example.com/x\" target=\"_blank\" rel=\"noopener noreferrer\">here</a>") >= 0, "safe link");
ok(h.indexOf("javascript") < 0 && h.indexOf("href=\"data:") < 0, "rejected schemes are not hrefs");

h = renderMd("> a quote\n> still");
ok(h.indexOf("<blockquote>") >= 0 && h.indexOf("a quote<br>still") >= 0, "blockquote keeps line breaks");

h = renderMd("```\n<script>alert(1)</script>\n**nope**\n```");
ok(h.indexOf("&lt;script&gt;") >= 0 && h.indexOf("<script>") < 0, "fenced HTML is escaped");
ok(h.indexOf("<strong>") < 0, "markdown is not applied inside a fence");

h = renderMd("Use `<script>hi</script>` here.");
ok(h.indexOf("<code>&lt;script&gt;hi&lt;/script&gt;</code>") >= 0, "inline code is escaped");

h = renderMd("---\n\npara one\ncontinues\n\npara two");
ok(h.indexOf("<hr>") >= 0, "horizontal rule");
ok(h.indexOf("<p>para one<br>continues</p>") >= 0 && h.indexOf("<p>para two</p>") >= 0, "paragraphs keep single newlines");

h = renderMd("## Heads **up**\n\n<img src=x onerror=alert(1)>");
ok(h.indexOf("<img") < 0 && h.indexOf("&lt;img") >= 0, "raw HTML is escaped, never passed through");

h = renderMd("file_name and _ital_ ok");
ok(h.indexOf("file_name") >= 0 && h.indexOf("<em>ital</em>") >= 0, "underscores mid-word are left alone");

const src = require("fs").readFileSync(path.join(__dirname, "pocket", "md.js"), "utf8");
ok(src.indexOf("(?<=") < 0 && src.indexOf("(?<!") < 0, "md.js has no lookbehind");

const bad = res.filter((x) => !x).length;
console.log(bad ? ("\n" + bad + " FAILED") : "\nall ok");
process.exit(bad ? 1 : 0);
