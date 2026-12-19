"use strict";
const fs = require("fs");
const path = require("path");
const srv = fs.readFileSync(path.join(__dirname, "server.py"), "utf8");
const idx = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
function ok(cond, msg) { if (!cond) { console.error("FAIL " + msg); process.exit(1); } console.log("ok " + msg); }
ok(srv.indexOf('"/navhist.js": "navhist.js"') >= 0, "STATIC serves navhist.js");
ok(srv.indexOf('"/app.js": "app.js"') >= 0, "STATIC still serves app.js");
ok(idx.indexOf("navhist.js?v=20261120-backnav") >= 0, "index still loads navhist.js");
ok(+((idx.match(/app\.js\?v=(\d{8})-/) || [])[1] || 0) >= 20261124, "app.js cache bust bumped");
ok(app.indexOf("(?<!") < 0 && app.indexOf("(?<=") < 0, "no lookbehind in app.js");
ok(app.indexOf("(^|[^&/") >= 0, "hashtag tag uses a capturing prefix, not a lookbehind");
console.log("test_bins_boot: ok");
