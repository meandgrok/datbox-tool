/* datBOX · Rosewood OS luxury chrome (DBX_LUX 20261227).
   Loaded before app.js. app.js calls these hooks; luxInit runs once app.js has wired its controls. */
"use strict";
var LUX = { wiki: null, wikiDeck: "", wikiAt: 0, keys: new Map(), byCrate: new Map(), scan: null, view: null, viewAt: "",
  shut: false, cols: false, q: "", homeHouse: "all", railW0: 0, ready: false };

/* ---------- shared chrome: layers, toasts, modals, tooltips ---------- */
function luxLayer(node) {
  if (typeof node.showPopover !== "function") return;
  node.setAttribute("popover", "manual");
  try { if (node.matches(":popover-open")) node.hidePopover(); node.showPopover(); } catch (e) { /* stays fixed */ }
}
var LUX_TOAST_IC = {
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  success: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-4.9"/>',
  warn: '<path d="M12 4 3.5 19h17L12 4Z"/><path d="M12 10v4"/><path d="M12 16.5h.01"/>',
  error: '<circle cx="12" cy="12" r="8.5"/><path d="m9.5 9.5 5 5M14.5 9.5l-5 5"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'
};
function luxSvg(name) {
  return '<svg class="rw-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + LUX_TOAST_IC[name] + "</svg>";
}
var LUX_TOASTS = [];
function dbxToast(message, kind) {
  var msg = String(message == null ? "" : message).replace(/\s+/g, " ").trim().slice(0, 280);
  if (!msg) return;
  kind = LUX_TOAST_IC[kind] ? kind : "success";
  if (window.RosewoodToast && window.RosewoodToast.hosted) { window.RosewoodToast.show(msg, { kind: kind, source: "datBOX" }); return; }
  try { if (window.parent && window.parent !== window) { window.parent.postMessage({ type: "rosewood:toast", message: msg, kind: kind, rom: "cc.dbx", source: "datBOX" }, "*"); return; } } catch (e) {}
  var stack = document.getElementById("rwToasts");
  if (!stack) {
    stack = document.createElement("div"); stack.className = "rw-toasts"; stack.id = "rwToasts";
    stack.setAttribute("role", "status"); stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
  }
  var same = LUX_TOASTS.filter(function (t) { return t.msg === msg; })[0];
  if (same) { same.arm(); return; }
  var node = document.createElement("div"); node.className = "rw-toast"; node.setAttribute("data-kind", kind);
  node.innerHTML = '<span class="rw-toast-ic">' + luxSvg(kind) + '</span><div class="rw-toast-body"><span class="rw-toast-msg"></span></div><button type="button" class="rw-toast-x" aria-label="Dismiss">' + luxSvg("close") + "</button>";
  node.querySelector(".rw-toast-msg").textContent = msg;
  var t = { node: node, msg: msg, timer: 0 };
  t.drop = function () {
    var i = LUX_TOASTS.indexOf(t); if (i < 0) return;
    LUX_TOASTS.splice(i, 1); clearTimeout(t.timer);
    node.classList.add("is-leaving"); setTimeout(function () { node.remove(); }, 220);
  };
  t.arm = function () { clearTimeout(t.timer); t.timer = setTimeout(t.drop, kind === "error" || kind === "warn" ? 5200 : 3600); };
  node.querySelector(".rw-toast-x").onclick = t.drop;
  node.onmouseenter = function () { clearTimeout(t.timer); };
  node.onmouseleave = t.arm;
  stack.insertBefore(node, stack.firstChild);
  LUX_TOASTS.push(t);
  while (LUX_TOASTS.length > 3) LUX_TOASTS[0].drop();
  luxLayer(stack); t.arm();
}
function luxModal(o) {
  return new Promise(function (resolve) {
    var opener = document.activeElement;
    var d = document.createElement("dialog");
    d.className = "rw-dialog" + (o.cls ? " " + o.cls : "");
    d.setAttribute("aria-label", o.title || "datBOX");
    d.innerHTML = '<h3 class="rw-dialog-title"></h3><div class="rw-dialog-text"></div><div class="rw-dialog-row"></div>';
    d.querySelector("h3").textContent = o.title || "datBOX";
    var body = d.querySelector(".rw-dialog-text");
    if (o.html) body.innerHTML = o.html; else body.textContent = o.message || "";
    var inp = null;
    if (o.mode === "prompt") {
      inp = document.createElement("input"); inp.type = "text"; inp.value = o.value || ""; inp.autocomplete = "off";
      inp.setAttribute("aria-label", o.message || o.title || "Value");
      body.after(inp);
    }
    var row = d.querySelector(".rw-dialog-row"), no = null;
    if (o.mode === "confirm" || o.mode === "prompt") {
      no = document.createElement("button"); no.type = "button"; no.className = "rw-btn-ghost"; no.textContent = o.cancel || "Cancel";
      no.onclick = function () { d.close("cancel"); }; row.appendChild(no);
    }
    var ok = document.createElement("button"); ok.type = "button"; ok.className = "go rw-btn-primary"; ok.textContent = o.ok || "OK";
    ok.onclick = function () { d.close("ok"); }; row.appendChild(ok);
    d.addEventListener("keydown", function (e) {
      e.stopPropagation();
      if (inp && e.key === "Enter" && e.target === inp) { e.preventDefault(); d.close("ok"); }
    });
    d.addEventListener("click", function (e) {
      if (e.target !== d) return;
      var r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close("cancel");
    });
    d.addEventListener("close", function () {
      var yes = d.returnValue === "ok";
      var v = o.mode === "prompt" ? (yes ? inp.value : "") : o.mode === "confirm" ? yes : true;
      d.remove();
      try { if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true }); } catch (e) { /* gone */ }
      resolve(v);
    });
    document.body.appendChild(d);
    d.showModal();
    if (inp) { inp.focus(); inp.select(); } else (o.danger && no ? no : ok).focus();
  });
}
function dbxConfirm(message) {
  var m = String(message || "");
  var trash = /trash/i.test(m), drop = /\bdrop\b/i.test(m), hide = /^Hide /.test(m);
  return luxModal({ mode: "confirm", message: m, danger: trash || drop,
    title: trash ? "Move to trash" : drop ? "Drop unsaved edits?" : hide ? "Hide deck" : "Are you sure?",
    ok: trash ? "Move to trash" : drop ? "Drop edits" : hide ? "Hide deck" : "Continue",
    cancel: drop ? "Keep editing" : "Cancel" });
}
function dbxAlert(message) {
  return luxModal({ mode: "alert", title: "datBOX", message: String(message || ""), ok: "OK" });
}
function dbxPrompt(title, message, value) {
  return luxModal({ mode: "prompt", title: title, message: message, value: value });
}
if (typeof window !== "undefined") {
  if (typeof window.DSC_ASK !== "function") window.DSC_ASK = function (title, label) { return luxModal({ mode: "prompt", title: title, message: label, ok: "Install" }); };
  if (typeof window.DSC_NOTE !== "function") window.DSC_NOTE = function (text) { dbxToast(text, "info"); };
}

