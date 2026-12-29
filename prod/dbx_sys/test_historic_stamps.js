"use strict";
/* Node checks for DBX_HISTORICSTAMPS 20261228: stamps dated before 1970 (negative epoch seconds) stay in the
   Stamps section, survive a later stamp edit, can be added and edited, and show as dates. */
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
const names = ["clone", "sameVal", "when", "houseBits", "fieldList", "stampGrains", "stampsList", "stampHasWhen", "stampWhenShown",
  "stampRow", "stampBits", "stampIsCreated", "stampFind", "stampPad", "stampLocal", "stampAt", "applyStampsOp", "stampsOpCheck",
  "stampsOpBody", "stampWhenText"];
const sandbox = { console, Date };
vm.runInNewContext(names.map(grab).join("\n"), sandbox);
const S = sandbox;
let fails = 0;
function ok(c, m) { if (c) console.log("ok " + m); else { fails++; console.error("FAIL " + m); } }

const CREATED = { id: "created-1764100000", title: "created", at: 1764100000, grain: "day" };
const OLD = { id: "bridge-opened--931032000", title: "Bridge opened", at: Math.floor(new Date(1940, 6, 1).getTime() / 1000), grain: "day" };
const Y2KLESS = { id: "seen-930801600", title: "seen 1999", at: Math.floor(new Date(1999, 6, 1).getTime() / 1000), grain: "day" };
const base = { io: [], ab: [], dx: [], cu: { fields: [], pins: [], threads: [] }, notes: [], tps: [CREATED, OLD, Y2KLESS] };

ok(OLD.at < 0, "1940 is a negative epoch");
ok(S.stampsList(base).length === 3, "a pre-1970 stamp stays in the stamps list");
ok(S.stampsList({ tps: [{ title: "none", at: 0 }, { title: "", at: 5 }] }).length === 0, "0 and untitled stamps still mean no stamp");
const add = { t: "sadd", stamp: { title: "filed", at: 1764300000, grain: "day" } };
const body = S.stampsOpBody(base, add, "m1", "d", "p");
ok(body.tps.stamps.some((r) => r.title === "Bridge opened" && r.at === OLD.at), "adding a stamp keeps the pre-1970 stamp in the saved list");
ok(S.stampsOpCheck(base, { t: "sadd", stamp: { title: "Collapsed", at: OLD.at - 86400 * 129, grain: "day" } }) === "", "a pre-1970 stamp can be added");
ok(S.stampsOpCheck(base, { t: "sadd", stamp: { title: "x", at: 0 } }) === "when", "a stamp with no date is still refused");
ok(S.stampsOpCheck(base, { t: "sdel", id: OLD.id }) === "", "a pre-1970 stamp can be found for removal");
ok(S.stampLocal(OLD.at) === "1940-07-01T00:00", "the edit field shows 1940-07-01");
ok(S.stampAt("1940-07-01T00:00") === OLD.at, "typing 1940-07-01 gives the 1940 epoch");
const y1 = Math.floor(new Date(2000, 0, 1).setFullYear(1) / 1000);
ok(S.stampLocal(y1) === "0001-01-01T00:00" && S.stampAt("0001-01-01T00:00") === y1, "year 0001 round-trips");
ok(/1940/.test(S.stampWhenText(OLD)) && !/^-?\d+/.test(S.stampWhenText(OLD)), "a 1940 stamp reads as a date, not a raw number: " + S.stampWhenText(OLD));
ok(/1999/.test(S.stampWhenText(Y2KLESS)), "a 1999 stamp reads as a date: " + S.stampWhenText(Y2KLESS));
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
