"use strict";
/* Node checks for DATBOX cabinet-strip chip split/join. Reads helpers from app.js. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
const start = src.indexOf("function splitFieldChips");
const end = src.indexOf("function pinKey");
if (start < 0 || end < 0 || end <= start) {
  console.error("could not find chip helpers in app.js");
  process.exit(1);
}

const sandbox = {
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c])),
  ledVal: (v) => {
    if (Array.isArray(v)) return v.map(sandbox.ledVal).join(", ");
    if (v && typeof v === "object") {
      return Object.entries(v).map(([k, x]) => k + ": " + sandbox.ledVal(x)).join(", ");
    }
    if (v === true) return "yes";
    if (v === false) return "no";
    return String(v ?? "");
  }
};
vm.runInNewContext(src.slice(start, end), sandbox);

let failed = 0;
function eq(got, want, msg) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a !== b) {
    console.error("FAIL", msg, "got", a, "want", b);
    failed += 1;
  } else {
    console.log("ok", msg);
  }
}

eq(sandbox.splitFieldChips("alice, bob, carol"), ["alice", "bob", "carol"], "split spaced commas");
eq(sandbox.splitFieldChips("alice,bob,carol"), ["alice", "bob", "carol"], "split tight commas");
eq(sandbox.splitFieldChips("  alice ,  bob  "), ["alice", "bob"], "split trims");
eq(sandbox.splitFieldChips("alice"), ["alice"], "split single");
eq(sandbox.splitFieldChips(""), [], "split empty");
eq(sandbox.splitFieldChips("alice, , bob"), ["alice", "bob"], "split skips blanks");
eq(sandbox.joinFieldChips(["alice", "bob", "carol"]), "alice, bob, carol", "join uses comma-space");
eq(sandbox.joinFieldChips(["alice", "", " bob "]), "alice, bob", "join skips empties and trims");
eq(sandbox.joinFieldChips(["only"]), "only", "join single has no comma");
eq(sandbox.joinFieldChips([]), "", "join empty");
eq(sandbox.fieldUsesChips({ type: "input", value: "a, b" }), true, "line field with commas uses chips");
eq(sandbox.fieldUsesChips({ type: "input", value: "only" }), false, "single value stays a line");
eq(sandbox.fieldUsesChips({ type: "textbox", value: "hello, world" }), false, "textbox is not chips");
eq(sandbox.fieldUsesChips({ type: "bool", value: true }), false, "bool is not chips");
eq(sandbox.fieldUsesChips({ type: "time", value: "2026-08-30" }), false, "time is not chips");

const chipsHtml = sandbox.fieldValueHTML({ type: "input", value: "red, blue" });
if (chipsHtml.includes("led-chip") && chipsHtml.includes("red") && chipsHtml.includes("blue") && !chipsHtml.includes("chip-x")) {
  console.log("ok fieldValueHTML renders chips without x");
} else {
  console.error("FAIL fieldValueHTML chips", chipsHtml);
  failed += 1;
}
eq(sandbox.fieldValueHTML({ type: "input", value: "solo" }), "solo", "fieldValueHTML single stays text");
eq(sandbox.fieldValueHTML({ type: "textbox", value: "hello, world" }), "hello, world", "fieldValueHTML textbox stays text");

if (failed) {
  console.error(failed + " chip helper checks failed");
  process.exit(1);
}
console.log("chip value tests passed");