var LUX_TIP = { el: null, at: null, timer: 0 };
function luxAdoptTitle(n) {
  if (!n || n.nodeType !== 1 || !n.hasAttribute("title")) return;
  var v = n.getAttribute("title");
  n.removeAttribute("title");
  if (v) n.setAttribute("data-tip", v);
}
function luxSweepTitles(root) {
  if (!root || root.nodeType !== 1) return;
  luxAdoptTitle(root);
  root.querySelectorAll("[title]").forEach(luxAdoptTitle);
}
function luxHideTip() {
  clearTimeout(LUX_TIP.timer); LUX_TIP.at = null;
  if (LUX_TIP.el) LUX_TIP.el.hidden = true;
}
function luxShowTip(n) {
  var text = n.getAttribute("data-tip");
  if (!text || !n.isConnected) { luxHideTip(); return; }
  var tip = LUX_TIP.el;
  LUX_TIP.at = n;
  tip.textContent = text;
  tip.hidden = false;
  luxLayer(tip);
  var r = n.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  var top = r.bottom + 7;
  if (top + h > innerHeight - 6) top = r.top - 7 - h;
  var left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2));
  tip.style.left = Math.round(left) + "px";
  tip.style.top = Math.round(Math.max(6, top)) + "px";
}
function luxTipTarget(t) {
  var n = t && t.closest ? t.closest("[data-tip]") : null;
  if (!n) return null;
  var v = n.getAttribute("data-tip") || "";
  if (!v || v === "Double-click to edit" || n.classList.contains("grip")) return null;
  if (n.classList.contains("it") && v.replace(/\.rosedoc$/i, "") === n.dataset.t) return null;
  return n;
}
function luxWireTips() {
  var tip = document.createElement("div");
  tip.className = "rw-tip"; tip.id = "rwTip"; tip.setAttribute("role", "tooltip"); tip.hidden = true;
  document.body.appendChild(tip);
  LUX_TIP.el = tip;
  luxSweepTitles(document.body);
  new MutationObserver(function (list) {
    list.forEach(function (m) {
      if (m.type === "attributes") luxAdoptTitle(m.target);
      else m.addedNodes.forEach(luxSweepTitles);
    });
    if (LUX_TIP.at && !LUX_TIP.at.isConnected) luxHideTip();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });
  document.addEventListener("pointerover", function (e) {
    if (e.pointerType === "touch") return;
    var n = luxTipTarget(e.target);
    if (n === LUX_TIP.at) return;
    luxHideTip();
    if (!n) return;
    LUX_TIP.at = n;
    LUX_TIP.timer = setTimeout(function () { if (LUX_TIP.at === n) luxShowTip(n); }, 420);
  }, true);
  document.addEventListener("pointerout", function (e) {
    if (LUX_TIP.at && !(e.relatedTarget && LUX_TIP.at.contains(e.relatedTarget))) luxHideTip();
  }, true);
  document.addEventListener("focusin", function (e) {
    var n = luxTipTarget(e.target);
    if (n && n.matches(":focus-visible") && !/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) && !n.closest("#ctx")) { luxHideTip(); luxShowTip(n); }
  }, true);
  ["focusout", "pointerdown", "keydown"].forEach(function (t) { document.addEventListener(t, luxHideTip, true); });
  window.addEventListener("blur", luxHideTip);
  window.addEventListener("wheel", luxHideTip, { passive: true, capture: true });
}
function luxEscape(e) {
  if (document.querySelector("dialog.rw-dialog[open]")) { e.stopImmediatePropagation(); return false; }
  if (LUX_TIP.el && !LUX_TIP.el.hidden) luxHideTip();
  if ($("xlpick")) { closeXlPick(); return true; }
  if (isModalOpen($("tplsheet"))) { closeModal($("tplsheet")); return true; }
  if ($("luxq") === document.activeElement && $("luxq").value) { luxSearch(""); return true; }
  if (LUX.view && $("ctx").hidden && $("menu").hidden && $("binsheet").hidden && !document.querySelector("dialog[open]")) { luxCloseView(); return true; }
  return false;
}

/* ---------- wiki index ---------- */
function luxNorm(s) { return String(s == null ? "" : s).split(/\s+/).join(" ").trim().toLowerCase(); }
function luxSlug(s) { return luxNorm(s).replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
function luxStem(path) { return String(path || "").split("/").pop().replace(/\.rosedoc$/i, ""); }
function luxAddKey(k, card, weak) {
  k = luxNorm(k);
  if (!k) return;
  [k, luxSlug(k)].forEach(function (x) {
    if (!x) return;
    var had = LUX.keys.get(x);
    if (!had || (!weak && had.weak)) LUX.keys.set(x, { card: card, weak: !!weak });
  });
}
async function luxLoadWiki(force) {
  var d = st.deck;
  if (!d) { LUX.wiki = null; return; }
  if (!force && LUX.wiki && LUX.wikiDeck === d && Date.now() - LUX.wikiAt < 1500) return;
  var j;
  try { j = await api("api/wiki?" + q({ d: d })); } catch (e) { return; }
  if (!j || !j.ok || d !== st.deck) return;
  LUX.wiki = j; LUX.wikiDeck = d; LUX.wikiAt = Date.now(); LUX.loose = null;
  LUX.keys = new Map(); LUX.byCrate = new Map();
  var words = [];
  j.cards.forEach(function (c) {
    LUX.byCrate.set(c.crate, c);
    var stem = luxStem(c.path);
    luxAddKey(c.title, c); luxAddKey(stem, c);
    (c.ids || []).forEach(function (id) { luxAddKey(id, c); if (id.length > 3) words.push([id, c]); });
    (c.aka || []).forEach(function (a) { luxAddKey(a, c, true); if (a.length >= 5 && /\s/.test(a)) words.push([a, c]); });
    if (/^the-/.test(stem)) luxAddKey(stem.slice(4), c, true);
    if (/^the /i.test(c.title)) { luxAddKey(c.title.slice(4), c, true); words.push([c.title.slice(4), c]); }
    if (String(c.title).length >= 4) words.push([c.title, c]);
  });
  words.sort(function (a, b) { return b[0].length - a[0].length; });
  LUX.scanWords = new Map();
  words.forEach(function (w) { var k = w[0].toLowerCase(); if (!LUX.scanWords.has(k)) LUX.scanWords.set(k, w[1]); });
  var alt = Array.from(LUX.scanWords.keys()).map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); });
  LUX.scan = alt.length ? new RegExp("(^|[^A-Za-z0-9_.-])(" + alt.join("|") + ")(?![A-Za-z0-9_-])", "gi") : null;
  luxPaintRail();
}
function luxFind(val) {
  var raw = String(val == null ? "" : val).trim();
  if (!raw) return null;
  var id = xlNorm(raw);
  if (id) return LUX.byCrate.get(id) || (st.xidx || []).find(function (r) { return r.crate === id; }) || null;
  var hit = LUX.keys.get(luxNorm(raw)) || LUX.keys.get(luxSlug(raw));
  if (hit) return hit.card;
  var t = xlFind(raw).row;
  if (t) return t;
  var sl = luxSlug(raw);
  return (st.xidx || []).find(function (r) { return r.kind !== "still" && r.path && luxSlug(luxStem(r.path)) === sl; }) || null;
}
function luxLink(c, label, cls) {
  var text = esc(label == null ? c.title : label);
  var h = "h-" + (c.house || "none");
  if (c.crate === ownCrate()) return '<span class="xl xl-self ' + h + (cls ? " " + cls : "") + '" data-tip="This card">' + text + "</span>";
  var bin = cratePathBins(c.path).pop() || "";
  return '<a href="#" class="xl ' + h + (c.kind === "still" ? " xl-still" : "") + (cls ? " " + cls : "") + '" data-crate="' + esc(c.crate) + '" data-tip="' + esc(c.title + (bin ? " · " + bin : "")) + '">' + text + "</a>";
}
function luxFacet(kind, key, label, cls, extra) {
  return '<a href="#" class="lux-facet' + (cls ? " " + cls : "") + '" data-lux="' + kind + '" data-key="' + esc(key) + '"' + (extra || "") + ">" + label + "</a>";
}
function luxThreadNode(val) {
  var raw = String(val == null ? "" : val).trim();
  if (!raw || xlNorm(raw) || xlWiki(raw)) return xlNode(val);
  var c = luxFind(raw);
  if (c) return '<span class="rv-node">' + luxLink(c, c.title) + "</span>";
  return '<span class="rv-node">' + luxFacet("word", raw, esc(raw), "lux-loose", ' data-tip="No card called ' + esc(raw) + ' yet. See where it is used."') + "</span>";
}
function luxScanHTML(text) {
  text = String(text == null ? "" : text);
  if (!LUX.scan) return esc(text);
  var out = "", last = 0, m, me = ownCrate();
  LUX.scan.lastIndex = 0;
  while ((m = LUX.scan.exec(text))) {
    var word = m[2], at = m.index + m[1].length;
    var c = LUX.scanWords.get(word.toLowerCase());
    if (!c || c.crate === me) continue;
    if (!luxScanOk(word, c)) continue;
    out += esc(text.slice(last, at)) + luxLink(c, word, "lux-inline");
    last = at + word.length;
  }
  return out + esc(text.slice(last));
}
function luxScanOk(word, c) {
  if (word.indexOf(".") > 0) return true;
  if (/[\s-]/.test(word)) return true;
  return word === c.title || word === String(c.title).replace(/^the /i, "");
}
function luxShared(label, part) {
  if (!LUX.wiki) return 0;
  var l = luxNorm(label), p = luxNorm(part), n = 0;
  LUX.wiki.cards.forEach(function (c) {
    if (c.fields.some(function (f) { return luxNorm(f.label) === l && splitFieldChips(f.value).some(function (x) { return luxNorm(x) === p; }); })) n++;
  });
  return n;
}
function luxFieldValue(f) {
  if (!LUX.wiki || !f || f.value == null || f.value === "") return "";
  if (f.type === "textbox") {
    var raw = metaFieldText(f), html = luxScanHTML(raw);
    return html === esc(raw) ? "" : html;
  }
  var parts = splitFieldChips(f.value);
  if (!parts.length) return "";
  var me = ownCrate(), changed = false;
  var bits = parts.map(function (p) {
    var crate = metaCrateValHTML(p);
    if (crate) return crate;
    var c = luxFind(p);
    if (c && c.crate !== me) { changed = true; return '<span class="rv-sub lux-sub">' + luxLink(c, c.title === p ? p : c.title) + (c.title !== p ? '<small>' + esc(p) + "</small>" : "") + "</span>"; }
    if (c && c.crate === me) return '<span class="rv-sub lux-id">' + esc(p) + "</span>";
    var inner = luxScanHTML(p);
    if (inner !== esc(p)) { changed = true; return parts.length > 1 ? '<span class="rv-sub">' + inner + "</span>" : inner; }
    if (p.length <= 32 && luxShared(f.label, p) > 1) {
      changed = true;
      return luxFacet("value", p, esc(p), "rv-sub lux-val", ' data-label="' + esc(f.label || "") + '" data-tip="Cards where ' + esc(f.label || "") + " is " + esc(p) + '"');
    }
    return parts.length > 1 ? '<span class="rv-sub">' + esc(p) + "</span>" : esc(p);
  });
  return changed ? bits.join("") : "";
}
function luxNoteBody(body) { return luxScanHTML(body); }
function luxLinkGroups(out, inn) {
  var extra = luxMoreBacklinks();
  var html = "";
  if (out) html += '<div class="lux-lgroup">' + ico("link") + "<span>Links from here</span></div>" + out;
  if (inn || extra) html += '<div class="lux-lgroup is-back">' + ico("backlink") + "<span>Backlinks</span></div>" + inn + extra;
  return html;
}
/* Read-only backlinks the server's title match misses: slug threads and id mentions. */
function luxMoreBacklinks() {
  var me = ownCrate();
  if (!LUX.wiki || !me) return "";
  var seen = new Set(((st.back && st.back.crate === me && st.back.links) || []).map(function (l) { return l.crate; }));
  var mine = LUX.byCrate.get(me);
  var ids = (mine && mine.ids) || [];
  var rows = "";
  LUX.wiki.cards.forEach(function (c) {
    if (c.crate === me || seen.has(c.crate)) return;
    var rel = "";
    (c.threads || []).forEach(function (t) {
      if (rel || xlNorm(t.from) || xlNorm(t.to)) return;
      var a = luxFind(t.from), b = luxFind(t.to);
      if ((a && a.crate === me) || (b && b.crate === me)) rel = t.rel || "is";
    });
    if (!rel && ids.length) {
      var f = c.fields.find(function (x) { return ids.some(function (id) { return x.value.indexOf(id) >= 0; }); });
      if (f) rel = f.label;
    }
    if (!rel) return;
    rows += '<span class="rv-thr xl-row is-scan is-in lux-extra">' + ico("backlink") + '<span class="rv-k">' + esc(rel) + '</span><span class="rv-crate">' + crateScanTitle(crateRowOf(c.crate)) + "</span></span>";
  });
  return rows;
}
function luxLinkPage(root) {
  if (!LUX.scan || !root) return;
  var me = ownCrate(), done = new Set();
  var walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) {
    return n.parentElement.closest("a, code, pre, h1, h2, h3, h4, .xl, .md-pic, .md-tag, .md-cite, button, .print, [class*=print]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
  } });
  var nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  nodes.forEach(function (n) {
    var text = n.nodeValue, m, last = 0, frag = null;
    LUX.scan.lastIndex = 0;
    while ((m = LUX.scan.exec(text))) {
      var word = m[2], c = LUX.scanWords.get(word.toLowerCase());
      if (!c || c.crate === me || done.has(c.crate) || !luxScanOk(word, c)) continue;
      done.add(c.crate);
      var at = m.index + m[1].length;
      frag = frag || document.createDocumentFragment();
      frag.appendChild(document.createTextNode(text.slice(last, at)));
      var tmp = document.createElement("span"); tmp.innerHTML = luxLink(c, word, "lux-inline");
      frag.appendChild(tmp.firstChild);
      last = at + word.length;
    }
    if (frag) { frag.appendChild(document.createTextNode(text.slice(last))); n.replaceWith(frag); }
  });
}

