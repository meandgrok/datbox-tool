/* DATBOX pocket: write into a box, find a card by title, read it, fix a line, add a cabinet note. Plain ES2017, no lookbehind
   regex (older iOS). User text is inserted with textContent, except the read-view body, which is painted
   by the safe markdown renderer in md.js (HTML is escaped first; no raw HTML passthrough). */
(function () {
  "use strict";

  var KEY = { target: "dbxp.target", bins: "dbxp.bins", cards: "dbxp.cards", draft: "dbxp.draft", note: "dbxp.note" };
  var MAX_BINS = 5, MAX_CARDS = 8;
  var $ = function (id) { return document.getElementById(id); };

  var S = {
    target: null,        // {d, p, dl, pl} the box she is writing into
    decks: null,         // [{id, name, title}]
    deckPick: null,      // deck shown in the picker's second step
    bins: [],            // the picked deck's bins
    cur: null,           // the open card {d, p, title, body, stamp}
    adding: false,
    editing: false,
    qTimer: 0,
    qSeq: 0,
    cid: "",
    nd: null             // the cabinet note being added to the open card {key, open, house, title, body, kind, ...}
  };

  /* ---------- tiny helpers ---------- */
  function lsGet(k, dflt) {
    try { var raw = localStorage.getItem(k); return raw === null ? dflt : JSON.parse(raw); } catch (e) { return dflt; }
  }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode: fine */ } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function newId() {
    var a = "abcdefghijklmnopqrstuvwxyz0123456789", s = "";
    for (var i = 0; i < 20; i++) s += a.charAt(Math.floor(Math.random() * a.length));
    return s;
  }
  function ago(ts) {
    var s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 172800) return "yesterday";
    return Math.floor(s / 86400) + "d ago";
  }
  function baseName(p) { var i = p.lastIndexOf("/"); return i < 0 ? p : p.slice(i + 1); }
  function dirName(p) { var i = p.lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i); }
  function stripExt(n) { return n.replace(/\.rosedoc$/i, ""); }
  function binLabel(p) { return p ? p.split("/").join(" \u203A ") : "(whole deck)"; }
  function boxLabel(t) { return t.dl + (t.p ? " \u203A " + t.pl : ""); }
  function sameBox(a, b) { return a && b && a.d === b.d && a.p === b.p; }

  /* ---------- talking to DATBOX ---------- */
  function api(method, url, body) {
    var opt = { method: method, credentials: "same-origin", headers: {} };
    if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    return fetch(url, opt).then(function (r) {
      var ct = r.headers.get("content-type") || "";
      if (ct.indexOf("json") < 0) return { status: 401, data: { ok: false, error: "signin" } };
      return r.json().then(function (d) { return { status: r.status, data: d || {} }; });
    }).catch(function () { return { status: 0, data: { ok: false, error: "offline" } }; });
  }
  function oops(res, fallback) {
    if (res.status === 401 || res.data.error === "signin") return "The passphrase lock needs you again. Reload this page to come in.";
    if (res.status === 0) return "Can't reach your computer right now. Your words are still here.";
    return res.data.error || fallback;
  }

  /* ---------- toast ---------- */
  var toastTimer = 0;
  function toast(msg, opts) {
    opts = opts || {};
    var t = $("toast");
    clear(t);
    t.classList.toggle("is-warn", !!opts.warn);
    t.appendChild(el("span", "", msg));
    if (opts.action) {
      var b = el("button", "", opts.action);
      b.type = "button";
      b.addEventListener("click", function () { t.hidden = true; opts.fn(); });
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, opts.ms || 6000);
  }

  /* ---------- views and the back button ---------- */
  var VIEWS = ["write", "search", "read", "browse"];
  function showView(name) {
    for (var i = 0; i < VIEWS.length; i++) $("v-" + VIEWS[i]).hidden = VIEWS[i] !== name;
    $("b-search").hidden = name === "search";
    $("b-browse").hidden = name === "browse";
    window.scrollTo(0, 0);
  }
  function go(name) {
    history.pushState({ v: name }, "", "#" + name);
    showView(name);
  }
  function back() {
    if (history.state && history.state.v && history.state.v !== "write") history.back();
    else { history.replaceState({ v: "write" }, "", "#write"); showView("write"); }
  }
  window.addEventListener("popstate", function (e) {
    var v = (e.state && e.state.v) || "write";
    if (v === "read" && !S.cur) v = "write";
    if (S.editing) endEdit();
    showView(v);
    if (v === "write") renderWrite();
    if (v === "browse") browseLoad(e.state);
  });

  /* ---------- recents (on this phone only) ---------- */
  function pushBin(t) {
    var list = lsGet(KEY.bins, []).filter(function (x) { return !sameBox(x, t); });
    list.unshift(t);
    lsSet(KEY.bins, list.slice(0, MAX_BINS));
  }
  function pushCard(c) {
    var list = lsGet(KEY.cards, []).filter(function (x) { return !(x.d === c.d && x.p === c.p); });
    list.unshift({ d: c.d, p: c.p, title: c.title, box: c.box || "", at: Math.floor(Date.now() / 1000), has_cab: !!c.has_cab });
    lsSet(KEY.cards, list.slice(0, MAX_CARDS));
  }
  function setTarget(t) {
    S.target = t;
    lsSet(KEY.target, t);
    pushBin(t);
    renderWrite();
  }

  /* ---------- the write view ---------- */
  function renderWrite() {
    var t = S.target;
    $("t-val").textContent = t ? boxLabel(t) : "Pick a box";
    $("b-add").textContent = t ? "Add" : "Pick a box to add";
    var chips = $("chips");
    clear(chips);
    var bins = lsGet(KEY.bins, []);
    bins.forEach(function (b) {
      var c = el("button", "pk-chip", b.p ? b.pl : b.dl);
      c.type = "button";
      c.setAttribute("data-tip", boxLabel(b));
      c.setAttribute("aria-label", boxLabel(b));
      c.setAttribute("aria-pressed", sameBox(b, t) ? "true" : "false");
      c.addEventListener("click", function () { setTarget(b); $("text").focus(); });
      chips.appendChild(c);
    });
    var cards = lsGet(KEY.cards, []);
    var ul = $("recent");
    clear(ul);
    var phoneNote = $("phone-note");
    if (phoneNote) phoneNote.hidden = cards.length > 0;
    cards.forEach(function (c) {
      var li = el("li");
      var b = el("button", "pk-item");
      b.type = "button";
      b.appendChild(el("span", "pk-item-t", c.title || stripExt(baseName(c.p))));
      b.appendChild(itemMeta((c.box ? c.box + " \u00B7 " : "") + ago(c.at), c.has_cab));
      b.addEventListener("click", function () { openCard(c.d, c.p); });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  /* ---------- last saved (all decks, from the server) ---------- */
  var lastState = { rows: [], more: false, loading: false, tab: "last" };

  function pathLabel(r) {
    return (r.deck_name || "") + (r.bin ? " \u203A " + String(r.bin).split("/").join(" \u203A ") : "");
  }
  function paintLast() {
    var ul = $("last"), more = $("b-more"), note = $("last-note");
    if (!ul) return;
    clear(ul);
    lastState.rows.forEach(function (r) {
      var li = el("li");
      var b = el("button", "pk-item");
      b.type = "button";
      b.appendChild(el("span", "pk-item-t", r.title || stripExt(baseName(r.p))));
      var sub = pathLabel(r);
      b.appendChild(itemMeta((sub ? sub + " \u00B7 " : "") + ago(r.at), r.has_cab));
      b.addEventListener("click", function () { openCard(r.d, r.p); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    if (more) {
      more.hidden = !lastState.more;
      more.disabled = !!lastState.loading;
      more.textContent = lastState.loading ? "Loading\u2026" : "More";
    }
    if (note) {
      note.hidden = lastState.rows.length > 0 || lastState.loading;
      if (!lastState.rows.length && !lastState.loading) note.textContent = "Nothing saved yet.";
    }
  }
  function loadLast(append) {
    if (lastState.loading) return;
    lastState.loading = true;
    if (!append) { lastState.rows = []; lastState.more = false; }
    paintLast();
    var off = append ? lastState.rows.length : 0;
    api("GET", "/api/pocket/last?limit=20&offset=" + off).then(function (res) {
      lastState.loading = false;
      if (res.status === 200 && res.data.ok) {
        var got = res.data.results || [];
        lastState.rows = append ? lastState.rows.concat(got) : got;
        lastState.more = !!res.data.more;
      }
      paintLast();
    });
  }
  function setTab(name) {
    lastState.tab = name;
    var lastBtn = $("tab-last"), phoneBtn = $("tab-phone");
    if (lastBtn) lastBtn.setAttribute("aria-selected", name === "last" ? "true" : "false");
    if (phoneBtn) phoneBtn.setAttribute("aria-selected", name === "phone" ? "true" : "false");
    $("panel-last").hidden = name !== "last";
    $("panel-phone").hidden = name !== "phone";
  }

  function autosize() {
    var ta = $("text");
    ta.style.height = "auto";
    var min = Math.round(window.innerHeight * 0.34);
    ta.style.height = Math.max(ta.scrollHeight + 2, min) + "px";
  }
  var draftTimer = 0;
  function saveDraft() {
    var v = $("text").value;
    if (v) lsSet(KEY.draft, v); else lsDel(KEY.draft);
  }

  function add() {
    if (S.adding) return;
    var ta = $("text"), text = ta.value;
    if (!S.target) { openSheet(); return; }
    if (!text.trim()) { toast("Write something first.", { ms: 2500 }); ta.focus(); return; }
    S.adding = true;
    var btn = $("b-add");
    btn.disabled = true;
    btn.textContent = "Adding\u2026";
    if (!S.cid) S.cid = newId();
    var t = S.target;
    api("POST", "/api/pocket/capture", { d: t.d, p: t.p, text: text, client_id: S.cid }).then(function (res) {
      S.adding = false;
      btn.disabled = false;
      if (res.status === 200 && res.data.ok) {
        S.cid = "";
        ta.value = "";
        lsDel(KEY.draft);
        autosize();
        pushCard({ d: res.data.d, p: res.data.p, title: res.data.title, box: boxLabel(t) });
        renderWrite();
        loadLast(false);
        toast("Added \u201C" + res.data.title + "\u201D", {
          action: "Open", fn: function () { openCard(res.data.d, res.data.p); }
        });
      } else {
        renderWrite();
        if (res.data.error && /not here any more/.test(res.data.error)) { toast("That box isn't there any more. Pick another; your words are still here.", { warn: true, ms: 8000 }); }
        else toast(oops(res, "That didn't save. Your words are still here."), { warn: true, ms: 8000 });
        if (res.data.minted) S.cid = "";
      }
    });
  }

  /* ---------- the box picker ---------- */
  function openSheet() {
    $("sheet").hidden = false;
    document.body.style.overflow = "hidden";
    showDecks();
  }
  function closeSheet() {
    $("sheet").hidden = true;
    document.body.style.overflow = "";
  }
  function sheetRow(title, sub, current, fn) {
    var b = el("button", "pk-row");
    b.type = "button";
    if (current) b.setAttribute("aria-current", "true");
    b.appendChild(el("span", "pk-row-t", title));
    if (sub) b.appendChild(el("span", "pk-row-s", sub));
    b.addEventListener("click", fn);
    return b;
  }
  function showDecks() {
    S.deckPick = null;
    $("sheet-h").textContent = "Pick a box";
    $("sheet-back").hidden = true;
    $("sheet-q").hidden = true;
    var body = $("sheet-body");
    clear(body);
    if (S.decks) return paintDecks();
    body.appendChild(el("p", "pk-note", "Opening your decks\u2026"));
    api("GET", "/api/decks").then(function (res) {
      if (res.status !== 200 || !res.data.ok) { clear(body); body.appendChild(el("p", "pk-note is-warn", oops(res, "Couldn't open your decks."))); return; }
      S.decks = (res.data.decks || []).map(function (d) { return { id: d.id, name: d.name, title: d.title || d.name }; });
      paintDecks();
    });
  }
  function paintDecks() {
    var body = $("sheet-body");
    clear(body);
    if (!S.decks.length) { body.appendChild(el("p", "pk-note", "No decks yet. Make one at the computer first.")); return; }
    S.decks.forEach(function (d) {
      body.appendChild(sheetRow(d.title, d.title !== d.name ? d.name : "", S.target && S.target.d === d.id, function () { showBins(d); }));
    });
  }
  function showBins(deck) {
    S.deckPick = deck;
    S.bins = [];
    $("sheet-h").textContent = deck.title;
    $("sheet-back").hidden = false;
    var q = $("sheet-q");
    q.value = "";
    q.hidden = true;
    var body = $("sheet-body");
    clear(body);
    body.appendChild(el("p", "pk-note", "Opening\u2026"));
    api("GET", "/api/bins?d=" + encodeURIComponent(deck.id)).then(function (res) {
      if (S.deckPick !== deck) return;
      if (res.status !== 200 || !res.data.ok) { clear(body); body.appendChild(el("p", "pk-note is-warn", oops(res, "Couldn't open that deck."))); return; }
      S.bins = res.data.bins || [];
      q.hidden = S.bins.length < 9;
      paintBins();
    });
  }
  function paintBins() {
    var deck = S.deckPick, body = $("sheet-body");
    clear(body);
    var f = $("sheet-q").value.toLowerCase().trim();
    var shown = 0;
    S.bins.forEach(function (b) {
      var label = b.title || baseName(b.rel) || "(whole deck)";
      var where = b.rel ? binLabel(b.rel) : "Put it straight in the deck";
      if (f && (label + " " + b.rel).toLowerCase().indexOf(f) < 0) return;
      shown++;
      var cur = S.target && S.target.d === deck.id && S.target.p === b.rel;
      var sub = b.rel ? (b.rel.indexOf("/") >= 0 ? dirName(b.rel).split("/").join(" \u203A ") : "") : "Put it straight in the deck";
      var cards = b.cards ? b.cards + (b.cards === 1 ? " card" : " cards") : "";
      if (cards) sub = sub ? sub + " \u00B7 " + cards : cards;
      body.appendChild(sheetRow(b.rel ? label : "Whole deck", sub, cur, function () {
        setTarget({ d: deck.id, p: b.rel, dl: deck.title, pl: b.rel ? (b.title || binLabel(b.rel)) : "" });
        closeSheet();
        $("text").focus();
      }));
    });
    if (!shown) body.appendChild(el("p", "pk-note", "No box matches that."));
  }

  /* ---------- browse: decks, then bins and sub-bins, then a bin's cards (DBX_BROWSE 20261209, DBX·T) ----------
     Read only, on the existing /api/decks and /api/list. Each level is a history entry, so Back walks up. */
  var brSeq = 0;
  function joinRel(p, name) { return p ? p + "/" + name : name; }
  function deckById(id) { return (S.decks || []).filter(function (x) { return x.id === id; })[0] || null; }
  function withDecks(fn) {
    if (S.decks) return fn(null);
    api("GET", "/api/decks").then(function (res) {
      if (res.status !== 200 || !res.data.ok) return fn(res);
      S.decks = (res.data.decks || []).map(function (d) { return { id: d.id, name: d.name, title: d.title || d.name }; });
      fn(null);
    });
  }
  function browseGo(st) {
    st.v = "browse";
    history.pushState(st, "", "#browse");
    showView("browse");
    browseLoad(st);
  }
  function brRow(title, sub, fn) {
    var li = el("li"), b = el("button", "pk-item");
    b.type = "button";
    b.appendChild(el("span", "pk-item-t", title));
    if (sub) b.appendChild(itemMeta(sub, false));
    b.addEventListener("click", fn);
    li.appendChild(b);
    return li;
  }
  function browseLoad(st) {
    st = st || {};
    var seq = ++brSeq, ul = $("br-list"), note = $("br-note");
    clear(ul);
    note.hidden = false;
    note.className = "pk-note";
    note.textContent = "Opening\u2026";
    withDecks(function (err) {
      if (seq !== brSeq) return;
      if (err) { note.className = "pk-note is-warn"; note.textContent = oops(err, "Couldn't open your decks."); return; }
      if (!st.d) {
        $("br-h").textContent = "Decks";
        $("br-where").textContent = "";
        note.hidden = S.decks.length > 0;
        note.textContent = "No decks yet. Make one at the computer first.";
        S.decks.forEach(function (d) {
          ul.appendChild(brRow(d.title, d.title !== d.name ? d.name : "", function () { browseGo({ d: d.id, p: "", t: d.title }); }));
        });
        return;
      }
      var deck = deckById(st.d), dl = deck ? deck.title : st.d, p = st.p || "";
      $("br-h").textContent = p ? (st.t || baseName(p)) : dl;
      $("br-where").textContent = p ? dl + " \u203A " + binLabel(p) : "";
      api("GET", "/api/list?d=" + encodeURIComponent(st.d) + "&p=" + encodeURIComponent(p)).then(function (res) {
        if (seq !== brSeq) return;
        if (res.status !== 200 || !res.data.ok) { note.className = "pk-note is-warn"; note.textContent = oops(res, "Couldn't open that bin."); return; }
        var items = res.data.items || [];
        var bins = items.filter(function (it) { return it.kind === "bin"; });
        var cards = items.filter(function (it) { return it.kind === "card"; });
        var list = cards.map(function (c) { return { d: st.d, p: joinRel(p, c.name) }; });
        note.hidden = bins.length + cards.length > 0;
        note.textContent = "Nothing in here yet.";
        bins.forEach(function (b) {
          var label = b.title || b.name, n = b.count || 0;
          ul.appendChild(brRow(label, "bin \u00B7 " + n + " inside", function () { browseGo({ d: st.d, p: joinRel(p, b.name), t: label }); }));
        });
        cards.forEach(function (c, i) {
          ul.appendChild(brRow(c.title || stripExt(c.name), "", function () { S.step = { list: list, i: i }; openCard(list[i].d, list[i].p); }));
        });
      });
    });
  }
  function paintStep() {
    var s = S.step, c = S.cur, at = s && s.list[s.i];
    var on = !!(at && c && at.d === c.d && at.p === c.p && s.list.length > 1);
    $("r-step").hidden = !on;
    if (!on) return;
    $("b-prev").disabled = s.i <= 0;
    $("b-next").disabled = s.i >= s.list.length - 1;
  }
  function stepCard(dir) {
    var s = S.step;
    if (!s || S.editing) return;
    var i = s.i + dir;
    if (i < 0 || i >= s.list.length) return;
    s.i = i;
    openCard(s.list[i].d, s.list[i].p);
  }

  /* ---------- search ---------- */
  function runSearch() {
    var q = $("q").value.trim(), seq = ++S.qSeq, note = $("q-note"), ul = $("results");
    if (!q) { clear(ul); note.textContent = "Type a few letters of a title."; note.hidden = false; return; }
    note.textContent = "Looking\u2026";
    note.hidden = false;
    api("GET", "/api/pocket/find?q=" + encodeURIComponent(q) + "&limit=30").then(function (res) {
      if (seq !== S.qSeq) return;
      clear(ul);
      if (res.status !== 200 || !res.data.ok) { note.textContent = oops(res, "Search didn't work just now."); return; }
      var rows = res.data.results || [];
      note.hidden = rows.length > 0;
      if (!rows.length) note.textContent = "Nothing with that in the title yet.";
      rows.forEach(function (r) {
        var li = el("li"), b = el("button", "pk-item");
        b.type = "button";
        b.appendChild(el("span", "pk-item-t", r.title || stripExt(baseName(r.p))));
        b.appendChild(itemMeta(r.deck_name + (r.bin ? " \u203A " + r.bin.split("/").join(" \u203A ") : ""), r.has_cab));
        b.addEventListener("click", function () { openCard(r.d, r.p); });
        li.appendChild(b);
        ul.appendChild(li);
      });
    });
  }

  /* ---------- cabinet flag, the cabinet read-out, and the one thing the phone adds: a note ---------- */
  var CAB_SKIP = { title: 1, tags: 1, tag: 1 };
  function crateId(s) {
    s = String(s || "").trim();
    return /^crate\.[0-9A-Fa-f]+$/i.test(s) ? s : "";
  }
  function fieldText(v) {
    if (v === true) return "yes";
    if (v === false) return "no";
    if (Array.isArray(v)) {
      return v.map(fieldText).filter(function (x) { return x; }).join(", ");
    }
    if (v && typeof v === "object") {
      return Object.keys(v).map(function (k) { return k + ": " + fieldText(v[k]); }).join(", ");
    }
    return String(v == null ? "" : v).trim();
  }
  function fieldFilled(row) {
    if (!row) return false;
    if (String(row.label || "").trim()) return true;
    var v = row.value;
    if (v === false) return true;
    return fieldText(v) !== "";
  }
  function stampIsCreated(row) {
    return String((row && row.title) || "").trim().toLowerCase() === "created";
  }
  function stampWhen(s) {
    var at = Number(s && s.at) * 1000, grain = (s && s.grain) || "clock";
    if (!at) return "";
    var d = new Date(at), opt;
    if (grain === "year") return String(d.getFullYear());
    if (grain === "month") opt = { year: "numeric", month: "short" };
    else if (grain === "day") opt = { year: "numeric", month: "short", day: "numeric" };
    else opt = { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
    return d.toLocaleString(undefined, opt);
  }
  function cabinetHas(view) {
    if (!view || !view.ok) return false;
    var headers = view.headers || {}, k;
    for (k in headers) {
      if (Object.prototype.hasOwnProperty.call(headers, k) && !CAB_SKIP[String(k).toLowerCase()] && String(headers[k] || "").trim()) return true;
    }
    var houses = ["io", "ab", "dx"], i, cu, notes, tps;
    for (i = 0; i < houses.length; i++) {
      if ((view[houses[i]] || []).some(fieldFilled)) return true;
    }
    cu = view.cu || {};
    if ((cu.fields || []).some(fieldFilled)) return true;
    if ((cu.pins && cu.pins.length) || (cu.threads && cu.threads.length)) return true;
    notes = view.notes || [];
    for (i = 0; i < notes.length; i++) {
      if (String((notes[i] && notes[i].title) || "").trim() || String((notes[i] && notes[i].body) || "").trim()) return true;
    }
    tps = view.tps || [];
    for (i = 0; i < tps.length; i++) { if (!stampIsCreated(tps[i])) return true; }
    return false;
  }
  function cabFlag() {
    var n = el("span", "pk-cab-flag", "");
    n.appendChild((function () {
      var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      s.setAttribute("viewBox", "0 0 24 24");
      s.setAttribute("aria-hidden", "true");
      var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", "M3.5 8h7l1.5 2H20.5v9.5H3.5z");
      s.appendChild(p);
      return s;
    })());
    n.appendChild(document.createTextNode("cabinet"));
    return n;
  }
  function itemMeta(sub, has) {
    var wrap = el("span", "pk-item-meta");
    wrap.appendChild(el("span", "pk-item-s", sub));
    if (has) wrap.appendChild(cabFlag());
    return wrap;
  }
  function houseMark(h) {
    var letter = { io: "IO", cu: "CU", ab: "AB", dx: "DX", tps: "TPS" }[h] || "";
    return letter ? el("span", "pk-cab-house", letter) : null;
  }
  function cabRow(label, value, house) {
    var row = el("div", "pk-cab-row");
    var k = el("div", "pk-cab-k");
    var mark = houseMark(house);
    if (mark) k.appendChild(mark);
    k.appendChild(document.createTextNode(label || ""));
    row.appendChild(k);
    row.appendChild(el("div", "pk-cab-v", value));
    return row;
  }
  function cabSection(title, count, fill) {
    var d = el("details", "pk-cab-sec");
    d.open = true;
    var sum = el("summary");
    sum.appendChild(document.createTextNode(title));
    if (count) sum.appendChild(el("span", "pk-cab-n", String(count)));
    d.appendChild(sum);
    var body = el("div", "pk-cab-body");
    fill(body);
    d.appendChild(body);
    return d;
  }
  /* The phone's one cabinet write is "add a note": ONE new chip, through the desk's one-note call. It never sends a
     note id, a revision or a note-on-note, so it cannot edit or replace a note, and it never sends a whole list.
     Only cards inside a File Cabinet connector take chips (the crate reply says chips: true); every other deck's
     notes are shown here read-only. */
  var HOUSES = [
    { id: "io", name: "Librarian" }, { id: "cu", name: "Gamemaker" }, { id: "ab", name: "Detective" },
    { id: "dx", name: "Developer" }, { id: "tps", name: "Stamps" }
  ];
  var HOUSE_IDS = HOUSES.map(function (h) { return h.id; });
  var KINDS = ["fact", "lore", "lead", "tech", "when", "research"];
  var DEFAULT_HOUSE = "ab";
  var NOTE_AUTHOR = "owner";

  function mkSvg(paths) {
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    paths.forEach(function (d) {
      var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", d);
      s.appendChild(p);
    });
    return s;
  }
  function cleanTitle(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function trimEnd(s) { return String(s || "").replace(/\s+$/, ""); }

  function blankDraft(key) {
    return { key: key, open: false, house: DEFAULT_HOUSE, title: "", body: "", kind: "", busy: false, maybe: false, msg: "", warn: false, fresh: "" };
  }
  function noteDraftFor(c) {
    var key = c.d + "|" + c.p;
    if (S.nd && S.nd.key === key) return S.nd;
    var nd = blankDraft(key), saved = lsGet(KEY.note, null);
    if (saved && saved.key === key && (saved.title || saved.body)) {
      nd.house = HOUSE_IDS.indexOf(saved.house) >= 0 ? saved.house : DEFAULT_HOUSE;
      nd.title = String(saved.title || "");
      nd.body = String(saved.body || "");
      nd.kind = KINDS.indexOf(saved.kind) >= 0 ? saved.kind : "";
      nd.open = true;
    }
    S.nd = nd;
    return nd;
  }
  function keepNoteDraft(nd) {
    if (nd.title || nd.body) { lsSet(KEY.note, { key: nd.key, house: nd.house, title: nd.title, body: nd.body, kind: nd.kind }); return; }
    dropNoteDraft(nd.key);
  }
  function dropNoteDraft(key) {
    var saved = lsGet(KEY.note, null);
    if (saved && saved.key === key) lsDel(KEY.note);
  }
  function growBox(t) { t.style.height = "auto"; t.style.height = Math.max(t.scrollHeight + 2, 132) + "px"; }
  function noteMsg(text, warn) {
    var m = $("n-msg");
    if (m) { m.textContent = text || ""; m.classList.toggle("is-warn", !!warn); }
  }

  function noteBox(n, freshId) {
    var box = el("div", "pk-cab-note" + (freshId && String(n.id || "") === freshId ? " is-new" : ""));
    var hd = el("div", "pk-cab-note-h");
    var mark = houseMark(n.house);
    if (mark) hd.appendChild(mark);
    hd.appendChild(el("span", "pk-cab-note-t", n.title || "note"));
    if (n.old || /blotter/i.test(String(n.classification || ""))) hd.appendChild(el("span", "pk-cab-blot", "blotter"));
    else if (n.classification) hd.appendChild(el("span", "pk-cab-blot", String(n.classification)));
    box.appendChild(hd);
    if (n.body) box.appendChild(el("p", "pk-cab-note-b", n.body));
    return box;
  }

  function noteForm(nd) {
    var f = el("form", "pk-nform");
    f.id = "n-form";
    f.setAttribute("autocomplete", "off");
    f.setAttribute("aria-label", "New cabinet note");
    f.noValidate = true;

    var top = el("div", "pk-nform-top");
    top.appendChild(el("h3", "pk-nform-h", "New note"));
    top.appendChild(el("span", "pk-sp"));
    var x = el("button", "pk-ic");
    x.type = "button";
    x.id = "b-nclose";
    x.setAttribute("aria-label", "Close the note form (your words are kept)");
    x.appendChild(mkSvg(["M6 6l12 12", "M18 6 6 18"]));
    x.addEventListener("click", function () { nd.open = false; paintCabinet(S.cur && S.cur.cab); });
    top.appendChild(x);
    f.appendChild(top);

    var hl = el("div", "pk-lab", "Goes in");
    hl.id = "n-hl";
    f.appendChild(hl);
    var hg = el("div", "pk-seg");
    hg.id = "n-house";
    hg.setAttribute("role", "radiogroup");
    hg.setAttribute("aria-labelledby", "n-hl");
    HOUSES.forEach(function (h) {
      var b = el("button", "pk-segb", h.name);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("data-house", h.id);
      b.setAttribute("aria-checked", nd.house === h.id ? "true" : "false");
      b.addEventListener("click", function () {
        nd.house = h.id;
        Array.prototype.forEach.call(hg.children, function (o) { o.setAttribute("aria-checked", o.getAttribute("data-house") === nd.house ? "true" : "false"); });
        keepNoteDraft(nd);
      });
      hg.appendChild(b);
    });
    f.appendChild(hg);

    var tl = el("label", "pk-lab", "Title");
    tl.setAttribute("for", "n-title");
    f.appendChild(tl);
    var ti = el("input", "pk-input");
    ti.id = "n-title";
    ti.type = "text";
    ti.maxLength = 200;
    ti.value = nd.title;
    ti.setAttribute("enterkeyhint", "next");
    ti.setAttribute("autocapitalize", "sentences");
    ti.addEventListener("input", function () { nd.title = ti.value; keepNoteDraft(nd); });
    ti.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("n-body").focus(); } });
    f.appendChild(ti);

    var bl = el("label", "pk-lab", "Note");
    bl.setAttribute("for", "n-body");
    f.appendChild(bl);
    var bo = el("textarea", "pk-text");
    bo.id = "n-body";
    bo.rows = 5;
    bo.value = nd.body;
    bo.setAttribute("enterkeyhint", "enter");
    bo.setAttribute("autocapitalize", "sentences");
    bo.addEventListener("input", function () { nd.body = bo.value; growBox(bo); keepNoteDraft(nd); });
    f.appendChild(bo);

    var kl = el("div", "pk-lab", "Kind (optional)");
    kl.id = "n-kl";
    f.appendChild(kl);
    var kg = el("div", "pk-kinds");
    kg.id = "n-kind";
    kg.setAttribute("role", "group");
    kg.setAttribute("aria-labelledby", "n-kl");
    KINDS.forEach(function (k) {
      var b = el("button", "pk-chip", k);
      b.type = "button";
      b.setAttribute("data-kind", k);
      b.setAttribute("aria-pressed", nd.kind === k ? "true" : "false");
      b.addEventListener("click", function () {
        nd.kind = nd.kind === k ? "" : k;
        Array.prototype.forEach.call(kg.children, function (o) { o.setAttribute("aria-pressed", o.getAttribute("data-kind") === nd.kind ? "true" : "false"); });
        keepNoteDraft(nd);
      });
      kg.appendChild(b);
    });
    f.appendChild(kg);

    var msg = el("p", "pk-note" + (nd.warn ? " is-warn" : ""), nd.msg);
    msg.id = "n-msg";
    msg.setAttribute("role", "status");
    f.appendChild(msg);

    var go = el("button", "pk-go", "Save note");
    go.type = "submit";
    go.id = "b-nsave";
    go.disabled = !!nd.busy;
    f.appendChild(go);
    f.addEventListener("submit", function (ev) { ev.preventDefault(); submitNote(); });
    return f;
  }

  function paintNoteAdd(host, view) {
    var c = S.cur, nd = noteDraftFor(c);
    var wrap = el("div", "pk-nadd");
    host.appendChild(wrap);
    if (!view) {
      wrap.appendChild(el("p", "pk-cab-ro", "Couldn't read this card's cabinet just now, so notes can't be added. Reload to try again."));
      return;
    }
    if (!c.chips) {
      wrap.appendChild(el("p", "pk-cab-ro", "Notes on this deck are read-only on the phone. Add them at the computer."));
      return;
    }
    if (nd.open) { wrap.appendChild(noteForm(nd)); return; }
    var b = el("button", "pk-btn pk-nadd-open");
    b.type = "button";
    b.id = "b-nadd";
    b.appendChild(mkSvg(["M12 5v14", "M5 12h14"]));
    b.appendChild(document.createTextNode(nd.title || nd.body ? "Continue note" : "Add note"));
    b.addEventListener("click", function () {
      nd.open = true;
      paintCabinet(S.cur && S.cur.cab);
      var t = $("n-title");
      if (t) t.focus();
    });
    wrap.appendChild(b);
  }

  function recheckNote(d, p, title, body) {
    /* After a dropped connection the note may have landed. Look before sending it a second time. */
    return api("GET", "/api/crate?d=" + encodeURIComponent(d) + "&p=" + encodeURIComponent(p)).then(function (res) {
      if (res.status !== 200 || !res.data.ok || !res.data.view) return null;
      var notes = res.data.view.notes || [], i, n;
      for (i = 0; i < notes.length; i++) {
        n = notes[i];
        if (n && !n.old && cleanTitle(n.title) === title && trimEnd(n.body) === body) {
          return { ok: true, view: res.data.view, chips: res.data.chips, note: n };
        }
      }
      return null;
    });
  }

  function submitNote() {
    var c = S.cur;
    if (!c) return;
    var nd = noteDraftFor(c);
    if (nd.busy) return;
    var title = cleanTitle(nd.title), body = trimEnd(nd.body);
    if (!title) { nd.msg = "Give the note a title."; nd.warn = true; noteMsg(nd.msg, true); $("n-title").focus(); return; }
    if (!body.trim()) { nd.msg = "Write the note itself."; nd.warn = true; noteMsg(nd.msg, true); $("n-body").focus(); return; }
    var note = { house: nd.house, title: title, body: body, author: NOTE_AUTHOR };
    if (nd.kind) note.classification = nd.kind;
    nd.busy = true;
    nd.msg = ""; nd.warn = false;
    var sv = $("b-nsave");
    if (sv) sv.disabled = true;
    noteMsg("", false);
    var d = c.d, p = c.p;
    var look = nd.maybe ? recheckNote(d, p, title, body) : Promise.resolve(null);
    look.then(function (already) {
      if (already) return { status: 200, data: already };
      return api("POST", "/api/cab-note", { d: d, p: p, note: note });
    }).then(function (res) { noteDone(d, p, nd, res); });
  }

  function noteDone(d, p, nd, res) {
    nd.busy = false;
    var here = !!(S.cur && S.cur.d === d && S.cur.p === p);
    if (res.status === 200 && res.data.ok) {
      dropNoteDraft(nd.key);
      var added = res.data.note || null;
      if (here) {
        if (res.data.view) S.cur.cab = res.data.view;
        S.cur.chips = res.data.chips !== undefined ? !!res.data.chips : true;
        S.nd = blankDraft(nd.key);
        S.nd.fresh = added && added.id ? String(added.id) : "";
        pushCard({ d: d, p: p, title: S.cur.title, box: S.cur.box, has_cab: true });
        paintCabinet(S.cur.cab);
        var fresh = document.querySelector("#r-cab .pk-cab-note.is-new");
        if (fresh && fresh.scrollIntoView) fresh.scrollIntoView({ block: "nearest" });
      }
      toast("Note added.", { ms: 2400 });
      return;
    }
    nd.maybe = res.status === 0 || res.status >= 500;
    var msg;
    if (res.status === 409 || res.data.stale) msg = "This card changed at the computer. Nothing was added. Your words are still here; try again.";
    else if (/not inside a cabinet/i.test(String(res.data.error || ""))) msg = "This card's deck takes notes at the computer only. Your words are still here.";
    else msg = oops(res, "That didn't save. Your words are still here.");
    nd.msg = msg; nd.warn = true;
    if (here) {
      var sv = $("b-nsave");
      if (sv) sv.disabled = false;
      noteMsg(msg, true);
    } else {
      toast(msg, { warn: true, ms: 8000 });
    }
  }

  function paintCabinet(view) {
    var host = $("r-cab");
    clear(host);
    var c = S.cur;
    if (!c) { host.hidden = true; return; }
    var nd = noteDraftFor(c);
    view = view && view.ok ? view : null;
    var has = cabinetHas(view);
    host.appendChild(el("h2", "pk-cab-h", "Cabinet"));
    var cu = (view && view.cu) || {};
    if (has) {
      var fields = [];
      var headers = view.headers || {}, k;
      for (k in headers) {
        if (!Object.prototype.hasOwnProperty.call(headers, k)) continue;
        if (CAB_SKIP[String(k).toLowerCase()]) continue;
        var hv = String(headers[k] || "").trim();
        if (hv) fields.push({ house: "", label: k, value: hv });
      }
      ["io", "cu", "ab", "dx"].forEach(function (h) {
        var rows = h === "cu" ? (cu.fields || []) : (view[h] || []);
        rows.forEach(function (f) {
          if (!fieldFilled(f)) return;
          fields.push({ house: h, label: f.label || "field", value: fieldText(f.value) });
        });
      });
      if (fields.length) {
        host.appendChild(cabSection("Cabinet meta", fields.length, function (body) {
          fields.forEach(function (f) { body.appendChild(cabRow(f.label, f.value, f.house)); });
        }));
      }
      var pins = (cu.pins || []).map(function (p) { return String((p && (p.leaf || p.id)) || "").trim(); }).filter(Boolean);
      var threads = (cu.threads || []).filter(function (t) { return t && !crateId(t.from) && !crateId(t.to); });
      if (pins.length || threads.length) {
        host.appendChild(cabSection("Cabinet tags and threads", pins.length + threads.length, function (body) {
          if (pins.length) {
            var chips = el("div", "pk-cab-chips");
            pins.forEach(function (p) { chips.appendChild(el("span", "pk-cab-chip", p)); });
            body.appendChild(chips);
          }
          threads.forEach(function (t) {
            var bits = [t.from, t.rel ? t.rel : "", t.to].filter(function (x) { return String(x || "").trim(); });
            body.appendChild(el("div", "pk-cab-line", bits.join(" \u2192 ")));
          });
        }));
      }
      var links = (cu.threads || []).filter(function (t) { return t && (crateId(t.from) || crateId(t.to)); });
      if (links.length) {
        host.appendChild(cabSection("Linked Crates", links.length, function (body) {
          links.forEach(function (t) {
            var bits = [t.from, t.rel ? t.rel : "", t.to].filter(function (x) { return String(x || "").trim(); });
            body.appendChild(el("div", "pk-cab-line", bits.join(" \u2192 ")));
          });
        }));
      }
    }
    /* Cabinet notes are always here, even with none yet, so the first one has somewhere to go. */
    var notes = ((view && view.notes) || []).filter(function (n) {
      return n && (String(n.title || "").trim() || String(n.body || "").trim());
    });
    var fold = el("details", "pk-cab-sec pk-cab-notes");
    fold.id = "cab-notes";
    fold.open = true;
    var sum = el("summary");
    sum.appendChild(document.createTextNode("Cabinet notes"));
    if (notes.length) sum.appendChild(el("span", "pk-cab-n", String(notes.length)));
    fold.appendChild(sum);
    var nbody = el("div", "pk-cab-body");
    if (notes.length) notes.forEach(function (n) { nbody.appendChild(noteBox(n, nd.fresh)); });
    else if (view) nbody.appendChild(el("p", "pk-cab-empty", "No notes on this card yet."));
    paintNoteAdd(nbody, view);
    fold.appendChild(nbody);
    host.appendChild(fold);
    if (has) {
      var stamps = view.tps || [];
      if (stamps.length) {
        host.appendChild(cabSection("Stamps", stamps.length, function (body) {
          stamps.forEach(function (t) {
            body.appendChild(cabRow(t.title || "stamp", stampWhen(t), "tps"));
          });
        }));
      }
    }
    host.hidden = false;
    var bo = $("n-body");
    if (bo) growBox(bo);
  }

  /* ---------- read a card ---------- */
  function showCard() {
    var c = S.cur;
    $("r-title").textContent = c.title;
    $("r-where").textContent = c.where;
    paintBody(c.body);
    paintCabinet(c.cab);
    paintStep();
  }
  function paintBody(raw) {
    var box = $("r-body");
    clear(box);
    var text = String(raw || "").replace(/\s+$/, "");
    if (!text) { box.className = "pk-body"; return; }
    box.className = "pk-body pk-md";
    var html = (window.DBXP && window.DBXP.renderMd) ? window.DBXP.renderMd(text) : "";
    box.innerHTML = html;
    Array.prototype.forEach.call(box.querySelectorAll("a"), function (a) {
      var href = a.getAttribute("href") || "";
      var ok = window.DBXP && window.DBXP.safeUrl && window.DBXP.safeUrl(href);
      if (!ok) {
        a.parentNode.replaceChild(document.createTextNode(a.textContent), a);
        return;
      }
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
    });
  }
  function openCard(d, p, keepKept) {
    var onRead = !$("v-read").hidden;
    var cardUrl = "/api/card?d=" + encodeURIComponent(d) + "&p=" + encodeURIComponent(p);
    var crateUrl = "/api/crate?d=" + encodeURIComponent(d) + "&p=" + encodeURIComponent(p);
    Promise.all([api("GET", cardUrl), api("GET", crateUrl)]).then(function (both) {
      var res = both[0], cab = both[1];
      if (res.status !== 200 || !res.data.ok) {
        toast(oops(res, "That card isn't there any more."), { warn: true, ms: 7000 });
        return;
      }
      var h = res.data.header || {};
      var deck = (S.decks || []).filter(function (x) { return x.id === d; })[0];
      var bin = dirName(p);
      var view = (cab.status === 200 && cab.data && cab.data.ok && cab.data.view) ? cab.data.view : null;
      S.cur = {
        d: d, p: p, stamp: res.data.stamp,
        title: h.title || stripExt(baseName(p)),
        body: res.data.body || "",
        where: (deck ? deck.title + " \u203A " : "") + (bin ? binLabel(bin) : "(whole deck)"),
        cab: view,
        chips: !!(view && cab.data.chips),
        box: (deck ? deck.title + (bin ? " \u203A " + binLabel(bin) : "") : binLabel(bin))
      };
      pushCard({
        d: d, p: p, title: S.cur.title,
        box: S.cur.box,
        has_cab: cabinetHas(view)
      });
      if (!keepKept) $("kept").hidden = true;
      S.editing = false;
      $("r-read").hidden = false;
      $("r-edit").hidden = true;
      $("b-edit").hidden = false;
      showCard();
      if (onRead) { history.replaceState({ v: "read" }, "", "#read"); showView("read"); } else go("read");
    });
  }

  /* ---------- fix a line (light edit; the desk's stamp check decides) ---------- */
  function beginEdit() {
    if (!S.cur) return;
    S.editing = true;
    $("e-title").value = S.cur.title;
    $("e-body").value = S.cur.body.replace(/\s+$/, "");
    $("e-note").textContent = "";
    $("e-note").classList.remove("is-warn");
    $("r-read").hidden = true;
    $("r-edit").hidden = false;
    $("b-edit").hidden = true;
    $("kept").hidden = true;
    var ta = $("e-body");
    ta.style.height = "auto";
    ta.style.height = Math.max(ta.scrollHeight + 2, Math.round(window.innerHeight * 0.44)) + "px";
    ta.focus();
  }
  function endEdit() {
    S.editing = false;
    $("r-read").hidden = false;
    $("r-edit").hidden = true;
    $("b-edit").hidden = !S.cur;
  }
  function saveEdit(ev) {
    ev.preventDefault();
    var c = S.cur;
    if (!c || !S.editing) return;
    var title = $("e-title").value.trim() || c.title;
    var body = $("e-body").value;
    var same = title === c.title && body.replace(/\s+$/, "") === c.body.replace(/\s+$/, "");
    if (same) { endEdit(); return; }
    var btn = $("b-save");
    btn.disabled = true;
    $("e-note").textContent = "";
    api("POST", "/api/save", { d: c.d, p: c.p, title: title, body: body, stamp: c.stamp }).then(function (res) {
      btn.disabled = false;
      if (res.status === 200 && res.data.ok) {
        var h = res.data.header || {};
        S.cur.title = h.title || title;
        S.cur.body = res.data.body !== undefined ? res.data.body : body;
        S.cur.stamp = res.data.stamp;
        endEdit();
        showCard();
        loadLast(false);
        toast("Saved.", { ms: 2200 });
        return;
      }
      if (res.status === 409) {
        /* Changed at the computer since she opened it. Nothing was written. Keep her words in view, show the latest. */
        $("toast").hidden = true;
        $("kept-text").value = (title !== c.title ? title + "\n\n" : "") + body;
        $("kept").hidden = false;
        endEdit();
        openCard(c.d, c.p, true);
        return;
      }
      var n = $("e-note");
      n.textContent = oops(res, "That didn't save. Your words are still here.");
      n.classList.add("is-warn");
    });
  }
  function copyKept() {
    var ta = $("kept-text"), text = ta.value;
    function fallback() {
      ta.focus(); ta.select();
      try { document.execCommand("copy"); toast("Copied.", { ms: 2000 }); } catch (e) { toast("Press and hold the words to copy them.", { ms: 4000 }); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("Copied.", { ms: 2000 }); }, fallback);
    } else fallback();
  }

  /* ---------- wire it up ---------- */
  function init() {
    S.target = lsGet(KEY.target, null);
    if (S.target && (!S.target.d || S.target.p === undefined)) S.target = null;
    var draft = lsGet(KEY.draft, "");
    if (typeof draft === "string") $("text").value = draft;

    $("b-target").addEventListener("click", openSheet);
    $("b-add").addEventListener("click", add);
    $("text").addEventListener("input", function () { autosize(); clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300); });
    document.addEventListener("visibilitychange", function () { if (document.hidden) saveDraft(); });
    window.addEventListener("pagehide", saveDraft);

    $("b-search").addEventListener("click", function () {
      go("search");
      $("q").focus();
    });
    $("q").addEventListener("input", function () { clearTimeout(S.qTimer); S.qTimer = setTimeout(runSearch, 250); });
    $("q").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); clearTimeout(S.qTimer); runSearch(); $("q").blur(); } });
    Array.prototype.forEach.call(document.querySelectorAll("[data-back]"), function (b) { b.addEventListener("click", back); });
    $("b-browse").addEventListener("click", function () { browseGo({}); });
    $("b-prev").addEventListener("click", function () { stepCard(-1); });
    $("b-next").addEventListener("click", function () { stepCard(1); });

    $("sheet-close").addEventListener("click", closeSheet);
    $("sheet").addEventListener("click", function (e) { if (e.target === $("sheet")) closeSheet(); });
    $("sheet-back").addEventListener("click", showDecks);
    $("sheet-q").addEventListener("input", paintBins);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("sheet").hidden) closeSheet(); });

    $("b-edit").addEventListener("click", beginEdit);
    $("b-cancel").addEventListener("click", function () { endEdit(); });
    $("r-edit").addEventListener("submit", saveEdit);
    $("b-copy").addEventListener("click", copyKept);
    $("b-keep-ok").addEventListener("click", function () { $("kept").hidden = true; });
    $("tab-last").addEventListener("click", function () { setTab("last"); });
    $("tab-phone").addEventListener("click", function () { setTab("phone"); });
    $("b-more").addEventListener("click", function () { loadLast(true); });

    api("GET", "/api/decks").then(function (res) {
      if (res.status === 200 && res.data.ok && !S.decks) {
        S.decks = (res.data.decks || []).map(function (d) { return { id: d.id, name: d.name, title: d.title || d.name }; });
      }
    });
    history.replaceState({ v: "write" }, "", "#write");
    showView("write");
    renderWrite();
    loadLast(false);
    autosize();
  }
  /* Rosewood tooltip: hover shows data-tip in a styled bubble, never a native title. */
  (function wireTips() {
    var tip = el("div", "rw-tip");
    tip.setAttribute("role", "tooltip"); tip.hidden = true;
    document.body.appendChild(tip);
    var at = null, timer = 0;
    function hide() { clearTimeout(timer); at = null; tip.hidden = true; }
    document.addEventListener("pointerover", function (e) {
      if (e.pointerType === "touch") return;
      var n = e.target.closest ? e.target.closest("[data-tip]") : null;
      if (n === at) return;
      hide();
      if (!n) return;
      at = n;
      timer = setTimeout(function () {
        if (at !== n || !n.isConnected) return;
        tip.textContent = n.getAttribute("data-tip"); tip.hidden = false;
        var r = n.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
        var top = r.bottom + 7 + h > innerHeight - 6 ? r.top - 7 - h : r.bottom + 7;
        tip.style.left = Math.round(Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2))) + "px";
        tip.style.top = Math.round(Math.max(6, top)) + "px";
      }, 420);
    });
    document.addEventListener("pointerout", function (e) { if (at && !(e.relatedTarget && at.contains(e.relatedTarget))) hide(); });
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
  })();
  init();
})();