/* ---------- rail and split ---------- */
var LUX_RAIL_MIN = 220, LUX_RAIL_DEF = 268;
function luxPref(k, v) {
  try { if (v === undefined) return localStorage.getItem(wk(k)); localStorage.setItem(wk(k), String(v)); } catch (e) { /* convenience only */ }
  return null;
}
function luxRailMax() { return Math.max(LUX_RAIL_MIN, window.innerWidth - CARD_MIN - 8); }
function luxColsWidth() {
  var n = Math.max(1, (st.cols || []).length), w = 0;
  for (var i = 0; i < n; i++) w += colW(i) + 1;
  return Math.min(w, Math.round(window.innerWidth * 0.5));
}
function luxApplySplit() {
  var main = $("main"), rail = $("rail"), cols = $("cols");
  if (!main || !rail) return false;
  main.classList.toggle("is-rail-shut", LUX.shut);
  main.classList.toggle("is-cols", LUX.cols);
  var w;
  if (LUX.cols) {
    var s = splitW();
    w = s ? Math.max(LUX_RAIL_MIN, Math.min(s, luxRailMax())) : Math.max(LUX_RAIL_DEF, Math.min(luxColsWidth(), luxRailMax()));
  } else {
    w = Math.max(LUX_RAIL_MIN, Math.min(+luxPref("dbx.rail") || LUX_RAIL_DEF, luxRailMax()));
  }
  rail.style.width = w + "px";
  cols.style.width = ""; cols.style.maxWidth = "";
  return true;
}
function luxDragSplit(dx, done, start) {
  var rail = $("rail");
  if (!rail) return false;
  if (start) LUX.railW0 = rail.getBoundingClientRect().width;
  var w = Math.round(Math.max(LUX_RAIL_MIN, Math.min(luxRailMax(), LUX.railW0 + dx)));
  rail.style.width = w + "px";
  if (done && dx) luxPref(LUX.cols ? "dbx.split" : "dbx.rail", w);
  return true;
}
function luxSetRail(shut) {
  LUX.shut = !!shut;
  luxPref("dbx.railshut", LUX.shut ? "1" : "0");
  luxHideTip();
  luxApplySplit();
  luxPaintRail();
}
function luxToggleCols() {
  LUX.cols = !LUX.cols;
  luxPref("dbx.cols", LUX.cols ? "1" : "0");
  if (LUX.shut) luxSetRail(false);
  luxApplySplit();
  drawCols();
}
function luxIcons(root) {
  (root || document).querySelectorAll("[data-ico]").forEach(function (n) {
    if (n.querySelector(":scope > svg")) return;
    n.insertAdjacentHTML("afterbegin", ico(n.getAttribute("data-ico")));
  });
}
function luxLooseList() {
  var le = LUX.loose || (LUX.wiki && LUX.wiki.loose) || { called_for: [], single: [] };
  return { called: le.called_for || [], single: le.single || [] };
}
function luxPaintRail() {
  var dk = deckOf();
  var has = !!dk;
  ["luxhome", "luxloose", "luxnewcard", "luxnewbin", "tplbtn", "binmgrbtn", "luxcols"].forEach(function (id) { var b = $(id); if (b) b.hidden = !has; });
  var q0 = $("luxq");
  if (q0) q0.closest("label").hidden = !has;
  var v = LUX.view && LUX.view.kind;
  var home = $("luxhome"), loose = $("luxloose");
  var atHome = has && (v === "home" || (!v && !st.pick && !st.path.length));
  home.classList.toggle("is-active", atHome);
  home.setAttribute("aria-pressed", atHome ? "true" : "false");
  loose.classList.toggle("is-active", v === "loose");
  loose.setAttribute("aria-pressed", v === "loose" ? "true" : "false");
  var ll = luxLooseList(), n = LUX.wiki && LUX.wikiDeck === st.deck ? ll.called.length + ll.single.length : 0;
  var cnt = $("luxloosen");
  cnt.hidden = !n;
  cnt.textContent = n ? String(n) : "";
  var ro = $("railopen");
  if (ro) ro.hidden = !LUX.shut;
  var cb = $("luxcols");
  if (cb) {
    cb.setAttribute("aria-pressed", LUX.cols ? "true" : "false");
    cb.setAttribute("data-tip", (LUX.cols ? "Stack bins in one list" : "Show bins side by side") + " (Alt+C)");
  }
  var bs = $("binsheet"), open = bs && !bs.hidden, mode = open ? mgrState().mode : "";
  $("binmgrbtn").setAttribute("aria-expanded", mode === "bins" ? "true" : "false");
  $("deckmgrbtn").setAttribute("aria-expanded", mode === "decks" ? "true" : "false");
}
function luxAfterCols(box) {
  luxApplySplit();
  box.querySelectorAll(".col").forEach(function (col, i) {
    col.style.setProperty("--lux-depth", String(i));
    var h4 = col.querySelector("h4");
    if (h4 && h4.dataset.col != null) {
      var d = +h4.dataset.col, meta = (st.colHeads || [])[d] || {};
      var title = meta.title || h4.textContent;
      h4.textContent = title;
      if (luxNorm(h4.getAttribute("data-tip")) === luxNorm(title)) h4.removeAttribute("data-tip");
    }
  });
  if (st.adding && LUX.shut) luxSetRail(false);
  if (st.adding && LUX.q) luxSearch("");
  if (LUX.wiki && LUX.wikiDeck !== st.deck) { LUX.wiki = null; LUX.scan = null; LUX.loose = null; }
  if (LUX.q) luxPaintHits();
  luxPaintRail();
  if (!LUX.cols) {
    var on = box.querySelector(".col.act .it.on") || box.querySelector(".col.act");
    var sc = $("railscroll");
    if (on && sc && !st.adding) {
      var r = on.getBoundingClientRect(), s = sc.getBoundingClientRect();
      if (r.bottom > s.bottom || r.top < s.top) sc.scrollTop += r.top - s.top - 40;
    }
  }
}
function luxNew(kind, seed) {
  if (!deckOf()) return;
  if (LUX.shut) luxSetRail(false);
  if (LUX.q) luxSearch("");
  st.adding = { kind: kind, depth: Math.max(0, st.cols.length - 1) };
  st.terr = "";
  drawCols();
  var inp = $("newname");
  if (inp) {
    if (seed) inp.value = seed;
    inp.scrollIntoView({ block: "nearest" });
    inp.focus();
    if (seed) inp.select();
  }
}
function luxPlaceDeckMenu() {
  var m = $("menu"), b = $("deckbtn");
  m.querySelectorAll(".d").forEach(function (row) {
    if (row.querySelector(":scope > svg")) return;
    var add = !!row.dataset.add;
    var body = document.createElement("span"); body.className = "lux-dbody";
    while (row.firstChild) body.appendChild(row.firstChild);
    if (add) body.textContent = "New deck\u2026";
    row.innerHTML = ico(add ? "deckPlus" : "deck");
    row.appendChild(body);
    row.setAttribute("role", "menuitem");
    row.tabIndex = 0;
    if (row.classList.contains("on")) row.insertAdjacentHTML("beforeend", '<i class="lux-dcheck">' + ico("check") + "</i>");
  });
  var r = b.getBoundingClientRect();
  var w = Math.max(280, r.width);
  m.style.width = Math.min(w, innerWidth - 16) + "px";
  var box = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - box.width - 8)) + "px";
  m.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - box.height - 8)) + "px";
}

/* ---------- search ---------- */
function luxHay(c) {
  if (c._hay) return c._hay;
  var bits = [c.title, c.path].concat(c.ids || [], c.aka || [], c.pins || []);
  (c.fields || []).forEach(function (f) { bits.push(f.label, f.value); });
  (c.threads || []).forEach(function (t) { bits.push(t.rel, xlNorm(t.from) ? "" : t.from, xlNorm(t.to) ? "" : t.to); });
  (c.stamps || []).forEach(function (s) { bits.push(s.title); });
  bits.push(c.excerpt || "");
  c._hay = bits.join(" \n ").toLowerCase();
  return c._hay;
}
function luxMatches(text) {
  if (!LUX.wiki) return [];
  var words = luxNorm(text).split(" ").filter(Boolean);
  if (!words.length) return [];
  var out = [];
  LUX.wiki.cards.forEach(function (c) {
    var hay = luxHay(c);
    if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return;
    var t = luxNorm(c.title);
    var rank = t.indexOf(words[0]) === 0 ? 0 : t.indexOf(words[0]) > 0 ? 1 : 2;
    var why = "";
    if (rank === 2) {
      var f = (c.fields || []).find(function (f) { return (f.label + " " + f.value).toLowerCase().indexOf(words[0]) >= 0; });
      if (f) why = f.label + ": " + f.value;
      else if ((c.pins || []).some(function (p) { return p.toLowerCase().indexOf(words[0]) >= 0; })) why = "pin";
      else if ((c.stamps || []).some(function (s) { return String(s.title).toLowerCase().indexOf(words[0]) >= 0; })) why = "stamp";
      else why = "page or thread";
    }
    out.push({ c: c, rank: rank, why: why });
  });
  return out.sort(function (a, b) { return a.rank - b.rank || String(a.c.title).localeCompare(String(b.c.title)); });
}
function luxPaintHits() {
  var box = $("luxhits");
  var hits = luxMatches(LUX.q);
  LUX.hits = hits;
  var me = st.pick ? cabPath() : "";
  var html = '<div class="rw-rail-section">' + (hits.length ? hits.length + (hits.length === 1 ? " card" : " cards") : "No cards match") + "</div>";
  hits.slice(0, 60).forEach(function (h) {
    var bin = cratePathBins(h.c.path).join(" / ");
    html += '<div class="it card lux-hit' + (h.c.path === me ? " on" : "") + '" role="button" tabindex="0" data-hit="' + esc(h.c.crate) + '" data-rel="' + esc(h.c.path) + '" data-t="' + esc(h.c.title) + '">' + ico("cardIc")
      + '<span class="lux-hitbody"><b>' + esc(h.c.title) + "</b><small>" + esc(h.why || bin || "deck root") + "</small></span></div>";
  });
  box.innerHTML = html;
}
async function luxSearch(text) {
  var inp = $("luxq");
  text = String(text == null ? "" : text);
  if (inp.value !== text) inp.value = text;
  LUX.q = text.trim();
  var on = !!LUX.q;
  $("luxhits").hidden = !on;
  $("cols").hidden = on;
  if (!on) { $("luxhits").innerHTML = ""; LUX.hits = []; return; }
  if (!LUX.wiki || LUX.wikiDeck !== st.deck) await luxLoadWiki(true);
  if (LUX.q) luxPaintHits();
}

/* ---------- canvas chrome ---------- */
function luxPlaceKey() { return st.deck + "|" + (st.path || []).join("/") + "|" + (st.pick || ""); }
function luxBeforeCard() {
  var keep = $("luxkeep");
  if (!keep) return;
  [document.querySelector(".navhist"), $("crumbs"), $("railopen")].forEach(function (n) { if (n && n.parentNode !== keep) keep.appendChild(n); });
  luxHideTip();
}
function luxCrumbs() {
  var cr = $("crumbs"), dk = deckOf();
  if (!dk) { cr.innerHTML = ""; return; }
  var parts = [{ label: deckLabel(dk), depth: 0 }];
  st.path.forEach(function (p, i) { var h = (st.colHeads || [])[i + 1]; parts.push({ label: (h && h.title) || p, depth: i + 1 }); });
  var tail = "";
  if (LUX.view) tail = luxViewTitle(LUX.view);
  else if (st.pick) tail = st.card && st.card.header ? (st.card.header.title || luxStem(st.pick)) : luxStem(st.pick);
  if (LUX.view) parts = parts.slice(0, 1);
  var html = parts.map(function (p, i) {
    var last = i === parts.length - 1 && !tail;
    return last ? "<b>" + esc(p.label) + "</b>" : '<button type="button" data-crumb="' + p.depth + '">' + esc(p.label) + "</button>";
  });
  if (tail) html.push("<b>" + esc(tail) + "</b>");
  cr.innerHTML = html.join('<span class="lux-sep" aria-hidden="true">/</span>');
}
function luxBar() {
  var bar = document.createElement("div");
  bar.className = "lux-bar";
  bar.appendChild($("railopen"));
  bar.appendChild(document.querySelector(".navhist"));
  bar.appendChild($("crumbs"));
  var sp = document.createElement("span"); sp.className = "lux-sp"; bar.appendChild(sp);
  var k = document.createElement("button");
  k.type = "button"; k.className = "rw-action-btn rw-action-btn--compact";
  if (LUX.view) {
    k.id = "luxviewx"; k.setAttribute("aria-label", "Close this view"); k.setAttribute("data-tip", "Close (Esc)");
    k.innerHTML = ico("x"); k.onclick = function () { luxCloseView(); };
  } else {
    k.id = "luxkeys"; k.setAttribute("aria-label", "Keyboard shortcuts"); k.setAttribute("data-tip", "Keyboard shortcuts (?)");
    k.innerHTML = ico("keys"); k.onclick = luxKeys;
  }
  bar.appendChild(k);
  return bar;
}
function luxAfterCard() {
  var s = $("card");
  if (!$("luxkeep")) return;
  luxBeforeCard();
  var old = s.querySelector(":scope > .lux-bar");
  if (old) old.remove();
  if (LUX.view && (LUX.viewAt !== luxPlaceKey() || st.edit || st.mdEdit)) LUX.view = null;
  if (LUX.view) {
    s.innerHTML = luxViewHTML(LUX.view);
    s.onkeydown = null;
  } else if (!st.pick && deckOf() && LUX.wiki && LUX.wikiDeck === st.deck) {
    s.innerHTML = luxViewHTML({ kind: "home", bin: st.path.join("/") });
  } else if (!st.pick && !deckOf()) {
    s.innerHTML = '<div class="lux-view lux-none"><h1 class="rw-canvas-title">No deck yet</h1><p class="lux-lede">A deck holds bins of cards.</p><button type="button" class="go rw-btn-primary" data-luxact="new-deck">' + ico("deckPlus") + "New deck</button></div>";
  } else if (!st.edit && !st.mdEdit) {
    var md = s.querySelector(".pc > article.md");
    if (md && LUX.wikiDeck === st.deck) luxLinkPage(md);
    var cab = s.querySelector(".pc .cab-body");
    if (cab) luxDecorate(cab);
    var tag = s.querySelector(".pc .top-meta .tag");
    if (tag && xlNorm(tag.textContent)) {
      tag.setAttribute("data-crate-copy", xlNorm(tag.textContent));
      tag.setAttribute("data-tip", "Copy crate id");
      tag.setAttribute("role", "button");
      tag.tabIndex = 0;
    }
  }
  luxCrumbs();
  s.insertBefore(luxBar(), s.firstChild);
  s.classList.toggle("is-view", !!s.querySelector(":scope > .lux-view"));
  luxPaintRail();
}
function luxDecorate(root) {
  if (!root || st.cabEdit || !LUX.wiki) return;
  root.querySelectorAll(".cab-chip.is-pin:not([tabindex]) .cab-chip-lab, .cab-chip.is-lock .cab-chip-lab").forEach(function (lab) {
    if (lab.querySelector("[data-lux]") || lab.closest(".is-editing")) return;
    var raw = lab.textContent.replace(/^#/, "");
    lab.innerHTML = luxFacet("pin", raw, esc(lab.textContent), "lux-pin", ' data-tip="Cards pinned #' + esc(raw) + '"');
  });
  root.querySelectorAll(".tps-stamp .tps-label").forEach(function (lab) {
    if (lab.dataset.luxDone) return;
    lab.dataset.luxDone = "1";
    var raw = lab.textContent;
    var html = luxScanHTML(raw);
    if (html !== esc(raw)) lab.innerHTML = html;
    else if (raw !== "created" && raw.length <= 40) lab.innerHTML = luxFacet("stamp", raw, esc(raw), "lux-stamp", ' data-tip="Cards stamped ' + esc(raw) + '"');
  });
}
function luxAfterSection(fresh) {
  luxDecorate(fresh);
  var al = document.querySelector('[data-luxact="add-link"]');
  if (al) al.setAttribute("aria-pressed", secOn("crates") ? "true" : "false");
  clearTimeout(LUX.secT);
  LUX.secT = setTimeout(function () { luxLoadWiki(true); }, 600);
}
function luxAct(act, icon, label) {
  return '<button type="button" class="rw-action-btn" data-luxact="' + act + '" aria-label="' + esc(label) + '" data-tip="' + esc(label) + '">' + ico(icon) + "</button>";
}
function luxCardActs() {
  var h = luxAct("title", "rename", "Rename card (F2)");
  if (st.cab && ownCrate() && !st.cabEdit) h += '<button type="button" class="rw-action-btn" data-luxact="add-link" aria-pressed="' + (secOn("crates") && st.cabOpen ? "true" : "false") + '" aria-label="Add link" data-tip="Add link (Alt+K)">' + ico("link") + "</button>";
  h += '<button type="button" class="rw-action-btn" data-luxact="toggle-cab" aria-pressed="' + (st.cabOpen ? "true" : "false") + '" aria-label="Cabinet" data-tip="' + (st.cabOpen ? "Hide cabinet" : "Show cabinet") + ' (Alt+B)">' + ico("cabinet") + "</button>";
  if (!DBX_WIN && ownCrate()) h += luxAct("pop-card", "pop", "Open this card in a new window (Alt+Shift+W)");
  return h;
}

/* ---------- views ---------- */
function luxViewTitle(v) {
  if (v.kind === "home") return "Deck overview";
  if (v.kind === "loose") return "Loose ends";
  if (v.kind === "pin") return "#" + v.key;
  if (v.kind === "value") return v.label + ": " + v.key;
  return v.key;
}
async function luxOpenView(v) {
  if (!deckOf()) return;
  if (st.edit && pageDirty() && !(await dbxConfirm("Your page edits are not saved yet. Drop them?"))) return;
  if (!(await cabLeaveOk())) return;
  if (st.edit || st.mdEdit || st.cabEdit) { st.edit = false; st.pending = null; st.cabEdit = false; mdReset(); }
  closeCardMenu(); closeXlPick();
  if (!LUX.view) LUX.back = $("card").scrollTop;
  LUX.view = v; LUX.viewAt = luxPlaceKey();
  await Promise.all([luxLoadWiki(true), loadXidx()]);
  if (v.kind === "loose" || v.kind === "word") {
    try { var j = await api("api/loose-ends?" + q({ d: st.deck })); if (j && j.ok) LUX.loose = j; } catch (e) { /* wiki copy stands */ }
  }
  if (LUX.view !== v) return;
  drawCard();
  $("card").scrollTop = 0;
}
function luxCloseView() {
  if (!LUX.view) return;
  LUX.view = null;
  drawCard();
  $("card").scrollTop = LUX.back || 0;
}
function luxToggleView(kind) {
  if (LUX.view && LUX.view.kind === kind) { luxCloseView(); return; }
  if (kind === "home" && !st.pick && !st.path.length) { luxCloseView(); return; }
  luxOpenView({ kind: kind });
}
function luxExcerpt(c) {
  var t = String(c.excerpt || "").replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_\x60>]+/g, "").replace(/\s+/g, " ").trim();
  return t.length > 150 ? t.slice(0, 150).replace(/\s+\S*$/, "") + "\u2026" : t;
}
function luxInHouse(c, h) {
  if (h === "all") return true;
  if (c.house === h) return true;
  if ((c.fields || []).some(function (f) { return f.house === h; })) return true;
  if (h === "cu") return !!((c.pins || []).length || (c.threads || []).length);
  if (h === "tps") return (c.stamps || []).some(function (s) { return s.title !== "created"; });
  return false;
}
function luxTile(c, why) {
  var h = c.house || "none";
  var kind = (c.fields || []).find(function (f) { return /^(kind|type)$/i.test(f.label); });
  var chips = kind ? splitFieldChips(kind.value).slice(0, 2).map(function (p) { return luxFacet("value", p, esc(p), "lux-chip", ' data-label="' + esc(kind.label) + '"'); }).join("") : "";
  (c.pins || []).slice(0, 2).forEach(function (p) { chips += luxFacet("pin", p, "#" + esc(p), "lux-chip"); });
  var links = (c.threads || []).length;
  return '<article class="lux-tile h-' + esc(h) + '" data-tile="' + esc(c.crate) + '" data-rel="' + esc(c.path) + '" data-t="' + esc(c.title) + '">'
    + '<div class="lux-tile-top">' + cabMark(h) + '<a href="#" class="lux-tile-t" data-open="' + esc(c.crate) + '">' + esc(c.title) + "</a></div>"
    + '<p class="lux-tile-x">' + esc(why || luxExcerpt(c) || "No page text yet.") + "</p>"
    + '<div class="lux-tile-f">' + chips + (links ? '<span class="lux-meta" data-tip="' + links + (links === 1 ? " link" : " links") + '">' + ico("link") + links + "</span>" : "") + "</div></article>";
}
function luxHead(title, lede, acts) {
  return '<header class="rw-canvas-head lux-head"><div><h1 class="rw-canvas-title">' + esc(title) + '</h1><p class="lux-lede">' + lede + "</p></div>"
    + (acts ? '<div class="rw-canvas-actions">' + acts + "</div>" : "") + "</header>";
}
function luxHomeHTML(bin) {
  var cards = LUX.wiki ? LUX.wiki.cards : [];
  var pre = bin ? bin + "/" : "";
  var here = cards.filter(function (c) { return !pre || c.path.indexOf(pre) === 0; });
  var h = LUX.homeHouse;
  var shown = here.filter(function (c) { return luxInHouse(c, h); });
  var head = bin ? ((st.colHeads || [])[st.path.length] || {}).title || bin.split("/").pop() : deckLabel(deckOf());
  var bins = {};
  here.forEach(function (c) { var b = c.path.split("/").slice(0, -1).join("/"); bins[b] = 1; });
  var nb = Object.keys(bins).filter(Boolean).length;
  var lede = here.length + (here.length === 1 ? " card" : " cards") + (nb ? " in " + nb + (nb === 1 ? " bin" : " bins") : "");
  var html = luxHead(head, lede, '<button type="button" class="go rw-btn-primary" data-luxact="new-card" data-tip="New card (Alt+N)">' + ico("cardPlus") + "New card</button>");
  if (here.length) html += '<div class="lux-houses" role="group" aria-label="Filter by house">' + ["all", "io", "cu", "ab", "dx", "tps"].map(function (x) {
    var n = here.filter(function (c) { return luxInHouse(c, x); }).length;
    if (x !== "all" && !n && h !== x) return "";
    var name = x === "all" ? "All" : houseLetter(x) + (x === "tps" ? " Stamps" : " " + houseName(x));
    return '<button type="button" class="lux-house h-' + x + '" data-house="' + x + '" aria-pressed="' + (h === x ? "true" : "false") + '">' + esc(name) + "<em>" + n + "</em></button>";
  }).join("") + "</div>";
  var groups = new Map();
  shown.forEach(function (c) {
    var b = c.path.split("/").slice(0, -1).join("/");
    if (!groups.has(b)) groups.set(b, []);
    groups.get(b).push(c);
  });
  Array.from(groups.keys()).sort().forEach(function (b) {
    var list = groups.get(b).sort(function (a, z) { return String(a.title).localeCompare(String(z.title)); });
    html += '<section class="lux-group"><h2>' + ico("folder") + (b ? '<button type="button" data-bin="' + esc(b) + '">' + esc(b.split("/").join(" / ")) + "</button>" : "<span>Deck root</span>") + "<em>" + list.length + "</em></h2>"
      + '<div class="lux-grid">' + list.map(function (c) { return luxTile(c); }).join("") + "</div></section>";
  });
  if (!shown.length) html += '<p class="lux-empty">' + (here.length ? "No cards in this house." : "No cards here yet.") + "</p>";
  var pins = new Map();
  here.forEach(function (c) { (c.pins || []).forEach(function (p) { pins.set(p, (pins.get(p) || 0) + 1); }); });
  if (pins.size) {
    html += '<section class="lux-group"><h2>' + ico("hash") + '<span>Pins</span></h2><div class="lux-chips">'
      + Array.from(pins.entries()).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 30).map(function (e) { return luxFacet("pin", e[0], "#" + esc(e[0]) + " <em>" + e[1] + "</em>", "lux-chip"); }).join("") + "</div></section>";
  }
  return html;
}
function luxSourceLabel(source) {
  return source === "metadata" ? "Metadata" : source === "both" ? "Thread and metadata" : "Thread";
}
function luxCardSource(c) {
  var ss = c.sources || [];
  return ss.length > 1 ? "both" : ss[0] || "";
}
function luxLooseRow(w) {
  var maybe = luxFind(w.word);
  var cards = w.cards.map(function (c) {
    var row = LUX.byCrate.get(c.crate) || c;
    var cs = luxCardSource(c);
    var tip = cs ? ' data-tip="' + esc(c.title + " · " + luxSourceLabel(cs)) + '"' : "";
    var via = w.source === "both" && cs ? '<span class="lux-lvia">' + esc(luxSourceLabel(cs)) + "</span>" : "";
    return '<span class="lux-lcard"><a href="#" class="xl h-' + esc(row.house || "none") + '" data-crate="' + esc(c.crate) + '"' + tip + ">" + esc(c.title) + "</a>" + via + "</span>";
  }).join("");
  var act = maybe
    ? '<span class="lux-maybe">Looks like <a href="#" class="xl h-' + esc(maybe.house || "none") + '" data-crate="' + esc(maybe.crate) + '">' + esc(maybe.title) + "</a></span>"
    : '<button type="button" class="rw-btn-ghost lux-make" data-make="' + esc(w.word) + '">' + ico("cardPlus") + "Make a card</button>";
  var source = w.source === "metadata" || w.source === "both"
    ? '<span class="lux-lsource">' + esc(luxSourceLabel(w.source)) + "</span>" : "";
  return '<div class="lux-lrow"><div class="lux-lname"><div class="lux-lword">' + ico("loose") + '<a href="#" class="lux-facet" data-lux="word" data-key="' + esc(w.word) + '">' + esc(w.word) + "</a><em>" + w.cards.length + (w.cards.length === 1 ? " card" : " cards") + "</em></div>" + source + "</div>"
    + '<div class="lux-lcards">' + cards + "</div>" + act + "</div>";
}
function luxLooseHTML() {
  var ll = luxLooseList();
  var html = luxHead("Loose ends", "Thread words and metadata links that have no card of their own yet.");
  if (!ll.called.length && !ll.single.length) return html + '<p class="lux-empty">Every thread word and metadata link has a card. Nothing is loose.</p>';
  if (ll.called.length) html += '<section class="lux-group"><h2>' + ico("loose") + "<span>Called for</span><em>" + ll.called.length + '</em></h2><p class="lux-note">Used on two or more cards, in threads or metadata.</p><div class="lux-lrows">' + ll.called.map(luxLooseRow).join("") + "</div></section>";
  if (ll.single.length) html += '<section class="lux-group"><h2>' + ico("link") + "<span>Mentioned once</span><em>" + ll.single.length + '</em></h2><div class="lux-lrows">' + ll.single.map(luxLooseRow).join("") + "</div></section>";
  return html;
}
function luxFacetHTML(v) {
  var k = luxNorm(v.key), rows = [];
  var ll = luxLooseList();
  var entry = v.kind === "word" ? ll.called.concat(ll.single).find(function (w) { return luxNorm(w.word) === k; }) : null;
  (LUX.wiki ? LUX.wiki.cards : []).forEach(function (c) {
    var why = "";
    if (v.kind === "word") {
      var threadKey = function (x) { var wiki = xlWiki(x); return luxNorm(wiki || x); };
      var t = (c.threads || []).find(function (t) { return threadKey(t.from) === k || threadKey(t.to) === k; });
      var reasons = [];
      if (t) reasons.push([t.from, t.rel || "is", t.to].map(function (x) { var r = xlNorm(x) && LUX.byCrate.get(xlNorm(x)); return r ? r.title : x; }).join(" \u203a "));
      var ref = entry && entry.cards.find(function (r) { return r.crate === c.crate; });
      if (ref) (ref.metadata || []).forEach(function (m) {
        reasons.push("Metadata \u00b7 " + (m.label ? m.label + ": " : "") + m.link);
      });
      why = reasons.join(" \u00b7 ");
    } else if (v.kind === "value") {
      var f = (c.fields || []).find(function (f) { return luxNorm(f.label) === luxNorm(v.label) && splitFieldChips(f.value).some(function (x) { return luxNorm(x) === k; }); });
      if (f) why = f.label + ": " + f.value;
    } else if (v.kind === "pin") {
      if ((c.pins || []).some(function (p) { return luxNorm(p) === k; })) why = luxExcerpt(c) || "#" + v.key;
    } else if (v.kind === "stamp") {
      var s = (c.stamps || []).find(function (s) { return luxNorm(s.title) === k; });
      if (s) why = s.title + (s.at ? " \u00b7 " + when(s.at) : "");
    }
    if (why) rows.push(luxTile(c, why));
  });
  var what = { word: "Thread word", value: "Shared value", pin: "Pin", stamp: "Stamp" }[v.kind] || "";
  if (entry && (entry.source === "metadata" || entry.source === "both")) what = "Loose end \u00b7 " + luxSourceLabel(entry.source);
  var acts = v.kind === "word" && !luxFind(v.key) ? '<button type="button" class="go rw-btn-primary" data-make="' + esc(v.key) + '">' + ico("cardPlus") + "Make a card</button>" : "";
  return luxHead(luxViewTitle(v), esc(what) + " \u00b7 " + rows.length + (rows.length === 1 ? " card" : " cards"), acts)
    + (rows.length ? '<div class="lux-grid">' + rows.join("") + "</div>" : '<p class="lux-empty">No cards here.</p>');
}
function luxViewHTML(v) {
  var body = v.kind === "home" ? luxHomeHTML(v.bin || "") : v.kind === "loose" ? luxLooseHTML() : luxFacetHTML(v);
  return '<div class="lux-view is-' + esc(v.kind) + '">' + body + "</div>";
}

/* ---------- menus and actions ---------- */
var LUX_KEYS = { "edit-card": "Ctrl+E", "title": "F2", "add-link": "Alt+K", "toggle-cab": "Alt+B", "pop-card": "Alt+Shift+W", "new-window": "Alt+W",
  "new-card": "Alt+N", "new-folder": "Alt+Shift+N", "columns": "Alt+C", "loose": "Alt+L", "keys": "?", "copy-path": "Alt+Shift+C" };
function luxKeyFor(act) {
  var m = st.menu;
  if (m && m.kind === "card" && !m.overflow && m.rel !== cabPath()) return "";
  if (m && m.kind === "md") return "";
  if (m && (m.kind === "bin" || m.kind === "col" || m.kind === "blank")) {
    if (act === "title") return "";
    if ((act === "new-card" || act === "new-folder" || act === "copy-path") && (m.rel !== st.path.join("/") || (act === "copy-path" && st.pick))) return "";
  }
  return LUX_KEYS[act] || "";
}
function luxCrateOf(rel) {
  if (st.pick && rel === cabPath() && ownCrate()) return ownCrate();
  var r = (LUX.wiki ? LUX.wiki.cards : []).find(function (c) { return c.path === rel; })
    || (st.xidx || []).find(function (c) { return c.deck === st.deck && c.path === rel; });
  return r ? r.crate : "";
}
function luxMenuRows(btns, kind, rel, overflow) {
  var cur = !!st.pick && rel === cabPath();
  var head = [], tail = [];
  if (kind === "card") {
    if (!cur) head.push(["open-card", "Open"]);
    if (!(cur && st.edit)) head.push(["edit-card", "Edit"]);
    if (cur && !st.edit && !LUX.view && st.cab) {
      if (!st.cabEdit && ownCrate()) head.push(["add-link", "Add link\u2026"]);
      head.push(["toggle-cab", st.cabOpen ? "Hide cabinet" : "Show cabinet"]);
    }
    if (!DBX_WIN && luxCrateOf(rel)) head.push(["pop-card", "Open in new window"]);
    if (luxCrateOf(rel)) tail.push(["copy-crate", "Copy crate id"]);
    tail.push(["copy-path", "Copy path"]);
  } else if (kind === "md") {
    if (!cur) head.push(["open-card", "Open"]);
    tail.push(["copy-path", "Copy path"]);
  } else if (kind === "bin" || kind === "col" || kind === "blank") {
    if (kind === "bin" && rel !== st.path.join("/")) head.push(["open-card", "Open"]);
    if (rel) tail.push(["copy-path", "Copy path"]);
    if (kind === "blank" || kind === "col") {
      tail.push(["columns", LUX.cols ? "Stack bins in one list" : "Show bins side by side"]);
      tail.push(["loose", "Loose ends"]);
      if (!DBX_WIN) tail.push(["new-window", "New window"]);
      tail.push(["new-deck-here", "New deck\u2026"]);
    }
  }
  if (overflow) tail.push(["keys", "Keyboard shortcuts"]);
  var del = btns.findIndex(function (b) { return b[0] === "delete"; });
  var at = del < 0 ? btns.length : del;
  var mid = tail.length ? (btns.length ? [["-"]].concat(tail) : tail) : [];
  if (del >= 0) mid = mid.concat([["-"]]);
  Array.prototype.splice.apply(btns, [at, 0].concat(mid));
  if (head.length) Array.prototype.splice.apply(btns, [0, 0].concat(head, btns.length ? [["-"]] : []));
}
function luxAbs(rel) {
  var dk = deckOf();
  var base = String((dk && dk.path) || "").replace(/[\\/]+$/, "");
  var sep = base.indexOf("\\") < 0 && base.indexOf("/") >= 0 ? "/" : "\\";
  return base + (rel ? sep + String(rel).split("/").join(sep) : "");
}
async function luxCopy(text, what) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    var ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.left = "-9999px";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e2) { /* nothing */ }
    ta.remove();
  }
  dbxToast("Copied " + what);
}
function luxPop(crate) {
  if (DBX_WIN) return;
  var url = dbxNewWindowUrl() + (crate ? "&crate=" + encodeURIComponent(crate.replace(/^crate\./, "")) : "");
  if (seatedOnDesk()) {
    try { window.parent.postMessage({ desk: "cc.srf", t: "popout", url: url, key: "win2", title: "DATBOX 2", w: 1100, h: 700 }, "*"); return; } catch (e) { /* fall through */ }
  }
  var host = window.pywebview && window.pywebview.api;
  if (host && typeof host.new_window === "function") {
    try { host.new_window(url, 0, 0, 0, 0, "DATBOX 2", ""); return; } catch (e) { /* fall through */ }
  }
  window.open(url, "_blank");
}
async function luxGo(rel, isBin) {
  if (st.edit && pageDirty() && !(await dbxConfirm("Your page edits are not saved yet. Drop them?"))) return false;
  if (!(await cabLeaveOk())) return false;
  histCaptureScroll();
  LUX.view = null;
  await goFocus(isBin ? { deck: st.deck, bin: rel } : { deck: st.deck, card: rel });
  return true;
}
function luxAddLink() {
  if (!st.cab || !ownCrate() || st.cabEdit) return;
  if (secOn("crates") && st.cabOpen) { secDone("crates"); return; }
  if (!st.cabOpen) { st.cabOpen = true; drawCard(); }
  secOpen("crates");
  var sec = $("cabsec-crates");
  if (sec) sec.scrollIntoView({ block: "nearest" });
}
async function luxMenuAct(act, kind, rel, title) {
  var cur = !!st.pick && rel === cabPath();
  switch (act) {
    case "open-card": await luxGo(rel, kind === "bin" || kind === "col"); return true;
    case "edit-card":
      if (!cur || LUX.view) { if (!(await luxGo(rel))) return true; }
      if ($("ce")) $("ce").click();
      return true;
    case "add-link": setTimeout(function () { luxAddLink(); }, 0); return true;
    case "toggle-cab": st.cabOpen = !st.cabOpen; drawCard(); return true;
    case "pop-card": luxPop(luxCrateOf(rel)); return true;
    case "new-window": dbxNewWindow(); return true;
    case "copy-crate": await luxCopy(luxCrateOf(rel), luxCrateOf(rel)); return true;
    case "copy-path": await luxCopy(luxAbs(rel), "path"); return true;
    case "columns": luxToggleCols(); return true;
    case "loose": luxOpenView({ kind: "loose" }); return true;
    case "new-deck-here": openSheet(); return true;
    case "keys": luxKeys(); return true;
  }
  return false;
}
function luxRun(act, rel, kind, title) {
  st.menu = { kind: kind || "card", rel: rel, title: title || rel, overflow: false };
  return onItemMenuAct(act);
}
function luxKeys() {
  var rows = [["Ctrl+E", "Edit card"], ["Ctrl+S", "Save"], ["Ctrl+Shift+E", "Edit all cabinet sections"], ["F2", "Rename card"],
    ["Ctrl+F  or  /", "Search this deck"], ["Ctrl+\\", "Show or hide sidebar"], ["Alt+\u2190  Alt+\u2192", "Back and forward"],
    ["Alt+D", "Switch deck"], ["Alt+H", "Deck overview"], ["Alt+L", "Loose ends"], ["Alt+N", "New card"], ["Alt+Shift+N", "New bin"],
    ["Alt+K", "Add link"], ["Alt+B", "Show or hide cabinet"], ["Alt+C", "Side-by-side bins"], ["Alt+W", "New window"],
    ["Alt+Shift+W", "Open card in new window"], ["Alt+Shift+C", "Copy path"], ["Esc", "Close"]];
  return luxModal({ mode: "alert", cls: "lux-keys", title: "Keyboard shortcuts", ok: "Done",
    html: "<dl>" + rows.map(function (r) { return "<dt><kbd>" + esc(r[0]) + "</kbd></dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + "</dl>" });
}

/* ---------- wiring ---------- */
function luxTyping(t) { return !!(t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)); }
function luxOnKey(e) {
  if (document.querySelector("dialog[open]") || !$("binsheet").hidden) return;
  var typing = luxTyping(e.target), mod = e.ctrlKey || e.metaKey, code = e.code || "";
  var onCard = !!(st.pick && /\.rosedoc$/i.test(st.pick) && st.card && !st.card.error && !LUX.view);
  var hit = function (fn) { e.preventDefault(); e.stopPropagation(); fn(); };
  if (mod && !e.altKey && !e.shiftKey && code === "Backslash") return hit(function () { luxSetRail(!LUX.shut); });
  if (mod && !e.altKey && !e.shiftKey && code === "KeyF" && !typing && deckOf()) return hit(luxFocusSearch);
  if (!typing && !mod && !e.altKey && e.key === "/" && deckOf()) return hit(luxFocusSearch);
  if (!typing && !mod && !e.altKey && e.key === "?") return hit(luxKeys);
  if (!typing && e.key === "F2" && onCard) return hit(function () { luxRun("title", cabPath(), "card", cardTitleOf(st.card)); });
  if (!e.altKey || mod) return;
  if (typing && e.target.id !== "luxq") return;
  if (e.shiftKey) {
    if (code === "KeyN") return hit(function () { luxNew("bin"); });
    if (code === "KeyW" && onCard && !DBX_WIN) return hit(function () { luxPop(ownCrate()); });
    if (code === "KeyC" && deckOf()) return hit(function () { luxCopy(luxAbs(st.pick ? cabPath() : st.path.join("/")), "path"); });
    return;
  }
  var map = {
    KeyD: function () { if (LUX.shut) luxSetRail(false); $("deckbtn").click(); },
    KeyH: function () { luxToggleView("home"); },
    KeyL: function () { luxToggleView("loose"); },
    KeyN: function () { luxNew("card"); },
    KeyC: luxToggleCols,
    KeyW: function () { if (!DBX_WIN) dbxNewWindow(); },
    KeyK: function () { if (onCard && !st.edit) luxAddLink(); },
    KeyB: function () { if (onCard && !st.edit) { st.cabOpen = !st.cabOpen; drawCard(); } }
  };
  if (map[code]) hit(map[code]);
}
function luxFocusSearch() {
  if (LUX.shut) luxSetRail(false);
  $("luxq").focus(); $("luxq").select();
}
async function luxOpenCrate(id) {
  if (LUX.view && id === ownCrate() && st.pick) { luxCloseView(); return; }
  await goCrate(id);
}
function luxOnClick(e) {
  var t = e.target;
  if (!t || !t.closest) return;
  var f = t.closest("[data-lux]");
  if (f) {
    e.preventDefault();
    var v = { kind: f.dataset.lux, key: f.dataset.key, label: f.dataset.label || "" };
    if (LUX.view && LUX.view.kind === v.kind && LUX.view.key === v.key && LUX.view.label === v.label) luxCloseView();
    else luxOpenView(v);
    return;
  }
  var c = t.closest("[data-crumb]");
  if (c) { luxGo(st.path.slice(0, +c.dataset.crumb).join("/"), true); return; }
  var b = t.closest("[data-bin]");
  if (b) { luxGo(b.dataset.bin, true); return; }
  var hs = t.closest("[data-house]");
  if (hs) { LUX.homeHouse = LUX.homeHouse === hs.dataset.house ? "all" : hs.dataset.house; drawCard(); return; }
  var mk = t.closest("[data-make]");
  if (mk) { luxNew("card", mk.dataset.make.replace(/[-_]+/g, " ").replace(/^./, function (x) { return x.toUpperCase(); })); return; }
  var a = t.closest("[data-luxact]");
  if (a) {
    var act = a.dataset.luxact;
    e.preventDefault();
    if (act === "new-card") luxNew("card");
    else if (act === "new-deck") openSheet();
    else if (act === "add-link") luxAddLink();
    else if (act === "title") luxRun("title", cabPath(), "card", cardTitleOf(st.card));
    else luxMenuAct(act, "card", cabPath(), "");
    return;
  }
  var x = t.closest("a.xl[data-crate]");
  if (x && LUX.view && x.dataset.crate === ownCrate() && st.pick) { e.preventDefault(); e.stopPropagation(); luxCloseView(); return; }
  var tile = t.closest("[data-tile]");
  if (tile && !t.closest("a.xl, button")) { e.preventDefault(); luxOpenCrate(tile.dataset.tile); return; }
  var h = t.closest("[data-hit]");
  if (h) { luxOpenCrate(h.dataset.hit); return; }
}
function luxOnCtx(e) {
  var n = e.target.closest && e.target.closest("[data-tile], [data-hit]");
  if (!n) return;
  e.preventDefault();
  openItemMenu("card", n.dataset.rel, n.dataset.t, e);
}
function luxInit() {
  if (LUX.ready || !$("rail")) return;
  LUX.ready = true;
  LUX.shut = luxPref("dbx.railshut") === "1";
  LUX.cols = luxPref("dbx.cols") === "1";
  var cb = document.createElement("button");
  cb.type = "button"; cb.id = "luxcols"; cb.className = "rw-action-btn"; cb.setAttribute("data-ico", "cols"); cb.setAttribute("aria-label", "Side-by-side bins");
  $("deckbtn").after(cb);
  cb.onclick = luxToggleCols;
  luxIcons(document);
  luxWireTips();
  $("railshut").onclick = function () { luxSetRail(true); };
  $("railopen").onclick = function () { luxSetRail(false); };
  $("luxhome").onclick = function () { luxToggleView("home"); };
  $("luxloose").onclick = function () { luxToggleView("loose"); };
  $("luxnewcard").onclick = function () { luxNew("card"); };
  $("luxnewbin").onclick = function () { luxNew("bin"); };
  var q0 = $("luxq");
  q0.addEventListener("input", function () { luxSearch(q0.value); });
  q0.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && LUX.hits && LUX.hits[0]) { e.preventDefault(); luxOpenCrate(LUX.hits[0].c.crate); }
    if (e.key === "ArrowDown") { var f = $("luxhits").querySelector("[data-hit]"); if (f) { e.preventDefault(); f.focus(); } }
  });
  $("railscroll").addEventListener("keydown", function (e) {
    var it = e.target.closest && e.target.closest(".it");
    if (!it) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); it.click(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      var all = Array.from($("railscroll").querySelectorAll(".it")).filter(function (n) { return n.offsetParent; });
      var nx = all[all.indexOf(it) + (e.key === "ArrowDown" ? 1 : -1)];
      if (nx) { e.preventDefault(); nx.focus(); }
    }
  });
  $("menu").addEventListener("keydown", function (e) {
    var d = e.target.closest && e.target.closest(".d");
    if (d && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); d.click(); }
  });
  $("deckbtn").addEventListener("contextmenu", function (e) { if (!st.deck) return; e.preventDefault(); openDeckMenu(st.deck, e); });
  $("card").addEventListener("click", luxOnClick);
  $("luxhits").addEventListener("click", luxOnClick);
  $("card").addEventListener("contextmenu", luxOnCtx);
  $("luxhits").addEventListener("contextmenu", luxOnCtx);
  $("card").addEventListener("keydown", function (e) {
    var tg = e.target.closest && e.target.closest(".tag[data-crate-copy]");
    if (tg && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); copyCrateId(tg); }
  });
  $("cols").addEventListener("click", function (e) {
    var it = e.target.closest(".it");
    if (it && LUX.view && it.classList.contains("on") && (it.dataset.k !== "bin" || !st.pick)) { LUX.view = null; drawCard(); }
  }, true);
  document.addEventListener("keydown", luxOnKey);
  new MutationObserver(luxPaintRail).observe($("binsheet"), { attributes: true, attributeFilter: ["hidden"] });
  new MutationObserver(luxPaintRail).observe($("mgrtitle"), { childList: true, characterData: true, subtree: true });
  luxApplySplit();
  luxPaintRail();
}
