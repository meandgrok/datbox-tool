/* DATBOX · cc.dbx. Every URL is relative so it works through the Surface's /rom/cc.dbx/ door. */
"use strict";
const $ = (id) => document.getElementById(id);
/* WWW_HOUSES 20261213: a second DATBOX window (?win=win2, the Surface's cc.dbx~win2) keeps its own deck, card,
   columns and history under window-scoped keys; shared preferences (folds, manager, theme) stay shared. */
const DBX_WIN = (() => { try { return String(new URLSearchParams(location.search).get("win") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16); } catch (e) { return ""; } })();
function wk(k) { return DBX_WIN ? k + "~" + DBX_WIN : k; }
function isModalOpen(el) {
  return !!(el && (el.tagName === "DIALOG" ? el.open : !el.hidden));
}
function openModal(el) {
  if (!el) return;
  if (el.tagName === "DIALOG" && typeof el.showModal === "function") {
    if (!el.open) el.showModal();
    return;
  }
  el.hidden = false;
}
function closeModal(el) {
  if (!el) return;
  if (el.tagName === "DIALOG" && typeof el.close === "function") {
    if (el.open) el.close();
    return;
  }
  el.hidden = true;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const W_DEF = 200, W_MIN = 150, W_FIRST = 190, CARD_MIN = 360;
const st = { decks: [], deck: "", path: [], pick: null, cols: [], card: null, crate: null, tab: "all", edit: false, adding: null, terr: "", cabOpen: true, pending: null, cardClash: null, staleSave: false, cab: null, cabEdit: false, cabFocus: null, xidx: null, xidxAt: 0, back: null, md: null, mdEdit: false, mdPending: null, mdStale: false, mindset: "", cabGuess: {}, cabGuessFocus: {} };

/* Drive it with Grok tracks writes from the first request until the whole save operation ends. */
var driveSaves = { count: 0, ready: false, last: "" };
function driveSaveStart() {
  driveSaves.count++;
  reportDriveDirty();
}
function driveSaveEnd() {
  driveSaves.count = Math.max(0, driveSaves.count - 1);
  /* Let the caller apply the response (or restore a failed draft) before reporting. */
  if (driveSaves.ready) queueMicrotask(reportDriveDirty);
}
async function driveTrackSave(fn) {
  driveSaveStart();
  try { return await fn(); }
  finally { driveSaveEnd(); }
}
async function api(url, body) {
  const opt = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
  /* Following the desk with api/here only reports where this window is; it saves no card. */
  const writing = !!body && String(url).split("?")[0] !== "api/here";
  const trackedWrite = writing && typeof driveSaveStart === "function";
  if (trackedWrite) driveSaveStart();
  try {
    const r = await fetch(url, opt);
    let j = {};
    try { j = await r.json(); } catch (e) { j = { ok: false, error: "no answer" }; }
    j.status = r.status;
    return j;
  } finally {
    if (trackedWrite) driveSaveEnd();
  }
}
const q = (o) => Object.entries(o).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");

/* ---- widths (remembered) ---- */
function colW(i) { const v = +localStorage.getItem(wk("dbx.w." + i)); return Math.max(i ? W_MIN : W_FIRST, v || (i ? W_DEF : 220)); }
function setColW(i, w) { localStorage.setItem(wk("dbx.w." + i), Math.round(Math.max(i ? W_MIN : W_FIRST, w))); }
function splitW() { return +localStorage.getItem(wk("dbx.split")) || 0; }
function applySplit() {
  if (typeof luxApplySplit === "function" && luxApplySplit()) return;
  const c = $("cols"), s = splitW();
  const max = Math.max(W_FIRST, window.innerWidth - CARD_MIN - 5);
  c.style.width = s ? Math.min(s, max) + "px" : "";
  c.style.maxWidth = (s ? "none" : Math.round(window.innerWidth * 0.6) + "px");
}
function drag(el, onMove) {
  el.style.touchAction = "none";
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault(); e.stopPropagation();
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    el.classList.add("drag");
    const pid = e.pointerId, x0 = e.clientX;
    let done = false;
    const mv = (ev) => { if (ev.pointerId === pid) { ev.preventDefault(); onMove(ev.clientX - x0, false); } };
    const end = (ev) => {
      if (done || ev.pointerId !== pid) return; done = true;
      onMove((ev.type === "pointerup" ? ev.clientX : (ev.clientX || x0)) - x0, true);
      el.classList.remove("drag");
      ["pointermove", "pointerup", "pointercancel", "lostpointercapture"].forEach((t) => el.removeEventListener(t, t === "pointermove" ? mv : end));
    };
    onMove(0, false, true);
    el.addEventListener("pointermove", mv);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => el.addEventListener(t, end));
  });
}

/* ---- decks ---- */
const deckOf = () => st.decks.find((d) => d.id === st.deck);
async function loadDecks() {
  const j = await api("api/decks?all=1");
  st.decks = j.decks || [];
  if (!deckOf()) st.deck = localStorage.getItem(wk("dbx.deck")) || (st.decks[0] && st.decks[0].id) || "";
  if (!deckOf()) st.deck = st.decks[0] ? st.decks[0].id : "";
}
function drawMenu() {
  const cur = deckOf();
  $("dn").textContent = cur ? deckLabel(cur) : "none";
  const rows = visibleDecks();
  $("menu").innerHTML = rows.map((d) => `<div class="d${d.id === st.deck ? " on" : ""}" data-id="${esc(d.id)}">${esc(deckLabel(d))}<small>${esc(d.path)}</small></div>`).join("")
    + (rows.length ? "<hr>" : "") + '<div class="d" data-add="1">+ New deck\u2026</div>';
}
$("deckbtn").onclick = () => { const was = !$("menu").hidden; drawMenu(); $("menu").hidden = was; $("deckbtn").setAttribute("aria-expanded", was ? "false" : "true"); if (!was && typeof luxPlaceDeckMenu === "function") luxPlaceDeckMenu(); };
$("menu").onclick = async (e) => {
  if (st.skipClick && Date.now() < st.skipClick) { e.preventDefault(); return; }
  const d = e.target.closest(".d"); if (!d) return;
  $("menu").hidden = true; $("deckbtn").setAttribute("aria-expanded", "false");
  if (d.dataset.add) return openSheet();
  if (!(await leaveOk())) return;
  histCaptureScroll();
  st.deck = d.dataset.id; localStorage.setItem(wk("dbx.deck"), st.deck);
  st.path = []; st.pick = null; st.card = null; st.edit = false; st.cabOpen = true; mdReset();
  refresh().then(histCommit);
};
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu,#deckbtn")) { $("menu").hidden = true; $("deckbtn").setAttribute("aria-expanded", "false"); }
  if (!e.target.closest("#ctx,.more,#namesheet,#binsheet")) closeCardMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (typeof luxEscape === "function" && luxEscape(e)) { e.preventDefault(); return; }
  if ($("menu") && !$("menu").hidden && (!$("ctx") || $("ctx").hidden)) { e.preventDefault(); $("menu").hidden = true; $("deckbtn").setAttribute("aria-expanded", "false"); return; }
  if ($("ctx") && !$("ctx").hidden) { e.preventDefault(); closeCardMenu(); }
  else if (isModalOpen($("namesheet"))) { e.preventDefault(); finishName(null); }
  else if (isModalOpen($("movesheet"))) { e.preventDefault(); closeMoveSheet(); }
  else if (isModalOpen($("sheet"))) { e.preventDefault(); closeSheet(); }
  else if ($("binsheet") && !$("binsheet").hidden) { e.preventDefault(); $("binsheet").hidden = true; }
}, true);
/* DBX_VIEWEDIT 20261122: Ctrl+Shift+E flips the cabinet between its committed side and its edit side (Done when editing). Ctrl+E edits the card. */
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !e.shiftKey || !e.key || e.key.toLowerCase() !== "e") return;
  if (!st.pick || st.edit || !st.cab) return;
  e.preventDefault();
  if (st.cabEdit) cabDone(); else cabEnterEdit();
});

/* ---- new-deck sheet ---- */
const sh = { home: "", conns: [] };
function deckSlug(name) {
  return String(name || "").trim().toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 80).replace(/^-+|-+$/g, "");
}
function joinFolder(home, slug) {
  const cut = String(home || "").replace(/[\\/]+$/, "");
  if (!slug) return cut;
  if (!cut) return slug;
  const sep = cut.includes("/") && !cut.includes("\\") ? "/" : "\\";
  return cut + sep + slug;
}
function resolveSheetPath() {
  const raw = ($("fpath") && $("dadv") && $("dadv").open ? $("fpath").value : "").trim().replace(/^["']|["']$/g, "");
  if (raw) {
    const looksAbs = /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith("\\\\");
    return looksAbs ? raw : joinFolder(sh.home, raw.replace(/^[\\/]+/, ""));
  }
  const slug = deckSlug($("dname").value);
  return slug ? joinFolder(sh.home, slug) : "";
}
function connectorWarn(absPath) {
  const p = String(absPath || "").replace(/[\\/]+$/, "").toLowerCase();
  if (!p) return "";
  let hit = "", n = -1;
  for (const c of sh.conns) {
    const root = String(c.path || "").replace(/[\\/]+$/, "").toLowerCase();
    if (!root) continue;
    if (p === root || p.startsWith(root + "\\") || p.startsWith(root + "/")) {
      if (root.length > n) { n = root.length; hit = c.name || root; }
    }
  }
  return hit ? ("That folder is inside the File Cabinet connector '" + hit + "'; notes on its cards would become chips.") : "";
}
function drawWhere() {
  const advOn = $("dadv") && $("dadv").open && String($("fpath").value || "").trim();
  const path = resolveSheetPath();
  const slug = deckSlug($("dname").value);
  if ($("dwhere")) {
    if (advOn) $("dwhere").textContent = "";
    else if (slug && path) $("dwhere").textContent = "Creates " + path;
    else if ($("dname").value.trim() && !slug) $("dwhere").textContent = "That name doesn't make a folder name.";
    else $("dwhere").textContent = sh.home ? ("Creates a folder in " + sh.home) : "";
  }
  if ($("dadvwhere")) $("dadvwhere").textContent = advOn && path ? ("Uses " + path) : "";
  if ($("swarn")) $("swarn").textContent = connectorWarn(path);
}
async function openSheet() {
  $("serr").textContent = "";
  if ($("swarn")) $("swarn").textContent = "";
  $("dname").value = "";
  if ($("fpath")) $("fpath").value = "";
  if ($("dadv")) $("dadv").open = false;
  const j = await api("api/decks");
  sh.home = j.home || "";
  const c = await api("api/connectors");
  sh.conns = c.connectors || [];
  openModal($("sheet"));
  drawWhere();
  $("dname").focus();
}
function closeSheet() { closeModal($("sheet")); }
$("dname").oninput = drawWhere;
if ($("fpath")) $("fpath").oninput = drawWhere;
if ($("dadv")) $("dadv").addEventListener("toggle", drawWhere);
$("scancel").onclick = closeSheet;
$("sadd").onclick = async () => {
  $("serr").textContent = "";
  const body = { name: $("dname").value };
  if ($("dadv") && $("dadv").open && String($("fpath").value || "").trim()) body.path = $("fpath").value.trim();
  if (!(await leaveOk())) return;
  const j = await api("api/decks", body);
  if (!j.ok) { $("serr").textContent = j.error; return; }
  closeSheet();
  st.deck = j.id; localStorage.setItem(wk("dbx.deck"), st.deck); st.path = []; st.pick = null; st.card = null;
  await loadDecks(); await refresh(); histCommit();
  if ($("binsheet") && !$("binsheet").hidden) await drawMgr();
};

/* ---- columns ---- */
/* DBX_COLSRACE 20261210: a restore (saved mindset position, Follow, deck switch, Back/Forward) can overlap
   another load. Each load takes a turn number and works on its own copy of the deck and path, builds the
   columns from the root in that copy, and only the newest turn replaces st.cols / st.colHeads. An older
   load that finishes late is dropped, so columns are never appended twice or left over from before. */
let colsTurn = 0;
async function loadCols() {
  const turn = ++colsTurn;
  const deck = st.deck;
  const path = (st.path || []).slice();
  const dk = deckOf();
  if (!dk) {
    if (turn === colsTurn) { st.cols = []; st.colHeads = []; }
    return;
  }
  const cols = [], heads = [];
  for (let d = 0; d <= path.length; d++) {
    const j = await api("api/list?" + q({ d: deck, p: path.slice(0, d).join("/") }));
    if (turn !== colsTurn) return;
    if (!j.ok) {
      if (st.deck === deck && (st.path || []).join("/") === path.join("/")) { st.path = path.slice(0, d); st.pick = null; }
      break;
    }
    cols.push(j.items);
    const name = d ? path[d - 1] : (dk.name || "");
    const title = d ? (j.title || name) : (deckLabel(dk) || name);
    heads.push({ name: name, title: title, rel: path.slice(0, d).join("/") });
  }
  if (turn !== colsTurn) return;
  st.cols = cols;
  st.colHeads = heads;
}
function drawCols() {
  const box = $("cols"); box.innerHTML = "";
  if (!deckOf()) { box.innerHTML = '<div class="col first act"><h4>NO DECK</h4><div class="list"><div class="empty">No deck yet.</div></div></div>'; if (typeof luxAfterCols === "function") luxAfterCols(box); return; }
  const act = st.cols.length - 1;
  st.cols.forEach((items, d) => {
    const col = document.createElement("div");
    col.className = "col" + (d === 0 ? " first" : "") + (d === act ? " act" : "");
    col.style.width = colW(d) + "px";
    const headMeta = (st.colHeads && st.colHeads[d]) || {};
    const head = headMeta.title || (d ? st.path[d - 1] : deckLabel(deckOf()));
    const headId = headMeta.name || head;
    let html = `<h4 data-col="${d}" data-tip="${esc(headId)}">${esc(String(head).toUpperCase())}</h4><div class="list">`;
    for (const it of items) {
      const on = st.path[d] === it.name || (d === st.path.length && st.pick === it.name);
      const cls = it.kind === "bin" ? "bin" : it.kind === "card" ? "card" : it.kind === "md" ? "mdf" : "other";
      const label = it.kind === "card" ? (it.title || it.name.replace(/\.rosedoc$/i, "")) : (it.title || it.name);
      const tip = (it.title && it.title !== it.name) ? (it.title + " \u00b7 " + it.name) : it.name;
      const more = it.kind === "bin" ? `<span class="n">${it.count}</span>` : "";
      html += `<div class="it ${cls}${on ? " on" : ""}" role="button" tabindex="0" data-n="${esc(it.name)}" data-k="${it.kind}" data-t="${esc(label)}" data-tip="${esc(tip)}">${ico(it.kind === "bin" ? (on ? "folderOpen" : "folder") : it.kind === "card" ? "cardIc" : "file")}<span>${esc(label)}</span>${more}</div>`;
    }
    if (!items.length) html += '<div class="other" style="padding:6px 8px">empty bin</div>';
    html += "</div>";
    const addingHere = st.adding && st.adding.depth === d;
    if (addingHere) {
      html += `<div class="tools"><input id="newname" placeholder="${st.adding.kind === "bin" ? "new bin name" : "new card title"}"></div>${st.terr ? `<div class="terr">${esc(st.terr)}</div>` : ""}`;
    } else {
      html += `<div class="tools"><button type="button" data-new="card" data-d="${d}" data-tip="New card in ${esc(head)}" aria-label="New card in ${esc(head)}">${ico("cardPlus")}<span>New card</span></button><button type="button" data-new="bin" data-d="${d}" data-tip="New bin in ${esc(head)}" aria-label="New bin in ${esc(head)}">${ico("folderPlus")}<span>New bin</span></button></div>`;
    }
    col.innerHTML = html;
    col.onclick = (e) => {
      if (st.skipClick && Date.now() < st.skipClick) { e.preventDefault(); return; }
      const nb = e.target.closest("[data-new]");
      if (nb) { st.adding = { kind: nb.dataset.new, depth: +nb.dataset.d }; st.terr = ""; drawCols(); return; }
      const it = e.target.closest(".it"); if (!it) return;
      pickItem(d, it.dataset.n, it.dataset.k);
    };
    col.oncontextmenu = (e) => {
      if (isTextTarget(e.target)) return; // cc.spl: a text field keeps the shared text menu (spelling)
      e.preventDefault();
      const it = e.target.closest(".it");
      if (it) { openItemMenuFromEl(d, it, e); return; }
      const h4 = e.target.closest("h4");
      if (h4 && d > 0) { openItemMenu("col", st.path.slice(0, d).join("/"), (st.colHeads[d] && st.colHeads[d].title) || st.path[d - 1], e); return; }
      openItemMenu("blank", st.path.slice(0, d).join("/"), (st.colHeads[d] && st.colHeads[d].title) || deckOf().name, e);
    };
    bindHoldMenu(col, (e) => {
      const ev = { clientX: e.clientX, clientY: e.clientY };
      const it = e.target.closest && e.target.closest(".it");
      if (it) { openItemMenuFromEl(d, it, ev); return; }
      const h4 = e.target.closest && e.target.closest("h4");
      if (h4 && d > 0) { openItemMenu("col", st.path.slice(0, d).join("/"), (st.colHeads[d] && st.colHeads[d].title) || st.path[d - 1], ev); return; }
      openItemMenu("blank", st.path.slice(0, d).join("/"), (st.colHeads[d] && st.colHeads[d].title) || (deckOf() && deckOf().name), ev);
    });
    box.appendChild(col);
    const g = document.createElement("div"); g.className = "grip"; g.setAttribute("data-tip", "Drag to resize");
    let w0 = 0;
    drag(g, (dx, done, start) => { if (start) w0 = colW(d); const w = Math.max(d ? W_MIN : W_FIRST, w0 + dx); col.style.width = w + "px"; if (done) setColW(d, w); });
    box.appendChild(g);
  });
  if (typeof luxAfterCols === "function") luxAfterCols(box);
  const inp = $("newname");
  if (inp) {
    inp.focus();
    inp.onkeydown = async (e) => {
      if (e.key === "Escape") { st.adding = null; st.terr = ""; drawCols(); return; }
      if (e.key !== "Enter") return;
      e.preventDefault();  /* the same key must not dismiss the unsaved-edits question */
      if (e.repeat) return;
      const add = st.adding, parent = st.path.slice(0, add.depth).join("/");
      const kind = add.kind;
      if (!(await leaveOk())) return;
      const j = await api(kind === "bin" ? "api/new-bin" : "api/new-card", { d: st.deck, p: parent, name: inp.value });
      if (!j.ok) { st.terr = j.error; const v = inp.value; drawCols(); $("newname").value = v; return; }
      st.adding = null; st.terr = "";
      if (kind === "bin") { st.path = st.path.slice(0, add.depth).concat([j.name]); st.pick = null; st.card = null; }
      else { st.path = st.path.slice(0, add.depth); st.pick = j.name; }
      st.edit = kind === "card";
      st.cabOpen = true;
      refresh().then(histCommit);
    };
  }
  /* DBX_COLSCROLL 20261119: show the newest column without clipping the first one when everything fits. */
  const act2 = box.querySelector(".col.act") || box.lastElementChild;
  if (box.scrollWidth <= box.clientWidth + 1 || !act2) box.scrollLeft = 0;
  else {
    const left = act2.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft;
    const right = left + act2.offsetWidth;
    if (left < box.scrollLeft) box.scrollLeft = Math.max(0, left);
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = Math.max(0, right - box.clientWidth);
  }
}
async function pickItem(d, name, kind) {
  if (!(await leaveOk())) return;
  histCaptureScroll();
  st.adding = null; st.terr = ""; st.edit = false; st.cabOpen = true; st.tab = "all"; mdReset();
  if (kind === "bin") { st.path = st.path.slice(0, d).concat(name); st.pick = null; st.card = null; }
  else { st.path = st.path.slice(0, d); st.pick = name; }
  await refresh();
  histCommit();
}

/* CAB_ACTIVE 20261023 / CAB_FOLLOW 20261120: tell the desk (its cc.cab dock) which card or .md is shown.
   SIDECAB_SELECT 20261228 (Rosewood OS sideCAB Selection Rule): every refresh ends here, so each selection or open
   of a roseDOC card or .md page is announced, and leaving that item (a bin, the deck root, another deck, a deleted
   or moved card) announces an empty path, which sideCAB reads as "nothing selected". Repeats are not re-sent, and
   a datBOX that never showed a cabinet item does not clear sideCAB when it opens. */
let cabAnnounced = null;  /* null: nothing announced yet; "": cleared; otherwise the last path */
function announceActive() {
  const de = window.__DESK_EMBED;
  if (!de || !de.post) return;
  const dk = deckOf();
  let path = "";
  if (dk && dk.path && st.pick && (/\.rosedoc$/i.test(st.pick) || /\.(md|markdown)$/i.test(st.pick))) {
    const base = String(dk.path).replace(/[\\/]+$/, ""), sep = base.indexOf("\\") < 0 && base.indexOf("/") >= 0 ? "/" : "\\";
    path = base + sep + st.path.concat(st.pick).join(sep);
  }
  if (cabAnnounced === null && !path) { cabAnnounced = ""; return; }
  if (path === cabAnnounced) return;
  cabAnnounced = path;
  de.post("active", { path });
}
/* ---- card ---- */
function when(v) { const n = +v; return n > 1e9 ? new Date(n * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : v; }
async function loadCard() {
  st.card = null;
  if (isMdName(st.pick)) return loadMd();
  st.md = null;
  if (!st.pick || !/\.rosedoc$/i.test(st.pick)) { if (typeof luxLoadWiki === "function") await Promise.all([luxLoadWiki(), loadXidx()]); return; }
  const j = await api("api/card?" + q({ d: st.deck, p: st.path.concat(st.pick).join("/") }));
  st.card = j.ok ? j : { error: j.error };
  if (j.ok && j.header && j.header.template) await loadTpls();  /* DBX_TPL */
  st.crate = null;
  st.cab = null;
  st.cabEdit = false;
  st.cabFocus = null;
  st.cabAddFocus = null;
  secReset();
  /* CAB_ACTIVE 20261023 / CAB_FOLLOW 20261120: tell the desk which card or .md is shown. */
  if (j.ok) announceActive();
  if (j.ok) {
    const [cj] = await Promise.all([api("api/crate?" + q({ d: st.deck, p: st.path.concat(st.pick).join("/") })), loadXidx()]);
    adoptCrate(cj);
    await Promise.all([loadBacklinks(ownCrate()), typeof luxLoadWiki === "function" ? luxLoadWiki() : null]);
  }
}
/* DBX_MAINCARD 20261023: small safe markdown renderer for the main card.
   Everything is escaped first; OIX dress/widget tokens ({{div:.x}}, {{/div}}, {{huntsearch}} …) are dropped, inner text kept.
   ^cites stay plain styled text (no routing). */
function stripTokens(src) { return String(src || "").replace(/\{\{[^{}\n]*\}\}/g, ""); }
function tagSlug(raw) {
  let s = String(raw || "").replace(/\r\n?/g, "\n").trim().replace(/^#+/, "").trim();
  s = s.replace(/\s+/g, "-").toLowerCase().replace(/[^a-z0-9_/-]+/g, "");
  s = s.replace(/-{2,}/g, "-").replace(/^[-/]+|[-/]+$/g, "");
  return /^[a-z0-9]/.test(s) ? s : "";
}
function mdInline(t) {
  const code = [];
  t = t.replace(/`([^`\n]+)`/g, (_, c) => { code.push(c); return "\u0000" + (code.length - 1) + "\u0000"; });
  t = esc(t);
  const xl = [];
  t = t.replace(/(^|[^A-Za-z0-9._:\/-])\^((?:crate\.)?[0-9A-Fa-f]{16})\b|\[\[\s*([^\[\]\n|]{1,200}?)\s*(?:\|([^\[\]\n]*))?\]\]/g, (m, pre, cite, inner, alias) => {
    xl.push(cite ? xlChip(cite, "", "^") : xlChip(inner, alias, "[["));
    return (pre || "") + "\u0001" + (xl.length - 1) + "\u0001";
  });
  const pics = [];
  t = t.replace(/!\[([^\]]*)\]\((?:crate\.)?([0-9A-Fa-f]{16})\)/g, (_, a, hex) => { pics.push(picHTML(a, hex, false)); return "\u0002" + (pics.length - 1) + "\u0002"; });
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, a) => `<span class="md-img">[${a || "image"}]</span>`);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_, a, h) => /^(https?:|mailto:|#)/i.test(h.replace(/&amp;/g, "&")) ? `<a href="${h}" target="_blank" rel="noopener">${a}</a>` : `<span class="md-lnk" data-tip="${h}">${a}</span>`);
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  t = t.replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, (_, a, b) => `<strong>${a || b}</strong>`);
  t = t.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, "$1<em>$2</em>");
  t = t.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  t = t.replace(/(^|[\s(\[])\^([A-Za-z0-9][\w.\-:/]*[\w])/g, '$1<span class="md-cite">^$2</span>');
  t = t.replace(/(^|[^&/\w])#([A-Za-z0-9][\w/-]*)/g, (m, pre, word) => {
    var tag = "#" + word;
    if (/^#[0-9A-Fa-f]{3,8}$/.test(tag)) return pre + tag;
    const slug = tagSlug(word);
    return slug ? pre + `<span class="md-tag">${esc(slug)}</span>` : pre + tag;
  });
  t = t.replace(/\u0001(\d+)\u0001/g, (_, i) => xl[+i]);
  t = t.replace(/\u0002(\d+)\u0002/g, (_, i) => pics[+i]);
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(code[+i])}</code>`);
}
/* ROSEIMG1 20261125: ![caption](crate.HEX) is a live picture. The card keeps only the crate; DATBOX asks the shared
   image library which still holds it and fetches the bytes from File Cabinet's raw door (api/picture). A line that
   is only a picture becomes its own figure; one inside a sentence still sits at its place. A crate that does not
   resolve becomes a quiet placeholder, never a broken frame. capEsc is already escaped. */
const PIC_LINE = /^\s*!\[([^\]]*)\]\((?:crate\.)?([0-9A-Fa-f]{16})\)\s*$/;
const PIC_MISS_SVG = '<svg class="md-pic-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M6.5 16l3.6-3.6 2.6 2.6 1.8-1.8 3 2.8"/><circle cx="15.5" cy="9.5" r="1.4"/></svg>';
function picHTML(capEsc, hex, block) {
  const id = "crate." + String(hex).toUpperCase();
  /* STEP4C: an empty caption shows the picture's own (set in File Cabinet); a caption on the card always wins;
     a single space is the way to show none. The card text is never changed. */
  let inh = false;
  if (capEsc === "") {
    const pr = ((typeof st !== "undefined" && st.xidx) || []).find((r) => r.crate === id && r.kind === "still");
    if (pr && pr.caption) { capEsc = esc(pr.caption); inh = true; }
  }
  const tag = block ? "figure" : "span", capTag = block ? "figcaption" : "span";
  const cap = capEsc.trim() ? `<${capTag} class="md-pic-cap">${capEsc}</${capTag}>` : "";
  return `<${tag} class="md-pic${block ? " is-block" : ""}" data-crate="${id}"${inh ? ' data-cap="picture"' : ""}><img class="md-pic-img" src="api/picture?crate=${encodeURIComponent(id)}" alt="${capEsc}" loading="lazy" decoding="async">${cap}</${tag}>`;
}
function picMiss(img) {
  const box = img.closest && img.closest(".md-pic");
  if (!box || box.classList.contains("is-miss")) return;
  box.classList.add("is-miss");
  const ph = document.createElement("span");
  ph.className = "md-pic-miss";
  ph.setAttribute("data-tip", "No picture with this crate in your connections (or File Cabinet is closed)");
  ph.innerHTML = PIC_MISS_SVG + `<span class="md-pic-miss-t">picture not found</span><span class="md-pic-miss-id">${esc(box.getAttribute("data-crate") || "")}</span>`;
  img.replaceWith(ph);
}
if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img && img.classList && img.classList.contains("md-pic-img")) picMiss(img);
  }, true);
}
/* DBX_XLINK 20261119: crate links. ^crate.<hex>, [[crate.<hex>]] and [[Title]] in card text, and CU threads whose
   from/to is a crate id, show as chips with the target's title in its house colour. Text is stored unchanged. */
const unesc = (s) => String(s || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
function xlNorm(raw) { const m = String(raw || "").trim().match(/^(?:crate\.)?([0-9A-Fa-f]{16})$/); return m ? "crate." + m[1].toUpperCase() : ""; }
function xlFind(raw) {
  const ix = st.xidx || [];
  const id = xlNorm(raw);
  if (id) return { id, row: ix.find((r) => r.crate === id) || null };
  const name = String(raw || "").split(/\s+/).join(" ").trim().toLowerCase();
  return { id: "", row: name ? (ix.find((r) => r.kind !== "still" && String(r.title || "").split(/\s+/).join(" ").trim().toLowerCase() === name) || null) : null };
}
function xlChip(rawEsc, aliasEsc, kind) {
  const raw = unesc(rawEsc), alias = unesc(aliasEsc || "").trim();
  const { id, row } = xlFind(raw);
  const typed = kind === "^" ? "^" + raw : "[[" + raw + (alias ? "|" + alias : "") + "]]";
  if (!row) return `<span class="xl xl-miss" data-tip="${esc(typed)} · not found in your decks">${esc(alias || raw)}</span>`;
  const pic = row.kind === "still";
  const where = (pic ? " · picture" : "") + (row.deck_name ? " · " + esc(row.deck_name) : "");
  return `<a href="#" class="xl${pic ? " xl-still" : ""} h-${row.house || "none"}" data-crate="${esc(row.crate)}" data-tip="${esc(row.crate)}${where}">${esc(alias || row.title || row.crate)}</a>`;
}
function xlNode(val) {
  const wiki = xlWiki(val);
  if (wiki) {
    const hit = xlFind(wiki).row;
    if (!hit) return `<span class="rv-node"><span class="xl xl-miss xl-red" data-tip="${esc("[[" + wiki + "]]")} · no page called that yet; it links itself once one exists">${esc(wiki)}</span></span>`;
    val = hit.crate;
  }
  const id = xlNorm(val);
  if (!id) return `<span class="rv-node">${esc(val || "—")}</span>`;
  const row = (st.xidx || []).find((r) => r.crate === id);
  if (id === ownCrate()) return `<span class="rv-node"><span class="xl xl-self h-${(row && row.house) || "none"}" data-tip="${esc(id)} · this card">${esc((row && row.title) || "this card")}</span></span>`;
  if (!row) return `<span class="rv-node"><span class="xl xl-miss" data-tip="${esc(id)} · not found in your decks">${esc(id)}</span></span>`;
  const pic = row.kind === "still";
  return `<span class="rv-node"><a href="#" class="xl${pic ? " xl-still" : ""} h-${row.house || "none"}" data-crate="${esc(id)}" data-tip="${esc(id)}${pic ? " · picture" : ""}">${esc(row.title || id)}</a></span>`;
}
async function loadXidx(force) {
  if (!force && st.xidx && Date.now() - st.xidxAt < 10000) return false;
  const j = await api("api/crate-index");
  if (!j.ok) return false;
  st.xidx = j.crates || []; st.xidxAt = Date.now();
  return true;
}
async function loadBacklinks(crate) {
  st.back = null;
  if (!crate) return;
  const j = await api("api/backlinks?" + q({ crate }));
  st.back = j.ok ? { crate: j.crate, links: j.links || [] } : null;
}
function ownCrate() { const cr = st.crate || {}; return xlNorm(cr.crate || (cr.view && cr.view.crate) || (st.card && st.card.rosedoc && st.card.rosedoc.crate) || ""); }
function isCrateThread(t) {
  return !!(xlNorm(t && t.from) || xlNorm(t && t.to));
}
/* WWW_HOUSES 20261213: houses always show their whole code (IO AB CU DX TPS), never one letter, beside the
   system names (Librarian, Gamemaker, Detective, Developer, Stamps). */
function houseLetter(h) {
  return ({ io: "IO", cu: "CU", ab: "AB", dx: "DX", tps: "TPS" }[h] || "");
}
function houseName(h) {
  /* DBX_RAIL 20261213: TPS keeps its DevOps house name (term-tps.css "old cabinet name: TPS"), not "Stamps". */
  return ({ io: "Librarian", cu: "Gamemaker", ab: "Detective", dx: "Developer", tps: "TPS" }[h] || "");
}
function cabMark(h) {
  const letter = houseLetter(h);
  const name = ({ io: "Librarian", cu: "Gamemaker", ab: "Detective", dx: "Developer", tps: "Stamps" }[h] || "");
  return letter ? `<span class="cab-mark h-${h}" data-tip="${esc(letter + " · " + name)}">${letter}</span>` : "";
}
function guessHouse(section, items) {
  const allowed = section === "notes" ? ["io", "cu", "ab", "dx", "tps"]
    : section === "meta" ? ["io", "cu", "ab", "dx"]
    : ["cu"];
  const mem = st.cabGuess && st.cabGuess[section];
  if (mem && allowed.indexOf(mem) >= 0) return mem;
  const focus = st.cabGuessFocus && st.cabGuessFocus[section];
  if (focus && allowed.indexOf(focus) >= 0) return focus;
  const counts = {};
  (items || []).forEach((h) => {
    if (allowed.indexOf(h) >= 0) counts[h] = (counts[h] || 0) + 1;
  });
  let best = "", n = 0;
  allowed.forEach((h) => { if ((counts[h] || 0) > n) { best = h; n = counts[h]; } });
  if (best) return best;
  return ({ meta: "io", notes: "ab", tags: "cu", crates: "cu" }[section] || "cu");
}
function houseSwapHTML(section, picked, houses) {
  const locked = section === "crates" || section === "tags";
  const set = houses || (section === "notes" ? ["io", "cu", "ab", "dx", "tps"] : ["io", "cu", "ab", "dx"]);
  if (locked) {
    return `<span class="cab-swap is-locked" data-tip="Filed in CU · Gamemaker"><span class="cab-swap-btn h-cu on" aria-hidden="true">CU</span><span class="cab-swap-lab">CU</span></span>`;
  }
  const names = { io: "Librarian", cu: "Gamemaker", ab: "Detective", dx: "Developer", tps: "Stamps" };
  return `<span class="cab-swap" data-section="${section}" role="group" aria-label="Cabinet">`
    + set.map((h) => `<button type="button" class="cab-swap-btn h-${h}${h === picked ? " on" : ""}" data-guess="${h}" data-section="${section}" data-tip="${houseLetter(h)} · ${names[h] || ""}" aria-label="${houseLetter(h)} · ${names[h] || ""}" aria-pressed="${h === picked ? "true" : "false"}">${houseLetter(h)}</button>`).join("")
    + `</span>`;
}
function crateLinkCount(v) {
  const out = ((v && v.cu && v.cu.threads) || []).filter(isCrateThread).length;
  const inn = backRowsOf("").length;
  return { out, inn, n: out + inn };
}
/* DBX_LINKCHAIN 20261130: a linked crate shows as a location chain from the
   crate index (deck_name + path): deck | parent folder | crate name, with any
   folders between the deck and the parent collapsed to a single … (full chain
   on hover). The id sits on a hover icon that copies. One renderer for Linked
   Crates, incoming rows, cabinet meta chips, and the UIs used when linking a
   crate or a meta value. */
function cratePathBins(path) {
  const parts = String(path || "").split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return [];
  return parts.slice(0, -1).map((p) => {
    const low = p.toLowerCase();
    return (low.length > 8 && low.slice(-8) === ".rosedoc") ? p.slice(0, -8) : p;
  }).filter(Boolean);
}
function crateLocFromRow(row, id, title) {
  id = id || (row && row.crate) || "";
  return {
    id,
    title: title || (row && (row.title || row.crate)) || id,
    deck: (row && row.deck_name) || "",
    path: (row && row.path) || "",
    bins: cratePathBins(row && row.path),
    kind: (row && row.kind) || "",
    self: !!id && id === ownCrate(),
    miss: !row
  };
}
/* DBX_REDLINK 20261213: a crate link can name a page that does not exist yet. It is stored as a wikilink,
   to: "[[Title]]", on an ordinary crate thread (from: this card's crate id). When drawn it looks the title up
   in the crate index: a card with that title makes it a normal link; none makes it a red link. Nothing is
   relinked by hand and no data shape changes. */
function xlWiki(raw) {
  const m = String(raw || "").trim().match(/^\[\[\s*([^\]|]+?)\s*(?:\|[^\]]*)?\]\]$/);
  return m ? m[1].split(/\s+/).join(" ") : "";
}
function crateRowOf(val) {
  const wiki = xlWiki(val);
  if (wiki) {
    const hit = xlFind(wiki).row;
    if (hit) return crateLocFromRow(hit, hit.crate);
    return { id: "", title: wiki, deck: "", path: "", bins: [], kind: "", self: false, miss: true, red: true };
  }
  const id = xlNorm(val);
  if (!id) return { id: "", title: String(val || ""), deck: "", path: "", bins: [], kind: "", self: false, miss: true };
  return crateLocFromRow((st.xidx || []).find((r) => r.crate === id) || null, id);
}
function crateIdCopyHTML(id) {
  if (!id) return "";
  return `<button type="button" class="xl-loc-id" data-crate-copy="${esc(id)}" data-tip="${esc(id)}" aria-label="${esc("Copy " + id)}">${ico("crateId")}</button>`;
}
function crateLocText(info, withName) {
  const bits = [];
  const deck = info && info.deck;
  const bins = (info && info.bins) || cratePathBins(info && info.path);
  if (deck) bits.push(deck);
  bins.forEach((b) => bits.push(b));
  if (withName && info && (info.title || info.id)) bits.push(info.title || info.id);
  return bits.join(" | ");
}
function crateLocHTML(info, opts) {
  opts = opts || {};
  info = info || {};
  const id = info.id || "";
  const title = info.title || info.id || "—";
  const deck = info.deck || "";
  const bins = info.bins || cratePathBins(info.path);
  const parent = bins.length ? bins[bins.length - 1] : "";
  const skipped = bins.length > 1 ? bins.slice(0, -1) : [];
  const self = !!info.self;
  const miss = !!info.miss;
  const pic = info.kind === "still";
  const full = crateLocText(info, true);
  const cls = "xl-loc"
    + (opts.chip ? " cab-mcrate" : "")
    + (self ? " is-self" : "")
    + (miss ? " is-miss" : "")
    + (info.red ? " is-red" : "")
    + (pic ? " is-still" : "");
  const nameCls = "xl xl-title xl-loc-crate"
    + (opts.chip ? " cab-mcrate-t" : "")
    + (self ? " xl-self" : "")
    + (miss ? " xl-miss" : "")
    + (info.red ? " xl-red" : "")
    + (pic ? " xl-still" : "");
  let name;
  if (self) name = `<span class="${nameCls}" data-tip="${esc(id)} · this card">${esc(title)}</span>`;
  else if (miss || !id || opts.plain) {
    const tip = info.red ? `[[${title}]] · no page called that yet; it links itself once one exists` : miss ? `${id || title} · not found in your decks` : "";
    name = `<span class="${nameCls}"${tip ? ` data-tip="${esc(tip)}"` : ""}>${esc(title)}</span>`;
  } else name = `<a href="#" class="${nameCls}" data-crate="${esc(id)}">${esc(title)}</a>`;
  const segs = [];
  if (deck) segs.push(`<span class="xl-loc-deck">${esc(deck)}</span>`);
  if (skipped.length) {
    segs.push(`<span class="xl-loc-skip" data-tip="${esc(full)}" aria-label="${esc(skipped.join(" | "))}">…</span>`);
  }
  if (parent) segs.push(`<span class="xl-loc-parent">${esc(parent)}</span>`);
  const pathBits = [];
  segs.forEach((s, i) => {
    if (i) pathBits.push(`<span class="xl-loc-sep" aria-hidden="true">|</span>`);
    pathBits.push(s);
  });
  if (pathBits.length) pathBits.push(`<span class="xl-loc-sep" aria-hidden="true">|</span>`);
  const parts = [];
  /* DBX_RAIL2 20261213: the path is one piece that gives way first; the card title is never cut. */
  if (pathBits.length) parts.push(`<span class="xl-loc-path">${pathBits.join("")}</span>`);
  parts.push(name);
  parts.push(crateIdCopyHTML(id));
  const wrapTitle = (!miss && full) ? ` data-tip="${esc(full)}"` : "";
  return `<span class="${cls}"${wrapTitle}>${opts.lead || ""}${parts.join("")}</span>`;
}
function crateScanTitle(info) {
  return crateLocHTML(info);
}
function crateScanPeer(t) {
  const self = ownCrate();
  const from = xlNorm(t && t.from);
  const to = xlNorm(t && t.to);
  if (from && from === self) return t.to;
  if (to && to === self) return t.from;
  return (t && (t.to || t.from)) || "";
}
/* DBX_SYMMETA 20261209 (DBX·R 3): an incoming item shows in the section where the other card wrote it.
   A Cabinet meta value naming this card shows in Cabinet meta with the same label; a plain-word thread
   naming this card's title shows in Cabinet tags and threads, as written. Both are read from the other
   card each time and never copied into this card's files. Linked Crates keeps crate links and mentions. */
function backRowsOf(kind) {
  const b = st.back;
  if (!b || !b.links || !b.links.length || b.crate !== ownCrate()) return [];
  return b.links.filter((l) => (kind ? l.kind === kind : (l.kind !== "meta" && l.kind !== "word")));
}
function incomingMetaHTML() {
  return backRowsOf("meta").map((l) => {
    const h = /^(io|cu|ab|dx)$/.test(l.meta_house || "") ? l.meta_house : "none";
    return `<span class="rv-f h-${h} is-in" data-tip="Set in ${esc(l.title || l.crate)}'s Cabinet meta; edit it there">${cabMark(h)}<span class="rv-k">${esc(l.rel || "meta")}</span>`
      + `<span class="rv-v"><a href="#" class="xl h-${esc(l.house || "none")}" data-crate="${esc(l.crate)}" data-tip="${esc(l.crate)}">${esc(l.title || l.crate)}</a> <span class="xl-dir">from that card</span></span></span>`;
  }).join("");
}
function incomingWordHTML() {
  const me = ((st.card && cardTitleOf(st.card)) || "").split(/\s+/).join(" ").trim().toLowerCase();
  const node = (w) => String(w || "").split(/\s+/).join(" ").trim().toLowerCase() === me
    ? `<span class="rv-node"><span class="xl xl-self" data-tip="this card">${esc(w)}</span></span>`
    : (typeof luxThreadNode === "function" ? luxThreadNode(w) : `<span class="rv-node">${esc(w || "—")}</span>`);
  return backRowsOf("word").map((l) => `<span class="rv-thr h-cu is-in" data-tip="Written on ${esc(l.title || l.crate)}; edit it there">${cabMark("cu")}${node(l.from)}`
    + `<span class="rv-rel">› ${esc(l.rel || "is")} ›</span>${node(l.to)}`
    + `<span class="rv-node xl-dir">on <a href="#" class="xl h-${esc(l.house || "none")}" data-crate="${esc(l.crate)}" data-tip="${esc(l.crate)}">${esc(l.title || l.crate)}</a></span></span>`).join("");
}
function incomingLinkRows(scan) {
  const b = st.back;
  if (!b || !b.links || !b.links.length || b.crate !== ownCrate()) return "";
  return backRowsOf("").map((l) => {
    const h = (l.house === "io" || l.house === "cu" || l.house === "ab" || l.house === "dx" || l.house === "tps") ? l.house : "none";
    const mention = l.kind === "text";
    const metaRef = l.kind === "meta"; // DBX_METAINCOMING 20261126: another card's meta value names this card
    if (scan) {
      const info = crateRowOf(l.crate);
      if (l.title) info.title = l.title;
      const lab = mention ? "mentions" : metaRef ? (l.rel || "meta") + " · from" : (l.rel || "is");
      return `<span class="rv-thr xl-row is-scan${mention ? " xl-mention" : ""}${metaRef ? " xl-metaref" : ""} is-in"${metaRef ? ' data-tip="Set in that card\'s Cabinet meta"' : ""}>${ico("link")}<span class="rv-k">${esc(lab)}</span><span class="rv-crate">${crateScanTitle(info)}</span></span>`;
    }
    const rel = mention ? "mentions" : metaRef ? esc(l.rel || "meta") + " · from" : (l.reverse ? "‹ " + esc(l.rel || "is") + " ‹" : "› " + esc(l.rel || "is") + " ›");
    const dir = mention ? "mentioned in" : metaRef ? "meta ref" : "to here";
    return `<span class="rv-thr xl-row h-${h}${mention ? " xl-mention" : ""} is-in">${cabMark(h)}`
      + `<span class="rv-node"><a href="#" class="xl h-${h}" data-crate="${esc(l.crate)}" data-tip="${esc(l.crate)}">${esc(l.title || l.crate)}</a></span>`
      + `<span class="rv-rel">${rel}</span><span class="rv-node xl-here">this card</span>`
      + `<span class="xl-dir">${dir}</span></span>`;
  }).join("");
}
function isImeEvent(e) {
  return !!(e && (e.isComposing || e.keyCode === 229));
}
function isAddRowField(el) {
  if (!el || el.disabled) return false;
  const typ = String(el.type || "").toLowerCase();
  if (typ === "hidden" || typ === "button" || typ === "submit" || typ === "reset") return false;
  const tag = String(el.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
}
function addRowFields(form) {
  if (!form || !form.elements) return [];
  const seen = [];
  const list = form.elements;
  for (let i = 0; i < list.length; i++) {
    const el = list[i];
    if (isAddRowField(el) && seen.indexOf(el) < 0) seen.push(el);
  }
  return seen;
}
function addRowStartField(form) {
  const fields = addRowFields(form);
  return fields.find((el) => String(el.tagName || "").toUpperCase() !== "SELECT") || fields[0] || null;
}
function focusAddRow(kind) {
  if (!kind) return false;
  if (kind === "pin") {
    const pin = document.querySelector(".pc .cab-body #addpin");
    if (!pin) return false;
    pin.focus();
    if (pin.scrollIntoView) pin.scrollIntoView({ block: "nearest" });
    return true;
  }
  const form = document.querySelector('.pc .cab-body form.cab-addrow[data-add="' + kind + '"]');
  const el = form && addRowStartField(form);
  if (!el) return false;
  el.focus();
  if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  return true;
}
function addFormEnterAction(fields, target, e) {
  if (!e || isImeEvent(e)) return "ignore";
  const key = e.key;
  if (key !== "Enter" && key !== "NumpadEnter") return "ignore";
  const meta = !!(e.ctrlKey || e.metaKey);
  const tagged = String((target && target.tagName) || "").toUpperCase();
  if (tagged === "TEXTAREA") return meta ? "submit" : "ignore";
  if (e.altKey || e.shiftKey) return "ignore";
  if (meta) return "submit";
  const list = fields || [];
  const idx = list.indexOf(target);
  if (idx >= 0 && idx < list.length - 1) return "next";
  return "submit";
}
function addFormNextField(fields, target) {
  const list = fields || [];
  const idx = list.indexOf(target);
  if (idx < 0 || idx >= list.length - 1) return null;
  return list[idx + 1];
}
function bindAddForms(root, handlers) {
  if (!root) return;
  const map = handlers || {};
  root.querySelectorAll("form.cab-addrow").forEach((form) => {
    if (!map[form.getAttribute("data-add") || ""]) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (e.stopPropagation) e.stopPropagation();
      if (form.dataset.busy === "1") return;
      const kind = form.getAttribute("data-add") || "";
      const fn = map[kind];
      if (!fn) return;
      form.dataset.busy = "1";
      try { await fn(); }
      finally { if (form.isConnected) form.dataset.busy = ""; }
    });
    form.addEventListener("keydown", (e) => {
      if (isImeEvent(e)) return;
      const fields = addRowFields(form);
      const action = addFormEnterAction(fields, e.target, e);
      if (action === "ignore") return;
      e.preventDefault();
      if (action === "next") {
        const n = addFormNextField(fields, e.target);
        if (n && n.focus) n.focus();
        return;
      }
      if (typeof form.requestSubmit === "function") form.requestSubmit();
      else form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    });
  });
}

function cabAddBtn(icon, id, label, attrs, typ) {
  const t = typ === "submit" ? "submit" : "button";
  return `<button type="${t}" class="ico-text"${id ? ` id="${id}"` : ""}${attrs || ""} data-tip="${esc(label)}" aria-label="${esc(label)}">${ico(icon)}<span>${esc(label)}</span></button>`;
}
function cabAddMetaHTML(v) {
  const items = [];
  ["io", "cu", "ab", "dx"].forEach((h) => fieldList(v, h).forEach(() => items.push(h)));
  const h = guessHouse("meta", items);
  return `<div class="cab-add cab-add-meta">`
    + `<form class="cab-addrow" data-add="field">`
    + houseSwapHTML("meta", h)
    + `<input type="hidden" id="addfhouse" value="${h}">`
    + `<select id="addftype" aria-label="Field type"><option value="input">Line</option><option value="textbox">Text</option><option value="bool">Yes or no</option><option value="time">When</option></select>`
    + `<input id="addflabel" type="text" placeholder="label" aria-label="New field label">`
    + `<input id="addfval" type="text" placeholder="value" aria-label="New field value">`
    + cabAddBtn("plus", "addfield", "Add field", "", "submit")
    + `</form></div>`;
}
function cabAddTagsHTML() {
  return `<div class="cab-add cab-add-tags">`
    + houseSwapHTML("tags", "cu")
    + `<form class="cab-addrow" data-add="thread">`
    + `<input id="addfrom" type="text" placeholder="from" aria-label="Thread from">`
    + `<input id="addrel" type="text" placeholder="is" aria-label="Thread relation">`
    + `<input id="addto" type="text" placeholder="to" aria-label="Thread to">`
    + cabAddBtn("plus", "addthr", "Add thread", "", "submit")
    + `</form></div>`;
}
function cabAddNotesHTML(v) {
  const items = ((v && v.notes) || []).map((n) => n.house || "io");
  const h = guessHouse("notes", items);
  return `<div class="cab-add cab-add-notes">`
    + `<form class="cab-addrow" data-add="note">`
    + houseSwapHTML("notes", h)
    + `<input type="hidden" id="addnhouse" value="${h}">`
    + `<input id="addntitle" type="text" placeholder="title" aria-label="New note title">`
    + `<textarea id="addnbody" rows="2" placeholder="note" aria-label="New note body"></textarea>`
    + cabAddBtn("plus", "addnote", "Add note", "", "submit")
    + `</form></div>`;
}
function cabFoldOpen(id, hasItems) {
  try {
    const raw = localStorage.getItem("dbx.cabfold." + id);
    if (raw === "1") return true;
    if (raw === "0") return false;
  } catch (e) {}
  return !!hasItems;
}
function noteIsLegacy(n) {
  return !!(n && (n.old || (n.id && String(n.id).indexOf("old-") === 0)));
}
function noteContentKey(n) {
  const title = String((n && n.title) || "").trim().toLowerCase();
  const body = String((n && n.body) || "").replace(/\s+/g, " ").trim();
  const house = String((n && n.house) || "").toLowerCase();
  return house + "\0" + title + "\0" + body;
}
function visibleNotes(notes) {
  const arr = notes || [];
  const live = new Set();
  arr.forEach((n) => { if (n && !noteIsLegacy(n)) live.add(noteContentKey(n)); });
  const seenOld = new Set();
  const out = [];
  arr.forEach((n, i) => {
    if (!n) return;
    if (!noteIsLegacy(n)) { out.push({ note: n, i }); return; }
    const k = noteContentKey(n);
    if (live.has(k) || seenOld.has(k)) return;
    seenOld.add(k);
    out.push({ note: n, i });
  });
  return out;
}
function cabSecCounts(v) {
  v = v || {};
  const { cu, notes, tps } = houseBits(v);
  let meta = 0;
  for (const [k, x] of Object.entries(v.headers || {})) {
    if (k === "title" || k === "tags" || k === "tag") continue;
    if (ledVal(x) !== "") meta++;
  }
  for (const h of ["io", "cu", "ab", "dx"]) {
    fieldList(v, h).forEach((f) => {
      if (!f || (!f.label && (f.value == null || f.value === ""))) return;
      meta++;
    });
  }
  let tags = cabTagChips(v).length;
  (cu.threads || []).forEach((t) => { if (!isCrateThread(t)) tags++; });
  return { crates: crateLinkCount(v).n, meta: meta + backRowsOf("meta").length, tags: tags + backRowsOf("word").length, notes: visibleNotes(notes).length, stamps: tps.length + ((v.eras || []).length) };
}
function cabSec(id, title, body, extra, cls, addForm, count, foldCls) {
  const has = typeof count === "number" ? count > 0 : !!(body && String(body).length);
  const n = typeof count === "number" ? count : (has ? 1 : 0);
  const open = cabFoldOpen(id, has);
  /* DBX_POLISH 20261126: read lists whose children are all chips or cards are announced as lists. */
  const listRole = /\b(rv-stamps|rv-notes)\b/.test(cls || "") && !/\bcab-srows\b|-edit\b/.test(cls || "") ? ' role="list"' : "";
  return `<div class="cab-fold rv-sec rv-sec-${id}${open ? " open" : ""}${foldCls || ""}" data-fold="${esc(id)}">`
    + `<div class="cab-fold-head"><button type="button" class="cab-fold-line" data-fold-tog="${esc(id)}" aria-expanded="${open ? "true" : "false"}" aria-controls="cabsec-${esc(id)}">`
    + `<span class="chev">${open ? "▾" : "▸"}</span><span class="rv-lab">${title}</span>`
    + `<span class="cab-fold-n">${n}</span></button>`
    + (extra ? `<div class="cab-fold-extra">${extra}</div>` : "")
    + `</div><div class="cab-fold-body" id="cabsec-${esc(id)}">`
    + (body ? `<div class="${cls || "rv-row"}"${listRole}>${body}</div>` : '<div class="rv-empty">none yet</div>')
    + (addForm || "")
    + `</div></div>`;
}
function crateAddBtn() {
  return ownCrate() ? cabAddBtn("link", "", "Add link", ' data-xlpick="1"') : "";
}

async function goCrate(id) {
  id = xlNorm(id);
  if (!id) return;
  await loadXidx();
  let row = (st.xidx || []).find((r) => r.crate === id);
  if (!row) { await loadXidx(true); row = (st.xidx || []).find((r) => r.crate === id); }
  if (!row) return;
  if (row.kind === "still") { window.open("api/picture?crate=" + encodeURIComponent(id), "_blank", "noopener"); return; }  /* a picture is not a card: show it, stay here */
  if (!(await leaveOk())) return;
  histCaptureScroll();
  const bits = String(row.path).split("/").filter(Boolean);
  const pick = bits.pop();
  st.deck = row.deck; localStorage.setItem(wk("dbx.deck"), st.deck);
  st.path = bits; st.pick = pick;
  st.adding = null; st.terr = ""; st.edit = false; st.pending = null; st.cabOpen = true; st.cabEdit = false; st.tab = "all";
  await refresh();
  histCommit();
}
/* STEP4D1 20261125: a deep link. ?crate=HEX or #crate=HEX opens that card by the same path a chip uses (goCrate); the
   desk's open-rom hand-off ("open-path") does the same. A picture is not a card, so a picture's crate is left alone. */
function deepCrate(search, hash) {
  const pick = (s) => { try { return xlNorm(new URLSearchParams(String(s || "").replace(/^[?#]/, "")).get("crate")); } catch (e) { return ""; } };
  return pick(search) || pick(hash);
}
async function jumpCrate(raw) {
  const id = xlNorm(raw);
  if (!id) return false;
  try { await bootReady; } catch (e) { /* boot failed; try anyway */ }
  await loadXidx(true);
  const row = (st.xidx || []).find((r) => r.crate === id);
  if (!row || row.kind === "still") return false;
  await goCrate(id);
  return true;
}
function dropCrateParam() {
  try {
    const u = new URL(location.href);
    u.searchParams.delete("crate");
    const h = new URLSearchParams(u.hash.replace(/^#/, ""));
    h.delete("crate");
    const hs = h.toString();
    u.hash = hs ? "#" + hs : "";
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  } catch (e) { /* the address bar is cosmetic */ }
}
/* Opening another rom at a crate: inside the desk, open_rom(sku, crate) (the desk opens the rom, then posts "open-path");
   outside it, a window from this window's host, else a tab, on ?crate=. Under the Surface /rom/ door the sibling is /rom/<sku>/. */
function openInRom(sku, crate, base) {
  const host = window.pywebview && window.pywebview.api;
  if (host && typeof host.open_rom === "function") { host.open_rom(sku, crate); return true; }
  const root = location.pathname.indexOf("/rom/") === 0 ? "/rom/" + sku + "/" : String(base || "").replace(/\/+$/, "") + "/";
  if (root === "/") return false;
  const url = root + "?crate=" + encodeURIComponent(crate);
  if (host && typeof host.new_window === "function") {
    const r = host.new_window(url, 1100, 760, 600, 420, "", "");
    if (!(r && String(r).indexOf("err") === 0)) return true;
  }
  return !!window.open(url, "_blank", "noopener");
}

/* STEP4D 20261125: a quiet look at a picture from a card. Click a picture (or Enter on it) and its own title and
   caption, tags and facts sit under it, with "Open in File Cabinet" going to the plate. A picture inside a sentence, and a
   picture chip, get the same label as a small popover beside them. Nothing is written; the card text is untouched. */
const LOOK = { seq: 0 };
function lookSize(n) {
  n = Number(n) || 0;
  if (n >= 1048576) return (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + " MB";
  if (n >= 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
  return n + " B";
}
function lookFacts(f) {
  if (!f || !f.format) return "";
  const bits = [f.format];
  if (f.width && f.height) bits.push(f.width + " \u00d7 " + f.height);
  if (f.bytes) bits.push(lookSize(f.bytes));
  return bits.join(" \u00b7 ");
}
function lookHTML(j, shown) {
  let cap = String(j.caption || "").trim();
  const nrm = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (shown && nrm(shown) === nrm(cap)) cap = ""; // the figure already prints this line
  const tags = (j.tags || []).slice(0, 8).map((t) => `<span class="pl-tag">${esc(t)}</span>`).join("");
  const facts = lookFacts(j.facts);
  return `<p class="pl-title">${esc(j.title || j.crate)}</p>`
    + (cap ? `<p class="pl-cap">${esc(cap)}</p>` : "")
    + (tags ? `<p class="pl-tags">${tags}</p>` : "")
    + `<p class="pl-foot"><span class="pl-facts" data-tip="${esc(j.crate)}">${esc(facts || j.crate)}</span>`
    + `<button type="button" class="pl-open" data-crate="${esc(j.crate)}" data-tfc="${esc(j.tfc_url || "")}">Open in File Cabinet \u203a</button></p>`;
}
async function fetchLook(crate) {
  const j = await api("api/picture-look?" + q({ crate }));
  if (j && j.ok) return j;
  const row = (st.xidx || []).find((r) => r.crate === crate && r.kind === "still");
  return row ? { ok: true, crate, title: row.title || "", caption: row.caption || "", tags: [], facts: null, tfc_url: "" } : null;
}
function closeLookInline() {
  document.querySelectorAll(".pic-look:not(#piclook)").forEach((n) => { const f = n.previousElementSibling; if (f) f.classList.remove("is-looked"); n.remove(); });
}
function closeLookPop() { const p = $("piclook"); if (p) p.remove(); }
function showLookPop(j, anchor) {
  closeLookPop();
  const p = document.createElement("div");
  p.id = "piclook"; p.className = "pic-look"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "About this picture");
  p.innerHTML = lookHTML(j);
  document.body.appendChild(p);
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: 40, right: 40, top: 40, bottom: 40 };
  const w = p.offsetWidth || 320, h = p.offsetHeight || 140;
  let x = r.right + 10, y = r.top;
  if (x + w > window.innerWidth - 8) { x = Math.min(r.left, window.innerWidth - w - 8); y = r.bottom + 8; }
  if (y + h > window.innerHeight - 8) y = window.innerHeight - h - 8;
  p.style.left = Math.max(8, x) + "px"; p.style.top = Math.max(8, y) + "px";
}
async function toggleLook(pic) {
  const id = xlNorm(pic.getAttribute("data-crate"));
  if (!id) return;
  const block = pic.classList.contains("is-block");
  if (!block && $("piclook") && LOOK.at === pic) { closeLookPop(); return; }
  LOOK.at = pic;
  if (block && pic.classList.contains("is-looked")) { closeLookInline(); return; }
  const seq = ++LOOK.seq;
  closeLookInline(); closeLookPop();
  const j = await fetchLook(id);
  if (seq !== LOOK.seq || !j || !pic.isConnected) return;
  if (block) {
    const box = document.createElement("div");
    box.className = "pic-look"; box.setAttribute("role", "group"); box.setAttribute("aria-label", "About this picture");
    const fc = pic.querySelector("figcaption");
    box.innerHTML = lookHTML(j, fc ? fc.textContent : "");
    pic.after(box); pic.classList.add("is-looked");
  } else showLookPop(j, pic);
}
async function openLookPop(crate, anchor) {
  const id = xlNorm(crate);
  if (!id) return;
  const seq = ++LOOK.seq;
  closeLookInline(); closeLookPop();
  const j = await fetchLook(id);
  if (seq === LOOK.seq && j) showLookPop(j, anchor);
}
function lookOpen(btn) {
  const id = xlNorm(btn.getAttribute("data-crate"));
  if (id && !openInRom("cc.tfc", id, btn.getAttribute("data-tfc"))) btn.textContent = "File Cabinet did not open";
}
function armPic(n) {
  if (!n || n.nodeType !== 1) return;
  const list = n.matches && n.matches(".md-pic") ? [n] : (n.querySelectorAll ? Array.prototype.slice.call(n.querySelectorAll(".md-pic")) : []);
  list.forEach((p) => {
    if (p.getAttribute("data-look") || p.classList.contains("is-miss")) return;
    p.setAttribute("data-look", "1"); p.tabIndex = 0; p.setAttribute("data-tip", "Click for this picture's details");
  });
}
if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.body) {
  new MutationObserver((muts) => { for (const m of muts) m.addedNodes.forEach(armPic); }).observe(document.body, { childList: true, subtree: true });
  armPic(document.body);
}
/* Link picker: a small popover. Picking a crate adds a CU thread (this crate › rel › that crate) through the usual path. */
function closeXlPick() { const p = $("xlpick"); if (p) p.remove(); }
function openXlPick(at) {
  closeXlPick();
  const me = ownCrate();
  if (!me || !st.cab) return;
  const p = document.createElement("div");
  p.id = "xlpick"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Link to a crate");
  p.innerHTML = `<div class="xl-h">Link to a crate</div>`
    + `<label>relation<input id="xlrel" type="text" value="related to" aria-label="Relation"></label>`
    + `<input id="xlq" type="search" placeholder="search card or picture titles" aria-label="Search card or picture titles">`
    + `<div class="xl-list" id="xllist" role="listbox"></div><p class="err" id="xlerr"></p>`;
  document.body.appendChild(p);
  const r = at && at.getBoundingClientRect ? at.getBoundingClientRect() : { left: 40, bottom: 40 };
  p.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 320)) + "px";
  p.style.top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 300)) + "px";
  let hits = [];
  const draw = () => {
    const qq = $("xlq").value.trim().toLowerCase();
    hits = (st.xidx || []).filter((x) => x.crate !== me && (!qq || String(x.title || "").toLowerCase().includes(qq) || x.crate.toLowerCase().includes(qq))).slice(0, 8);
    const typed = $("xlq").value.trim().split(/\s+/).join(" ");
    if (!hits.length && typed) {  /* DBX_PLAINPICK 20261209 (DBX·R 2): no card matches, so offer the words themselves */
      $("xllist").innerHTML = `<button type="button" role="option" data-plain="1"><span class="xl xl-miss">${esc(typed)}</span><small>Use \u201c${esc(typed)}\u201d as a plain word</small></button>`;
      return;
    }
    $("xllist").innerHTML = hits.length
      ? hits.map((x, i) => `<button type="button" role="option" data-i="${i}"><span class="xl h-${x.house || "none"}">${esc(x.title || x.crate)}</span><small>${esc(crateLocText(crateLocFromRow(x, x.crate)) || (x.kind === "still" ? "picture" : "deck root"))}${x.kind === "still" && crateLocText(crateLocFromRow(x, x.crate)) ? " · picture" : ""}</small></button>`).join("")
      : '<div class="xl-none">no matching cards or pictures</div>';
  };
  const pick = async (x) => {
    if (!x || !st.cab) return;
    const rel = ($("xlrel").value || "").trim() || "related to";
    readFieldInputsIntoView();
    const cu = st.cab.view.cu || (st.cab.view.cu = {});
    if (!cu.threads) cu.threads = [];
    if (cu.threads.some((t) => xlNorm(t.from) === me && xlNorm(t.to) === x.crate && (t.rel || "is") === rel)) { $("xlerr").textContent = "already linked that way"; return; }
    cu.threads.push({ id: "", at: Math.floor(Date.now() / 1000), from: me, rel, to: x.crate });
    st.cab.err = "";
    closeXlPick();
    st.cabOpen = true;
    await cabCommit();
  };
  const pickPlain = async () => {
    const word = $("xlq").value.trim().split(/\s+/).join(" ");
    if (!word || !st.cab) return;
    const rel = ($("xlrel").value || "").trim() || "related to";
    const from = ((st.card && cardTitleOf(st.card)) || "").trim().split(/\s+/).join(" ");
    if (!from) { $("xlerr").textContent = "this card has no title to thread from"; return; }
    readFieldInputsIntoView();
    const cu = st.cab.view.cu || (st.cab.view.cu = {});
    if (!cu.threads) cu.threads = [];
    const low = (s) => String(s || "").toLowerCase();
    if (cu.threads.some((t) => low(t.from) === low(from) && low(t.rel || "is") === low(rel) && low(t.to) === low(word))) { $("xlerr").textContent = "already there"; return; }
    cu.threads.push({ id: "", at: Math.floor(Date.now() / 1000), from, rel, to: word });
    st.cab.err = "";
    closeXlPick();
    st.cabOpen = true;
    await cabCommit();
  };
  $("xlq").oninput = draw;
  $("xllist").onclick = (e) => { if (e.target.closest("button[data-plain]")) { pickPlain(); return; } const b = e.target.closest("button[data-i]"); if (b) pick(hits[+b.dataset.i]); };
  p.onkeydown = (e) => {
    if (isImeEvent(e)) return;
    if (e.key === "Escape") { e.preventDefault(); closeXlPick(); return; }
    if (e.key !== "Enter" && e.key !== "NumpadEnter") return;
    if (e.target && e.target.id === "xlrel") { e.preventDefault(); if ($("xlq")) $("xlq").focus(); return; }
    e.preventDefault();
    if (!hits.length && $("xllist").querySelector("button[data-plain]")) { pickPlain(); return; }
    pick(hits[0]);
  };
  loadXidx().then(draw);
  draw();
  $("xlq").focus();
}
function hideCopiedCue() {
  if (typeof document === "undefined") return;
  const cue = document.getElementById("xl-copied");
  if (cue && cue.parentNode) cue.parentNode.removeChild(cue);
}
function showCopiedCue(btn) {
  if (typeof document === "undefined" || !document.body || !btn) return;
  hideCopiedCue();
  const cue = document.createElement("span");
  cue.id = "xl-copied";
  cue.className = "xl-copied";
  cue.setAttribute("role", "status");
  cue.textContent = "copied";
  document.body.appendChild(cue);
  const r = btn.getBoundingClientRect();
  cue.style.left = (r.left + r.width / 2) + "px";
  cue.style.top = (r.top - 6) + "px";
  cue.style.transform = "translate(-50%, -100%)";
  const box = cue.getBoundingClientRect();
  if (box.top < 8) {
    cue.style.top = (r.bottom + 6) + "px";
    cue.style.transform = "translate(-50%, 0)";
  }
}
function copyCrateId(btn) {
  const id = (btn && btn.getAttribute("data-crate-copy")) || "";
  if (!id) return;
  const done = () => {
    btn.classList.add("is-copied");
    btn.setAttribute("aria-label", "Copied " + id);
    if (typeof dbxToast === "function") dbxToast("Copied " + id); else showCopiedCue(btn);
    if (btn._copiedAt) clearTimeout(btn._copiedAt);
    btn._copiedAt = setTimeout(() => {
      btn.classList.remove("is-copied");
      btn.setAttribute("aria-label", "Copy " + id);
      hideCopiedCue();
    }, 1400);
  };
  const fallback = () => {
    try {
      const ta = document.createElement("textarea");
      ta.value = id;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      done();
    } catch (err) { /* the tooltip still shows the id */ }
  };
  if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(id).then(done, fallback);
  } else fallback();
}
document.addEventListener("click", (e) => {
  const copyBtn = e.target.closest && e.target.closest("[data-crate-copy]");
  if (copyBtn) { e.preventDefault(); e.stopPropagation(); copyCrateId(copyBtn); return; }
  const lo = e.target.closest && e.target.closest(".pl-open");
  if (lo) { e.preventDefault(); lookOpen(lo); return; }
  const pic = e.target.closest && e.target.closest(".md-pic");
  if (pic && pic.getAttribute("data-look") && !pic.classList.contains("is-miss") && !e.target.closest("a, button")) { toggleLook(pic); return; }
  const a = e.target.closest && e.target.closest("a.xl[data-crate]");
  if (a) { e.preventDefault(); if (a.classList.contains("xl-still")) { if ($("piclook") && LOOK.at === a) closeLookPop(); else { LOOK.at = a; openLookPop(a.dataset.crate, a); } } else goCrate(a.dataset.crate); return; }
  if (!e.target.closest || !e.target.closest("#piclook")) closeLookPop();
  if (!e.target.closest || (!e.target.closest("#xlpick") && !e.target.closest("[data-xlpick]"))) closeXlPick();
});
function mdRender(src) {
  const L = stripTokens(src).replace(/\r\n?/g, "\n").split("\n");
  let out = "", i = 0;
  const isBlank = (l) => !l.trim();
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim());
  while (i < L.length) {
    const l = L[i];
    if (isBlank(l)) { i++; continue; }
    let m;
    if ((m = l.match(/^\s*(```|~~~)/))) {
      const f = m[1], buf = []; i++;
      while (i < L.length && !L[i].trim().startsWith(f)) buf.push(L[i++]);
      i++; out += `<pre><code>${esc(buf.join("\n"))}</code></pre>`; continue;
    }
    if ((m = l.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/))) { const n = m[1].length; out += `<h${n}>${mdInline(m[2])}</h${n}>`; i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out += "<hr>"; i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = []; while (i < L.length && /^\s*>/.test(L[i])) buf.push(L[i++].replace(/^\s*>\s?/, ""));
      out += `<blockquote>${mdRender(buf.join("\n"))}</blockquote>`; continue;
    }
    if (l.includes("|") && i + 1 < L.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(L[i + 1])) {
      const hd = cells(l); i += 2; let rows = "";
      while (i < L.length && L[i].includes("|") && !isBlank(L[i])) rows += "<tr>" + cells(L[i++]).map((c) => `<td>${mdInline(c)}</td>`).join("") + "</tr>";
      out += `<div class="md-tw"><table><thead><tr>${hd.map((c) => `<th>${mdInline(c)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`; continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ol = /^\s*\d/.test(l), base = l.match(/^\s*/)[0].length, items = [];
      while (i < L.length) {
        const x = L[i], ind = x.match(/^\s*/)[0].length;
        if (isBlank(x)) { if (i + 1 < L.length && /^\s*([-*+]|\d+[.)])\s+/.test(L[i + 1])) { i++; continue; } break; }
        const mm = x.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
        if (mm && ind <= base + 1) { if (/^\d/.test(mm[1]) !== ol) break; items.push([mm[2]]); i++; continue; }
        if (ind > base && items.length) { items[items.length - 1].push(x.slice(Math.min(ind, base + 2))); i++; continue; }
        break;
      }
      const li = items.map(([h, ...rest]) => {
        const tk = h.match(/^\[([ xX])\]\s+(.*)$/);
        const head = tk ? `<span class="md-box">${tk[1] === " " ? "☐" : "☑"}</span> ${mdInline(tk[2])}` : mdInline(h);
        return `<li>${head}${rest.length ? mdRender(rest.join("\n")) : ""}</li>`;
      }).join("");
      out += ol ? `<ol>${li}</ol>` : `<ul>${li}</ul>`; continue;
    }
    if ((m = l.match(PIC_LINE))) { out += picHTML(esc(m[1]), m[2], true); i++; continue; }
    const buf = [];
    while (i < L.length && !isBlank(L[i]) && !PIC_LINE.test(L[i]) && !/^\s*(#{1,6}\s|>|```|~~~|([-*+]|\d+[.)])\s+)/.test(L[i])) buf.push(L[i++]);
    if (!buf.length) buf.push(L[i++]);
    out += `<p>${buf.map(mdInline).join("<br>")}</p>`;
  }
  return out;
}
function mainCard(body) {
  const pr = printPrep(body);
  const h = printFill(mdRender(pr.src), pr);
  return `<article class="md">${h.trim() ? h : '<p class="other">empty page — press Edit to write</p>'}</article>`;
}
/* DBX_PRINT 20261209 (DBX·R 1): the card's cabinets print onto the page, like OIX meta_chips().
   {{meta:librarian}} = IO, {{meta:detective}} = AB, {{meta:developer}} = DX, {{meta:tps}} = stamps,
   {{meta}} = all four, {{tags}} = CU fields, pins and threads. Only what a token asks for is printed
   (DBX_CABOPEN 20261210: the default foot print is gone; the cabinet area below the card opens by default). A plain word links to the card with that title, or shows as a
   not-yet link (xl-miss) when there is no card. Read-only: nothing is written. */
const PRINT_TOK = /\{\{\s*(meta(?:\s*:\s*([A-Za-z]+))?|tags)\s*\}\}/gi;
const PRINT_ORDER = ["io", "cu", "ab", "dx", "tps"];
function printView() {
  return (st.cab && st.cab.base && st.cab.base.ok && st.cab.base.view) || (st.crate && st.crate.ok && st.crate.view) || null;
}
function printParts(word, arg) {
  if (String(word).toLowerCase() === "tags") return ["cu"];
  const a = String(arg || "").toLowerCase();
  if (!a || a === "all" || a === "cabinets" || a === "every") return ["io", "ab", "dx", "tps"];
  if (a === "det" || a === "detective" || a === "agent" || a === "agt") return ["ab"];
  if (a === "dev" || a === "developer") return ["dx"];
  if (a === "tps") return ["tps"];
  return ["io"];
}
function printPrep(body) {
  const v = printView();
  const pr = { src: String(body || ""), v, slots: [], done: new Set() };
  if (!v) return pr;
  pr.src = pr.src.replace(PRINT_TOK, (m, word, arg) => {
    const parts = printParts(word.split(":")[0].trim(), arg);
    parts.forEach((h) => pr.done.add(h));
    pr.slots.push(parts);
    return "\u0003" + (pr.slots.length - 1) + "\u0003";
  });
  return pr;
}
function printWordLink(w) {
  const raw = String(w == null ? "" : w).trim();
  if (!raw) return "—";
  if (xlNorm(raw)) return xlNode(raw).replace(/^<span class="rv-node">|<\/span>$/g, "");
  const { row } = xlFind(raw);
  if (row && row.crate !== ownCrate()) return `<a href="#" class="xl h-${row.house || "none"}" data-crate="${esc(row.crate)}" data-tip="${esc(row.crate)}${row.deck_name ? " · " + esc(row.deck_name) : ""}">${esc(raw)}</a>`;
  if (row) return `<span class="xl xl-self h-${row.house || "none"}" data-tip="this card">${esc(raw)}</span>`;
  return `<span class="xl xl-miss" data-tip="${esc(raw)} · no card yet">${esc(raw)}</span>`;
}
function printFields(v, h) {
  const order = [], by = {};
  fieldList(v, h).forEach((f) => {
    const k = String((f && f.label) || "").trim();
    if (!k) return;
    const val = rvFieldValue(f);
    if (!val) return;
    if (!by[k]) { by[k] = []; order.push(k); }
    if (by[k].indexOf(val) < 0) by[k].push(val);
  });
  return order.map((k) => `<span class="rv-f h-${h}">${cabMark(h)}<span class="rv-k">${esc(k)}</span><span class="rv-v">${by[k].join(", ")}</span></span>`).join("");
}
/* DBX_PRINTIN 20261209 (DBX·R follow-up): the printed IO / AB / DX lines also carry incoming metadata,
   read from the other card (same rows the Cabinet meta section shows), marked "from <card>". Never copied. */
function printIncoming(h) {
  if (!/^(io|ab|dx)$/.test(h)) return "";
  return backRowsOf("meta").filter((l) => l.meta_house === h).map((l) =>
    `<span class="rv-f h-${h} is-in" data-tip="Set in ${esc(l.title || l.crate)}'s Cabinet meta; edit it there">${cabMark(h)}<span class="rv-k">${esc(l.rel || "meta")}</span>`
    + `<span class="rv-v"><span class="xl-dir">from</span> <a href="#" class="xl h-${esc(l.house || "none")}" data-crate="${esc(l.crate)}" data-tip="${esc(l.crate)}">${esc(l.title || l.crate)}</a></span></span>`).join("");
}
function printHouse(v, h) {
  if (h === "tps") return cabStampsReadRowsHTML(v, "");
  let out = printFields(v, h) + printIncoming(h);
  if (h === "cu") {
    const cu = (v && v.cu) || {};
    (cu.pins || []).forEach((p) => {
      const w = (p && (p.leaf || p.id)) || "";
      if (String(w).trim()) out += `<span class="rv-pin h-cu">${cabMark("cu")}${printWordLink(w)}</span>`;
    });
    (cu.threads || []).forEach((t) => {
      if (!t) return;
      out += `<span class="rv-thr h-cu">${cabMark("cu")}<span class="rv-node">${printWordLink(t.from)}</span>`
        + `<span class="rv-rel">› ${esc(t.rel || "is")} ›</span><span class="rv-node">${printWordLink(t.to)}</span></span>`;
    });
  }
  return out;
}
function printBlock(v, parts) {
  const inner = parts.map((h) => printHouse(v, h)).join("");
  return inner ? `<div class="rv-row cab-print" data-print="${parts.join(" ")}">${inner}</div>` : "";
}
function printFill(html, pr) {
  if (!pr.slots.length) return html;
  return html.replace(/<p>\u0003(\d+)\u0003<\/p>/g, (m, i) => printBlock(pr.v, pr.slots[+i]))
    .replace(/\u0003(\d+)\u0003/g, (m, i) => printBlock(pr.v, pr.slots[+i]));
}
function printFoot(pr) {
  if (!pr.v) return "";
  const rest = PRINT_ORDER.filter((h) => !pr.done.has(h));
  const b = rest.length ? printBlock(pr.v, rest) : "";
  return b ? `<div class="cab-print-foot">${b}</div>` : "";
}
function printRefresh() {
  if (st.edit || !st.card || typeof document === "undefined") return;
  const a = document.querySelector("#card .pc > article.md");
  if (!a) return;
  const w = document.createElement("div");
  w.innerHTML = mainCard(st.card.body);
  if (w.firstElementChild) a.replaceWith(w.firstElementChild);
}
function ledVal(v) {
  if (Array.isArray(v)) return v.map(ledVal).join(", ");
  if (v && typeof v === "object") return Object.entries(v).map(([k, x]) => k + ": " + ledVal(x)).join(", ");
  if (v === true) return "yes"; if (v === false) return "no";
  return String(v ?? "");
}
function houseBits(v) {
  v = v || {};
  const cu = v.cu || {};
  const notes = Array.isArray(v.notes) ? v.notes : [];
  let tps = v.tps;
  if (!Array.isArray(tps)) tps = (tps && Array.isArray(tps.stamps)) ? tps.stamps : [];
  tps = tps.slice().sort((a, b) => (a && a.at) - (b && b.at));
  const F = (k) => fieldList(v, k).filter((f) => f && f.label);
  return { cu, notes, tps, F };
}
function fieldList(v, h) {
  if (!v) return [];
  const raw = (h === "cu") ? (v.cu && v.cu.fields) : v[h];
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.fields)) return raw.fields;
  return [];
}
function cabCounts(v) {
  const { cu, notes, tps, F } = houseBits(v);
  const shownNotes = visibleNotes(notes).map((row) => row.note);
  return {
    fields: ["io", "cu", "ab", "dx"].reduce((n, h) => n + F(h).length, 0),
    pins: (cu.pins || []).length,
    threads: (cu.threads || []).length,
    notes: shownNotes.length,
    stamps: tps.length,
    n: {
      io: F("io").length,
      cu: F("cu").length + (cu.pins || []).length + (cu.threads || []).length,
      ab: F("ab").length + shownNotes.filter((x) => x.house === "ab").length,
      dx: F("dx").length,
      tps: tps.length
    }
  };
}
function cabLine(cr) {
  const links = crateLinkCount((cr && cr.view) || {});
  const linkBit = links.n ? (links.n + " " + (links.n === 1 ? "link" : "links")) : "";
  if (!cr || !cr.ok) {
    const base = cr && cr.offline ? "cabinet · offline" : "cabinet · not available";
    return linkBit ? base + " · " + linkBit : base;
  }
  const c = cabCounts(cr.view || {});
  const bits = [];
  const add = (n, one, many) => { if (n) bits.push(n + " " + (n === 1 ? one : many)); };
  add(links.n, "link", "links");
  add(c.fields, "field", "fields");
  add(c.pins, "pin", "pins");
  add(Math.max(0, c.threads - links.out), "thread", "threads");
  add(c.notes, "note", "notes");
  add(c.stamps, "stamp", "stamps");
  return bits.length ? "cabinet · " + bits.join(" · ") : "cabinet · nothing filed yet";
}
function clone(x) { return JSON.parse(JSON.stringify(x == null ? null : x)); }
function cabPath() { return st.path.concat(st.pick).join("/"); }
function adoptCrate(j) {
  const undo = st.cab && st.cab.undo;
  st.crate = j;
  if (!j || !j.ok || !j.view) { st.cab = null; return; }
  st.cab = {
    view: clone(j.view),
    meta_sig: j.meta_sig,
    cu_sig: j.cu_sig,
    notes_sig: j.notes_sig,
    stashes: j.stashes || [],
    base: clone(j),
    dirty: false,
    stale: false,
    staleMsg: "",
    clashes: [],
    err: ""
  };
  if (undo) st.cab.undo = undo;
}
function headerTagList(v) {
  const raw = (v && v.headers && (v.headers.tags || v.headers.tag)) || "";
  return String(raw).split(/,/).map((s) => s.trim().replace(/^#/, "")).filter(Boolean);
}
function cabTagKey(raw) {
  return tagSlug(raw) || String(raw || "").replace(/^#/, "").trim().toLowerCase();
}
function cabTagChips(v) {
  v = v || {};
  const { cu } = houseBits(v);
  const seen = new Set();
  const chips = [];
  headerTagList(v).forEach((t) => {
    const key = cabTagKey(t);
    if (!t || (key && seen.has(key))) return;
    if (key) seen.add(key);
    chips.push({ kind: "lock", leaf: t, house: "none" });
  });
  (cu.pins || []).forEach((p) => {
    const leaf = String((p && (p.leaf || p.id)) || "");
    if (!leaf) return;
    const key = cabTagKey(leaf);
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    const h = (p && (p.house === "io" || p.house === "cu" || p.house === "ab" || p.house === "dx")) ? p.house : "cu";
    chips.push({ kind: "pin", leaf, house: h });
  });
  return chips;
}
function splitChipWords(raw) {
  return String(raw || "").split(/,/).map((s) => s.trim()).filter(Boolean);
}
function chipDupeKind(v, word) {
  const key = cabTagKey(word);
  if (!key) return "";
  const hit = cabTagChips(v).find((c) => cabTagKey(c.leaf) === key);
  return hit ? hit.kind : "";
}
function lastRemovableChip(chips) {
  const list = chips || [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].kind === "pin") return list[i];
  }
  return null;
}
function chipInputKeyAction(value, armed, e, hasRemovable) {
  if (!e || isImeEvent(e)) return "ignore";
  const key = e.key;
  if (key === "Escape") return "disarm";
  const isComma = key === ",";
  const isEnter = key === "Enter" || key === "NumpadEnter";
  if ((isEnter || isComma) && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    return String(value || "").trim() ? "add" : "ignore";
  }
  if ((key === "Backspace" || key === "Delete") && String(value || "") === "") {
    if (!hasRemovable) return "ignore";
    return armed ? "remove" : "arm";
  }
  return "ignore";
}
function applyPinWords(v, words, now) {
  v = v || {};
  const cu = v.cu || (v.cu = {});
  if (!cu.pins) cu.pins = [];
  const added = [];
  const dupes = [];
  const at = now || Math.floor(Date.now() / 1000);
  (words || []).forEach((raw) => {
    const word = tagSlug(raw);
    if (!word) return;
    if (chipDupeKind(v, word)) { dupes.push(cabTagKey(word)); return; }
    cu.pins.push({ id: word, leaf: word, at });
    added.push(word);
  });
  return { added, dupes };
}
function flushAddPinIntoView() {
  const el = $("addpin");
  if (!el || !st.cab || !st.cab.view) return { added: [], dupes: [] };
  const words = splitChipWords(el.value).map(tagSlug).filter(Boolean);
  el.value = "";
  const out = applyPinWords(st.cab.view, words);
  if (out.added.length) markCabDirty();
  return out;
}
function flashChipKeys(keys) {
  (keys || []).forEach((key) => {
    const el = document.querySelector('.pc .cab-body .cab-tray .cab-chip[data-key="' + key + '"]');
    if (!el) return;
    el.classList.remove("is-flash");
    void el.offsetWidth;
    el.classList.add("is-flash");
  });
}
function cabTagsEditHTML(v) {
  const chips = cabTagChips(v);
  let html = `<div class="cab-tray cab-chips" data-cab-tray="1">`;
  chips.forEach((c) => {
    const key = cabTagKey(c.leaf);
    const lab = `<span class="cab-chip-lab">${c.kind === "lock" ? "#" : ""}${esc(c.leaf)}</span>`;
    if (c.kind === "lock") {
      html += `<span class="cab-chip is-lock" data-key="${esc(key)}" data-tip="from a #hashtag in the page text; edit the page to remove it" aria-label="#${esc(c.leaf)}, from the page text, read-only">${ico("lock")}${lab}</span>`;
    } else {
      html += `<span class="cab-chip is-pin h-${c.house}" data-ed="pin" data-key="${esc(key)}" data-leaf="${esc(c.leaf)}" tabindex="0" aria-label="Tag #${esc(c.leaf)}; Delete removes it">${ico("hash")}${lab}`
        + `<button type="button" class="cab-chip-x" data-act="unpin" data-leaf="${esc(c.leaf)}" aria-label="Remove ${esc(c.leaf)}">${ico("x")}</button></span>`;
    }
  });
  html += `<input id="addpin" class="cab-chip-in" type="text" placeholder="add a tag" aria-label="Add a tag" autocomplete="off"></div>`;
  return html;
}

function cabTagsViewHTML(v, hint) {
  const chips = cabTagChips(v);
  const { cu } = houseBits(v);
  const limit = 24;
  let chipHTML = "";
  chips.forEach((c, i) => {
    const extra = i >= limit ? " is-extra" : "";
    const lab = `<span class="cab-chip-lab">${c.kind === "lock" ? "#" : ""}${esc(c.leaf)}</span>`;
    if (c.kind === "lock") {
      chipHTML += `<span class="cab-chip is-lock${extra}" data-tip="from a #hashtag in the page text; edit the page to remove it" aria-label="#${esc(c.leaf)}, from the page text, read-only">${ico("lock")}${lab}</span>`;
    } else {
      chipHTML += `<span class="cab-chip is-pin h-${c.house}${extra}" data-ed="pin"${hint}>${ico("hash")}${lab}</span>`;
    }
  });
  if (chips.length > limit) {
    const n = chips.length - limit;
    chipHTML += `<button type="button" class="cab-chip is-more" data-cab-more aria-label="Show ${n} more tags">+${n} more</button>`;
  }
  /* DBX_RAIL 20261213: a thread is a chip in the same tray as the tags (CU loom pin: from › rel › to). */
  (cu.threads || []).forEach((t, i) => {
    if (isCrateThread(t)) return;
    const node = typeof luxThreadNode === "function" ? luxThreadNode : xlNode;
    chipHTML += `<span class="cab-chip is-thr h-cu" data-ed="thr" data-i="${i}"${hint}>${node(t.from)}`
      + `<span class="cab-chip-rel">› ${esc(t.rel || "is")} ›</span>${node(t.to)}</span>`;
  });
  const threads = incomingWordHTML();
  let body = "";
  if (chipHTML) body += `<div class="cab-chips">${chipHTML}</div>`;
  if (threads) body += `<div class="rv-row cab-tag-thrs">${threads}</div>`;
  return body;
}
function tagsRowHTML(v, row) {
  const tags = headerTagList(v);
  if (!tags.length) return "";
  return row("none", "tags", tags.map((t) => `<span class="led-chip">${esc(t)}</span>`).join(""));
}
function applyCabinetFromSave(j) {
  if (!j || !(j.view || j.cu_sig || j.meta_sig)) return false;
  if (st.cab && st.cab.dirty) {
    const pending = clone(st.cab.view);
    const base = (st.cab.base && st.cab.base.view) || pending;
    const fresh = j.view || pending;
    const merged = clone(fresh);
    ["io", "ab", "dx"].forEach((h) => { if (pending[h]) merged[h] = clone(pending[h]); });
    merged.cu = merged.cu || {};
    const pcu = pending.cu || {}, bcu = base.cu || {};
    if (pcu.fields) merged.cu.fields = clone(pcu.fields);
    if (pcu.threads) merged.cu.threads = clone(pcu.threads);
    const pendingPins = pcu.pins || [];
    const baseKeys = new Set((bcu.pins || []).map(pinKey));
    const pendingKeys = new Set(pendingPins.map(pinKey));
    const mergedPins = pendingPins.slice();
    ((fresh.cu || {}).pins || []).forEach((p) => {
      const k = pinKey(p);
      if (!pendingKeys.has(k) && !baseKeys.has(k)) { mergedPins.push(p); pendingKeys.add(k); }
    });
    merged.cu.pins = mergedPins;
    if (pending.notes) merged.notes = clone(pending.notes);
    if (fresh.headers) merged.headers = clone(fresh.headers);
    st.cab.view = merged;
    st.cab.meta_sig = j.meta_sig;
    st.cab.cu_sig = j.cu_sig;
    st.cab.notes_sig = j.notes_sig;
    st.cab.stashes = j.stashes || [];
    const hadChips = !!(st.cab.base && st.cab.base.chips);
    /* DBX_EDITALL 20261126: keep the notechips flag across an Edit all save so the Notes pencil stays. */
    st.cab.base = clone({ ok: true, crate: j.crate, chips: j.chips != null ? !!j.chips : hadChips, view: fresh, meta_sig: j.meta_sig, cu_sig: j.cu_sig, notes_sig: j.notes_sig, stashes: j.stashes || [] });
    st.cab.stale = false;
    st.cab.staleMsg = "";
    if (j.pins_pending && j.pins_pending.length) st.cab.err = "page saved; some tags are not pins yet";
    st.crate = Object.assign({}, j, { ok: true, view: merged });
    return true;
  }
  adoptCrate(Object.assign({}, j, { ok: true }));
  return true;
}
function markCabDirty() {
  if (!st.cab) return;
  st.cab.dirty = true;
  const el = $("cabsave");
  if (el) { el.textContent = "Unsaved"; el.className = "savestate dirty"; }
  const btn = $("cabsavebtn");
  if (btn) btn.hidden = !!st.cabEdit;
}
function paintCabChrome() {
  const line = $("cabline");
  if (line) line.textContent = cabLine(st.crate);
  const el = $("cabsave");
  if (el && st.cab) {
    el.textContent = st.cab.dirty ? "Unsaved" : "Saved";
    el.className = "savestate" + (st.cab.dirty ? " dirty" : " ok");
  }
  const btn = $("cabsavebtn");
  if (btn) btn.hidden = !(st.cab && st.cab.dirty) || !!st.cabEdit;
  const banner = $("cabstale");
  if (!banner) return;
  let html = "";
  if (st.cab && st.cab.err) html += `<p>${esc(st.cab.err)}</p>`;
  if (st.cab && st.cab.undo) {
    html += `<p>${esc(st.cab.undo.msg)} <button type="button" id="cabundo">Undo</button></p>`;
    const u = st.cab.undo;
    if (!u.fade) u.fade = setTimeout(() => { if (st.cab && st.cab.undo === u) { st.cab.undo = null; paintCabChrome(); } }, SEC_NOTE_MS);
  }
  if (st.cab && st.cab.stale) {
    html += `<p>${esc(st.cab.staleMsg || "changed since you opened it")}</p><button type="button" id="cabreload">Reload</button>`;
  }
  (st.cab && st.cab.clashes || []).forEach((c, i) => {
    html += `<div class="clash-pick" data-clash="${i}"><span>${esc(c.label || c.kind)} — pick yours or theirs</span> `
      + `<button type="button" data-side="yours">${c.pick === "yours" ? "Yours ✓" : "Yours"}</button> `
      + `<button type="button" data-side="theirs">${c.pick === "theirs" ? "Theirs ✓" : "Theirs"}</button></div>`;
  });
  const stashes = (st.cab && st.cab.stashes) || [];
  stashes.forEach((s, i) => {
    html += `<div class="clash-pick" data-stash="${i}"><span>recoverable copy</span> `
      + `<button type="button" data-restore="1">Restore this copy</button></div>`;
  });
  banner.innerHTML = html;
  banner.hidden = !html;
  const reload = $("cabreload");
  if (reload) reload.onclick = () => reloadCabAndReapply();
  const undoBtn = $("cabundo");
  if (undoBtn) undoBtn.onclick = () => { if (st.cab && st.cab.undo && st.cab.undo.restore) st.cab.undo.restore(); };
  banner.querySelectorAll(".clash-pick").forEach((row) => {
    if (row.dataset.stash != null) {
      const b = row.querySelector("[data-restore]");
      if (b) b.onclick = () => restoreCabStash(stashes[+row.dataset.stash]);
      return;
    }
    row.querySelectorAll("button[data-side]").forEach((b) => {
      b.onclick = () => pickCabClash(+row.dataset.clash, b.dataset.side);
    });
  });
}
function fieldsOf(v, h) {
  if (!v) return [];
  if (h === "cu") {
    v.cu = v.cu || {};
    if (!Array.isArray(v.cu.fields)) {
      v.cu.fields = (v.cu.fields && Array.isArray(v.cu.fields.fields)) ? v.cu.fields.fields : [];
    }
    return v.cu.fields;
  }
  if (Array.isArray(v[h])) return v[h];
  if (v[h] && Array.isArray(v[h].fields)) {
    v[h] = v[h].fields;
    return v[h];
  }
  v[h] = [];
  return v[h];
}
function fieldKey(f) { return String((f && f.type) || "input") + "\n" + String((f && f.label) || ""); }
function splitFieldChips(val) {
  return String(val == null ? "" : val).split(",").map((s) => s.trim()).filter(Boolean);
}
function joinFieldChips(parts) {
  return (parts || []).map((s) => String(s == null ? "" : s).trim()).filter(Boolean).join(", ");
}
function fieldUsesChips(f) {
  const typ = (f && f.type) || "input";
  if (typ !== "input") return false;
  return splitFieldChips(f && f.value).length > 1;
}
function fieldValueHTML(f) {
  if (((f && f.type) || "input") === "input") {
    const parts = splitFieldChips(f && f.value);
    if (parts.length > 1) return parts.map((p) => `<span class="led-chip">${esc(p)}</span>`).join("");
  }
  return esc(ledVal(f && f.value));
}
function notesSavePayload(v) {
  return (v.notes || []).filter((n) => {
    if (!n || n.old || (n.id && String(n.id).indexOf("old-") === 0)) return false;
    return !!(n.title || "").trim();
  }).map((n) => ({
    id: n.id, house: n.house || "io", title: n.title, body: n.body || "",
    classification: n.classification || "", rev: n.rev, on: n.on, rel: n.rel,
    pins: n.pins, threads: n.threads
  }));
}
function pinKey(p) { return String((p && (p.leaf || p.id)) || "").toLowerCase(); }
function threadKey(t) { return String((t && t.from) || "") + "*" + String((t && t.rel) || "") + ">" + String((t && t.to) || ""); }
function noteId(n) { return String((n && (n.id || n.note_id)) || ""); }
function sameVal(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function makeClash(kind, house, key, yours, theirs) {
  const sample = yours || theirs || {};
  return {
    id: kind + ":" + house + ":" + key, kind, house, key,
    label: sample.label || sample.title || sample.leaf || key,
    yours: yours == null ? null : clone(yours),
    theirs: theirs == null ? null : clone(theirs),
    pick: "yours"
  };
}
function indexBy(arr, keyFn) {
  const map = {};
  (arr || []).forEach((item, i) => {
    let k = keyFn(item, i);
    if (k === "") k = "__blank__" + i;
    if (map[k] === undefined) map[k] = item;
    else map[k + "#" + i] = item;
  });
  return map;
}
function mergeList(baseArr, mineArr, theirsArr, keyFn, kind, house, clashes) {
  const baseM = indexBy(baseArr, keyFn), mineM = indexBy(mineArr, keyFn), theirsM = indexBy(theirsArr, keyFn);
  const seen = {}, out = [];
  const consider = (k) => {
    if (seen[k]) return;
    seen[k] = true;
    const b = baseM[k], m = mineM[k], t = theirsM[k];
    const hadB = b !== undefined, hadM = m !== undefined, hadT = t !== undefined;
    if (hadM && hadT && sameVal(m, t)) { out.push(clone(m)); return; }
    if (hadM && !hadB && !hadT) { out.push(clone(m)); return; }
    if (hadT && !hadB && !hadM) { out.push(clone(t)); return; }
    if (hadB && !hadM && hadT && sameVal(t, b)) return;
    if (hadB && hadM && !hadT && sameVal(m, b)) return;
    if (hadM && !hadT && hadB && !sameVal(m, b)) { clashes.push(makeClash(kind, house, k, m, null)); out.push(clone(m)); return; }
    if (hadT && !hadM && hadB && !sameVal(t, b)) { clashes.push(makeClash(kind, house, k, null, t)); return; }
    if (hadM && hadT && hadB) {
      if (sameVal(m, b)) { out.push(clone(t)); return; }
      if (sameVal(t, b)) { out.push(clone(m)); return; }
      clashes.push(makeClash(kind, house, k, m, t)); out.push(clone(m)); return;
    }
    if (hadM && hadT && !hadB && !sameVal(m, t)) { clashes.push(makeClash(kind, house, k, m, t)); out.push(clone(m)); return; }
    if (hadM) out.push(clone(m));
    else if (hadT) out.push(clone(t));
  };
  (theirsArr || []).forEach((item, i) => consider(keyFn(item, i)));
  (mineArr || []).forEach((item, i) => consider(keyFn(item, i)));
  return out;
}
function noteContent(n) {
  if (!n) return null;
  return { title: n.title || "", body: n.body || "", classification: n.classification || "", house: n.house || "" };
}
function mergeNotes(baseNotes, mineNotes, theirsNotes, clashes) {
  const baseM = indexBy(baseNotes, noteId), mineM = indexBy(mineNotes, noteId);
  const out = [], seen = {};
  const keepMine = (t, m) => {
    const kept = clone(m);
    if (t && t.rev != null) kept.rev = t.rev;
    if (t) ["id", "created", "type"].forEach((k) => { if ((kept[k] == null || kept[k] === "") && t[k] != null) kept[k] = t[k]; });
    out.push(kept);
  };
  (theirsNotes || []).forEach((t) => {
    const k = noteId(t);
    if (!k || t.old || String(k).indexOf("old-") === 0) { out.push(clone(t)); return; }
    seen[k] = true;
    const b = baseM[k], m = mineM[k];
    if (m === undefined) {
      if (b !== undefined && !sameVal(noteContent(t), noteContent(b))) clashes.push(makeClash("note", t.house || "", k, null, t));
      return;
    }
    if (sameVal(noteContent(m), noteContent(t))) { keepMine(t, m); return; }
    if (b !== undefined && sameVal(noteContent(m), noteContent(b))) { out.push(clone(t)); return; }
    if (b !== undefined && sameVal(noteContent(t), noteContent(b))) { keepMine(t, m); return; }
    clashes.push(makeClash("note", (m && m.house) || t.house || "", k, m, t));
    keepMine(t, m);
  });
  (mineNotes || []).forEach((m) => {
    const k = noteId(m);
    if (m.old || (k && String(k).indexOf("old-") === 0)) return;
    if (k && seen[k]) return;
    out.push(clone(m));
  });
  return out;
}
function applyClashToView(c, val) {
  const v = st.cab.view;
  if (c.kind === "field") {
    const arr = fieldsOf(v, c.house);
    const i = arr.findIndex((f) => fieldKey(f) === c.key);
    if (val == null) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = clone(val);
    else arr.push(clone(val));
  } else if (c.kind === "pin") {
    v.cu = v.cu || {};
    const arr = v.cu.pins || (v.cu.pins = []);
    const i = arr.findIndex((p) => pinKey(p) === c.key);
    if (val == null) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = clone(val);
    else arr.push(clone(val));
  } else if (c.kind === "thread") {
    v.cu = v.cu || {};
    const arr = v.cu.threads || (v.cu.threads = []);
    const i = arr.findIndex((t) => threadKey(t) === c.key);
    if (val == null) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = clone(val);
    else arr.push(clone(val));
  } else if (c.kind === "note") {
    const arr = v.notes || (v.notes = []);
    const i = arr.findIndex((n) => noteId(n) === c.key);
    if (val == null) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) {
      const kept = clone(val);
      if (arr[i].rev != null) kept.rev = arr[i].rev;
      arr[i] = kept;
    } else arr.push(clone(val));
  }
}
function pickCabClash(i, side) {
  const c = st.cab && st.cab.clashes && st.cab.clashes[i];
  if (!c) return;
  c.pick = side;
  applyClashToView(c, side === "theirs" ? c.theirs : c.yours);
  st.cab.dirty = true;
  drawCard();
}
function restoreCabStash(s) {
  if (!s || !s.payload || !st.cab) return;
  const p = s.payload;
  const v = st.cab.view;
  if (p.io && p.io.fields) v.io = clone(p.io.fields);
  if (p.ab && p.ab.fields) v.ab = clone(p.ab.fields);
  if (p.dx && p.dx.fields) v.dx = clone(p.dx.fields);
  if (p.cu) {
    v.cu = v.cu || {};
    if (p.cu.fields) v.cu.fields = clone(p.cu.fields);
    if (p.cu.thoughts) v.cu.pins = clone(p.cu.thoughts);
    if (p.cu.threads) v.cu.threads = clone(p.cu.threads);
  }
  if (p.note) {
    v.notes = v.notes || [];
    const i = v.notes.findIndex((n) => noteId(n) && noteId(n) === noteId(p.note));
    if (i >= 0) v.notes[i] = { ...v.notes[i], ...p.note };
    else v.notes.push(clone(p.note));
  }
  st.cab.dirty = true;
  drawCard();
}
async function postCabinets(body) {
  const j = await api("api/cabinets", body);
  if (j.ok) {
    adoptCrate(j);
    return true;
  }
  if (st.cab) {
    st.cab.dirty = true;
    if (j.status === 409 || j.stale) {
      st.cab.stale = true;
      st.cab.staleMsg = j.error || "changed since you opened it";
    } else st.cab.err = j.error || "could not save";
  }
  return false;
}
function pinsPayload(v) {
  return ((v.cu || {}).pins || []).map((p) => ({ id: p.id || p.leaf || "", leaf: p.leaf || p.id || "", at: p.at || 0 }));
}
async function saveHouseFields(house) {
  if (!st.cab) return false;
  const fields = fieldsOf(st.cab.view, house).map((f) => ({
    type: f.type || "input", label: f.label || "", value: f.type === "bool" ? !!f.value : (f.value == null ? "" : f.value)
  }));
  const body = { d: st.deck, p: cabPath(), meta_sig: st.cab.meta_sig };
  if (house === "cu") body.cu = { fields };
  else body[house] = { fields };
  return postCabinets(body);
}
async function savePinsAndThreads() {
  if (!st.cab) return false;
  const v = st.cab.view;
  return postCabinets({
    d: st.deck, p: cabPath(), cu_sig: st.cab.cu_sig,
    cu: { thoughts: pinsPayload(v), threads: clone((v.cu || {}).threads || []) }
  });
}
async function saveAllCab(opts) {
  if (!st.cab) return false;
  const v = st.cab.view;
  const body = {
    d: st.deck, p: cabPath(),
    meta_sig: st.cab.meta_sig, cu_sig: st.cab.cu_sig,
    io: { fields: fieldsOf(v, "io") },
    ab: { fields: fieldsOf(v, "ab") },
    dx: { fields: fieldsOf(v, "dx") },
    cu: { fields: fieldsOf(v, "cu"), thoughts: pinsPayload(v), threads: clone((v.cu || {}).threads || []) }
  };
  if (opts && opts.syncNotes) {
    body.notes = notesSavePayload(v);
    if (st.cab.notes_sig) body.notes_sig = st.cab.notes_sig;
  }
  const ok = await postCabinets(body);
  if (!ok) { drawCard(); return false; }
  if (opts && opts.syncNotes) { drawCard(); return true; }
  const pendingNotes = clone(v.notes || []);
  const baseNotes = ((st.cab.base && st.cab.base.view && st.cab.base.view.notes) || []);
  for (const n of pendingNotes) {
    if (n.old || (n.id && String(n.id).indexOf("old-") === 0)) continue;
    const prev = baseNotes.find((b) => noteId(b) && noteId(b) === noteId(n));
    if (prev && sameVal(noteContent(prev), noteContent(n))) continue;
    if (!(n.title || "").trim()) continue;
    const nj = await api("api/cab-note", {
      d: st.deck, p: cabPath(),
      base_rev: n.rev,
      note: { id: n.id, house: n.house || "io", title: n.title, body: n.body || "", classification: n.classification || "" }
    });
    if (nj.ok) adoptCrate(nj);
    else {
      if (st.cab) {
        st.cab.view.notes = pendingNotes;
        st.cab.dirty = true;
        if (nj.status === 409 || nj.stale) {
          st.cab.stale = true;
          st.cab.staleMsg = nj.error || "changed since you opened it";
        } else st.cab.err = nj.error || "could not save the note";
      }
      drawCard();
      return false;
    }
  }
  drawCard();
  return true;
}
async function reloadCabAndReapply() {
  if (!st.cab) return;
  const pending = clone(st.cab.view);
  const base = (st.cab.base && st.cab.base.view) || pending;
  const j = await api("api/crate?" + q({ d: st.deck, p: cabPath() }));
  if (!j.ok || !j.view) { if (st.cab) st.cab.err = j.error || "could not reload"; drawCard(); return; }
  const fresh = j.view;
  const clashes = [];
  const merged = clone(fresh);
  ["io", "ab", "dx"].forEach((h) => {
    merged[h] = mergeList(base[h] || [], pending[h] || [], fresh[h] || [], fieldKey, "field", h, clashes);
  });
  merged.cu = merged.cu || {};
  const bcu = base.cu || {}, pcu = pending.cu || {}, fcu = fresh.cu || {};
  merged.cu.fields = mergeList(bcu.fields || [], pcu.fields || [], fcu.fields || [], fieldKey, "field", "cu", clashes);
  merged.cu.pins = mergeList(bcu.pins || [], pcu.pins || [], fcu.pins || [], pinKey, "pin", "cu", clashes);
  merged.cu.threads = mergeList(bcu.threads || [], pcu.threads || [], fcu.threads || [], threadKey, "thread", "cu", clashes);
  merged.notes = mergeNotes(base.notes || [], pending.notes || [], fresh.notes || [], clashes);
  st.cab.view = merged;
  st.cab.meta_sig = j.meta_sig;
  st.cab.cu_sig = j.cu_sig;
  st.cab.notes_sig = j.notes_sig;
  st.cab.stashes = j.stashes || [];
  st.cab.base = clone(j);
  st.cab.stale = false;
  st.cab.staleMsg = "";
  st.cab.err = "";
  st.cab.dirty = true;
  st.cab.clashes = clashes;
  st.crate = Object.assign({}, j, { view: merged });
  drawCard();
}
function fieldControl(h, i, f) {
  const typ = f.type || "input";
  if (typ === "bool") {
    return `<label class="check"><input type="checkbox" data-act="fval" data-h="${h}" data-i="${i}"${f.value ? " checked" : ""} aria-label="${esc(f.label || "field")}"> yes</label>`;
  }
  if (typ === "textbox") {
    return `<textarea class="cab-in" data-act="fval" data-h="${h}" data-i="${i}" rows="2" aria-label="${esc(f.label || "field")} value">${esc(f.value == null ? "" : f.value)}</textarea>`;
  }
  if (typ === "input" && fieldUsesChips(f)) {
    const chips = splitFieldChips(f.value).map((part, j) =>
      `<span class="led-chip">${esc(part)}<button type="button" class="chip-x" data-act="unchip" data-h="${h}" data-i="${i}" data-j="${j}" aria-label="Remove ${esc(part)}">\u00d7</button></span>`
    ).join("");
    return `<span class="val-chips">${chips}<input class="cab-in chip-add" data-act="addchip" data-h="${h}" data-i="${i}" type="text" placeholder="add" aria-label="Add another value"></span>`;
  }
  return `<input class="cab-in" type="text" data-act="fval" data-h="${h}" data-i="${i}" aria-label="${esc(f.label || "field")} value" value="${esc(f.value == null ? "" : f.value)}" placeholder="${typ === "time" ? "unix or 2026-08-30" : "value"}">`;
}
function cabEditorHTML(v) {
  const { cu, notes, tps } = houseBits(v);
  let crates = "";
  (cu.threads || []).forEach((t, i) => {
    if (!isCrateThread(t)) return;
    crates += `<div class="cab-edit-row cab-thr-row h-cu">${cabMark("cu")}`
      + `<input class="cab-in" data-act="tfrom" data-i="${i}" value="${esc(t.from || "")}" aria-label="Thread from">`
      + `<span class="led-thr-edit"><input class="cab-in" data-act="trel" data-i="${i}" value="${esc(t.rel || "")}" aria-label="Thread relation" placeholder="is">`
      + `<span class="thr-arr">→</span>`
      + `<input class="cab-in" data-act="tto" data-i="${i}" value="${esc(t.to || "")}" aria-label="Thread to">`
      + (xlNorm(t.to) ? xlNode(t.to) : "")
      + `<button type="button" class="tiny" data-act="unthread" data-i="${i}">Remove</button></span>`
      + `<span class="xl-dir">from here</span></div>`;
  });
  crates += incomingLinkRows();
  let fields = "";
  for (const [k, x] of Object.entries(v.headers || {})) {
    if (k === "title" || k === "tags" || k === "tag") continue;
    if (ledVal(x) !== "") {
      fields += `<div class="cab-edit-row h-none"><span class="rv-k">${esc(k)}</span><span class="rv-v">${esc(ledVal(x))}</span></div>`;
    }
  }
  for (const h of ["io", "cu", "ab", "dx"]) {
    const arr = fieldsOf(v, h);
    arr.forEach((f, i) => {
      fields += `<div class="cab-edit-row h-${h}">${cabMark(h)}`
        + `<input class="cab-in" data-act="flabel" data-h="${h}" data-i="${i}" value="${esc(f.label || "")}" aria-label="Field label">`
        + `<span class="field-val">${fieldControl(h, i, f)}`
        + `<button type="button" class="tiny" data-act="unfield" data-h="${h}" data-i="${i}" aria-label="Remove field ${esc(f.label || "")}">Remove</button></span></div>`;
    });
  }
  let tags = cabTagsEditHTML(v);
  (cu.threads || []).forEach((t, i) => {
    if (isCrateThread(t)) return;
    tags += `<div class="cab-edit-row cab-thr-row h-cu">${cabMark("cu")}`
      + `<input class="cab-in" data-act="tfrom" data-i="${i}" value="${esc(t.from || "")}" aria-label="Thread from">`
      + `<span class="led-thr-edit"><input class="cab-in" data-act="trel" data-i="${i}" value="${esc(t.rel || "")}" aria-label="Thread relation" placeholder="is">`
      + `<span class="thr-arr">→</span>`
      + `<input class="cab-in" data-act="tto" data-i="${i}" value="${esc(t.to || "")}" aria-label="Thread to">`
      + (xlNorm(t.to) ? xlNode(t.to) : "")
      + `<button type="button" class="tiny" data-act="unthread" data-i="${i}">Remove</button></span></div>`;
  });
  const ids = new Set(notes.map((x) => x.id).filter(Boolean));
  let nts = "";
  visibleNotes(notes).forEach((row) => {
    const x = row.note, i = row.i;
    const h = x.house || "none";
    const rel = x.on && ids.has(x.on) && x.rel ? "↳ " + x.rel : (x.classification || "note");
    const ro = noteIsLegacy(x);
    if (ro) {
      nts += `<div class="cab-edit-row rv-note h-${h}">${cabMark(h)}<div class="rv-nk">${houseName(h) ? `<span class="rv-nh">${houseName(h)}</span> · ` : ""}${esc(rel)}</div><div class="rv-nt">${esc(x.title || "note")}</div>${x.body ? `<div class="rv-nb">${esc(x.body)}</div>` : ""}</div>`;
      return;
    }
    nts += `<div class="cab-edit-row cab-note-row h-${h}">${cabMark(h)}<span class="rv-k">${esc(rel)}</span>`
      + `<input class="cab-in" data-act="ntitle" data-i="${i}" value="${esc(x.title || "")}" aria-label="Note title">`
      + `<textarea class="cab-in cab-nbody" data-act="nbody" data-i="${i}" rows="2" aria-label="Note text">${esc(x.body || "")}</textarea>`
      + `<button type="button" class="tiny" data-act="unnote" data-i="${i}">Remove</button></div>`;
  });
  const tm = tps.map((t) => `<span class="rv-stamp h-tps">${cabMark("tps")}<b>${esc(t.title || "stamp")}</b>`
    + `<small>${esc(when(t.at))}${t.grain ? " · " + esc(t.grain) : ""}</small></span>`).join("");
  const n = cabSecCounts(v);
  return `<div class="cab-stale" id="cabstale" hidden></div><div class="cab-edit">`
    + cabSec("crates", "Linked Crates", crates, crateAddBtn(), "rv-col", "", n.crates)
    + cabSec("meta", "Cabinet meta", fields, "", "rv-row", cabAddMetaHTML(v), n.meta)
    + cabSec("tags", "Cabinet tags and threads", tags, "", "rv-row", cabAddTagsHTML(), n.tags)
    + cabSec("notes", "Cabinet notes", nts, "", "rv-notes", cabAddNotesHTML(v), n.notes)
    + cabSec("stamps", "Stamps", tm, "", "rv-row rv-stamps", "", n.stamps)
    + `</div><div class="led-sub">${esc(v.path || "")}</div>`;
}

function readFieldInputsIntoView() {
  if (!st.cab || !st.cab.view) return;
  document.querySelectorAll("[data-act=flabel], [data-act=fval]").forEach((el) => {
    const h = el.dataset.h, i = +el.dataset.i;
    const arr = fieldsOf(st.cab.view, h);
    if (!arr[i]) return;
    if (el.dataset.act === "flabel") arr[i].label = el.value;
    else if (el.type === "checkbox") arr[i].value = el.checked;
    else arr[i].value = el.value;
  });
  document.querySelectorAll("[data-act=addchip]").forEach((el) => {
    const raw = (el.value || "").trim();
    if (!raw) return;
    const h = el.dataset.h, i = +el.dataset.i;
    const arr = fieldsOf(st.cab.view, h);
    if (!arr[i]) return;
    const parts = splitFieldChips(arr[i].value);
    raw.split(",").map((s) => s.trim()).filter(Boolean).forEach((p) => parts.push(p));
    arr[i].value = joinFieldChips(parts);
    el.value = "";
  });
  document.querySelectorAll("[data-act=ntitle], [data-act=nbody]").forEach((el) => {
    const i = +el.dataset.i;
    const notes = st.cab.view.notes || [];
    if (!notes[i]) return;
    if (el.dataset.act === "ntitle") notes[i].title = el.value;
    else notes[i].body = el.value;
  });
  document.querySelectorAll("[data-act=tfrom], [data-act=trel], [data-act=tto]").forEach((el) => {
    const i = +el.dataset.i;
    const cu = st.cab.view.cu || (st.cab.view.cu = {});
    if (!cu.threads || !cu.threads[i]) return;
    if (el.dataset.act === "tfrom") cu.threads[i].from = el.value;
    else if (el.dataset.act === "trel") cu.threads[i].rel = el.value;
    else cu.threads[i].to = el.value;
  });
  flushAddPinIntoView();
}
function bindCabFolds(root) {
  if (!root) return;
  root.querySelectorAll("[data-fold-tog]").forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = b.getAttribute("data-fold-tog") || "";
      if (!/^(crates|meta|tags|notes|stamps)$/.test(id)) return;
      const fold = b.closest(".cab-fold");
      if (!fold) return;
      const open = !fold.classList.contains("open");
      fold.classList.toggle("open", open);
      b.setAttribute("aria-expanded", open ? "true" : "false");
      const chev = b.querySelector(".chev");
      if (chev) chev.textContent = open ? "▾" : "▸";
      try { localStorage.setItem("dbx.cabfold." + id, open ? "1" : "0"); } catch (err) {}
    };
  });
}

async function cabUnpinLeaf(leaf) {
  if (!leaf || !st.cab || !st.cab.view) return false;
  const key = cabTagKey(leaf);
  if (!key) return false;
  if (headerTagList(st.cab.view).some((t) => cabTagKey(t) === key)) return false;
  readFieldInputsIntoView();
  const cu = st.cab.view.cu || (st.cab.view.cu = {});
  const before = (cu.pins || []).length;
  cu.pins = (cu.pins || []).filter((p) => cabTagKey(p.leaf || p.id) !== key);
  if (cu.pins.length === before) return false;
  st.cab.err = "";
  st.cabAddFocus = "pin";
  await cabCommit();
  return true;
}
function bindCabChipTray(root) {
  if (!root) return;
  const tray = root.querySelector("[data-cab-tray]");
  if (!tray) return;
  const input = tray.querySelector("#addpin");
  const clearArm = () => {
    tray.querySelectorAll(".cab-chip.is-armed").forEach((c) => c.classList.remove("is-armed"));
  };
  const lastPin = () => {
    const pins = tray.querySelectorAll(".cab-chip.is-pin");
    return pins.length ? pins[pins.length - 1] : null;
  };
  const commitPins = async () => {
    if (!st.cab || !st.cab.view) return false;
    const raw = input ? String(input.value || "") : "";
    const words = splitChipWords(raw).map(tagSlug).filter(Boolean);
    if (!String(raw).trim() && !words.length) return false;
    if (!words.length) {
      if (input) input.value = "";
      if (st.cab) st.cab.err = "a pin needs a word";
      paintCabChrome();
      if (input) input.focus();
      return false;
    }
    if (input) input.value = "";
    readFieldInputsIntoView();
    const out = applyPinWords(st.cab.view, words);
    if (out.dupes.length) flashChipKeys(out.dupes);
    if (!out.added.length) {
      if (st.cab) st.cab.err = "already there";
      paintCabChrome();
      if (input) input.focus();
      return false;
    }
    st.cab.err = "";
    st.cabAddFocus = "pin";
    await cabCommit();
    return true;
  };
  tray.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("[data-act=unpin]")) return;
    if (input && e.target !== input) input.focus();
  });
  if (input) {
    input.addEventListener("input", clearArm);
    input.addEventListener("keydown", (e) => {
      const armed = !!(lastPin() && lastPin().classList.contains("is-armed"));
      const action = chipInputKeyAction(input.value, armed, e, !!lastPin());
      if (action === "ignore") return;
      e.preventDefault();
      if (action === "disarm") { clearArm(); return; }
      if (action === "add") { clearArm(); commitPins(); return; }
      if (action === "arm") {
        clearArm();
        const pin = lastPin();
        if (pin) {
          pin.classList.add("is-armed");
          if (pin.scrollIntoView) pin.scrollIntoView({ block: "nearest" });
        }
        return;
      }
      if (action === "remove") {
        const pin = tray.querySelector(".cab-chip.is-pin.is-armed") || lastPin();
        const leaf = pin && pin.getAttribute("data-leaf");
        clearArm();
        if (leaf) cabUnpinLeaf(leaf);
      }
    });
    input.addEventListener("paste", (e) => {
      if (isImeEvent(e)) return;
      const text = (e.clipboardData && e.clipboardData.getData("text")) || "";
      if (!text || text.indexOf(",") < 0) return;
      e.preventDefault();
      const start = input.selectionStart || 0;
      const end = input.selectionEnd || 0;
      input.value = input.value.slice(0, start) + text + input.value.slice(end);
      clearArm();
      commitPins();
    });
  }
  tray.querySelectorAll(".cab-chip.is-pin").forEach((chip) => {
    chip.addEventListener("keydown", (e) => {
      if (isImeEvent(e)) return;
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      e.preventDefault();
      const leaf = chip.getAttribute("data-leaf");
      if (leaf) cabUnpinLeaf(leaf);
    });
  });
}

function bindCabinet() {
  const root = document.querySelector(".pc .cab-body");
  if (!root) return;
  paintCabChrome();
  bindXlPick(root);
  bindCabSwap(root);
  bindCabFolds(root);
  root.querySelectorAll(".led-tab").forEach((b) => {
    b.onclick = () => { readFieldInputsIntoView(); st.tab = b.dataset.tab; drawCard(); };
  });
  root.addEventListener("input", (e) => {
    if (e.target && e.target.closest && e.target.closest(".cab-add, .cab-fold.is-editing")) return;
    if (e.target && e.target.closest && e.target.closest(".cab-body")) markCabDirty();
  });
  const onFieldCommit = async (el) => {
    if (!el || !el.dataset || (el.dataset.act !== "flabel" && el.dataset.act !== "fval")) return;
    readFieldInputsIntoView();
    if (st.cabEdit) { markCabDirty(); return; }
    await saveAllCab();
  };
  root.querySelectorAll("[data-act=flabel], [data-act=fval]").forEach((el) => {
    if (el.type === "checkbox") el.addEventListener("change", () => onFieldCommit(el));
    else el.addEventListener("change", () => onFieldCommit(el));
  });
  const commitChipAdd = async (el) => {
    if (!el || el.dataset.act !== "addchip") return;
    readFieldInputsIntoView();
    if (st.cab) st.cab.err = "";
    await cabCommit();
  };
  root.querySelectorAll("[data-act=addchip]").forEach((el) => {
    el.addEventListener("keydown", (e) => {
      if (isImeEvent(e)) return;
      if (e.key !== "Enter" && e.key !== ",") return;
      e.preventDefault();
      commitChipAdd(el);
    });
  });
  root.querySelectorAll("[data-act=unchip]").forEach((b) => {
    b.onclick = async () => {
      readFieldInputsIntoView();
      const h = b.dataset.h, i = +b.dataset.i, j = +b.dataset.j;
      const arr = fieldsOf(st.cab.view, h);
      if (!arr[i]) return;
      const parts = splitFieldChips(arr[i].value);
      if (j < 0 || j >= parts.length) return;
      parts.splice(j, 1);
      arr[i].value = joinFieldChips(parts);
      if (st.cab) st.cab.err = "";
      await cabCommit();
    };
  });
  root.querySelectorAll("[data-act=unfield]").forEach((b) => {
    b.onclick = async () => {
      readFieldInputsIntoView();
      const h = b.dataset.h, i = +b.dataset.i;
      const arr = fieldsOf(st.cab.view, h);
      if (!arr[i]) return;
      const removed = clone(arr[i]);
      arr.splice(i, 1);
      if (st.cab) {
        st.cab.err = "";
        st.cab.undo = {
          msg: "Removed field “" + (removed.label || "untitled") + "”",
          restore: async () => {
            const now = fieldsOf(st.cab.view, h);
            now.splice(Math.min(i, now.length), 0, removed);
            st.cab.undo = null;
            st.cab.err = "";
            await cabCommit();
          }
        };
      }
      await cabCommit();
    };
  });
  const commitAddField = async () => {
    readFieldInputsIntoView();
    const houseRaw = (st.cabGuess && st.cabGuess.meta) || (($("addfhouse") && $("addfhouse").value) || "io");
    const house = (houseRaw === "io" || houseRaw === "cu" || houseRaw === "ab" || houseRaw === "dx") ? houseRaw : "io";
    const type = ($("addftype") && $("addftype").value) || "input";
    const label = (($("addflabel") && $("addflabel").value) || "").trim();
    if (!label) { if (st.cab) st.cab.err = "a field needs a label"; paintCabChrome(); return false; }
    let value = ($("addfval") && $("addfval").value) || "";
    if (type === "bool") value = /^(1|true|yes)$/i.test(String(value));
    fieldsOf(st.cab.view, house).push({ type, label, value: type === "bool" ? !!value : value });
    st.cab.err = "";
    st.cabAddFocus = "field";
    await cabCommit();
    return true;
  };
  const unpinLeaf = cabUnpinLeaf;
  root.querySelectorAll("[data-act=unpin]").forEach((b) => {
    b.onclick = (e) => { if (e && e.preventDefault) e.preventDefault(); if (e && e.stopPropagation) e.stopPropagation(); unpinLeaf(b.dataset.leaf); };
  });
  const onThreadCommit = async (el) => {
    if (!el || !el.dataset || !/^t(from|rel|to)$/.test(el.dataset.act || "")) return;
    readFieldInputsIntoView();
    if (st.cabEdit) { markCabDirty(); return; }
    await saveAllCab();
  };
  root.querySelectorAll("[data-act=tfrom], [data-act=trel], [data-act=tto]").forEach((el) => {
    el.addEventListener("change", () => onThreadCommit(el));
  });
  root.querySelectorAll("[data-act=unthread]").forEach((b) => {
    b.onclick = async () => {
      readFieldInputsIntoView();
      const cu = st.cab.view.cu || (st.cab.view.cu = {});
      const i = +b.dataset.i;
      if (!cu.threads || !cu.threads[i]) return;
      cu.threads.splice(i, 1);
      st.cab.err = "";
      await cabCommit();
    };
  });
  const commitAddThr = async () => {
    readFieldInputsIntoView();
    const from = (($("addfrom") && $("addfrom").value) || "").trim();
    let rel = (($("addrel") && $("addrel").value) || "").trim();
    const to = (($("addto") && $("addto").value) || "").trim();
    if (!from || !to) { if (st.cab) st.cab.err = "a thread needs a from and a to"; paintCabChrome(); return false; }
    if (!rel) rel = "is";
    const cu = st.cab.view.cu || (st.cab.view.cu = {});
    if (!cu.threads) cu.threads = [];
    cu.threads.push({ id: "", at: Math.floor(Date.now() / 1000), from, rel, to });
    st.cab.err = "";
    st.cabAddFocus = "thread";
    await cabCommit();
    return true;
  };
  const saveNoteAt = async (i) => {
    readFieldInputsIntoView();
    const n = (st.cab.view.notes || [])[i];
    if (!n || !(n.title || "").trim()) { if (st.cab) st.cab.err = "a note needs a title"; paintCabChrome(); return; }
    st.cab.err = "";
    await cabCommit();
  };
  root.querySelectorAll("[data-act=savenote]").forEach((b) => { b.onclick = () => saveNoteAt(+b.dataset.i); });
  root.querySelectorAll("[data-act=unnote]").forEach((b) => {
    b.onclick = async () => {
      readFieldInputsIntoView();
      const i = +b.dataset.i;
      const notes = st.cab.view.notes || [];
      const n = notes[i];
      if (!n || n.old || (n.id && String(n.id).indexOf("old-") === 0)) return;
      const removed = clone(n);
      notes.splice(i, 1);
      if (st.cab) {
        st.cab.err = "";
        st.cab.undo = {
          msg: "Removed note “" + (removed.title || "untitled") + "”",
          restore: async () => {
            const arr = st.cab.view.notes || (st.cab.view.notes = []);
            arr.splice(Math.min(i, arr.length), 0, {
              house: removed.house || "io", title: removed.title || "",
              body: removed.body || "", classification: removed.classification || ""
            });
            st.cab.undo = null;
            st.cab.err = "";
            await cabCommit();
          }
        };
      }
      await cabCommit({ syncNotes: true });
    };
  });
  const commitAddNote = async () => {
    readFieldInputsIntoView();
    const houseRaw = (st.cabGuess && st.cabGuess.notes) || (($("addnhouse") && $("addnhouse").value) || "ab");
    const house = (houseRaw === "io" || houseRaw === "cu" || houseRaw === "ab" || houseRaw === "dx" || houseRaw === "tps") ? houseRaw : "ab";
    const title = (($("addntitle") && $("addntitle").value) || "").trim();
    const body = ($("addnbody") && $("addnbody").value) || "";
    if (!title) { if (st.cab) st.cab.err = "a note needs a title"; paintCabChrome(); return false; }
    if (!st.cab.view.notes) st.cab.view.notes = [];
    st.cab.view.notes.push({ house, title, body });
    st.cab.err = "";
    st.cabAddFocus = "note";
    await cabCommit();
    return true;
  };
  bindAddForms(root, { field: commitAddField, thread: commitAddThr, note: commitAddNote });
  bindCabChipTray(root);
}

/* DBX_VIEWEDIT 20261112: the cabinet has two sides. Committed (default) = read-only chips, lines, note cards and stamps.
   Edit = the inputs and add rows; changes are staged in st.cab.view and written by Done through saveAllCab
   (same 409 / Reload / pick-yours-or-theirs path). Cancel drops the staged edits and re-reads the crate. */
/* DBX_METACRATE 20261126: a Cabinet meta value can be a crate reference. It is stored in meta.yaml as the
   plain id string (crate.HEX), one per comma item, and never touches cu-tags.yaml or Linked Crates. The
   step-7 parser reads a typed or pasted id; a known id is saved as crate.HEX and reads back as a title chip
   that opens the card; an unknown id stays plain text with a quiet note. Nothing here mints a crate. */
function metaCrateKnown(id) {
  return (id && (st.xidx || []).find((r) => r.crate === id)) || null;
}
function metaCrateNorm(type, text) {
  const raw = String(text == null ? "" : text);
  if ((type || "input") !== "input" || !raw.trim()) return raw;
  let changed = false;
  const parts = raw.split(",").map((p) => {
    const id = xlExtract(p);
    if (!id || !metaCrateKnown(id) || p.trim() === id) return p.trim();
    changed = true;
    return id;
  });
  return changed ? joinFieldChips(parts) : raw;
}
function metaCrateIds(type, text) {
  if ((type || "input") !== "input") return [];
  return String(text == null ? "" : text).split(",").map((p) => xlExtract(p)).filter(Boolean);
}
function metaCrateChipHTML(id) {
  const row = metaCrateKnown(id);
  if (!row) return "";
  return crateLocHTML(crateLocFromRow(row, id), { chip: true, lead: ico("link") });
}
function metaCrateValHTML(part) {
  /* DBX_META_WIKI 20261213: a value written [[Title]] reads like a thread's red link: the card with that title once
     one exists, a red link until then (same crate index lookup). */
  if (xlWiki(part)) return crateLocHTML(crateRowOf(part), { chip: true, lead: ico("link") });
  const id = xlNorm(part);
  return id ? metaCrateChipHTML(id) : "";
}
function metaCratePreviewHTML(type, text) {
  const ids = metaCrateIds(type, text);
  if (!ids.length) return "";
  let miss = false;
  const chips = ids.map((id) => {
    const row = metaCrateKnown(id);
    if (!row) { miss = true; return ""; }
    return `<span class="cab-lchip">${crateLocHTML(crateLocFromRow(row, id), { lead: ico("link"), plain: true })}</span>`;
  }).join("");
  const note = miss ? `<span class="cab-lmiss">no crate with that id${chips ? " (that one saves as text)" : "; saves as text"}</span>` : (metaCrateNorm(type, text) !== String(text == null ? "" : text) ? `<span class="cab-lhint">Enter saves the crate id</span>` : "");
  return `<div class="cab-lprev-row">${chips}${note}</div>`;
}
function metaCratePrevBox(h, i, f) {
  const typ = (f && f.type) || "input";
  if (typ !== "input") return "";
  return `<div class="cab-mprev" data-mprev="${h}:${i}" aria-live="polite">${metaCratePreviewHTML(typ, metaFieldText(f))}</div>`;
}
async function metaCrateReady(type, text) {
  const ids = metaCrateIds(type, text);
  if (ids.some((id) => !metaCrateKnown(id)) && Date.now() - (st.xidxAt || 0) > 3000) {
    try { await loadXidx(true); } catch (e) { /* stays text */ }
  }
}
function metaCratePaint(box, type, text) {
  if (!box) return;
  box.innerHTML = metaCratePreviewHTML(type, text);
  const ids = metaCrateIds(type, text);
  if (ids.some((id) => !metaCrateKnown(id)) && Date.now() - (st.xidxAt || 0) > 3000) {
    loadXidx(true).then((did) => { if (did && box.isConnected) box.innerHTML = metaCratePreviewHTML(type, text); });
  }
}
function bindMetaCrate(fold) {
  if (!fold || !secOn("meta")) return;
  fold.querySelectorAll('input[data-sf="val"]').forEach((el) => {
    const box = fold.querySelector(`[data-mprev="${el.dataset.h}:${el.dataset.i}"]`);
    if (!box) return;
    el.addEventListener("input", () => metaCratePaint(box, "input", el.value));
  });
  const val = fold.querySelector("#secaddval"), kind = fold.querySelector("#secaddkind"), box = fold.querySelector("#secaddmprev");
  if (val && box) {
    const typ = () => String((kind && kind.value) || "io|input").split("|")[1] || "input";
    const paint = () => metaCratePaint(box, typ(), val.value);
    val.addEventListener("input", paint);
    if (kind) kind.addEventListener("change", paint);
    paint();
  }
}
function rvFieldValue(f) {
  const typ = (f && f.type) || "input";
  const v = f ? f.value : "";
  if (typeof luxFieldValue === "function" && (typ === "input" || typ === "textbox")) { const lx = luxFieldValue(f); if (lx) return lx; }
  if (typ === "bool") return v ? "yes" : "no";
  if (typ === "time") { const w = String(v == null ? "" : when(v)); return w ? esc(w) : ""; }
  if (typ === "input") {
    const parts = splitFieldChips(v);
    if (parts.length > 1) return parts.map((p) => metaCrateValHTML(p) || `<span class="rv-sub">${esc(p)}</span>`).join("");
    if (parts.length === 1 && metaCrateValHTML(parts[0])) return metaCrateValHTML(parts[0]);
  }
  return esc(ledVal(v));
}
/* DBX_SECTIONS 20261126: per-section edit. Step 5 wires Cabinet meta only; the other folds keep Edit all.
   Every Enter or commit is one small save: the last saved state plus one operation, through /api/cabinets
   with meta_sig. On a 409 it rebases once with mergeList and retries; only a real clash shows a Yours /
   Theirs picker inside the section. Meta never sends tps, so stamps (and the created stamp) are untouched. */
function metaFieldText(f) {
  const v = f ? f.value : null;
  if (v == null) return "";
  if (Array.isArray(v)) return v.map((x) => String(x == null ? "" : x)).join(", ");
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "object") return ledVal(v);
  return String(v);
}
function metaOpFind(list, op) {
  const arr = list || [];
  if (!op || !op.key) return -1;
  const at = op.at == null ? -1 : +op.at;
  if (at >= 0 && at < arr.length && fieldKey(arr[at]) === op.key) return at;
  return arr.findIndex((f) => fieldKey(f) === op.key);
}
function applyMetaOp(list, op) {
  const arr = clone(list || []) || [];
  if (!op) return arr;
  if (op.t === "add") {
    const at = op.at == null ? arr.length : Math.max(0, Math.min(+op.at, arr.length));
    arr.splice(at, 0, clone(op.field));
    return arr;
  }
  const i = metaOpFind(arr, op);
  if (i < 0) return arr;
  if (op.t === "del") arr.splice(i, 1);
  else if (op.t === "set") arr[i] = clone(op.to);
  return arr;
}
function metaOpCheck(list, op) {
  const arr = list || [];
  if (!op || !/^(add|del|set)$/.test(op.t || "")) return "skip";
  if (op.t === "add") return arr.some((f) => fieldKey(f) === fieldKey(op.field)) ? "dupe" : "";
  const i = metaOpFind(arr, op);
  if (op.t === "del") return i < 0 ? "skip" : "";
  if (i < 0) return arr.some((f) => sameVal(f, op.to)) ? "skip" : "gone";
  if (sameVal(arr[i], op.to)) return "skip";
  const k = fieldKey(op.to);
  if (k !== op.key && arr.some((f, j) => j !== i && fieldKey(f) === k)) return "dupe";
  return "";
}
function invertMetaOp(op) {
  if (!op) return null;
  if (op.t === "add") return { t: "del", h: op.h, key: fieldKey(op.field), at: op.at, field: clone(op.field) };
  if (op.t === "del") return { t: "add", h: op.h, field: clone(op.field), at: op.at };
  if (op.t === "set") return { t: "set", h: op.h, key: fieldKey(op.to), at: op.at, from: clone(op.to), to: clone(op.from) };
  return null;
}
function metaOpLabel(op) {
  if (!op) return "";
  const f = op.t === "set" ? op.to : op.field;
  const name = "“" + String((f && f.label) || "field") + "”";
  if (op.t === "add") return "Added " + name;
  if (op.t === "del") return "Removed " + name;
  return "Saved " + name;
}
function metaFieldsBody(h, fields, sig, d, p) {
  const body = { d, p, meta_sig: sig == null ? "" : sig };
  if (h === "cu") body.cu = { fields: fields || [] };
  else body[h] = { fields: fields || [] };
  return body;
}
function metaOpBody(baseView, op, sig, d, p) {
  return metaFieldsBody(op.h, applyMetaOp(fieldList(baseView, op.h), op), sig, d, p);
}
function metaRebase(baseView, op, freshView) {
  const baseArr = fieldList(baseView, op.h);
  const clashes = [];
  const merged = mergeList(baseArr, applyMetaOp(baseArr, op), fieldList(freshView, op.h), fieldKey, "field", op.h, clashes);
  return { h: op.h, merged, clashes };
}
function applyFieldPicks(list, clashes) {
  const out = clone(list || []) || [];
  (clashes || []).forEach((c) => {
    const side = c.pick === "theirs" ? c.theirs : c.yours;
    const i = out.findIndex((f) => fieldKey(f) === c.key);
    if (side == null) { if (i >= 0) out.splice(i, 1); return; }
    if (i >= 0) out[i] = clone(side);
    else out.push(clone(side));
  });
  return out;
}
function metaEditedField(from, label, raw, checked) {
  const to = clone(from || {}) || {};
  to.label = String(label == null ? "" : label).trim();
  if ((to.type || "input") === "bool") to.value = !!checked;
  else if (metaFieldText(from) !== String(raw == null ? "" : raw)) to.value = String(raw == null ? "" : raw);
  return to;
}
/* WWW_HOUSES 20261213: new meta fields are always a line, in one of the four field houses. TPS keeps stamps only.
   Old text / yes-or-no / when fields on existing cards still read and edit with their own control. */
function metaKindOptions(pick) {
  const h0 = String(pick || "").split("|")[0];
  return ["io", "cu", "ab", "dx"].map((h) => `<option value="${h}|input"${h === h0 ? " selected" : ""}>${houseLetter(h)} · ${houseName(h)}</option>`).join("");
}
function secOn(id) { return !!(st.secEdit && st.secEdit[id]); }
function cabSecBtnHTML(id, title, editing) {
  if (!st.cab || st.cabEdit) return "";
  if (editing) return `<button type="button" class="ico-btn cab-sec-btn is-done" data-sec-btn="${esc(id)}" data-tip="Done" aria-label="Done editing ${esc(title)}" aria-controls="cabsec-${esc(id)}">${ico("check")}</button>`;
  return `<button type="button" class="ico-btn cab-sec-btn" data-sec-btn="${esc(id)}" data-tip="Edit ${esc(title)}" aria-label="Edit ${esc(title)}" aria-controls="cabsec-${esc(id)}">${ico("pencil")}</button>`;
}
function cabSecNoteHTML(id) {
  const n = st.secNote && st.secNote[id];
  if (!n || !n.msg) return "";
  const err = n.kind === "err";
  return `<div class="cab-sec-note${err ? " is-err" : ""}" role="${err ? "alert" : "status"}" aria-live="${err ? "assertive" : "polite"}" aria-atomic="true"><span>${esc(n.msg)}</span>`
    + (n.inv ? `<button type="button" class="cab-sec-undo" aria-label="Undo: ${esc(n.msg)}" data-sec-undo="${esc(id)}">Undo</button>` : "") + `</div>`;
}
function cabMetaClashHTML() {
  const c = st.secClash && st.secClash.meta;
  if (!c || !(c.clashes || []).length) return "";
  const side = (x) => (x == null ? "removed" : "“" + esc(metaFieldText(x) || "blank") + "”");
  const rows = c.clashes.map((x, i) => `<div class="cab-sec-pick" data-sec-clash="${i}" role="group" aria-label="${esc(x.label || "field")}: yours or theirs"><span class="cab-sec-pick-k">${esc(x.label || "field")}</span>`
    + `<button type="button" data-side="yours" aria-pressed="${x.pick === "yours" ? "true" : "false"}">Yours ${side(x.yours)}</button>`
    + `<button type="button" data-side="theirs" aria-pressed="${x.pick === "theirs" ? "true" : "false"}">Theirs ${side(x.theirs)}</button></div>`).join("");
  return `<div class="cab-sec-clash" role="group" aria-label="Cabinet meta changed elsewhere"><p>Changed elsewhere while this was saving. Pick yours or theirs:</p>${rows}`
    + `<div class="cab-sec-clash-acts"><button type="button" class="go" data-sec-clash-save="meta">Save picks</button>`
    + `<button type="button" data-sec-clash-drop="meta">Keep theirs</button></div></div>`;
}
function cabMetaReadRowsHTML(v, hint) {
  let fields = "";
  for (const [k, x] of Object.entries((v && v.headers) || {})) {
    if (k === "title" || k === "tags" || k === "tag") continue;
    const val = ledVal(x);
    if (val === "") continue;
    fields += `<span class="rv-f h-none"><span class="cab-mark" aria-hidden="true"></span><span class="rv-k">${esc(k)}</span><span class="rv-v">${esc(val)}</span></span>`;
  }
  for (const h of ["io", "cu", "ab", "dx"]) {
    fieldList(v, h).forEach((f, i) => {
      if (!f || (!f.label && (f.value == null || f.value === ""))) return;
      const val = rvFieldValue(f);
      const long = (f.type === "textbox") || String(ledVal(f.value)).length > 60;
      fields += `<span class="rv-f h-${h}${long ? " rv-long" : ""}" data-ed="f" data-h="${h}" data-i="${i}"${hint}>`
        + `${cabMark(h)}<span class="rv-k">${esc(f.label || "untitled")}</span>`
        + `<span class="rv-v${val ? "" : " empty"}">${val || "—"}</span></span>`;
    });
  }
  return fields + incomingMetaHTML();
}
function metaValueControl(h, i, f) {
  const at = `data-sf="val" data-h="${h}" data-i="${i}"`;
  const typ = (f && f.type) || "input";
  const name = esc((f && f.label) || "field");
  if (typ === "bool") {
    const on = f.value === true || /^(1|true|yes)$/i.test(String(f.value));
    return `<label class="cab-gcheck"><input type="checkbox" ${at}${on ? " checked" : ""} aria-label="${name}"><span>yes</span></label>`;
  }
  if (typ === "textbox") return `<textarea class="cab-gin" ${at} rows="2" aria-label="Value of ${name}">${esc(metaFieldText(f))}</textarea>`;
  return `<input class="cab-gin" ${at} type="text" value="${esc(metaFieldText(f))}" aria-label="Value of ${name}" autocomplete="off" list="dbxsv">`;
}
function cabMetaEditRowsHTML(v) {
  let rows = "";
  for (const [k, x] of Object.entries((v && v.headers) || {})) {
    if (k === "title" || k === "tags" || k === "tag") continue;
    const val = ledVal(x);
    if (val === "") continue;
    rows += `<div class="cab-srow is-ro h-none" data-tip="From the page header; edit the page to change it"><span class="cab-mark" aria-hidden="true"></span>`
      + `<span class="cab-srow-k">${esc(k)}</span><span class="cab-srow-v">${esc(val)}</span><span></span></div>`;
  }
  for (const h of ["io", "cu", "ab", "dx"]) {
    fieldList(v, h).forEach((f, i) => {
      if (!f) return;
      const draft = st.metaRefused && st.metaRefused[h + "\n" + fieldKey(f)];
      if (draft) f = draft.to;
      const lab = f.label || "";
      rows += `<div class="cab-srow h-${h}" data-h="${h}" data-i="${i}">${cabMark(h)}`
        + `<input class="cab-gin is-key" data-sf="lab" data-h="${h}" data-i="${i}" type="text" value="${esc(lab)}" aria-label="Field label" autocomplete="off" list="dbxsl-${h}">`
        + metaValueControl(h, i, f)
        + `<button type="button" class="ico-btn cab-sx" data-sx="1" data-h="${h}" data-i="${i}" data-tip="Remove" aria-label="Remove field ${esc(lab || "untitled")}">${ico("x")}</button></div>`
        + metaCratePrevBox(h, i, f);
    });
  }
  return rows;
}
function cabMetaAddHTML(v) {
  const a = st.secAdd && st.secAdd.meta;
  if (!a) return `<button type="button" class="cab-ghost" data-sec-add="meta">${ico("plus")}<span>Add field</span></button>`;
  const items = [];
  ["io", "cu", "ab", "dx"].forEach((h) => fieldList(v, h).forEach(() => items.push({ house: h })));
  const pick = a.pick || ((guessHouse("meta", items) || "io") + "|input");
  return `<form class="cab-addrow cab-gadd" data-add="secfield" autocomplete="off">`
    + `<select class="cab-pill" id="secaddkind" aria-label="House">${metaKindOptions(pick)}</select>`
    + `<input class="cab-gin is-key" id="secaddlab" type="text" placeholder="label" value="${esc(a.lab || "")}" aria-label="New field label" autocomplete="off" list="dbxsl-${esc(String(pick).split("|")[0])}">`
    + `<input class="cab-gin" id="secaddval" type="text" placeholder="value" value="${esc(a.val || "")}" aria-label="New field value" autocomplete="off" list="dbxsv">`
    + `<button type="submit" class="ico-btn cab-sx is-add" data-tip="Add field" aria-label="Add field">${ico("plus")}</button></form>`
    + `<div class="cab-mprev" id="secaddmprev" aria-live="polite"></div>`;
}
function cabMetaSecHTML(v, count) {
  v = v || {};
  const n = typeof count === "number" ? count : cabSecCounts(v).meta;
  const editing = secOn("meta") && !!st.cab && !st.cabEdit;
  const btn = cabSecBtnHTML("meta", "Cabinet meta", editing);
  if (!editing) {
    const after = cabSecNoteHTML("meta");
    return cabSec("meta", "Cabinet meta", cabMetaReadRowsHTML(v, ' data-tip="Double-click to edit"'), btn, "rv-row", after, n);
  }
  const rows = cabMetaEditRowsHTML(v);
  const tail = cabMetaClashHTML() + `<div class="cab-srows-add">${cabMetaAddHTML(v)}</div>` + cabSecNoteHTML("meta");
  return cabSec("meta", "Cabinet meta", rows, btn, "cab-srows", tail, n, " is-editing");
}
function secState() {
  st.secEdit = st.secEdit || {};
  st.secAdd = st.secAdd || {};
  st.secNote = st.secNote || {};
  st.secClash = st.secClash || {};
}
function secReset() {
  st.metaRefused = {};
  st.secEdit = {};
  st.secAdd = {};
  st.secNote = {};
  st.secClash = {};
}
function secNoteSet(id, msg, kind) {
  secState();
  st.secNote[id] = msg ? { msg, kind: kind || "ok", inv: null } : null;
  secNoteFade(id);
}
/* DBX_RAIL 20261213: "Saved … / Undo" fades by itself (6 s); errors stay until the next action. */
const SEC_NOTE_MS = 6000;
function secNoteFade(id) {
  const n = st.secNote && st.secNote[id];
  if (!n || n.kind === "err") return;
  setTimeout(() => {
    if (!st.secNote || st.secNote[id] !== n) return;
    st.secNote[id] = null;
    document.querySelectorAll(`.cab-fold[data-fold="${id}"] .cab-sec-note`).forEach((el) => el.remove());
  }, SEC_NOTE_MS);
}
function secEnqueue(id, fn) {
  secState();
  st.secPending = (st.secPending || 0) + 1;
  if (typeof reportDriveDirty === "function") reportDriveDirty();
  const run = (st.secQueue || Promise.resolve()).then(fn)
    .catch((err) => { secNoteSet(id, "could not save: " + ((err && err.message) || err), "err"); paintSection(id); return false; })
    .finally(() => {
      st.secPending = Math.max(0, (st.secPending || 1) - 1);
      if (typeof reportDriveDirty === "function") queueMicrotask(reportDriveDirty);
    });
  st.secQueue = run.then(() => true, () => true);
  return run;
}
function secSaved(id, j, op, opts, extra) {
  adoptCrate(j);
  if (id === "meta" && st.metaRefused) {
    if (op && op.h) delete st.metaRefused[op.h + "\n" + (op.key || fieldKey(op.field))];
    if (Object.keys(st.metaRefused).length) st.cab.dirty = true;
  }
  if (id !== "meta" && st.cab && st.metaRefused && Object.keys(st.metaRefused).length) st.cab.dirty = true;
  if (id === "meta" && typeof loadSuggest === "function") loadSuggest();
  secState();
  delete st.secClash[id];
  const label = id === "stamps" ? stampsOpLabel : id === "notes" ? notesOpLabel : id === "crates" ? linksOpLabel : id === "tags" ? tagsOpLabel : metaOpLabel;
  const invert = id === "stamps" ? invertStampsOp : id === "notes" ? invertNotesOp : id === "crates" ? invertLinksOp : id === "tags" ? invertTagsOp : invertMetaOp;
  const msg = (opts && opts.undo ? "Undone · " : "") + label(op) + (extra ? " · " + extra : "");
  st.secNote[id] = { msg, kind: "ok", inv: opts && opts.undo ? null : invert(op) };
  paintSection(id, opts && opts.focus);
  secNoteFade(id);
  return true;
}
async function sendMetaOp(op, opts) {
  opts = opts || {};
  secState();
  if (!st.cab || !st.cab.base || !st.cab.base.view || st.cabEdit) return false;
  if (st.secClash.meta) { secNoteSet("meta", "pick yours or theirs first", "err"); paintSection("meta", { clash: true }); return false; }
  const d = st.deck, p = cabPath();
  const same = () => st.deck === d && cabPath() === p && !!st.cab && !st.cabEdit;
  const base = st.cab.base.view;
  const chk = metaOpCheck(fieldList(base, op.h), op);
  if (chk === "skip") { if (opts.focus) paintSection("meta", opts.focus); return true; }
  if (chk) {
    secNoteSet("meta", chk === "dupe" ? "already there" : "that field is gone; nothing saved", "err");
    paintSection("meta", opts.focus);
    return false;
  }
  const j = await api("api/cabinets", metaOpBody(base, op, st.cab.meta_sig, d, p));
  if (!same()) return false;
  if (j.ok) return secSaved("meta", j, op, opts, "");
  if (j.refused && op.t === "set") {
    if (!st.metaRefusedScope || st.metaRefusedScope !== d + "\n" + p || !st.metaRefused) {
      st.metaRefused = {};
      st.metaRefusedScope = d + "\n" + p;
    }
    st.metaRefused[op.h + "\n" + op.key] = { from: clone(op.from), to: clone(op.to), error: j.error || "could not save" };
    st.cab.dirty = true;
    st.secEdit.meta = true;
    if (typeof reportDriveDirty === "function") reportDriveDirty();
  }
  if (!(j.status === 409 || j.stale)) { secNoteSet("meta", j.error || "could not save", "err"); paintSection("meta", opts.focus); return false; }
  const fresh = await api("api/crate?" + q({ d, p }));
  if (!same()) return false;
  if (!fresh.ok || !fresh.view) { secNoteSet("meta", fresh.error || "could not reload", "err"); paintSection("meta", opts.focus); return false; }
  const rb = metaRebase(base, op, fresh.view);
  adoptCrate(fresh);
  if (rb.clashes.length) {
    st.secClash.meta = { h: rb.h, merged: rb.merged, clashes: rb.clashes, op, opts };
    secNoteSet("meta", "", "");
    paintSection("meta", { clash: true });
    return false;
  }
  const j2 = await api("api/cabinets", metaFieldsBody(rb.h, rb.merged, fresh.meta_sig, d, p));
  if (!same()) return false;
  if (j2.ok) return secSaved("meta", j2, op, opts, "merged with a change from elsewhere");
  secNoteSet("meta", (j2.status === 409 || j2.stale) ? "it changed again elsewhere; nothing saved" : (j2.error || "could not save"), "err");
  paintSection("meta", opts.focus);
  return false;
}
async function saveMetaPicks() {
  secState();
  const c = st.secClash.meta;
  if (!c || !st.cab) return false;
  const d = st.deck, p = cabPath();
  const j = await api("api/cabinets", metaFieldsBody(c.h, applyFieldPicks(c.merged, c.clashes), st.cab.meta_sig, d, p));
  if (st.deck !== d || cabPath() !== p || !st.cab || st.cabEdit) return false;
  if (j.ok) return secSaved("meta", j, c.op, c.opts || {}, "your picks were saved");
  delete st.secClash.meta;
  if (j.status === 409 || j.stale) {
    const fresh = await api("api/crate?" + q({ d, p }));
    if (fresh.ok && fresh.view && st.deck === d && cabPath() === p) adoptCrate(fresh);
    secNoteSet("meta", "it changed again elsewhere; nothing saved, look it over", "err");
  } else secNoteSet("meta", j.error || "could not save", "err");
  paintSection("meta");
  return false;
}
function dropMetaPicks() {
  secState();
  delete st.secClash.meta;
  secNoteSet("meta", "kept theirs; your change was not saved", "ok");
  paintSection("meta");
}
function metaUndo() {
  const n = st.secNote && st.secNote.meta;
  if (!n || !n.inv) return;
  const inv = n.inv;
  n.inv = null;
  secEnqueue("meta", () => sendMetaOp(inv, { undo: true, focus: secOn("meta") ? { head: true } : null }));
}
function secOpen(id, focus) {
  if (!/^(meta|tags|crates|notes|stamps)$/.test(id) || !st.cab || st.cabEdit) return;
  if (id === "notes" && !notesChips()) return;
  if (st.cab.dirty || st.cab.stale || (st.cab.clashes || []).length) {
    st.cab.err = "save or reload the pending cabinet change first";
    paintCabChrome();
    return;
  }
  secState();
  st.secEdit[id] = true;
  try { localStorage.setItem("dbx.cabfold." + id, "1"); } catch (e) {}
  if (id === "tags") { paintSection(id, focus || { pin: true }); return; }
  if (id === "stamps") {
    if (!focus && !stampsList(st.cab.view).some((s) => !stampIsCreated(s))) { st.secAdd[id] = st.secAdd[id] || {}; focus = { sadd: true }; }
    paintSection(id, focus || { head: true });
    return;
  }
  if (id === "notes") {
    if (!focus && !notesLive(st.cab.view).length) { st.secAdd[id] = st.secAdd[id] || {}; focus = { nadd: true }; }
    paintSection(id, focus || { head: true });
    return;
  }
  if (id === "crates") {
    if (!focus && ownCrate()) st.secAdd[id] = st.secAdd[id] || {};
    paintSection(id, focus || (ownCrate() ? { ladd: true } : { head: true }));
    return;
  }
  const any = ["io", "cu", "ab", "dx"].some((h) => fieldList(st.cab.view, h).length);
  if (!focus && !any) { st.secAdd[id] = st.secAdd[id] || {}; focus = { add: true }; }
  paintSection(id, focus || { head: true });
}
async function secDone(id) {
  if (!secOn(id)) return;
  if (id === "tags") await tagsFlush();
  else if (id === "crates") await linksFlush();
  else if (id === "notes") await notesFlush();
  else if (id === "stamps") await stampsFlush();
  else {
    const lab = document.getElementById("secaddlab");
    if (lab && lab.value.trim()) await metaAddCommit();
    const act = document.activeElement;
    if (act && act.dataset && act.dataset.sf && act.closest && act.closest('.cab-fold[data-fold="meta"]')) metaRowCommit(act, null);
  }
  await (st.secQueue || Promise.resolve());
  if (st.secClash && st.secClash[id]) { paintSection(id, { clash: true }); return; }
  if (id === "meta" && st.metaRefused && Object.keys(st.metaRefused).length) {
    const rest = Object.values(st.metaRefused);
    secNoteSet("meta", rest[rest.length - 1].error, "err");
    paintSection(id);
    return;
  }
  delete st.secEdit[id];
  if (st.secAdd) delete st.secAdd[id];
  paintSection(id, { head: true });
}
function metaSavedField(h, i) {
  return (st.cab && st.cab.base && st.cab.base.view) ? fieldList(st.cab.base.view, h)[+i] : null;
}
function metaSavedText(el) {
  const f = metaSavedField(el.dataset.h, el.dataset.i);
  if (!f) return "";
  return el.dataset.sf === "lab" ? String(f.label || "") : metaFieldText(f);
}
function clearMetaRefused(h, f) {
  if (!st.metaRefused || !st.cab) return;
  const key = h + "\n" + fieldKey(f);
  if (!st.metaRefused[key]) return;
  const error = st.metaRefused[key].error;
  delete st.metaRefused[key];
  const rest = Object.values(st.metaRefused);
  if (!rest.length) {
    st.cab.dirty = false;
    if (st.secNote && st.secNote.meta && st.secNote.meta.msg === error) st.secNote.meta = null;
  } else secNoteSet("meta", rest[rest.length - 1].error, "err");
  paintSection("meta");
  if (typeof reportDriveDirty === "function") reportDriveDirty();
}
function metaRowCommit(el, focus) {
  if (!el || !el.dataset || !st.cab || !st.cab.base) return;
  const h = el.dataset.h, i = +el.dataset.i;
  const row = el.closest(".cab-srow");
  const from = metaSavedField(h, i);
  if (!row || !from) return;
  const lab = row.querySelector('[data-sf="lab"]'), val = row.querySelector('[data-sf="val"]');
  const box = !!(val && val.type === "checkbox");
  const to = metaEditedField(from, lab ? lab.value : from.label, val && !box ? metaCrateNorm(from.type, val.value) : metaFieldText(from), box ? val.checked : null);
  if (!to.label) { secNoteSet("meta", "a field needs a label", "err"); paintSection("meta", { h, i, part: "lab" }); return; }
  if (sameVal(to, from)) {
    clearMetaRefused(h, from);
    if (focus) secFocus(row.closest(".cab-fold"), focus, null);
    return;
  }
  const op = { t: "set", h, key: fieldKey(from), at: i, from: clone(from), to };
  secEnqueue("meta", () => sendMetaOp(op, { focus }));
}
function metaRemove(h, i, focus) {
  const from = metaSavedField(h, i);
  if (!from) return;
  secEnqueue("meta", () => sendMetaOp({ t: "del", h, key: fieldKey(from), at: +i, field: clone(from) }, { focus }));
}
async function metaAddCommit() {
  secState();
  if (!st.cab || !st.cab.base) return false;
  const a = st.secAdd.meta || (st.secAdd.meta = {});
  const kindEl = document.getElementById("secaddkind"), labEl = document.getElementById("secaddlab"), valEl = document.getElementById("secaddval");
  const [h0, t0] = String((kindEl && kindEl.value) || a.pick || "io|input").split("|");
  const h = /^(io|cu|ab|dx)$/.test(h0) ? h0 : "io";
  const type = /^(input|textbox|bool|time)$/.test(t0 || "") ? t0 : "input";
  const label = String((labEl && labEl.value) || "").trim();
  await metaCrateReady(type, valEl && valEl.value);
  const raw = metaCrateNorm(type, String((valEl && valEl.value) || ""));
  a.pick = h + "|" + type;
  a.lab = label;
  a.val = raw;
  if (!label) { secNoteSet("meta", "a field needs a label", "err"); paintSection("meta", { add: true }); return false; }
  const field = { type, label, value: type === "bool" ? /^(1|true|yes|y|on)$/i.test(raw.trim()) : raw };
  const list = fieldList(st.cab.base.view, h);
  if (list.some((f) => fieldKey(f) === fieldKey(field))) { secNoteSet("meta", "already there", "err"); paintSection("meta", { add: true }); return false; }
  a.lab = "";
  a.val = "";
  st.cabGuess = st.cabGuess || {};
  st.cabGuess.meta = h;
  const ok = await secEnqueue("meta", () => sendMetaOp({ t: "add", h, field, at: list.length }, { focus: { add: true } }));
  if (!ok && st.secAdd && st.secAdd.meta && !st.secAdd.meta.lab) {
    st.secAdd.meta.lab = label;
    st.secAdd.meta.val = raw;
    paintSection("meta", { add: true });
  }
  return ok;
}
function metaNextFocus(fold, el, removing) {
  const rows = Array.from(fold.querySelectorAll(".cab-srow[data-h]"));
  const row = el.closest(".cab-srow");
  const k = rows.indexOf(row);
  const part = (el.getAttribute && el.getAttribute("data-sf")) || "lab";
  const nx = k >= 0 ? rows[k + 1] : null;
  if (!nx) return removing && k > 0 ? { h: rows[k - 1].dataset.h, i: rows[k - 1].dataset.i, part } : { ghost: true };
  const sameHouse = row && nx.dataset.h === row.dataset.h;
  return { h: nx.dataset.h, i: removing && sameHouse ? row.dataset.i : nx.dataset.i, part };
}
function secFocusSel(el) {
  if (!el || !el.getAttribute) return "";
  if (el.id) return "#" + el.id;
  const sf = el.getAttribute("data-sf");
  if (sf) return `[data-sf="${sf}"][data-h="${el.getAttribute("data-h")}"][data-i="${el.getAttribute("data-i")}"]`;
  const lf = el.getAttribute("data-lf");
  if (lf) return `[data-lf="${lf}"][data-i="${el.getAttribute("data-i")}"]`;
  const tsf = el.getAttribute("data-tsf");
  if (tsf) return `[data-tsf="${tsf}"][data-sid="${noteSel(el.getAttribute("data-sid"))}"]`;
  const nf = el.getAttribute("data-nf");
  if (nf) return `[data-nf="${nf}"][data-nid="${noteSel(el.getAttribute("data-nid"))}"]`;
  const tf = el.getAttribute("data-tf");
  if (tf) return `[data-tf="${tf}"][data-i="${el.getAttribute("data-i")}"]`;
  if (el.hasAttribute("data-sec-btn")) return "[data-sec-btn]";
  if (el.hasAttribute("data-sec-add")) return "[data-sec-add]";
  return "";
}
function secFocus(fold, focus, keep) {
  if (!fold) return;
  let el = null;
  if (focus) {
    if (focus.head) el = fold.querySelector("[data-sec-btn]");
    else if (focus.add) el = fold.querySelector("#secaddlab");
    else if (focus.ghost) el = fold.querySelector("[data-sec-add]");
    else if (focus.clash) el = fold.querySelector("[data-sec-clash] button");
    else if (focus.pin) el = fold.querySelector("#secaddpin");
    else if (focus.tadd) el = fold.querySelector("#secaddfrom");
    else if (focus.ladd) el = fold.querySelector("#secaddcrate");
    else if (focus.nadd) el = fold.querySelector("#secaddntitle");
    else if (focus.sadd) el = fold.querySelector("#secaddstitle");
    else if (focus.srow) el = fold.querySelector(`[data-tsf="title"][data-sid="${noteSel(focus.srow.id)}"]`);
    else if (focus.nrow) el = fold.querySelector(`[data-nf="${focus.nrow.part === "body" ? "body" : "title"}"][data-nid="${noteSel(focus.nrow.id)}"]`);
    else if (focus.lrow) el = fold.querySelector(`[data-lf="rel"][data-i="${+focus.lrow.i || 0}"]`);
    else if (focus.thr) el = fold.querySelector(`[data-tf="${/^(from|rel|to)$/.test(focus.thr.part || "") ? focus.thr.part : "from"}"][data-i="${+focus.thr.i || 0}"]`);
    else if (focus.h) el = fold.querySelector(`[data-sf="${focus.part === "lab" ? "lab" : "val"}"][data-h="${focus.h}"][data-i="${+focus.i || 0}"]`);
    if (!el) el = fold.querySelector("#secaddlab") || fold.querySelector("#secaddpin") || fold.querySelector("#secaddcrate") || fold.querySelector("#secaddntitle") || fold.querySelector("#secaddstitle") || fold.querySelector("[data-sec-add]") || fold.querySelector("[data-sec-btn]");
  } else if (keep && keep.sel) {
    el = fold.querySelector(keep.sel);
    if (el && keep.value != null && el.type !== "checkbox" && el.value !== keep.value) el.value = keep.value;
  }
  if (!el || !el.focus) return;
  el.focus();
  if (!focus && keep && keep.start != null && el.setSelectionRange) { try { el.setSelectionRange(keep.start, keep.end); } catch (e) { /* not a text box */ } }
  if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
}
function paintSection(id, focus) {
  if (!/^(meta|tags|crates|notes|stamps)$/.test(id)) { drawCard(); return; }
  const root = document.querySelector(".pc .cab-body");
  const old = root && root.querySelector(`.cab-fold[data-fold="${id}"]`);
  if (!old || !st.cab || st.cabEdit) { drawCard(); return; }
  const act = document.activeElement;
  let keep = null;
  if (!focus && act && old.contains(act)) {
    const sel = secFocusSel(act);
    if (sel) keep = { sel, value: act.type === "checkbox" ? null : act.value, start: act.selectionStart, end: act.selectionEnd };
  }
  const wrap = document.createElement("div");
  wrap.innerHTML = id === "stamps" ? cabStampsSecHTML(st.cab.view) : id === "notes" ? cabNotesSecHTML(st.cab.view) : id === "crates" ? cabCratesSecHTML(st.cab.view) : id === "tags" ? cabTagsSecHTML(st.cab.view) : cabMetaSecHTML(st.cab.view);
  const fresh = wrap.firstElementChild;
  if (!fresh) { drawCard(); return; }
  old.replaceWith(fresh);
  printRefresh();  /* DBX_PRINT: the printed cabinets follow a section save */
  if (id === "stamps") bindStampsSection(fresh);
  else if (id === "notes") bindNotesSection(fresh);
  else if (id === "crates") bindCratesSection(fresh);
  else if (id === "tags") bindTagsSection(fresh);
  else bindMetaSection(fresh);
  paintCabChrome();
  if (typeof luxAfterSection === "function") luxAfterSection(fresh);
  secFocus(fresh, focus, keep);
}
function bindMetaSection(fold) {
  if (!fold) return;
  bindCabFolds(fold);
  const btn = fold.querySelector("[data-sec-btn]");
  if (btn) btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (secOn("meta")) secDone("meta"); else secOpen("meta"); };
  const undo = fold.querySelector("[data-sec-undo]");
  if (undo) undo.onclick = (e) => { e.preventDefault(); e.stopPropagation(); metaUndo(); };
  fold.querySelectorAll("[data-sec-clash]").forEach((row) => {
    row.querySelectorAll("button[data-side]").forEach((b) => {
      b.onclick = (e) => {
        e.preventDefault();
        const c = st.secClash && st.secClash.meta;
        const x = c && c.clashes[+row.getAttribute("data-sec-clash")];
        if (!x) return;
        x.pick = b.getAttribute("data-side") === "theirs" ? "theirs" : "yours";
        paintSection("meta", { clash: true });
      };
    });
  });
  const cs = fold.querySelector("[data-sec-clash-save]");
  if (cs) cs.onclick = (e) => { e.preventDefault(); secEnqueue("meta", () => saveMetaPicks()); };
  const cd = fold.querySelector("[data-sec-clash-drop]");
  if (cd) cd.onclick = (e) => { e.preventDefault(); dropMetaPicks(); };
  if (!secOn("meta")) {
    fold.querySelectorAll('[data-ed="f"]').forEach((el) => {
      el.ondblclick = (e) => {
        e.preventDefault();
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
        st.cabGuessFocus = st.cabGuessFocus || {};
        if (el.dataset.h) st.cabGuessFocus.meta = el.dataset.h;
        secOpen("meta", { h: el.dataset.h, i: el.dataset.i, part: "val" });
      };
    });
    return;
  }
  fold.querySelectorAll("[data-sf]").forEach((el) => {
    el.onchange = () => metaRowCommit(el, null);
    el.onkeydown = (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const saved = metaSavedField(el.dataset.h, el.dataset.i);
        if (saved && st.metaRefused && st.metaRefused[el.dataset.h + "\n" + fieldKey(saved)]) {
          clearMetaRefused(el.dataset.h, saved);
          return;
        }
        if (el.type !== "checkbox" && el.value !== metaSavedText(el)) el.value = metaSavedText(el);
        else secDone("meta");
        return;
      }
      if (e.key !== "Enter" && e.key !== "NumpadEnter") return;
      const ta = el.tagName === "TEXTAREA";
      if (ta && !(e.ctrlKey || e.metaKey)) return;
      if (!ta && (e.altKey || e.shiftKey)) return;
      e.preventDefault();
      const nx = metaNextFocus(fold, el, false);
      if (el.dataset.sf === "val" && metaCrateIds("input", el.value).length) metaCrateReady("input", el.value).then(() => metaRowCommit(el, nx));
      else metaRowCommit(el, nx);
    };
  });
  fold.querySelectorAll("[data-sx]").forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); metaRemove(b.dataset.h, +b.dataset.i, metaNextFocus(fold, b, true)); };
  });
  const ghost = fold.querySelector("[data-sec-add]");
  if (ghost) ghost.onclick = (e) => { e.preventDefault(); secState(); st.secAdd.meta = st.secAdd.meta || {}; paintSection("meta", { add: true }); };
  const form = fold.querySelector('form[data-add="secfield"]');
  if (form) {
    bindAddForms(fold, { secfield: metaAddCommit });
    const a = () => (st.secAdd && st.secAdd.meta) || {};
    const kind = form.querySelector("#secaddkind"), lab = form.querySelector("#secaddlab"), val = form.querySelector("#secaddval");
    if (kind) kind.onchange = () => { a().pick = kind.value; if (lab) lab.setAttribute("list", "dbxsl-" + String(kind.value).split("|")[0]); };
    if (lab) lab.oninput = () => { a().lab = lab.value; };
    if (val) val.oninput = () => { a().val = val.value; };
    form.onkeydown = (e) => {
      if (e.key !== "Escape" || isImeEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (st.secAdd) delete st.secAdd.meta;
      paintSection("meta", { ghost: true });
    };
  }
  bindMetaCrate(fold);
}
/* DBX_SECTIONTAGS 20261126: Cabinet tags and threads on the section engine (step 6). Pins and threads live in
   cu-tags.yaml beside the crate links, so every save sends cu_sig and only the one list it touched: a pin op
   sends cu.thoughts, a thread op sends cu.threads with every crate-link thread copied verbatim from the last
   saved state. On a 409 the op is re-applied to the fresh lists (set merge, their objects kept as-is) and
   retried once; only an edited thread that vanished elsewhere asks Yours / Theirs. */
function tagsThreadText(t) {
  return t ? String(t.from || "") + " › " + String(t.rel || "is") + " › " + String(t.to || "") : "";
}
function tagsPinsOf(v) { return ((v && v.cu && v.cu.pins) || []).filter((p) => p && (p.leaf || p.id)); }
function tagsThreadsOf(v) { return ((v && v.cu && v.cu.threads) || []).filter(Boolean); }
function tagsThreadNorm(t) {
  return { from: String((t && t.from) || "").trim(), rel: String((t && t.rel) || "").trim() || "is", to: String((t && t.to) || "").trim() };
}
function tagsThreadFind(list, key, at) {
  const arr = list || [];
  const i = at == null ? -1 : +at;
  if (i >= 0 && i < arr.length && threadKey(arr[i]) === key) return i;
  return arr.findIndex((t) => threadKey(t) === key);
}
function applyTagsOp(v, op) {
  const pins = clone(tagsPinsOf(v)) || [];
  const threads = clone(tagsThreadsOf(v)) || [];
  if (!op) return { pins, threads };
  if (op.t === "pinadd") {
    (op.pins || []).forEach((p) => { if (!pins.some((x) => pinKey(x) === pinKey(p))) pins.push(clone(p)); });
  } else if (op.t === "pindel") {
    const gone = new Set((op.pins || []).map(pinKey));
    return { pins: pins.filter((x) => !gone.has(pinKey(x))), threads };
  } else if (op.t === "thradd") {
    if (!threads.some((t) => threadKey(t) === threadKey(op.thread))) {
      const at = op.at == null ? threads.length : Math.max(0, Math.min(+op.at, threads.length));
      threads.splice(at, 0, clone(op.thread));
    }
  } else if (op.t === "thrdel") {
    const i = tagsThreadFind(threads, op.key, op.at);
    if (i >= 0 && !isCrateThread(threads[i])) threads.splice(i, 1);
  } else if (op.t === "thrset") {
    const i = tagsThreadFind(threads, op.key, op.at);
    if (i >= 0 && !isCrateThread(threads[i])) {
      if (threads.some((t, j) => j !== i && threadKey(t) === threadKey(op.to))) threads.splice(i, 1);
      else threads[i] = clone(op.to);
    }
  }
  return { pins, threads };
}
function tagsOpCheck(v, op) {
  if (!op || !/^(pinadd|pindel|thradd|thrdel|thrset)$/.test(op.t || "")) return "skip";
  const pins = tagsPinsOf(v), threads = tagsThreadsOf(v);
  if (op.t === "pinadd") return (op.pins || []).every((p) => pins.some((x) => pinKey(x) === pinKey(p))) ? "dupe" : "";
  if (op.t === "pindel") return (op.pins || []).some((p) => pins.some((x) => pinKey(x) === pinKey(p))) ? "" : "skip";
  if (op.t === "thradd") return threads.some((t) => threadKey(t) === threadKey(op.thread)) ? "dupe" : "";
  const i = tagsThreadFind(threads, op.key, op.at);
  if (i >= 0 && isCrateThread(threads[i])) return "locked";
  if (op.t === "thrdel") return i < 0 ? "skip" : "";
  if (i < 0) return threads.some((t) => threadKey(t) === threadKey(op.to)) ? "skip" : "gone";
  if (threadKey(op.to) === op.key) return "skip";
  if (threads.some((t, j) => j !== i && threadKey(t) === threadKey(op.to))) return "dupe";
  return "";
}
function invertTagsOp(op) {
  if (!op) return null;
  if (op.t === "pinadd") return { t: "pindel", pins: clone(op.pins) };
  if (op.t === "pindel") return { t: "pinadd", pins: clone(op.pins) };
  if (op.t === "thradd") return { t: "thrdel", key: threadKey(op.thread), at: op.at, thread: clone(op.thread) };
  if (op.t === "thrdel") return { t: "thradd", thread: clone(op.thread), at: op.at };
  if (op.t === "thrset") return { t: "thrset", key: threadKey(op.to), at: op.at, from: clone(op.to), to: clone(op.from) };
  return null;
}
function tagsOpLabel(op) {
  if (!op) return "";
  const pins = (op.pins || []).map((p) => "#" + String(p.leaf || p.id || "")).join(", ");
  if (op.t === "pinadd") return "Added " + pins;
  if (op.t === "pindel") return "Removed " + pins;
  if (op.t === "thradd") return "Added “" + tagsThreadText(op.thread) + "”";
  if (op.t === "thrdel") return "Removed “" + tagsThreadText(op.thread) + "”";
  return "Saved “" + tagsThreadText(op.to) + "”";
}
function tagsPinsPayload(pins) {
  return (pins || []).map((p) => ({ id: p.id || p.leaf || "", leaf: p.leaf || p.id || "", at: p.at || 0 }));
}
function tagsListsBody(op, lists, sig, d, p) {
  const body = { d, p, cu_sig: sig == null ? "" : sig };
  if (op.t === "pinadd" || op.t === "pindel") body.cu = { thoughts: tagsPinsPayload(lists.pins) };
  else body.cu = { threads: clone(lists.threads) };
  return body;
}
function tagsOpBody(baseView, op, sig, d, p) {
  return tagsListsBody(op, applyTagsOp(baseView, op), sig, d, p);
}
function tagsRebase(op, freshView) {
  const clashes = [];
  if (op.t === "thrset" && tagsThreadFind(tagsThreadsOf(freshView), op.key, op.at) < 0
    && !tagsThreadsOf(freshView).some((t) => threadKey(t) === threadKey(op.to))) {
    clashes.push({ key: op.key, label: tagsThreadText(op.from), yours: clone(op.to), theirs: null, pick: "yours" });
  }
  return { lists: applyTagsOp(freshView, op), clashes };
}
function cabTagsTrayHTML(v) {
  let html = `<div class="cab-tray cab-chips" data-sec-tray="tags">`;
  cabTagChips(v).forEach((c) => {
    const key = cabTagKey(c.leaf);
    const lab = `<span class="cab-chip-lab">${c.kind === "lock" ? "#" : ""}${esc(c.leaf)}</span>`;
    if (c.kind === "lock") {
      html += `<span class="cab-chip is-lock" data-key="${esc(key)}" data-tip="from a #hashtag in the page text; edit the page to remove it" aria-label="#${esc(c.leaf)}, from the page text, read-only">${ico("lock")}${lab}</span>`;
    } else {
      html += `<span class="cab-chip is-pin h-${c.house}" data-key="${esc(key)}" data-leaf="${esc(c.leaf)}" tabindex="0" aria-label="Tag #${esc(c.leaf)}; Delete removes it">${ico("hash")}${lab}`
        + `<button type="button" class="cab-chip-x" data-sec-unpin="${esc(c.leaf)}" aria-label="Remove ${esc(c.leaf)}">${ico("x")}</button></span>`;
    }
  });
  return html + `<input id="secaddpin" class="cab-chip-in" type="text" placeholder="add a tag" aria-label="Add a tag" autocomplete="off"></div>`;
}
function cabTagsThreadRowsHTML(v) {
  let rows = "";
  tagsThreadsOf(v).forEach((t, i) => {
    if (isCrateThread(t)) return;
    const at = `data-i="${i}"`;
    rows += `<div class="cab-srow cab-trow h-cu" ${at}>${cabMark("cu")}`
      + `<input class="cab-gin" data-tf="from" ${at} type="text" value="${esc(t.from || "")}" aria-label="Thread from" autocomplete="off">`
      + `<span class="cab-tsep" aria-hidden="true">›</span>`
      + `<input class="cab-gin is-rel" data-tf="rel" ${at} type="text" value="${esc(t.rel || "is")}" aria-label="Thread relation" autocomplete="off">`
      + `<span class="cab-tsep" aria-hidden="true">›</span>`
      + `<input class="cab-gin" data-tf="to" ${at} type="text" value="${esc(t.to || "")}" aria-label="Thread to" autocomplete="off">`
      + `<button type="button" class="ico-btn cab-sx" data-tx="1" ${at} data-tip="Remove" aria-label="Remove thread ${esc(tagsThreadText(t))}">${ico("x")}</button></div>`;
  });
  return rows;
}
function cabTagsAddHTML() {
  const a = st.secAdd && st.secAdd.tags;
  if (!a) return `<button type="button" class="cab-ghost" data-sec-add="tags">${ico("plus")}<span>Add thread</span></button>`;
  return `<form class="cab-addrow cab-gadd cab-tadd" data-add="secthread" autocomplete="off">${cabMark("cu")}`
    + `<input class="cab-gin" id="secaddfrom" type="text" placeholder="from" value="${esc(a.from || "")}" aria-label="New thread from" autocomplete="off">`
    + `<span class="cab-tsep" aria-hidden="true">›</span>`
    + `<input class="cab-gin is-rel" id="secaddrel" type="text" placeholder="is" value="${esc(a.rel || "")}" aria-label="New thread relation" autocomplete="off">`
    + `<span class="cab-tsep" aria-hidden="true">›</span>`
    + `<input class="cab-gin" id="secaddto" type="text" placeholder="to" value="${esc(a.to || "")}" aria-label="New thread to" autocomplete="off">`
    + `<button type="submit" class="ico-btn cab-sx is-add" data-tip="Add thread" aria-label="Add thread">${ico("plus")}</button></form>`;
}
function cabTagsClashHTML() {
  const c = st.secClash && st.secClash.tags;
  if (!c || !(c.clashes || []).length) return "";
  const side = (x) => (x == null ? "removed or changed" : "“" + esc(tagsThreadText(x)) + "”");
  const rows = c.clashes.map((x, i) => `<div class="cab-sec-pick" data-sec-clash="${i}" role="group" aria-label="${esc(x.label || "thread")}: yours or theirs"><span class="cab-sec-pick-k">${esc(x.label || "thread")}</span>`
    + `<button type="button" data-side="yours" aria-pressed="${x.pick === "yours" ? "true" : "false"}">Yours ${side(x.yours)}</button>`
    + `<button type="button" data-side="theirs" aria-pressed="${x.pick === "theirs" ? "true" : "false"}">Theirs ${side(x.theirs)}</button></div>`).join("");
  return `<div class="cab-sec-clash" role="group" aria-label="Tags and threads changed elsewhere"><p>This thread changed elsewhere while you were saving. Pick yours or theirs:</p>${rows}`
    + `<div class="cab-sec-clash-acts"><button type="button" class="go" data-sec-clash-save="tags">Save picks</button>`
    + `<button type="button" data-sec-clash-drop="tags">Keep theirs</button></div></div>`;
}
function cabTagsSecHTML(v, count) {
  v = v || {};
  const n = typeof count === "number" ? count : cabSecCounts(v).tags;
  const title = "Cabinet tags and threads";
  const editing = secOn("tags") && !!st.cab && !st.cabEdit;
  const btn = cabSecBtnHTML("tags", title, editing);
  if (!editing) return cabSec("tags", title, cabTagsViewHTML(v, ' data-tip="Double-click to edit"'), btn, "cab-tags-body", cabSecNoteHTML("tags"), n);
  const body = `<div class="cab-sgroup"><div class="cab-subhead">Tags</div>${cabTagsTrayHTML(v)}</div>`
    + `<div class="cab-sgroup"><div class="cab-subhead">Threads</div>${cabTagsThreadRowsHTML(v)}<div class="cab-srows-add">${cabTagsAddHTML()}</div></div>`;
  return cabSec("tags", title, body, btn, "cab-srows cab-tags-edit", cabTagsClashHTML() + cabSecNoteHTML("tags"), n, " is-editing");
}
async function sendTagsOp(op, opts) {
  return sendCuOp("tags", op, opts);
}
async function saveTagsPicks() {
  secState();
  const c = st.secClash.tags;
  if (!c) return false;
  delete st.secClash.tags;
  const x = c.clashes[0];
  if (!x || x.pick === "theirs" || !x.yours) { secNoteSet("tags", "kept theirs; your change was not saved", "ok"); paintSection("tags"); return false; }
  const threads = tagsThreadsOf(st.cab && st.cab.base && st.cab.base.view);
  return sendTagsOp({ t: "thradd", thread: clone(x.yours), at: threads.length }, c.opts || {});
}
function dropTagsPicks() {
  secState();
  delete st.secClash.tags;
  secNoteSet("tags", "kept theirs; your change was not saved", "ok");
  paintSection("tags");
}
function tagsUndo() {
  const n = st.secNote && st.secNote.tags;
  if (!n || !n.inv) return;
  const inv = n.inv;
  n.inv = null;
  secEnqueue("tags", () => sendTagsOp(inv, { undo: true, focus: secOn("tags") ? { pin: true } : null }));
}
function secClashId() {
  return ["meta", "tags", "crates", "notes", "stamps"].find((k) => st.secClash && st.secClash[k]) || "";
}
function tagsFlashKeys(fold, keys) {
  (keys || []).forEach((key) => {
    const el = fold && fold.querySelector('.cab-chip[data-key="' + key + '"]');
    if (!el) return;
    el.classList.remove("is-flash");
    void el.offsetWidth;
    el.classList.add("is-flash");
  });
}
function tagsPinCommit(input) {
  if (!st.cab || !st.cab.base || !input) return null;
  const raw = String(input.value || "");
  if (!raw.trim()) return null;
  const words = [];
  splitChipWords(raw).map(tagSlug).filter(Boolean).forEach((w) => { if (words.indexOf(w) < 0) words.push(w); });
  const fold = input.closest(".cab-fold");
  if (!words.length) { secNoteSet("tags", "a tag needs a word", "err"); input.value = ""; paintSection("tags", { pin: true }); return null; }
  const base = st.cab.base.view;
  const dupes = words.filter((w) => chipDupeKind(base, w)).map(cabTagKey);
  const fresh = words.filter((w) => !chipDupeKind(base, w));
  tagsFlashKeys(fold, dupes);
  input.value = "";
  if (!fresh.length) { secNoteSet("tags", "already there", "err"); paintSection("tags", { pin: true }); return null; }
  const at = Math.floor(Date.now() / 1000);
  const op = { t: "pinadd", pins: fresh.map((w) => ({ id: w, leaf: w, at })) };
  return secEnqueue("tags", () => sendTagsOp(op, { focus: { pin: true } })).then((ok) => {
    if (!ok) {
      const box = document.getElementById("secaddpin");
      if (box && !box.value) box.value = raw;
    }
    return ok;
  });
}
function tagsUnpin(leaf, focus) {
  if (!leaf || !st.cab || !st.cab.base) return;
  const key = cabTagKey(leaf);
  const pins = tagsPinsOf(st.cab.base.view).filter((p) => cabTagKey(p.leaf || p.id) === key);
  if (!pins.length) return;
  secEnqueue("tags", () => sendTagsOp({ t: "pindel", pins: clone(pins) }, { focus: focus || { pin: true } }));
}
function tagsSavedThread(i) {
  return (st.cab && st.cab.base && st.cab.base.view) ? tagsThreadsOf(st.cab.base.view)[+i] : null;
}
function tagsRowCommit(el, focus) {
  if (!el || !el.dataset || !st.cab || !st.cab.base) return;
  const i = +el.dataset.i;
  const row = el.closest(".cab-trow");
  const from = tagsSavedThread(i);
  if (!row || !from || isCrateThread(from)) return;
  const val = (k) => { const x = row.querySelector(`[data-tf="${k}"]`); return x ? x.value : ""; };
  const to = Object.assign(clone(from), tagsThreadNorm({ from: val("from"), rel: val("rel"), to: val("to") }));
  if (!to.from || !to.to) { secNoteSet("tags", "a thread needs a from and a to", "err"); paintSection("tags", { thr: { i, part: to.from ? "to" : "from" } }); return; }
  if (threadKey(to) === threadKey(from)) {
    if (focus) secFocus(row.closest(".cab-fold"), focus, null);
    return;
  }
  delete to.id;
  delete to.at;
  const op = { t: "thrset", key: threadKey(from), at: i, from: clone(from), to };
  secEnqueue("tags", () => sendTagsOp(op, { focus }));
}
function tagsRemoveThread(i, focus) {
  const t = tagsSavedThread(i);
  if (!t || isCrateThread(t)) return;
  secEnqueue("tags", () => sendTagsOp({ t: "thrdel", key: threadKey(t), at: +i, thread: clone(t) }, { focus }));
}
async function tagsThreadAddCommit() {
  secState();
  if (!st.cab || !st.cab.base) return false;
  const a = st.secAdd.tags || (st.secAdd.tags = {});
  const get = (id) => { const x = document.getElementById(id); return x ? x.value : ""; };
  const thread = tagsThreadNorm({ from: get("secaddfrom"), rel: get("secaddrel"), to: get("secaddto") });
  a.from = thread.from; a.rel = get("secaddrel"); a.to = thread.to;
  if (!thread.from || !thread.to) { secNoteSet("tags", "a thread needs a from and a to", "err"); paintSection("tags", { tadd: true }); return false; }
  const list = tagsThreadsOf(st.cab.base.view);
  if (list.some((t) => threadKey(t) === threadKey(thread))) { secNoteSet("tags", "already there", "err"); paintSection("tags", { tadd: true }); return false; }
  const keep = { from: a.from, rel: a.rel, to: a.to };
  a.from = ""; a.rel = ""; a.to = "";
  const ok = await secEnqueue("tags", () => sendTagsOp({ t: "thradd", thread, at: list.length }, { focus: { tadd: true } }));
  if (!ok && st.secAdd && st.secAdd.tags && !st.secAdd.tags.from) {
    Object.assign(st.secAdd.tags, keep);
    paintSection("tags", { tadd: true });
  }
  return ok;
}
async function tagsFlush() {
  const pin = document.getElementById("secaddpin");
  if (pin && pin.value.trim()) await tagsPinCommit(pin);
  const f = document.getElementById("secaddfrom"), t = document.getElementById("secaddto");
  if (f && t && (f.value.trim() || t.value.trim())) await tagsThreadAddCommit();
  const act = document.activeElement;
  if (act && act.dataset && act.dataset.tf && act.closest && act.closest('.cab-fold[data-fold="tags"]')) tagsRowCommit(act, null);
}
function tagsNextFocus(fold, el, removing) {
  const rows = Array.from(fold.querySelectorAll(".cab-trow[data-i]"));
  const row = el.closest(".cab-trow");
  const k = rows.indexOf(row);
  const part = (el.getAttribute && el.getAttribute("data-tf")) || "from";
  const nx = k >= 0 ? rows[k + 1] : null;
  if (!nx) return removing && k > 0 ? { thr: { i: rows[k - 1].dataset.i, part } } : { ghost: true };
  return { thr: { i: removing ? row.dataset.i : nx.dataset.i, part } };
}
function bindTagsSection(fold) {
  if (!fold) return;
  bindCabFolds(fold);
  const btn = fold.querySelector("[data-sec-btn]");
  if (btn) btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (secOn("tags")) secDone("tags"); else secOpen("tags"); };
  const undo = fold.querySelector("[data-sec-undo]");
  if (undo) undo.onclick = (e) => { e.preventDefault(); e.stopPropagation(); tagsUndo(); };
  fold.querySelectorAll("[data-sec-clash]").forEach((row) => {
    row.querySelectorAll("button[data-side]").forEach((b) => {
      b.onclick = (e) => {
        e.preventDefault();
        const c = st.secClash && st.secClash.tags;
        const x = c && c.clashes[+row.getAttribute("data-sec-clash")];
        if (!x) return;
        x.pick = b.getAttribute("data-side") === "theirs" ? "theirs" : "yours";
        paintSection("tags", { clash: true });
      };
    });
  });
  const cs = fold.querySelector("[data-sec-clash-save]");
  if (cs) cs.onclick = (e) => { e.preventDefault(); secEnqueue("tags", () => saveTagsPicks()); };
  const cd = fold.querySelector("[data-sec-clash-drop]");
  if (cd) cd.onclick = (e) => { e.preventDefault(); dropTagsPicks(); };
  fold.querySelectorAll("[data-cab-more]").forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const tray = b.closest(".cab-chips"); if (tray) tray.classList.add("is-open"); };
  });
  if (!secOn("tags")) {
    fold.querySelectorAll("[data-ed]").forEach((el) => {
      el.ondblclick = (e) => {
        e.preventDefault();
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
        if (el.dataset.ed === "thr") secOpen("tags", { thr: { i: el.dataset.i, part: "from" } });
        else secOpen("tags", { pin: true });
      };
    });
    return;
  }
  const tray = fold.querySelector("[data-sec-tray]");
  const input = fold.querySelector("#secaddpin");
  const clearArm = () => { if (tray) tray.querySelectorAll(".cab-chip.is-armed").forEach((c) => c.classList.remove("is-armed")); };
  const lastPin = () => { const pins = tray ? tray.querySelectorAll(".cab-chip.is-pin") : []; return pins.length ? pins[pins.length - 1] : null; };
  if (tray) tray.onclick = (e) => { if (e.target && e.target.closest && e.target.closest("[data-sec-unpin], .cab-chip")) return; if (input && e.target !== input) input.focus(); };
  if (input) {
    input.oninput = clearArm;
    input.onkeydown = (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const armed = tray && tray.querySelector(".cab-chip.is-armed");
        if (armed) clearArm();
        else if (input.value) input.value = "";
        else secDone("tags");
        return;
      }
      const armed = !!(lastPin() && lastPin().classList.contains("is-armed"));
      const action = chipInputKeyAction(input.value, armed, e, !!lastPin());
      if (action === "ignore" || action === "disarm") return;
      e.preventDefault();
      if (action === "add") { clearArm(); tagsPinCommit(input); return; }
      if (action === "arm") { clearArm(); const pin = lastPin(); if (pin) pin.classList.add("is-armed"); return; }
      if (action === "remove") {
        const pin = (tray && tray.querySelector(".cab-chip.is-pin.is-armed")) || lastPin();
        clearArm();
        if (pin) tagsUnpin(pin.getAttribute("data-leaf"));
      }
    };
    input.onpaste = (e) => {
      const text = (e.clipboardData && e.clipboardData.getData("text")) || "";
      if (!text || text.indexOf(",") < 0) return;
      e.preventDefault();
      const s = input.selectionStart || 0, en = input.selectionEnd || 0;
      input.value = input.value.slice(0, s) + text + input.value.slice(en);
      clearArm();
      tagsPinCommit(input);
    };
  }
  fold.querySelectorAll("[data-sec-unpin]").forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); tagsUnpin(b.getAttribute("data-sec-unpin")); };
  });
  fold.querySelectorAll(".cab-chip.is-pin").forEach((chip) => {
    chip.onkeydown = (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (input) input.focus(); return; }
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      e.preventDefault();
      tagsUnpin(chip.getAttribute("data-leaf"));
    };
  });
  fold.querySelectorAll("[data-tf]").forEach((el) => {
    el.onchange = () => tagsRowCommit(el, null);
    el.onkeydown = (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const t = tagsSavedThread(el.dataset.i);
        const saved = t ? String(el.dataset.tf === "rel" ? (t.rel || "is") : (t[el.dataset.tf] || "")) : el.value;
        if (el.value !== saved) el.value = saved;
        else secDone("tags");
        return;
      }
      if (e.key !== "Enter" && e.key !== "NumpadEnter") return;
      if (e.altKey || e.shiftKey) return;
      e.preventDefault();
      tagsRowCommit(el, tagsNextFocus(fold, el, false));
    };
  });
  fold.querySelectorAll("[data-tx]").forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); tagsRemoveThread(+b.dataset.i, tagsNextFocus(fold, b, true)); };
  });
  const ghost = fold.querySelector("[data-sec-add]");
  if (ghost) ghost.onclick = (e) => { e.preventDefault(); secState(); st.secAdd.tags = st.secAdd.tags || {}; paintSection("tags", { tadd: true }); };
  const form = fold.querySelector('form[data-add="secthread"]');
  if (form) {
    bindAddForms(fold, { secthread: tagsThreadAddCommit });
    const a = () => (st.secAdd && st.secAdd.tags) || {};
    [["secaddfrom", "from"], ["secaddrel", "rel"], ["secaddto", "to"]].forEach(([id, k]) => {
      const x = form.querySelector("#" + id);
      if (x) x.oninput = () => { a()[k] = x.value; };
    });
    form.onkeydown = (e) => {
      if (e.key !== "Escape" || isImeEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (st.secAdd) delete st.secAdd.tags;
      paintSection("tags", { ghost: true });
    };
  }
}
/* DBX_SECTIONLINKS 20261126: Linked crates on the section engine (step 7). Links are crate threads in
   cu-tags.yaml, so a save sends cu_sig and cu.threads only: every plain thread is copied verbatim, pins are
   never sent, meta.yaml is never sent. The add box takes a crate id (crate.HEX, bare hex, any case, or a
   pasted line holding one) or a title; it previews the target from the crate index before Enter links it.
   Nothing here mints a crate: an id that is not in the index saves nothing. */
function xlExtract(raw) {
  const m = String(raw || "").match(/(?:^|[^0-9A-Za-z])(?:crate\s*\.\s*)?([0-9A-Fa-f]{16})(?![0-9A-Za-z])/);
  return m ? "crate." + m[1].toUpperCase() : "";
}
function linksHas(v, id) {
  return !!id && tagsThreadsOf(v).some((t) => isCrateThread(t) && (xlNorm(t.from) === id || xlNorm(t.to) === id || crateRowOf(t.to).id === id));
}
function linksHasWord(v, word) {
  const k = String(word || "").split(/\s+/).join(" ").trim().toLowerCase();
  return !!k && tagsThreadsOf(v).some((t) => isCrateThread(t) && xlWiki(t.to).toLowerCase() === k);
}
function linksPick(v, raw, sel) {
  const me = ownCrate();
  const id = xlExtract(raw);
  if (id) {
    const row = (st.xidx || []).find((r) => r.crate === id) || null;
    if (id === me) return { id, row, why: "self", hits: [] };
    if (!row) return { id, row: null, why: "miss", hits: [] };
    return { id, row, why: linksHas(v, id) ? "dupe" : "", hits: [] };
  }
  const qq = String(raw || "").split(/\s+/).join(" ").trim().toLowerCase();
  if (qq.length < 2) return { id: "", row: null, why: "none", hits: [] };
  const hits = (st.xidx || []).filter((x) => x.crate !== me && String(x.title || "").toLowerCase().includes(qq))
    .sort((a, b) => (String(b.title || "").toLowerCase().startsWith(qq) ? 1 : 0) - (String(a.title || "").toLowerCase().startsWith(qq) ? 1 : 0))
    .slice(0, 6);
  if (!hits.length) return { id: "", row: null, why: "nohit", hits };
  const k = Math.max(0, Math.min(+sel || 0, hits.length - 1));
  return { id: hits[k].crate, row: hits[k], why: linksHas(v, hits[k].crate) ? "dupe" : "", hits, sel: k };
}
function linksThreadsBody(threads, sig, d, p) {
  return { d, p, cu_sig: sig == null ? "" : sig, cu: { threads: clone(threads || []) } };
}
function applyLinksOp(v, op) {
  const threads = clone(tagsThreadsOf(v)) || [];
  if (!op) return { threads };
  if (op.t === "linkadd") {
    if (!threads.some((t) => threadKey(t) === threadKey(op.thread))) {
      const at = op.at == null ? threads.length : Math.max(0, Math.min(+op.at, threads.length));
      threads.splice(at, 0, clone(op.thread));
    }
  } else if (op.t === "linkdel") {
    const i = tagsThreadFind(threads, op.key, op.at);
    if (i >= 0 && isCrateThread(threads[i])) threads.splice(i, 1);
  } else if (op.t === "linkset") {
    const i = tagsThreadFind(threads, op.key, op.at);
    if (i >= 0 && isCrateThread(threads[i])) {
      if (threads.some((t, j) => j !== i && threadKey(t) === threadKey(op.to))) threads.splice(i, 1);
      else threads[i] = clone(op.to);
    }
  }
  return { threads };
}
function linksOpCheck(v, op) {
  if (!op || !/^(linkadd|linkdel|linkset)$/.test(op.t || "")) return "skip";
  const threads = tagsThreadsOf(v);
  if (op.t === "linkadd") {
    if (!isCrateThread(op.thread)) return "locked";
    const peer = xlNorm(op.thread.to) === ownCrate() ? xlNorm(op.thread.from) : xlNorm(op.thread.to);
    return threads.some((t) => threadKey(t) === threadKey(op.thread)) || linksHas(v, peer) ? "dupe" : "";
  }
  const i = tagsThreadFind(threads, op.key, op.at);
  if (i >= 0 && !isCrateThread(threads[i])) return "locked";
  if (op.t === "linkdel") return i < 0 ? "skip" : "";
  if (i < 0) return threads.some((t) => threadKey(t) === threadKey(op.to)) ? "skip" : "gone";
  if (threadKey(op.to) === op.key) return "skip";
  if (threads.some((t, j) => j !== i && threadKey(t) === threadKey(op.to))) return "dupe";
  return "";
}
function invertLinksOp(op) {
  if (!op) return null;
  if (op.t === "linkadd") return { t: "linkdel", key: threadKey(op.thread), at: op.at, thread: clone(op.thread) };
  if (op.t === "linkdel") return { t: "linkadd", thread: clone(op.thread), at: op.at };
  if (op.t === "linkset") return { t: "linkset", key: threadKey(op.to), at: op.at, from: clone(op.to), to: clone(op.from) };
  return null;
}
function linksPeerTitle(t) {
  const info = crateRowOf(crateScanPeer(t));
  return info.title || info.id || "crate";
}
function linksOpLabel(op) {
  if (!op) return "";
  if (op.t === "linkadd") return "Linked “" + linksPeerTitle(op.thread) + "”";
  if (op.t === "linkdel") return "Unlinked “" + linksPeerTitle(op.thread) + "”";
  return "Saved “" + String((op.to && op.to.rel) || "is") + "” › " + linksPeerTitle(op.to);
}
function linksOpBody(baseView, op, sig, d, p) {
  return linksThreadsBody(applyLinksOp(baseView, op).threads, sig, d, p);
}
function linksListsBody(op, lists, sig, d, p) {
  return linksThreadsBody(lists.threads, sig, d, p);
}
function linksRebase(op, freshView) {
  const clashes = [];
  const fresh = tagsThreadsOf(freshView);
  if (op.t === "linkset" && tagsThreadFind(fresh, op.key, op.at) < 0 && !fresh.some((t) => threadKey(t) === threadKey(op.to))) {
    clashes.push({ key: op.key, label: linksPeerTitle(op.from), yours: clone(op.to), theirs: null, pick: "yours" });
  }
  return { lists: applyLinksOp(freshView, op), clashes };
}
function cuSpec(id) {
  if (id === "crates") {
    return { check: linksOpCheck, body: linksOpBody, rebase: linksRebase, listsBody: linksListsBody,
      dupe: "already linked", locked: "that is a plain thread; edit it in Tags and threads", gone: "that link is gone; nothing saved" };
  }
  return { check: tagsOpCheck, body: tagsOpBody, rebase: tagsRebase, listsBody: tagsListsBody,
    dupe: "already there", locked: "that is a crate link; edit it in Linked Crates", gone: "that thread is gone; nothing saved" };
}
async function sendCuOp(id, op, opts) {
  opts = opts || {};
  secState();
  if (!st.cab || !st.cab.base || !st.cab.base.view || st.cabEdit) return false;
  if (st.secClash[id]) { secNoteSet(id, "pick yours or theirs first", "err"); paintSection(id, { clash: true }); return false; }
  const spec = cuSpec(id);
  const d = st.deck, p = cabPath();
  const same = () => st.deck === d && cabPath() === p && !!st.cab && !st.cabEdit;
  const base = st.cab.base.view;
  const chk = spec.check(base, op);
  if (chk === "skip") { if (opts.focus) paintSection(id, opts.focus); return true; }
  if (chk) {
    secNoteSet(id, chk === "dupe" ? spec.dupe : chk === "locked" ? spec.locked : spec.gone, "err");
    paintSection(id, opts.focus);
    return false;
  }
  const j = await api("api/cabinets", spec.body(base, op, st.cab.cu_sig, d, p));
  if (!same()) return false;
  if (j.ok) return secSaved(id, j, op, opts, "");
  if (!(j.status === 409 || j.stale)) { secNoteSet(id, j.error || "could not save", "err"); paintSection(id, opts.focus); return false; }
  const fresh = await api("api/crate?" + q({ d, p }));
  if (!same()) return false;
  if (!fresh.ok || !fresh.view) { secNoteSet(id, fresh.error || "could not reload", "err"); paintSection(id, opts.focus); return false; }
  const rb = spec.rebase(op, fresh.view);
  adoptCrate(fresh);
  if (rb.clashes.length) {
    st.secClash[id] = { op, opts, clashes: rb.clashes };
    secNoteSet(id, "", "");
    paintSection(id, { clash: true });
    return false;
  }
  const j2 = await api("api/cabinets", spec.listsBody(op, rb.lists, fresh.cu_sig, d, p));
  if (!same()) return false;
  if (j2.ok) return secSaved(id, j2, op, opts, "merged with a change from elsewhere");
  secNoteSet(id, (j2.status === 409 || j2.stale) ? "it changed again elsewhere; nothing saved" : (j2.error || "could not save"), "err");
  paintSection(id, opts.focus);
  return false;
}
async function sendLinksOp(op, opts) {
  return sendCuOp("crates", op, opts);
}
async function saveLinksPicks() {
  secState();
  const c = st.secClash.crates;
  if (!c) return false;
  delete st.secClash.crates;
  const x = c.clashes[0];
  if (!x || x.pick === "theirs" || !x.yours) { secNoteSet("crates", "kept theirs; your change was not saved", "ok"); paintSection("crates"); return false; }
  const threads = tagsThreadsOf(st.cab && st.cab.base && st.cab.base.view);
  return sendLinksOp({ t: "linkadd", thread: clone(x.yours), at: threads.length }, c.opts || {});
}
function dropLinksPicks() {
  secState();
  delete st.secClash.crates;
  secNoteSet("crates", "kept theirs; your change was not saved", "ok");
  paintSection("crates");
}
function linksUndo() {
  const n = st.secNote && st.secNote.crates;
  if (!n || !n.inv) return;
  const inv = n.inv;
  n.inv = null;
  secEnqueue("crates", () => sendLinksOp(inv, { undo: true, focus: secOn("crates") ? { ladd: true } : null }));
}
function cabCratesReadRowsHTML(v, hint) {
  let crates = "";
  ((v && v.cu && v.cu.threads) || []).forEach((t, i) => {
    if (!isCrateThread(t)) return;
    crates += `<span class="rv-thr xl-row is-scan" data-ed="thr" data-i="${i}"${hint}>${ico("link")}<span class="rv-k">${esc(t.rel || "is")}</span><span class="rv-crate">${crateScanTitle(crateRowOf(crateScanPeer(t)))}</span></span>`;
  });
  const inn = incomingLinkRows(true);
  if (typeof luxLinkGroups === "function") return luxLinkGroups(crates, inn);
  return crates + inn;
}
function cabCratesEditRowsHTML(v) {
  const me = ownCrate();
  let rows = "";
  tagsThreadsOf(v).forEach((t, i) => {
    if (!isCrateThread(t)) return;
    const rev = !!me && xlNorm(t.to) === me && xlNorm(t.from) !== me;
    const at = `data-i="${i}"`;
    rows += `<div class="cab-srow cab-lrow${rev ? " is-rev" : ""}" ${at}><span class="cab-lico" aria-hidden="true">${ico("link")}</span>`
      + `<input class="cab-gin is-rel" data-lf="rel" ${at} type="text" value="${esc(t.rel || "is")}" aria-label="Relation" autocomplete="off">`
      + `<span class="cab-lpeer">${rev ? '<span class="cab-tsep" data-tip="stored as: that card › this card">‹</span>' : ""}${crateScanTitle(crateRowOf(crateScanPeer(t)))}</span>`
      + `<button type="button" class="ico-btn cab-sx" data-lx="1" ${at} data-tip="Unlink" aria-label="Unlink ${esc(linksPeerTitle(t))}">${ico("x")}</button></div>`;
  });
  const inn = incomingLinkRows(true);
  if (inn) rows += `<div class="cab-lin" data-tip="set on the other card">${inn}</div>`;
  return rows;
}
function linksPreviewHTML(r) {
  if (!r || r.why === "none") return "";
  if (r.why === "miss") return `<span class="cab-lmiss">no crate with that id</span>`;
  if (r.why === "self") return `<span class="cab-lmiss">already linked · that is this card</span>`;
  if (r.why === "nohit") {  /* DBX_PLAINPICK (DBX·R 2) */
    const typed = String(((st.secAdd && st.secAdd.crates) || {}).q || "").trim().split(/\s+/).join(" ");
    return `<span class="cab-lmiss">no page called that yet</span>` + (typed && !xlExtract(typed) ? `<div class="cab-lhits" role="listbox" aria-label="No page yet"><button type="button" role="option" class="cab-lhit is-red is-on" data-lred="1">\u201c${esc(typed)}\u201d<small>red link</small></button><button type="button" role="option" class="cab-lhit" data-lplain="1">\u201c${esc(typed)}\u201d<small>plain word</small></button></div>` : "");
  }
  const row = r.row || {};
  const chip = `<span class="cab-lchip h-${esc(row.house || "none")}">${crateLocHTML(crateLocFromRow(row, r.id), { lead: ico("link"), plain: true })}</span>`;
  const hint = r.why === "dupe" ? `<span class="cab-lmiss is-dupe">already linked</span>` : `<span class="cab-lhint">Enter links it</span>`;
  const hits = (r.hits || []).length > 1 ? `<div class="cab-lhits" role="listbox" aria-label="Matching cards">` + r.hits.map((x, i) => `<button type="button" role="option" class="cab-lhit${i === r.sel ? " is-on" : ""}" data-lhit="${i}" aria-selected="${i === r.sel ? "true" : "false"}">${esc(x.title || x.crate)}<small>${esc(crateLocText(crateLocFromRow(x, x.crate)))}</small></button>`).join("") + `</div>` : "";
  return `<div class="cab-lprev-row">${chip}${hint}</div>${hits}`;
}
function cabLinksAddHTML(v) {
  if (!ownCrate()) return `<p class="cab-lnote">This card has no crate id yet, so it cannot link. Nothing here makes one.</p>`;
  const a = st.secAdd && st.secAdd.crates;
  if (!a) return `<button type="button" class="cab-ghost" data-sec-add="crates">${ico("plus")}<span>Add link</span></button>`;
  return `<form class="cab-addrow cab-gadd cab-ladd" data-add="seclink" autocomplete="off"><span class="cab-lico" aria-hidden="true">${ico("link")}</span>`
    + `<input class="cab-gin is-rel" id="secaddlrel" type="text" placeholder="related to" value="${esc(a.rel || "")}" aria-label="Relation" autocomplete="off">`
    + `<input class="cab-gin" id="secaddcrate" type="text" placeholder="type a page title" value="${esc(a.q || "")}" aria-label="Page title or crate id" autocomplete="off" spellcheck="false">`
    + `<button type="submit" class="ico-btn cab-sx is-add" data-tip="Link" aria-label="Link">${ico("plus")}</button></form>`
    + `<div class="cab-lprev" id="seclprev" aria-live="polite">${linksPreviewHTML(linksPick(v, a.q || "", a.sel))}</div>`;
}
function cabLinksClashHTML() {
  const c = st.secClash && st.secClash.crates;
  if (!c || !(c.clashes || []).length) return "";
  const side = (x) => (x == null ? "removed or changed" : "“" + esc((x.rel || "is") + " › " + linksPeerTitle(x)) + "”");
  const rows = c.clashes.map((x, i) => `<div class="cab-sec-pick" data-sec-clash="${i}" role="group" aria-label="${esc(x.label || "link")}: yours or theirs"><span class="cab-sec-pick-k">${esc(x.label || "link")}</span>`
    + `<button type="button" data-side="yours" aria-pressed="${x.pick === "yours" ? "true" : "false"}">Yours ${side(x.yours)}</button>`
    + `<button type="button" data-side="theirs" aria-pressed="${x.pick === "theirs" ? "true" : "false"}">Theirs ${side(x.theirs)}</button></div>`).join("");
  return `<div class="cab-sec-clash" role="group" aria-label="Linked Crates changed elsewhere"><p>This link changed elsewhere while you were saving. Pick yours or theirs:</p>${rows}`
    + `<div class="cab-sec-clash-acts"><button type="button" class="go" data-sec-clash-save="crates">Save picks</button>`
    + `<button type="button" data-sec-clash-drop="crates">Keep theirs</button></div></div>`;
}
function cabCratesSecHTML(v, count) {
  v = v || {};
  const n = typeof count === "number" ? count : cabSecCounts(v).crates;
  const title = "Linked Crates";
  const editing = secOn("crates") && !!st.cab && !st.cabEdit;
  const btn = cabSecBtnHTML("crates", title, editing);
  if (!editing) return cabSec("crates", title, cabCratesReadRowsHTML(v, ' data-tip="Double-click to edit"'), btn, "rv-col", cabSecNoteHTML("crates"), n);
  const body = cabCratesEditRowsHTML(v) + `<div class="cab-srows-add">${cabLinksAddHTML(v)}</div>`;
  return cabSec("crates", title, body, btn, "cab-srows cab-links-edit", cabLinksClashHTML() + cabSecNoteHTML("crates"), n, " is-editing");
}
function linksSavedThread(i) {
  return (st.cab && st.cab.base && st.cab.base.view) ? tagsThreadsOf(st.cab.base.view)[+i] : null;
}
function linksRowCommit(el, focus) {
  if (!el || !el.dataset || !st.cab || !st.cab.base) return;
  const i = +el.dataset.i;
  const from = linksSavedThread(i);
  if (!from || !isCrateThread(from)) return;
  const rel = String(el.value || "").trim() || "is";
  if (rel === String(from.rel || "is")) { if (focus) secFocus(el.closest(".cab-fold"), focus, null); return; }
  const to = clone(from);
  to.rel = rel;
  delete to.id;
  delete to.at;
  secEnqueue("crates", () => sendLinksOp({ t: "linkset", key: threadKey(from), at: i, from: clone(from), to }, { focus }));
}
function linksRemove(i, focus) {
  const t = linksSavedThread(i);
  if (!t || !isCrateThread(t)) return;
  secEnqueue("crates", () => sendLinksOp({ t: "linkdel", key: threadKey(t), at: +i, thread: clone(t) }, { focus }));
}
function linksFlash(el) {
  if (!el) return;
  el.classList.remove("is-flash");
  void el.offsetWidth;
  el.classList.add("is-flash");
}
async function linksAddCommit(opts) {
  secState();
  opts = opts || {};
  if (!st.cab || !st.cab.base) return false;
  const me = ownCrate();
  if (!me) return false;
  const a = st.secAdd.crates || (st.secAdd.crates = {});
  const relEl = document.getElementById("secaddlrel"), qEl = document.getElementById("secaddcrate");
  const raw = String(qEl ? qEl.value : (a.q || ""));
  a.q = raw;
  a.rel = relEl ? relEl.value : (a.rel || "");
  const base = st.cab.base.view;
  let r = linksPick(base, raw, a.sel);
  if (r.why === "miss" && !opts.noFetch) {
    await loadXidx(true);
    r = linksPick(base, raw, a.sel);
  }
  if (opts.idOnly && (!xlExtract(raw) || r.why)) return false;
  const fold = document.querySelector('.pc .cab-body .cab-fold[data-fold="crates"]');
  const prev = document.getElementById("seclprev");
  if (prev) { prev.innerHTML = linksPreviewHTML(r); bindLinksPreview(fold); }
  if (r.why === "dupe" || r.why === "self") {
    const i = tagsThreadsOf(base).findIndex((t) => isCrateThread(t) && (xlNorm(t.from) === r.id || xlNorm(t.to) === r.id));
    linksFlash(fold && i >= 0 ? fold.querySelector(`.cab-lrow[data-i="${i}"]`) : null);
    linksFlash(prev && prev.querySelector(".cab-lmiss"));
    return false;
  }
  if (r.why === "nohit" && !opts.idOnly && raw.trim() && !xlExtract(raw)) return linksRedCommit();
  if (r.why || !r.id) { if (qEl) qEl.focus(); return false; }
  const rel = String(a.rel || "").trim() || "related to";
  const thread = { from: me, rel, to: r.id };
  a.q = "";
  a.sel = 0;
  const ok = await secEnqueue("crates", () => sendLinksOp({ t: "linkadd", thread, at: tagsThreadsOf(base).length }, { focus: { ladd: true } }));
  if (!ok && st.secAdd && st.secAdd.crates && !st.secAdd.crates.q) { st.secAdd.crates.q = raw; paintSection("crates", { ladd: true }); }
  return ok;
}
function linksRefreshPreview(fold) {
  const a = (st.secAdd && st.secAdd.crates) || {};
  const prev = fold && fold.querySelector("#seclprev");
  if (!prev || !st.cab) return;
  const r = linksPick(st.cab.base ? st.cab.base.view : st.cab.view, a.q || "", a.sel);
  prev.innerHTML = linksPreviewHTML(r);
  bindLinksPreview(fold);
  if (r.why === "miss" && Date.now() - (st.xidxAt || 0) > 3000) loadXidx(true).then((did) => { if (did) linksRefreshPreview(fold); });
}
async function linksRedCommit() {  /* DBX_REDLINK: nothing matched, so keep the word as a red link */
  secState();
  if (!st.cab || !st.cab.base) return false;
  const me = ownCrate();
  if (!me) return false;
  const a = st.secAdd.crates || (st.secAdd.crates = {});
  const relEl = document.getElementById("secaddlrel"), qEl = document.getElementById("secaddcrate");
  const word = String(qEl ? qEl.value : (a.q || "")).trim().split(/\s+/).join(" ").replace(/[\[\]|]/g, "").slice(0, 70);
  if (!word || xlExtract(word)) return false;
  const base = st.cab.base.view;
  if (linksHasWord(base, word)) { linksFlash(document.querySelector("#seclprev .cab-lmiss")); return false; }
  const rel = String(relEl ? relEl.value : (a.rel || "")).trim() || "related to";
  const thread = { from: me, rel, to: "[[" + word + "]]" };
  a.q = ""; a.sel = 0;
  return secEnqueue("crates", () => sendLinksOp({ t: "linkadd", thread, at: tagsThreadsOf(base).length }, { focus: { ladd: true } }));
}
async function linksPlainCommit() {  /* DBX_PLAINPICK (DBX·R 2): a plain-word thread, title › rel › word */
  secState();
  if (!st.cab || !st.cab.base) return false;
  const a = st.secAdd.crates || (st.secAdd.crates = {});
  const relEl = document.getElementById("secaddlrel"), qEl = document.getElementById("secaddcrate");
  const word = String(qEl ? qEl.value : (a.q || "")).trim().split(/\s+/).join(" ");
  const rel = String(relEl ? relEl.value : (a.rel || "")).trim() || "related to";
  const from = ((st.card && cardTitleOf(st.card)) || "").trim().split(/\s+/).join(" ");
  if (!word || !from || xlExtract(word)) return false;
  const base = st.cab.base.view;
  const thread = { from, rel, to: word };
  a.q = ""; a.sel = 0;
  paintSection("crates", { ladd: true });
  return secEnqueue("tags", () => sendTagsOp({ t: "thradd", thread, at: tagsThreadsOf(base).length }));
}
function bindLinksPreview(fold) {
  if (!fold) return;
  fold.querySelectorAll("[data-lred]").forEach((b) => {
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = (e) => { e.preventDefault(); linksRedCommit(); };
  });
  fold.querySelectorAll("[data-lplain]").forEach((b) => {
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = (e) => { e.preventDefault(); linksPlainCommit(); };
  });
  fold.querySelectorAll("[data-lhit]").forEach((b) => {
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = (e) => {
      e.preventDefault();
      const a = (st.secAdd && st.secAdd.crates) || {};
      a.sel = +b.getAttribute("data-lhit");
      linksAddCommit({ noFetch: true });
    };
  });
}
async function linksFlush() {
  const box = document.getElementById("secaddcrate");
  if (box && xlExtract(box.value)) await linksAddCommit({ idOnly: true });
  const act = document.activeElement;
  if (act && act.dataset && act.dataset.lf && act.closest && act.closest('.cab-fold[data-fold="crates"]')) linksRowCommit(act, null);
}
function linksNextFocus(fold, el, removing) {
  const rows = Array.from(fold.querySelectorAll(".cab-lrow[data-i]"));
  const row = el.closest(".cab-lrow");
  const k = rows.indexOf(row);
  const nx = k >= 0 ? rows[k + 1] : null;
  if (!nx) return removing && k > 0 ? { lrow: { i: rows[k - 1].dataset.i } } : { ladd: true };
  if (!removing) return { lrow: { i: nx.dataset.i } };
  const ni = +nx.dataset.i;
  return { lrow: { i: ni > +row.dataset.i ? ni - 1 : ni } };
}
function bindCratesSection(fold) {
  if (!fold) return;
  bindCabFolds(fold);
  const btn = fold.querySelector("[data-sec-btn]");
  if (btn) btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (secOn("crates")) secDone("crates"); else secOpen("crates"); };
  const undo = fold.querySelector("[data-sec-undo]");
  if (undo) undo.onclick = (e) => { e.preventDefault(); e.stopPropagation(); linksUndo(); };
  fold.querySelectorAll("[data-sec-clash]").forEach((row) => {
    row.querySelectorAll("button[data-side]").forEach((b) => {
      b.onclick = (e) => {
        e.preventDefault();
        const c = st.secClash && st.secClash.crates;
        const x = c && c.clashes[+row.getAttribute("data-sec-clash")];
        if (!x) return;
        x.pick = b.getAttribute("data-side") === "theirs" ? "theirs" : "yours";
        paintSection("crates", { clash: true });
      };
    });
  });
  const cs = fold.querySelector("[data-sec-clash-save]");
  if (cs) cs.onclick = (e) => { e.preventDefault(); secEnqueue("crates", () => saveLinksPicks()); };
  const cd = fold.querySelector("[data-sec-clash-drop]");
  if (cd) cd.onclick = (e) => { e.preventDefault(); dropLinksPicks(); };
  if (!secOn("crates")) {
    fold.querySelectorAll('[data-ed="thr"]').forEach((el) => {
      el.ondblclick = (e) => {
        e.preventDefault();
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
        secOpen("crates", { lrow: { i: el.dataset.i } });
      };
    });
    return;
  }
  fold.querySelectorAll("[data-lf]").forEach((el) => {
    el.onchange = () => linksRowCommit(el, null);
    el.onkeydown = (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const t = linksSavedThread(el.dataset.i);
        const saved = t ? String(t.rel || "is") : el.value;
        if (el.value !== saved) el.value = saved;
        else secDone("crates");
        return;
      }
      if (e.key !== "Enter" && e.key !== "NumpadEnter") return;
      if (e.altKey || e.shiftKey) return;
      e.preventDefault();
      linksRowCommit(el, linksNextFocus(fold, el, false));
    };
  });
  fold.querySelectorAll("[data-lx]").forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); linksRemove(+b.dataset.i, linksNextFocus(fold, b, true)); };
  });
  const ghost = fold.querySelector("[data-sec-add]");
  if (ghost) ghost.onclick = (e) => { e.preventDefault(); secState(); st.secAdd.crates = st.secAdd.crates || {}; paintSection("crates", { ladd: true }); };
  const form = fold.querySelector('form[data-add="seclink"]');
  if (form) {
    bindAddForms(fold, { seclink: () => linksAddCommit() });
    const a = () => (st.secAdd && st.secAdd.crates) || {};
    const rel = form.querySelector("#secaddlrel"), box = form.querySelector("#secaddcrate");
    if (rel) rel.oninput = () => { a().rel = rel.value; };
    if (box) {
      box.oninput = () => { a().q = box.value; a().sel = 0; linksRefreshPreview(fold); };
      box.addEventListener("keydown", (e) => {
        if (isImeEvent(e) || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
        const n = fold.querySelectorAll("[data-lhit]").length;
        if (!n) return;
        e.preventDefault();
        a().sel = Math.max(0, Math.min(n - 1, (+a().sel || 0) + (e.key === "ArrowDown" ? 1 : -1)));
        linksRefreshPreview(fold);
      });
    }
    form.onkeydown = (e) => {
      if (e.key !== "Escape" || isImeEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (box && box.value) { box.value = ""; a().q = ""; a().sel = 0; linksRefreshPreview(fold); box.focus(); return; }
      secDone("crates");
    };
  }
  bindLinksPreview(fold);
}
/* DBX_SECTIONNOTES 20261126: Cabinet notes on the section engine. Add, edit and remove one note at a
   time: add and edit go through api/cab-note (base_rev guards an edit), remove sends the kept list with
   notes_sig through api/cabinets (the dropped chip moves to _bak). Undo of a remove adds it back as a
   new note. Old read-only notes never get controls. Cards keep the DBX_NOTECARDS slip look. */
function notesChips() { return !!(st.cab && st.cab.base && st.cab.base.chips); }
function notesLive(v) { return ((v && v.notes) || []).filter((n) => n && !noteIsLegacy(n) && noteId(n)); }
function notesFind(v, id) { return notesLive(v).find((n) => noteId(n) === String(id)) || null; }
function noteBits(n) {
  return { house: String((n && n.house) || "io"), title: String((n && n.title) || ""),
    body: String((n && n.body) || ""), classification: String((n && n.classification) || "") };
}
function noteFull(n) {
  const b = noteBits(n);
  ["on", "rel", "pins", "threads"].forEach((k) => { if (n && n[k] != null && n[k] !== "" && !(Array.isArray(n[k]) && !n[k].length)) b[k] = clone(n[k]); });
  return b;
}
function noteTitleClean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
function noteBodyClean(s) { return String(s || "").replace(/\r\n?/g, "\n"); }
function noteSel(s) { return String(s || "").replace(/["\\]/g, "\\$&"); }
function notesOpCheck(base, op) {
  if (!op) return "gone";
  if (op.t === "nadd") return noteTitleClean(op.note && op.note.title) ? "" : "title";
  const cur = notesFind(base, op.id);
  if (op.t === "nset") {
    if (!cur) return "gone";
    if (!noteTitleClean(op.to && op.to.title)) return "title";
    return sameVal(noteBits(cur), op.to) ? "skip" : "";
  }
  if (op.t === "ndel") {
    if (!cur) return "skip";
    if (notesLive(base).some((n) => noteId(n) !== String(op.id) && !noteTitleClean(n.title))) return "blank";
    return "";
  }
  return "gone";
}
function invertNotesOp(op) {
  if (op.t === "nadd") return op.id ? { t: "ndel", id: op.id, note: clone(op.note) } : null;
  if (op.t === "nset") return { t: "nset", id: op.id, from: clone(op.to), to: clone(op.from) };
  if (op.t === "ndel") return { t: "nadd", note: clone(op.note), restore: true };
  return null;
}
function notesOpLabel(op) {
  const t = (op.t === "nset" ? (op.to && op.to.title) : (op.note && op.note.title)) || "untitled";
  if (op.t === "nadd") return (op.restore ? "Restored note “" : "Added note “") + t + "”";
  if (op.t === "nset") return "Edited note “" + t + "”";
  return "Removed note “" + t + "”";
}
function notesOpBody(base, op, sig, d, p) {
  if (op.t === "ndel") {
    const notes = notesLive(base).filter((n) => noteId(n) !== String(op.id))
      .map((n) => ({ id: noteId(n), rev: n.rev, title: n.title, house: n.house || "io" }));
    const body = { d, p, notes };
    if (sig) body.notes_sig = sig;
    return { url: "api/cabinets", body };
  }
  if (op.t === "nset") {
    const cur = notesFind(base, op.id);
    const to = op.to || {};
    return { url: "api/cab-note", body: { d, p, base_rev: cur ? cur.rev : undefined,
      note: { id: String(op.id), house: to.house || "io", title: to.title, body: to.body || "", classification: to.classification || "" } } };
  }
  const n = clone(op.note || {});
  n.house = n.house || "io";
  n.body = n.body || "";
  n.classification = n.classification || "";
  delete n.id;
  return { url: "api/cab-note", body: { d, p, note: n } };
}
function notesRebase(op, freshView) {
  const clashes = [];
  if (op.t === "nadd") return { op, clashes };
  const f = notesFind(freshView, op.id);
  if (op.t === "ndel") {
    if (!f) return { done: true, clashes };
    if (sameVal(noteBits(f), noteBits(op.note))) return { op, clashes };
    clashes.push({ key: op.id, label: noteBits(op.note).title, yours: null, theirs: noteBits(f), pick: "yours" });
    return { clashes };
  }
  if (!f) {
    clashes.push({ key: op.id, label: op.to.title || op.from.title, yours: clone(op.to), theirs: null, pick: "yours" });
    return { clashes };
  }
  const theirs = noteBits(f), merged = clone(theirs);
  let clash = false;
  ["house", "title", "body", "classification"].forEach((k) => {
    if (op.to[k] === op.from[k]) return;
    if (theirs[k] === op.from[k] || theirs[k] === op.to[k]) merged[k] = op.to[k];
    else clash = true;
  });
  if (clash) {
    clashes.push({ key: op.id, label: op.to.title || theirs.title, yours: clone(op.to), theirs, pick: "yours" });
    return { clashes };
  }
  if (sameVal(merged, theirs)) return { done: true, clashes };
  return { op: { t: "nset", id: op.id, from: theirs, to: merged }, clashes };
}
function notesSaved(j, op, opts, extra) {
  if (op && op.t === "nadd" && j && j.note && j.note.id) op = Object.assign({}, op, { id: String(j.note.id) });
  return secSaved("notes", j, op, opts, extra);
}
async function sendNotesOp(op, opts) {
  opts = opts || {};
  secState();
  if (!st.cab || !st.cab.base || !st.cab.base.view || st.cabEdit) return false;
  if (st.secClash.notes) { secNoteSet("notes", "pick yours or theirs first", "err"); paintSection("notes", { clash: true }); return false; }
  const d = st.deck, p = cabPath();
  const same = () => st.deck === d && cabPath() === p && !!st.cab && !st.cabEdit;
  const base = st.cab.base.view;
  const chk = notesOpCheck(base, op);
  if (chk === "skip") { if (opts.focus) paintSection("notes", opts.focus); return true; }
  if (chk) {
    secNoteSet("notes", chk === "title" ? "a note needs a title" : chk === "blank" ? "a note with no title is in the way; use Edit all" : "that note is gone; nothing saved", "err");
    paintSection("notes", opts.focus);
    return false;
  }
  const r = notesOpBody(base, op, st.cab.notes_sig, d, p);
  const j = await api(r.url, r.body);
  if (!same()) return false;
  if (j.ok) return notesSaved(j, op, opts, "");
  if (!(j.status === 409 || j.stale)) {
    secNoteSet("notes", /no such note/i.test(j.error || "") ? "that is an old copy of a note; it stays read-only, nothing saved" : (j.error || "could not save"), "err");
    paintSection("notes", opts.focus);
    return false;
  }
  const fresh = await api("api/crate?" + q({ d, p }));
  if (!same()) return false;
  if (!fresh.ok || !fresh.view) { secNoteSet("notes", fresh.error || "could not reload", "err"); paintSection("notes", opts.focus); return false; }
  const rb = notesRebase(op, fresh.view);
  adoptCrate(fresh);
  if (rb.clashes.length) {
    st.secClash.notes = { op, opts, clashes: rb.clashes };
    secNoteSet("notes", "", "");
    paintSection("notes", { clash: true });
    return false;
  }
  if (rb.done) {
    delete st.secClash.notes;
    secNoteSet("notes", notesOpLabel(op) + " · already like that elsewhere", "ok");
    paintSection("notes", opts.focus);
    return true;
  }
  const r2 = notesOpBody(fresh.view, rb.op, fresh.notes_sig, d, p);
  const j2 = await api(r2.url, r2.body);
  if (!same()) return false;
  if (j2.ok) return notesSaved(j2, rb.op, opts, "merged with a change from elsewhere");
  secNoteSet("notes", (j2.status === 409 || j2.stale) ? "it changed again elsewhere; nothing saved" : (j2.error || "could not save"), "err");
  paintSection("notes", opts.focus);
  return false;
}
async function saveNotesPicks() {
  secState();
  const c = st.secClash.notes;
  if (!c) return false;
  delete st.secClash.notes;
  const x = c.clashes[0];
  if (!x || x.pick === "theirs") { secNoteSet("notes", "kept theirs; your change was not saved", "ok"); paintSection("notes"); return false; }
  const opts = c.opts || {};
  if (c.op.t === "ndel") return sendNotesOp({ t: "ndel", id: c.op.id, note: x.theirs ? Object.assign(noteFull(c.op.note), x.theirs) : clone(c.op.note) }, opts);
  if (!x.theirs) return sendNotesOp({ t: "nadd", note: clone(x.yours) }, opts);
  return sendNotesOp({ t: "nset", id: c.op.id, from: clone(x.theirs), to: clone(x.yours) }, opts);
}
function dropNotesPicks() {
  secState();
  delete st.secClash.notes;
  secNoteSet("notes", "kept theirs; your change was not saved", "ok");
  paintSection("notes");
}
function notesUndo() {
  const n = st.secNote && st.secNote.notes;
  if (!n || !n.inv) return;
  const inv = n.inv;
  n.inv = null;
  secEnqueue("notes", () => sendNotesOp(inv, { undo: true, focus: secOn("notes") ? { nadd: true } : null }));
}
function noteKicker(x, ids) {
  return x.on && ids.has(x.on) && x.rel ? "↳ " + x.rel : (x.classification || "note");
}
function cabNotesReadRowsHTML(v, hint) {
  const notes = (v && v.notes) || [];
  const ids = new Set(notes.map((x) => x.id).filter(Boolean));
  let nts = "";
  visibleNotes(notes).forEach((row) => {
    const x = row.note, i = row.i;
    const h = x.house || "none";
    const ro = noteIsLegacy(x);
    nts += `<div class="rv-note h-${h}"${ro ? "" : ` data-ed="note" data-i="${i}" data-nid="${esc(noteId(x))}"${hint}`} role="listitem">${cabMark(h)}`
      + `<div class="rv-nk">${houseName(h) ? `<span class="rv-nh">${houseName(h)}</span> · ` : ""}${esc(noteKicker(x, ids))}</div>`
      + `<div class="rv-nt">${esc(x.title || "note")}</div>`
      + (x.body ? `<div class="rv-nb">${typeof luxNoteBody === "function" ? luxNoteBody(x.body) : esc(x.body)}</div>` : "") + `</div>`;
  });
  return nts;
}
function cabNotesEditRowsHTML(v) {
  const notes = (v && v.notes) || [];
  const ids = new Set(notes.map((x) => x.id).filter(Boolean));
  let nts = "";
  visibleNotes(notes).forEach((row) => {
    const x = row.note;
    const h = x.house || "none";
    const id = noteId(x);
    if (noteIsLegacy(x) || !id) {
      nts += `<div class="rv-note is-ro h-${h}" data-tip="an old note; it stays read-only">${cabMark(h)}<div class="rv-nk">${houseName(h) ? `<span class="rv-nh">${houseName(h)}</span> · ` : ""}${esc(noteKicker(x, ids))}</div>`
        + `<div class="rv-nt">${esc(x.title || "note")}</div>` + (x.body ? `<div class="rv-nb">${esc(x.body)}</div>` : "") + `</div>`;
      return;
    }
    const at = `data-nid="${esc(id)}"`;
    nts += `<div class="rv-note cab-nrow h-${h}" ${at}>${cabMark(h)}<div class="rv-nk">${houseName(h) ? `<span class="rv-nh">${houseName(h)}</span> · ` : ""}${esc(noteKicker(x, ids))}</div>`
      + `<button type="button" class="ico-btn cab-sx cab-nx" data-nx="1" ${at} data-tip="Remove" aria-label="Remove note ${esc(x.title || "untitled")}">${ico("x")}</button>`
      + `<input class="cab-nin is-title" data-nf="title" ${at} type="text" value="${esc(x.title || "")}" placeholder="title" aria-label="Note title" autocomplete="off">`
      + `<textarea class="cab-nin is-body" data-nf="body" ${at} rows="3" placeholder="note" aria-label="Note text">${esc(x.body || "")}</textarea></div>`;
  });
  return nts;
}
function cabNotesAddHTML(v) {
  const a = st.secAdd && st.secAdd.notes;
  if (!a) return `<button type="button" class="cab-ghost" data-sec-add="notes">${ico("plus")}<span>Add note</span></button>`;
  const h = a.house || guessHouse("notes", ((v && v.notes) || []).map((n) => n.house || "io")) || "io";
  const opts = ["io", "cu", "ab", "dx", "tps"].map((x) => `<option value="${x}"${x === h ? " selected" : ""}>${x.toUpperCase()}</option>`).join("");
  return `<form class="cab-addrow cab-nadd rv-note h-${h}" data-add="secnote" autocomplete="off">${cabMark(h)}`
    + `<select class="cab-pill" id="secaddnhouse" aria-label="Cabinet">${opts}</select>`
    + `<button type="submit" class="ico-btn cab-sx is-add" data-tip="Add note" aria-label="Add note">${ico("plus")}</button>`
    + `<input class="cab-nin is-title" id="secaddntitle" type="text" placeholder="title" value="${esc(a.title || "")}" aria-label="New note title" autocomplete="off">`
    + `<textarea class="cab-nin is-body" id="secaddnbody" rows="3" placeholder="note · Ctrl+Enter saves" aria-label="New note text">${esc(a.body || "")}</textarea></form>`;
}
function cabNotesClashHTML() {
  const c = st.secClash && st.secClash.notes;
  if (!c || !(c.clashes || []).length) return "";
  const side = (x) => (x == null ? "removed" : "“" + esc(x.title || "untitled") + "”" + (x.body ? " · " + esc(String(x.body).replace(/\s+/g, " ").slice(0, 60)) : ""));
  const rows = c.clashes.map((x, i) => `<div class="cab-sec-pick" data-sec-clash="${i}" role="group" aria-label="${esc(x.label || "note")}: yours or theirs"><span class="cab-sec-pick-k">${esc(x.label || "note")}</span>`
    + `<button type="button" data-side="yours" aria-pressed="${x.pick === "yours" ? "true" : "false"}">Yours ${side(x.yours)}</button>`
    + `<button type="button" data-side="theirs" aria-pressed="${x.pick === "theirs" ? "true" : "false"}">Theirs ${side(x.theirs)}</button></div>`).join("");
  return `<div class="cab-sec-clash" role="group" aria-label="Cabinet notes changed elsewhere"><p>This note changed elsewhere while you were saving. Pick yours or theirs:</p>${rows}`
    + `<div class="cab-sec-clash-acts"><button type="button" class="go" data-sec-clash-save="notes">Save picks</button>`
    + `<button type="button" data-sec-clash-drop="notes">Keep theirs</button></div></div>`;
}
function cabNotesSecHTML(v, count) {
  v = v || {};
  const n = typeof count === "number" ? count : cabSecCounts(v).notes;
  const title = "Cabinet notes";
  const can = notesChips();
  const editing = can && secOn("notes") && !!st.cab && !st.cabEdit;
  const btn = can ? cabSecBtnHTML("notes", title, editing) : "";
  if (!editing) return cabSec("notes", title, cabNotesReadRowsHTML(v, ' data-tip="Double-click to edit"'), btn, "rv-notes", cabSecNoteHTML("notes"), n);
  const tail = `<div class="cab-srows-add cab-notes-add">${cabNotesAddHTML(v)}</div>` + cabNotesClashHTML() + cabSecNoteHTML("notes");
  return cabSec("notes", title, cabNotesEditRowsHTML(v), btn, "rv-notes cab-notes-edit", tail, n, " is-editing");
}
function notesCardOf(el) { return el && el.closest ? el.closest(".cab-nrow[data-nid]") : null; }
function notesSavedBits(id) {
  const n = (st.cab && st.cab.base && st.cab.base.view) ? notesFind(st.cab.base.view, id) : null;
  return n ? noteBits(n) : null;
}
function notesRowCommit(el, focus) {
  if (!el || !el.dataset || !st.cab || !st.cab.base) return;
  const card = notesCardOf(el);
  const id = el.dataset.nid;
  const from = notesSavedBits(id);
  if (!card || !from) return;
  const tEl = card.querySelector('[data-nf="title"]'), bEl = card.querySelector('[data-nf="body"]');
  const to = Object.assign({}, from, { title: noteTitleClean(tEl ? tEl.value : from.title), body: noteBodyClean(bEl ? bEl.value : from.body) });
  if (!to.title) { secNoteSet("notes", "a note needs a title", "err"); paintSection("notes", { nrow: { id, part: "title" } }); return; }
  if (sameVal(to, from)) { if (focus) secFocus(card.closest(".cab-fold"), focus, null); return; }
  secEnqueue("notes", () => sendNotesOp({ t: "nset", id, from, to }, { focus }));
}
function notesRemove(id, focus) {
  const n = (st.cab && st.cab.base && st.cab.base.view) ? notesFind(st.cab.base.view, id) : null;
  if (!n) return;
  secEnqueue("notes", () => sendNotesOp({ t: "ndel", id: String(id), note: noteFull(n) }, { focus }));
}
async function notesAddCommit() {
  secState();
  if (!st.cab || !st.cab.base) return false;
  const a = st.secAdd.notes || (st.secAdd.notes = {});
  const hEl = document.getElementById("secaddnhouse"), tEl = document.getElementById("secaddntitle"), bEl = document.getElementById("secaddnbody");
  const house = /^(io|cu|ab|dx|tps)$/.test((hEl && hEl.value) || "") ? hEl.value : (a.house || "io");
  const title = noteTitleClean(tEl ? tEl.value : a.title);
  const body = noteBodyClean(bEl ? bEl.value : (a.body || "")).replace(/^\n+|\n+$/g, "");
  a.house = house;
  if (!title) {
    a.title = ""; a.body = body;
    if (!body.trim()) return true;
    secNoteSet("notes", "a note needs a title", "err");
    paintSection("notes", { nadd: true });
    return false;
  }
  a.title = ""; a.body = "";
  st.cabGuess = st.cabGuess || {};
  st.cabGuess.notes = house;
  const ok = await secEnqueue("notes", () => sendNotesOp({ t: "nadd", note: { house, title, body, classification: "" } }, { focus: { nadd: true } }));
  if (!ok && st.secAdd && st.secAdd.notes && !st.secAdd.notes.title) {
    st.secAdd.notes.title = title;
    st.secAdd.notes.body = body;
    paintSection("notes", { nadd: true });
  }
  return ok;
}
async function notesFlush() {
  const t = document.getElementById("secaddntitle"), b = document.getElementById("secaddnbody");
  if ((t && t.value.trim()) || (b && b.value.trim())) await notesAddCommit();
  const act = document.activeElement;
  if (act && act.dataset && act.dataset.nf && act.closest && act.closest('.cab-fold[data-fold="notes"]')) notesRowCommit(act, null);
}
function notesNextFocus(fold, el, removing) {
  const cards = Array.from(fold.querySelectorAll(".cab-nrow[data-nid]"));
  const k = cards.indexOf(notesCardOf(el));
  const nx = k >= 0 ? cards[k + 1] : null;
  if (nx) return { nrow: { id: nx.dataset.nid, part: "title" } };
  if (removing && k > 0) return { nrow: { id: cards[k - 1].dataset.nid, part: "title" } };
  return { nadd: true };
}
function bindNotesSection(fold) {
  if (!fold) return;
  bindCabFolds(fold);
  const btn = fold.querySelector("[data-sec-btn]");
  if (btn) btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (secOn("notes")) secDone("notes"); else secOpen("notes"); };
  const undo = fold.querySelector("[data-sec-undo]");
  if (undo) undo.onclick = (e) => { e.preventDefault(); e.stopPropagation(); notesUndo(); };
  fold.querySelectorAll("[data-sec-clash]").forEach((row) => {
    row.querySelectorAll("button[data-side]").forEach((b) => {
      b.onclick = (e) => {
        e.preventDefault();
        const c = st.secClash && st.secClash.notes;
        const x = c && c.clashes[+row.getAttribute("data-sec-clash")];
        if (!x) return;
        x.pick = b.getAttribute("data-side") === "theirs" ? "theirs" : "yours";
        paintSection("notes", { clash: true });
      };
    });
  });
  const cs = fold.querySelector("[data-sec-clash-save]");
  if (cs) cs.onclick = (e) => { e.preventDefault(); secEnqueue("notes", () => saveNotesPicks()); };
  const cd = fold.querySelector("[data-sec-clash-drop]");
  if (cd) cd.onclick = (e) => { e.preventDefault(); dropNotesPicks(); };
  if (!secOn("notes")) {
    if (!notesChips()) return;
    fold.querySelectorAll('[data-ed="note"][data-nid]').forEach((el) => {
      el.ondblclick = (e) => {
        e.preventDefault();
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
        const bodyHit = !!(e.target && e.target.closest && e.target.closest(".rv-nb"));
        secOpen("notes", { nrow: { id: el.dataset.nid, part: bodyHit ? "body" : "title" } });
      };
    });
    return;
  }
  fold.querySelectorAll("[data-nf]").forEach((el) => {
    el.onchange = () => notesRowCommit(el, null);
    el.onkeydown = (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const card = notesCardOf(el), from = notesSavedBits(el.dataset.nid);
        const tEl = card && card.querySelector('[data-nf="title"]'), bEl = card && card.querySelector('[data-nf="body"]');
        const dirty = !!from && ((tEl && tEl.value !== from.title) || (bEl && noteBodyClean(bEl.value) !== from.body));
        if (dirty) { if (tEl) tEl.value = from.title; if (bEl) bEl.value = from.body; }
        else secDone("notes");
        return;
      }
      if (e.key !== "Enter" && e.key !== "NumpadEnter") return;
      const ta = el.tagName === "TEXTAREA";
      const cmd = !!(e.ctrlKey || e.metaKey);
      if (ta && !cmd) return;
      if (!ta && (e.altKey || e.shiftKey)) return;
      e.preventDefault();
      if (!ta && !cmd) { notesRowCommit(el, { nrow: { id: el.dataset.nid, part: "body" } }); return; }
      notesRowCommit(el, notesNextFocus(fold, el, false));
    };
  });
  fold.querySelectorAll("[data-nx]").forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); notesRemove(b.dataset.nid, notesNextFocus(fold, b, true)); };
  });
  const ghost = fold.querySelector("[data-sec-add]");
  if (ghost) ghost.onclick = (e) => { e.preventDefault(); secState(); st.secAdd.notes = st.secAdd.notes || {}; paintSection("notes", { nadd: true }); };
  const form = fold.querySelector('form[data-add="secnote"]');
  if (form) {
    bindAddForms(fold, { secnote: () => notesAddCommit() });
    const a = () => (st.secAdd && st.secAdd.notes) || {};
    const hs = form.querySelector("#secaddnhouse"), t = form.querySelector("#secaddntitle"), b = form.querySelector("#secaddnbody");
    if (hs) hs.onchange = () => { a().house = hs.value; a().title = t ? t.value : ""; a().body = b ? b.value : ""; paintSection("notes", { nadd: true }); };
    if (t) t.oninput = () => { a().title = t.value; };
    if (b) b.oninput = () => { a().body = b.value; };
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || isImeEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if ((t && t.value) || (b && b.value)) { if (t) t.value = ""; if (b) b.value = ""; a().title = ""; a().body = ""; if (t) t.focus(); return; }
      secDone("notes");
    });
  }
}
/* DBX_SECTIONSTAMPS 20261126: Stamps on the section engine. One stamp at a time (title, when, grain);
   every save sends the whole tps.stamps list with meta_sig to api/cabinets (meta.yaml only, never cu).
   The created stamp is protected: never edited, removed, or faked, and always sent back as it is. */
function stampGrains() { return ["clock", "hour", "day", "month", "year"]; }
function stampsList(v) {
  let t = v && v.tps;
  if (!Array.isArray(t)) t = (t && Array.isArray(t.stamps)) ? t.stamps : [];
  return t.filter((s) => s && String(s.title || "").trim() && stampHasWhen(s.at));
}
/* DBX_HISTORICSTAMPS 20261228: a stamp's "at" is epoch seconds and may be negative (dates before 1970).
   0, empty, or not a number means "no date". */
function stampHasWhen(at) { if (at === null || at === undefined || at === "") return false; const n = +at; return Number.isFinite(n) && n !== 0; }
function stampRow(s) {
  const row = (s && s.id) ? { id: String(s.id) } : {};
  row.title = String((s && s.title) || "").trim();
  row.at = Math.floor(+(s && s.at) || 0);
  row.grain = stampGrains().indexOf(s && s.grain) >= 0 ? s.grain : "day";
  return row;
}
function stampBits(s) { const r = stampRow(s); delete r.id; return r; }
function stampIsCreated(s) { return /^created$/i.test(String((s && s.title) || "").trim()) || /^created-/.test(String((s && s.id) || "")); }
function stampFind(v, id) { return stampsList(v).find((s) => String(s.id || "") === String(id)) || null; }
function stampPad(n) { return String(n).padStart(2, "0"); }
function stampLocal(at) {
  const n = +at;
  if (!stampHasWhen(n)) return "";
  const d = new Date(n * 1000);
  return String(d.getFullYear()).padStart(4, "0") + "-" + stampPad(d.getMonth() + 1) + "-" + stampPad(d.getDate()) + "T" + stampPad(d.getHours()) + ":" + stampPad(d.getMinutes());
}
function stampAt(val, keep) {
  const s = String(val || "").trim();
  if (keep && s === stampLocal(keep)) return +keep;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
  if (!m) return 0;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), 0);
  if (isNaN(d.getTime())) return 0;
  d.setFullYear(+m[1]);  /* years 0001-0099 would otherwise become 1901-1999 */
  const secs = Math.floor(d.getTime() / 1000);
  return secs === 0 ? 1 : secs;  /* 0 is reserved for "no date" */
}
function applyStampsOp(list, op) {
  const rows = (list || []).map(stampRow);
  if (op.t === "sadd") return rows.concat([stampRow(op.stamp)]);
  if (op.t === "sset") return rows.map((r) => (r.id === String(op.id) ? Object.assign(r, stampBits(op.to)) : r));
  if (op.t === "sdel") return rows.filter((r) => r.id !== String(op.id));
  return rows;
}
function stampsOpCheck(base, op) {
  const list = stampsList(base);
  if (op.t === "sadd") {
    const s = stampBits(op.stamp);
    if (!s.title) return "title";
    if (!stampHasWhen(s.at)) return "when";
    if (stampIsCreated({ title: s.title })) return "locked";
    if (list.some((r) => String(r.title).trim().toLowerCase() === s.title.toLowerCase() && +r.at === s.at)) return "dupe";
    return "";
  }
  const cur = stampFind(base, op.id);
  if (op.t === "sset") {
    if (!cur) return "gone";
    if (stampIsCreated(cur)) return "locked";
    const to = stampBits(op.to);
    if (!to.title) return "title";
    if (!stampHasWhen(to.at)) return "when";
    if (stampIsCreated({ title: to.title })) return "locked";
    return sameVal(stampBits(cur), to) ? "skip" : "";
  }
  if (op.t === "sdel") {
    if (!cur) return "skip";
    return stampIsCreated(cur) ? "locked" : "";
  }
  return "gone";
}
function invertStampsOp(op) {
  if (op.t === "sadd") return op.id ? { t: "sdel", id: op.id, stamp: Object.assign(stampBits(op.stamp), { id: op.id }) } : null;
  if (op.t === "sset") return { t: "sset", id: op.id, from: clone(op.to), to: clone(op.from) };
  if (op.t === "sdel") return { t: "sadd", stamp: clone(op.stamp), restore: true };
  return null;
}
function stampsOpLabel(op) {
  const t = (op.t === "sset" ? (op.to && op.to.title) : (op.stamp && op.stamp.title)) || "stamp";
  if (op.t === "sadd") return (op.restore ? "Restored stamp “" : "Stamped “") + t + "”";
  if (op.t === "sset") return "Edited stamp “" + t + "”";
  return "Removed stamp “" + t + "”";
}
function stampsOpBody(base, op, sig, d, p) {
  return { d, p, meta_sig: sig == null ? "" : sig, tps: { stamps: applyStampsOp(stampsList(base), op) } };
}
function stampsRebase(op, freshView) {
  const clashes = [];
  const list = stampsList(freshView);
  if (op.t === "sadd") {
    const s = stampBits(op.stamp);
    if (list.some((r) => String(r.title).trim().toLowerCase() === s.title.toLowerCase() && +r.at === s.at)) return { done: true, clashes };
    return { op, clashes };
  }
  const f = stampFind(freshView, op.id);
  if (op.t === "sdel") {
    if (!f) return { done: true, clashes };
    if (sameVal(stampBits(f), stampBits(op.stamp))) return { op, clashes };
    clashes.push({ key: op.id, label: op.stamp.title, yours: null, theirs: stampBits(f), pick: "yours" });
    return { clashes };
  }
  if (!f) {
    clashes.push({ key: op.id, label: op.to.title || op.from.title, yours: clone(op.to), theirs: null, pick: "yours" });
    return { clashes };
  }
  const theirs = stampBits(f), merged = clone(theirs);
  let clash = false;
  ["title", "at", "grain"].forEach((k) => {
    if (op.to[k] === op.from[k]) return;
    if (theirs[k] === op.from[k] || theirs[k] === op.to[k]) merged[k] = op.to[k];
    else clash = true;
  });
  if (clash) {
    clashes.push({ key: op.id, label: op.to.title || theirs.title, yours: clone(op.to), theirs, pick: "yours" });
    return { clashes };
  }
  if (sameVal(merged, theirs)) return { done: true, clashes };
  return { op: { t: "sset", id: op.id, from: theirs, to: merged }, clashes };
}
function stampsSaved(j, op, opts, extra) {
  if (op && op.t === "sadd" && !op.id) {
    const s = stampBits(op.stamp);
    const hit = stampsList(j && j.view).find((r) => String(r.title).trim() === s.title && +r.at === s.at);
    if (hit && hit.id) op = Object.assign({}, op, { id: String(hit.id) });
  }
  return secSaved("stamps", j, op, opts, extra);
}
async function sendStampsOp(op, opts) {
  opts = opts || {};
  secState();
  if (!st.cab || !st.cab.base || !st.cab.base.view || st.cabEdit) return false;
  if (st.secClash.stamps) { secNoteSet("stamps", "pick yours or theirs first", "err"); paintSection("stamps", { clash: true }); return false; }
  const d = st.deck, p = cabPath();
  const same = () => st.deck === d && cabPath() === p && !!st.cab && !st.cabEdit;
  const base = st.cab.base.view;
  const chk = stampsOpCheck(base, op);
  if (chk === "skip") { if (opts.focus) paintSection("stamps", opts.focus); return true; }
  if (chk) {
    secNoteSet("stamps", ({ title: "a stamp needs a title", when: "a stamp needs a when", dupe: "already stamped",
      locked: "the created stamp is kept as it is", gone: "that stamp is gone; nothing saved" })[chk] || "could not save", "err");
    paintSection("stamps", opts.focus);
    return false;
  }
  const j = await api("api/cabinets", stampsOpBody(base, op, st.cab.meta_sig, d, p));
  if (!same()) return false;
  if (j.ok) return stampsSaved(j, op, opts, "");
  if (!(j.status === 409 || j.stale)) { secNoteSet("stamps", j.error || "could not save", "err"); paintSection("stamps", opts.focus); return false; }
  const fresh = await api("api/crate?" + q({ d, p }));
  if (!same()) return false;
  if (!fresh.ok || !fresh.view) { secNoteSet("stamps", fresh.error || "could not reload", "err"); paintSection("stamps", opts.focus); return false; }
  const rb = stampsRebase(op, fresh.view);
  adoptCrate(fresh);
  if (rb.clashes.length) {
    st.secClash.stamps = { op, opts, clashes: rb.clashes };
    secNoteSet("stamps", "", "");
    paintSection("stamps", { clash: true });
    return false;
  }
  if (rb.done) {
    secNoteSet("stamps", stampsOpLabel(op) + " · already like that elsewhere", "ok");
    paintSection("stamps", opts.focus);
    return true;
  }
  const j2 = await api("api/cabinets", stampsOpBody(fresh.view, rb.op, fresh.meta_sig, d, p));
  if (!same()) return false;
  if (j2.ok) return stampsSaved(j2, rb.op, opts, "merged with a change from elsewhere");
  secNoteSet("stamps", (j2.status === 409 || j2.stale) ? "it changed again elsewhere; nothing saved" : (j2.error || "could not save"), "err");
  paintSection("stamps", opts.focus);
  return false;
}
async function saveStampsPicks() {
  secState();
  const c = st.secClash.stamps;
  if (!c) return false;
  delete st.secClash.stamps;
  const x = c.clashes[0];
  if (!x || x.pick === "theirs") { secNoteSet("stamps", "kept theirs; your change was not saved", "ok"); paintSection("stamps"); return false; }
  const opts = c.opts || {};
  if (c.op.t === "sdel") return sendStampsOp({ t: "sdel", id: c.op.id, stamp: Object.assign({ id: c.op.id }, x.theirs || stampBits(c.op.stamp)) }, opts);
  if (!x.theirs) return sendStampsOp({ t: "sadd", stamp: clone(x.yours) }, opts);
  return sendStampsOp({ t: "sset", id: c.op.id, from: clone(x.theirs), to: clone(x.yours) }, opts);
}
function dropStampsPicks() {
  secState();
  delete st.secClash.stamps;
  secNoteSet("stamps", "kept theirs; your change was not saved", "ok");
  paintSection("stamps");
}
function stampsUndo() {
  const n = st.secNote && st.secNote.stamps;
  if (!n || !n.inv) return;
  const inv = n.inv;
  n.inv = null;
  secEnqueue("stamps", () => sendStampsOp(inv, { undo: true, focus: secOn("stamps") ? { sadd: true } : null }));
}
function stampGrainOptions(pick) {
  return stampGrains().map((g) => `<option value="${g}"${g === pick ? " selected" : ""}>${g}</option>`).join("");
}
/* Show any dated stamp, including dates before September 2001 and before 1970, which when() leaves as raw numbers. */
function stampWhenShown(at) {
  if (!stampHasWhen(at)) return when(at) == null ? "" : when(at);
  const n = +at;
  if (n > 1e9) return when(n);
  return new Date(n * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}
function stampWhenText(t) {
  return String(stampWhenShown(t.at)) + (t.grain ? " · " + t.grain : "");
}
/* DBX_RAIL 20261213: the TPS sheet follows term-tps.css. Eras (meta.yaml tps.eras, written by CAB's PIN EVENT)
   show as worldline slips (.era-slip: title, EV code, what happened, perspective · when); stamps are small mono
   rows on the dashed paper (.tps-stamp: label, .tps-when, .tps-unix), not boxed stamps. */
function cabErasHTML(v) {
  const eras = ((v && v.eras) || []).filter((e) => e && e.title);
  if (!eras.length) return "";
  return `<div class="era-slips" role="list" aria-label="Worldline"><div class="era-head">worldline</div>`
    + eras.map((e, n) => `<article class="era-slip era-slip-n${(n % 3) + 1}" role="listitem"><span class="era-slip-title">${esc(e.title)}</span>`
      + (e.code ? `<p class="era-code">${esc(e.code)}</p>` : "")
      + (e.body ? `<p class="era-slip-body">${esc(e.body)}</p>` : "")
      + `<div class="era-slip-meta">${e.perspective ? `<span class="era-sit">${esc(e.perspective)}</span>` : ""}${e.at ? `<span class="era-sit-when">${esc(String(when(e.at) || ""))}</span>` : ""}</div></article>`).join("")
    + `</div>`;
}
function cabStampsReadRowsHTML(v, hint) {
  const rows = houseBits(v).tps.map((t) => {
    const lock = stampIsCreated(t);
    const hook = t.id ? ` data-ed="stamp" data-sid="${esc(t.id)}"${hint}` : "";
    return `<div class="rv-stamp tps-stamp h-tps${lock ? " is-created" : ""}"${hook} role="listitem" aria-label="Stamp ${esc(t.title || "stamp")}, ${esc(stampWhenText(t))}${lock ? ", protected" : ""}">`
      + `<span class="tps-label">${esc(t.title || "stamp")}</span>`
      + `<span class="tps-value"><span class="tps-when">${esc(stampWhenText(t))}</span>${t.at ? `<code class="tps-unix">${esc(String(t.at))}</code>` : ""}</span></div>`;
  }).join("");
  return cabErasHTML(v) + (rows ? `<div class="tps-dates"><div class="era-head">filed</div>${rows}</div>` : "");
}
function cabStampsEditRowsHTML(v) {
  return houseBits(v).tps.map((t) => {
    const id = String(t.id || "");
    if (stampIsCreated(t) || !id) {
      return `<div class="cab-srow cab-strow is-ro h-tps" data-tip="The created stamp is kept as it is">${cabMark("tps")}`
        + `<span class="cab-srow-k">${esc(t.title || "stamp")}</span><span class="cab-srow-v">${esc(stampWhenText(t))}</span>`
        + `<span class="cab-slock" role="img" aria-label="protected">${ico("lock")}</span></div>`;
    }
    const at = `data-sid="${esc(id)}"`;
    return `<div class="cab-srow cab-strow h-tps" ${at}>${cabMark("tps")}`
      + `<input class="cab-gin" data-tsf="title" ${at} type="text" value="${esc(t.title || "")}" aria-label="Stamp title" autocomplete="off">`
      + `<input class="cab-gin is-when" data-tsf="at" ${at} type="datetime-local" value="${esc(stampLocal(t.at))}" aria-label="When">`
      + `<select class="cab-pill" data-tsf="grain" ${at} aria-label="Grain">${stampGrainOptions(t.grain || "day")}</select>`
      + `<button type="button" class="ico-btn cab-sx" data-stx="1" ${at} data-tip="Remove" aria-label="Remove stamp ${esc(t.title || "stamp")}">${ico("x")}</button></div>`;
  }).join("");
}
function cabStampsAddHTML() {
  const a = st.secAdd && st.secAdd.stamps;
  if (!a) return `<button type="button" class="cab-ghost" data-sec-add="stamps">${ico("plus")}<span>Add stamp</span></button>`;
  const whenVal = a.when || stampLocal(Math.floor(Date.now() / 1000));
  return `<form class="cab-addrow cab-gadd cab-sadd" data-add="secstamp" autocomplete="off">${cabMark("tps")}`
    + `<input class="cab-gin" id="secaddstitle" type="text" placeholder="stamp" value="${esc(a.title || "")}" aria-label="New stamp title" autocomplete="off">`
    + `<input class="cab-gin is-when" id="secaddswhen" type="datetime-local" value="${esc(whenVal)}" aria-label="When">`
    + `<select class="cab-pill" id="secaddsgrain" aria-label="Grain">${stampGrainOptions(a.grain || "day")}</select>`
    + `<button type="submit" class="ico-btn cab-sx is-add" data-tip="Add stamp" aria-label="Add stamp">${ico("plus")}</button></form>`;
}
function cabStampsClashHTML() {
  const c = st.secClash && st.secClash.stamps;
  if (!c || !(c.clashes || []).length) return "";
  const side = (x) => (x == null ? "removed" : "“" + esc(x.title || "stamp") + "” " + esc(stampWhenText(x)));
  const rows = c.clashes.map((x, i) => `<div class="cab-sec-pick" data-sec-clash="${i}" role="group" aria-label="${esc(x.label || "stamp")}: yours or theirs"><span class="cab-sec-pick-k">${esc(x.label || "stamp")}</span>`
    + `<button type="button" data-side="yours" aria-pressed="${x.pick === "yours" ? "true" : "false"}">Yours ${side(x.yours)}</button>`
    + `<button type="button" data-side="theirs" aria-pressed="${x.pick === "theirs" ? "true" : "false"}">Theirs ${side(x.theirs)}</button></div>`).join("");
  return `<div class="cab-sec-clash" role="group" aria-label="Stamps changed elsewhere"><p>This stamp changed elsewhere while you were saving. Pick yours or theirs:</p>${rows}`
    + `<div class="cab-sec-clash-acts"><button type="button" class="go" data-sec-clash-save="stamps">Save picks</button>`
    + `<button type="button" data-sec-clash-drop="stamps">Keep theirs</button></div></div>`;
}
function cabStampsSecHTML(v, count) {
  v = v || {};
  const n = typeof count === "number" ? count : cabSecCounts(v).stamps;
  const title = "Stamps";
  const editing = secOn("stamps") && !!st.cab && !st.cabEdit;
  const btn = cabSecBtnHTML("stamps", title, editing);
  if (!editing) return cabSec("stamps", title, cabStampsReadRowsHTML(v, ' data-tip="Double-click to edit"'), btn, "rv-row rv-stamps", cabSecNoteHTML("stamps"), n);
  const tail = `<div class="cab-srows-add">${cabStampsAddHTML()}</div>` + cabStampsClashHTML() + cabSecNoteHTML("stamps");
  return cabSec("stamps", title, cabStampsEditRowsHTML(v), btn, "cab-srows cab-stamps-edit", tail, n, " is-editing");
}
function stampsSavedRow(id) {
  const s = (st.cab && st.cab.base && st.cab.base.view) ? stampFind(st.cab.base.view, id) : null;
  return s ? stampBits(s) : null;
}
function stampsRowCommit(el, focus) {
  if (!el || !el.dataset || !st.cab || !st.cab.base) return;
  const row = el.closest(".cab-strow[data-sid]");
  const id = el.dataset.sid;
  const from = stampsSavedRow(id);
  if (!row || !from) return;
  const tEl = row.querySelector('[data-tsf="title"]'), aEl = row.querySelector('[data-tsf="at"]'), gEl = row.querySelector('[data-tsf="grain"]');
  const to = { title: String(tEl ? tEl.value : from.title).replace(/\s+/g, " ").trim(), at: aEl ? stampAt(aEl.value, from.at) : from.at, grain: gEl ? gEl.value : from.grain };
  if (sameVal(to, from)) { if (focus) secFocus(row.closest(".cab-fold"), focus, null); return; }
  secEnqueue("stamps", () => sendStampsOp({ t: "sset", id, from, to }, { focus }));
}
function stampsRemove(id, focus) {
  const s = (st.cab && st.cab.base && st.cab.base.view) ? stampFind(st.cab.base.view, id) : null;
  if (!s) return;
  secEnqueue("stamps", () => sendStampsOp({ t: "sdel", id: String(id), stamp: stampRow(s) }, { focus }));
}
async function stampsAddCommit() {
  secState();
  if (!st.cab || !st.cab.base) return false;
  const a = st.secAdd.stamps || (st.secAdd.stamps = {});
  const tEl = document.getElementById("secaddstitle"), wEl = document.getElementById("secaddswhen"), gEl = document.getElementById("secaddsgrain");
  const title = String(tEl ? tEl.value : (a.title || "")).replace(/\s+/g, " ").trim();
  const whenVal = wEl ? wEl.value : (a.when || "");
  const grain = gEl ? gEl.value : (a.grain || "day");
  a.grain = grain;
  if (!title) { a.title = ""; return true; }
  const stamp = { title, at: stampAt(whenVal), grain };
  const whenDraft = a.whenEdited ? { whenEdited: true, whenInitial: a.whenInitial } : {};
  a.title = ""; a.when = "";
  delete a.whenEdited;
  delete a.whenInitial;
  const ok = await secEnqueue("stamps", () => sendStampsOp({ t: "sadd", stamp }, { focus: { sadd: true } }));
  if (!ok && st.secAdd && st.secAdd.stamps && !st.secAdd.stamps.title) {
    Object.assign(st.secAdd.stamps, whenDraft);
    st.secAdd.stamps.title = title;
    st.secAdd.stamps.when = whenVal;
    paintSection("stamps", { sadd: true });
  }
  return ok;
}
async function stampsFlush() {
  const t = document.getElementById("secaddstitle");
  if (t && t.value.trim()) await stampsAddCommit();
  const act = document.activeElement;
  if (act && act.dataset && act.dataset.tsf && act.closest && act.closest('.cab-fold[data-fold="stamps"]')) stampsRowCommit(act, null);
}
function stampsNextFocus(fold, el, removing) {
  const rows = Array.from(fold.querySelectorAll(".cab-strow[data-sid]"));
  const k = rows.indexOf(el.closest(".cab-strow"));
  const nx = k >= 0 ? rows[k + 1] : null;
  if (nx) return { srow: { id: nx.dataset.sid } };
  if (removing && k > 0) return { srow: { id: rows[k - 1].dataset.sid } };
  return { sadd: true };
}
function bindStampsSection(fold) {
  if (!fold) return;
  bindCabFolds(fold);
  const btn = fold.querySelector("[data-sec-btn]");
  if (btn) btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (secOn("stamps")) secDone("stamps"); else secOpen("stamps"); };
  const undo = fold.querySelector("[data-sec-undo]");
  if (undo) undo.onclick = (e) => { e.preventDefault(); e.stopPropagation(); stampsUndo(); };
  fold.querySelectorAll("[data-sec-clash]").forEach((row) => {
    row.querySelectorAll("button[data-side]").forEach((b) => {
      b.onclick = (e) => {
        e.preventDefault();
        const c = st.secClash && st.secClash.stamps;
        const x = c && c.clashes[+row.getAttribute("data-sec-clash")];
        if (!x) return;
        x.pick = b.getAttribute("data-side") === "theirs" ? "theirs" : "yours";
        paintSection("stamps", { clash: true });
      };
    });
  });
  const cs = fold.querySelector("[data-sec-clash-save]");
  if (cs) cs.onclick = (e) => { e.preventDefault(); secEnqueue("stamps", () => saveStampsPicks()); };
  const cd = fold.querySelector("[data-sec-clash-drop]");
  if (cd) cd.onclick = (e) => { e.preventDefault(); dropStampsPicks(); };
  if (!secOn("stamps")) {
    fold.querySelectorAll('[data-ed="stamp"]').forEach((el) => {
      el.ondblclick = (e) => {
        e.preventDefault();
        const sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
        const s = stampFind(st.cab && st.cab.view, el.dataset.sid);
        secOpen("stamps", s && !stampIsCreated(s) ? { srow: { id: el.dataset.sid } } : null);
      };
    });
    return;
  }
  fold.querySelectorAll("[data-tsf]").forEach((el) => {
    el.onchange = () => stampsRowCommit(el, null);
    el.onkeydown = (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const row = el.closest(".cab-strow"), from = stampsSavedRow(el.dataset.sid);
        const tEl = row && row.querySelector('[data-tsf="title"]'), aEl = row && row.querySelector('[data-tsf="at"]'), gEl = row && row.querySelector('[data-tsf="grain"]');
        const dirty = !!from && ((tEl && tEl.value !== from.title) || (aEl && aEl.value !== stampLocal(from.at)) || (gEl && gEl.value !== from.grain));
        if (dirty) { if (tEl) tEl.value = from.title; if (aEl) aEl.value = stampLocal(from.at); if (gEl) gEl.value = from.grain; }
        else secDone("stamps");
        return;
      }
      if (e.key !== "Enter" && e.key !== "NumpadEnter") return;
      if (e.altKey || e.shiftKey) return;
      e.preventDefault();
      stampsRowCommit(el, stampsNextFocus(fold, el, false));
    };
  });
  fold.querySelectorAll("[data-stx]").forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); stampsRemove(b.dataset.sid, stampsNextFocus(fold, b, true)); };
  });
  const ghost = fold.querySelector("[data-sec-add]");
  if (ghost) ghost.onclick = (e) => { e.preventDefault(); secState(); st.secAdd.stamps = st.secAdd.stamps || {}; paintSection("stamps", { sadd: true }); };
  const form = fold.querySelector('form[data-add="secstamp"]');
  if (form) {
    const a = () => (st.secAdd && st.secAdd.stamps) || {};
    const t = form.querySelector("#secaddstitle"), w = form.querySelector("#secaddswhen"), g = form.querySelector("#secaddsgrain");
    if (t) t.oninput = () => { a().title = t.value; };
    if (w) w.oninput = () => {
      const draft = a();
      if (!draft.whenEdited) draft.whenInitial = w.defaultValue;
      draft.whenEdited = true;
      draft.when = w.value;
    };
    if (g) g.onchange = () => { a().grain = g.value; };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (form.dataset.busy === "1") return;
      form.dataset.busy = "1";
      try { await stampsAddCommit(); } finally { if (form.isConnected) form.dataset.busy = ""; }
    });
    form.addEventListener("keydown", (e) => {
      if (isImeEvent(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (t && t.value) { t.value = ""; a().title = ""; t.focus(); return; }
        secDone("stamps");
        return;
      }
      if ((e.key === "Enter" || e.key === "NumpadEnter") && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (typeof form.requestSubmit === "function") form.requestSubmit();
        else form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      }
    });
  }
}
function cabReadHTML(v) {
  v = v || {};
  const n = cabSecCounts(v);
  return `<div class="cab-stale" id="cabstale" hidden></div><div class="cab-read">`
    + cabCratesSecHTML(v, n.crates)
    + cabMetaSecHTML(v, n.meta)
    + cabTagsSecHTML(v, n.tags)
    + cabNotesSecHTML(v, n.notes)
    + cabStampsSecHTML(v, n.stamps)
    + `</div><div class="led-sub">${esc(v.path || "")}</div>`;
}

function cabFocusSelector(f) {
  if (!f) return [];
  const i = String(+f.i || 0);
  if (f.ed === "f") {
    const h = /^(io|cu|ab|dx)$/.test(f.h || "") ? f.h : "io";
    return [`[data-act=fval][data-h=${h}][data-i="${i}"]`, `[data-act=addchip][data-h=${h}][data-i="${i}"]`, `[data-act=flabel][data-h=${h}][data-i="${i}"]`];
  }
  if (f.ed === "pin") return ["#addpin"];
  if (f.ed === "thr") return [`[data-act=tfrom][data-i="${i}"]`];
  if (f.ed === "note") return [`[data-act=ntitle][data-i="${i}"]`];
  return [];
}
/* DBX_EDITALL 20261126: Edit all is the quiet safety net now that every section edits in place. It first
   closes open sections (committing what is typed), waits for every queued section save, and only then
   switches; a Yours/Theirs picker still blocks it. A card switch while waiting cancels it. */
function cabSecIds() { return ["crates", "meta", "tags", "notes", "stamps"]; }
function editAllBtnBusy(on) {
  const b = typeof document !== "undefined" && document.getElementById ? document.getElementById("cabeditbtn") : null;
  if (!b) return;
  b.disabled = !!on;
  b.setAttribute("aria-busy", on ? "true" : "false");
  const lab = b.querySelector(".cab-editbtn-t");
  if (lab) lab.textContent = on ? "Saving…" : "Edit all";
}
async function cabEnterEdit(focus) {
  if (!st.cab || st.editAllBusy) return;
  const d = st.deck, p = cabPath();
  const open = cabSecIds().filter((k) => secOn(k) && !(st.secClash && st.secClash[k]));
  if (open.length || st.secPending > 0) {
    st.editAllBusy = true;
    editAllBtnBusy(true);
    try {
      for (const k of open) await secDone(k);
      await (st.secQueue || Promise.resolve());
    } finally {
      st.editAllBusy = false;
      editAllBtnBusy(false);
    }
    if (!st.cab || st.deck !== d || cabPath() !== p) return;
  }
  const cid = secClashId();
  if (cid) {
    secNoteSet(cid, "pick yours or theirs first", "err");
    paintSection(cid, { clash: true });
    return;
  }
  if (st.metaRefused && Object.keys(st.metaRefused).length) { secDone("meta"); return; }
  secReset();
  st.cabEdit = true;
  st.cabOpen = true;
  st.cab.syncNotes = false;
  st.cabFocus = focus || null;
  drawCard();
}
async function cabCommit(opts) {
  if (!st.cabEdit) return saveAllCab(opts);
  if (!st.cab) return false;
  st.cab.dirty = true;
  if (opts && opts.syncNotes) st.cab.syncNotes = true;
  drawCard();
  return true;
}
async function cabDone() {
  if (!st.cab) { st.cabEdit = false; drawCard(); return; }
  readFieldInputsIntoView();
  if (!st.cab.dirty) { st.cabEdit = false; st.cab.undo = null; drawCard(); return; }
  const ok = await saveAllCab(st.cab.syncNotes ? { syncNotes: true } : undefined);
  if (ok && st.cab && !st.cab.dirty) { st.cabEdit = false; st.cab.undo = null; st.cab.syncNotes = false; }
  drawCard();
}
async function cabCancel() {
  const had = st.cab;
  st.cabEdit = false;
  st.cabFocus = null;
  st.cabAddFocus = null;
  if (had && (had.dirty || had.stale || (had.clashes || []).length)) {
    const base = had.base ? clone(had.base) : null;
    const j = await api("api/crate?" + q({ d: st.deck, p: cabPath() }));
    if (st.cab !== had) return;
    st.cab = null;
    if (j && j.ok && j.view) adoptCrate(j);
    else if (base) adoptCrate(base);
  } else if (had) had.undo = null;
  drawCard();
}
let leavingCheck = false;
async function leaveOk() {
  if (leavingCheck) return false;
  leavingCheck = true;
  try {
    if (st.edit && pageDirty() && !(await dbxConfirm("Your page edits are not saved yet. Drop them?"))) return false;
    return await cabLeaveOk();
  } finally {
    leavingCheck = false;
  }
}
window.addEventListener("beforeunload", (e) => {
  if (!driveDirtyState().dirty) return;
  e.preventDefault();
  e.returnValue = "";
});

async function cabLeaveOk() {
  if (st.cab && st.metaRefused && Object.keys(st.metaRefused).length) {
    if (mdDirty() && !(await dbxConfirm("Your edits to " + st.md.name + " are not saved yet. Drop them?"))) return false;
    return dbxConfirm("Your cabinet edits on this card are not saved yet. Drop them?");
  }
  if (mdDirty() && !(await dbxConfirm(`Your edits to ${st.md.name} are not saved yet. Drop them?`))) return false;
  if (!(st.cabEdit && st.cab && st.cab.dirty)) return true;
  return dbxConfirm("Your cabinet edits on this card are not saved yet. Drop them?");
}
function bindCabSwap(root) {
  if (!root) return;
  root.querySelectorAll(".cab-swap-btn[data-section]").forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault();
      const sec = b.dataset.section, h = b.dataset.guess;
      if (!sec || !h) return;
      st.cabGuess = st.cabGuess || {};
      st.cabGuess[sec] = h;
      root.querySelectorAll('.cab-swap-btn[data-section="' + sec + '"]').forEach((x) => {
        const on = x === b;
        x.classList.toggle("on", on);
        x.setAttribute("aria-pressed", on ? "true" : "false");
      });
      const hid = sec === "meta" ? $("addfhouse") : (sec === "notes" ? $("addnhouse") : null);
      if (hid) hid.value = h;
    };
  });
}

function bindXlPick(root) {
  root.querySelectorAll("[data-xlpick]").forEach((b) => { b.onclick = (e) => { e.stopPropagation(); if ($("xlpick")) closeXlPick(); else openXlPick(b); }; });
}
function bindCabRead() {
  const root = document.querySelector(".pc .cab-body");
  if (!root) return;
  paintCabChrome();
  bindXlPick(root);
  bindCabSwap(root);
  bindCabFolds(root);
  if (st.cab) bindCabinet();
  root.querySelectorAll("[data-ed]").forEach((el) => {
    el.ondblclick = (e) => {
      if (e.target.closest && e.target.closest("a, [data-lux]")) return;
      e.preventDefault();
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.removeAllRanges) sel.removeAllRanges();
      st.cabGuessFocus = st.cabGuessFocus || {};
      if (el.dataset.ed === "f" && el.dataset.h) st.cabGuessFocus.meta = el.dataset.h;
      else if (el.dataset.ed === "note") {
        const notes = (st.cab && st.cab.view && st.cab.view.notes) || [];
        const n = notes[+el.dataset.i];
        if (n) st.cabGuessFocus.notes = n.house || "io";
      } else if (el.dataset.ed === "thr" || el.dataset.ed === "pin") st.cabGuessFocus.tags = "cu";
      cabEnterEdit({ ed: el.dataset.ed, h: el.dataset.h, i: el.dataset.i });
    };
  });
  if (st.cab) bindMetaSection(root.querySelector('.cab-fold[data-fold="meta"]'));
  if (st.cab) bindTagsSection(root.querySelector('.cab-fold[data-fold="tags"]'));
  if (st.cab) bindCratesSection(root.querySelector('.cab-fold[data-fold="crates"]'));
  if (st.cab) bindNotesSection(root.querySelector('.cab-fold[data-fold="notes"]'));
  if (st.cab) bindStampsSection(root.querySelector('.cab-fold[data-fold="stamps"]'));
  root.querySelectorAll("[data-cab-more]").forEach((btn) => {
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const tray = btn.closest(".cab-chips");
      if (tray) tray.classList.add("is-open");
    };
  });
}

function ledgerHTML(v) {
  const { cu, notes, tps, F } = houseBits(v);
  const n = cabCounts(v).n;
  const tabs = [["all", "ALL", "none"], ["io", "IO"], ["cu", "CU"], ["ab", "AB"], ["dx", "DX"], ["tps", "TPS"]];
  const show = (h) => st.tab === "all" || st.tab === h;
  const row = (h, k, val) => show(h) ? `<tr class="h-${h}"><td class="s"></td><td class="h">${h.toUpperCase()}</td><td class="k">${esc(k)}</td><td>${val}</td></tr>` : "";
  const sec = (t, body) => body ? `<tr class="sec"><td></td><td colspan="3">${t}</td></tr>` + body : "";
  let fields = "";
  for (const h of ["io", "cu", "ab", "dx"]) for (const f of F(h)) fields += row(h, f.label, fieldValueHTML(f));
  if ((cu.pins || []).length) fields += row("cu", "pins", cu.pins.map((p) => `<span class="led-chip">${esc(p.leaf || p.id)}</span>`).join(""));
  let heads = tagsRowHTML(v, row);
  for (const [k, x] of Object.entries(v.headers || {})) if (k !== "title" && k !== "tags" && k !== "tag" && ledVal(x) !== "") heads += st.tab === "all" ? `<tr class="h-none"><td class="s"></td><td class="h">HD</td><td class="k">${esc(k)}</td><td>${esc(ledVal(x))}</td></tr>` : "";
  const thr = (cu.threads || []).map((t) => row("cu", t.from || "—", `<span class="led-thr"><i>${esc(t.rel || "—")}</i> → ${esc(t.to || "")}</span>`)).join("");
  const ids = new Set(notes.map((x) => x.id).filter(Boolean));
  const nts = notes.map((x) => row(x.house || "none", x.on && ids.has(x.on) && x.rel ? "↳ " + x.rel : (x.classification || "note"),
    `<b>${esc(x.title || "note")}</b>${x.body ? ` <span class="led-nb">— ${esc(x.body)}</span>` : ""}`)).join("");
  const tm = tps.map((t) => row("tps", t.title || "stamp", `${esc(when(t.at))} <span class="tag">${esc(t.grain || "")}</span>`)).join("");
  const tbl = sec("HEADERS", heads) + sec("FIELDS", fields) + sec("THREADS", thr) + sec("BLOTTERS", nts) + sec("TIMESPACE", tm);
  return `<div class="led-tabs">${tabs.map(([k, l, cls]) => `<button type="button" class="led-tab h-${cls || k}${st.tab === k ? " on" : ""}${k !== "all" && !n[k] ? " zero" : ""}" data-tab="${k}">${l}${k === "all" ? "" : `<b>${n[k]}</b>`}</button>`).join("")}</div>`
    + (tbl ? `<table class="led-tbl">${tbl}</table>` : '<div class="led-void">nothing filed here yet</div>')
    + `<div class="led-sub">${esc(v.path || "")}</div>`;
}
function cabinetBody(cr) {
  if (!cr || !cr.ok || !cr.view) {
    const msg = cr && cr.offline
      ? "the cabinet could not load. The page itself is still here."
      : (cr && cr.error ? cr.error : "cabinet not available");
    const links = incomingLinkRows();
    const extra = (links || ownCrate())
      ? cabSec("crates", "Linked Crates", links, "", "rv-col", "", crateLinkCount({}).n)
      : "";
    return extra + `<div class="led-void">${esc(msg)}</div>`;
  }
  const view = (st.cab && st.cab.view) ? st.cab.view : cr.view;
  return (st.cabEdit && st.cab) ? cabEditorHTML(view) : cabReadHTML(view);
}
function cardTitleOf(c) {
  return (c.header && c.header.title) || String(c.name || "").replace(/\.rosedoc$/i, "");
}

function paintCardStale() {
  const err = $("cerr");
  if (!err) return;
  let box = $("stalebox");
  if (!box) {
    box = document.createElement("div");
    box.id = "stalebox";
    box.className = "stale-note";
    err.after(box);
  }
  let html = "";
  if (st.staleSave) html += `<p>changed since you opened it</p><button type="button" id="creload">Reload</button>`;
  (st.cardClash || []).forEach((c, i) => {
    html += `<div class="clash-pick" data-i="${i}"><span>${esc(c.kind)} — pick yours or theirs</span> `
      + `<button type="button" data-side="yours">${c.pick === "yours" ? "Yours ✓" : "Yours"}</button> `
      + `<button type="button" data-side="theirs">${c.pick === "theirs" ? "Theirs ✓" : "Theirs"}</button></div>`;
  });
  const stashes = (st.card && st.card.page_stashes) || [];
  stashes.forEach((s, i) => {
    html += `<div class="clash-pick" data-stash="${i}"><span>recoverable copy${s.saved_at ? " · " + s.saved_at : ""}</span> `
      + `<button type="button" data-restore="1">Restore this copy</button></div>`;
  });
  box.innerHTML = html;
  const reload = $("creload");
  if (reload) reload.onclick = reloadCardAndReapply;
  box.querySelectorAll(".clash-pick").forEach((row) => {
    if (row.dataset.stash != null) {
      const btn = row.querySelector("[data-restore]");
      if (btn) btn.onclick = () => {
        const s = stashes[+row.dataset.stash];
        if (!s) return;
        if ($("etitle")) $("etitle").value = s.title || "";
        if ($("ebody")) $("ebody").value = s.body || "";
        st.pending = { title: s.title || "", body: s.body || "" };
      };
      return;
    }
    row.querySelectorAll("button").forEach((b) => {
      b.onclick = () => {
        const clash = st.cardClash[+row.dataset.i];
        if (!clash) return;
        clash.pick = b.dataset.side;
        const val = clash.pick === "theirs" ? clash.theirs : clash.yours;
        if (clash.kind === "title") {
          if ($("etitle")) $("etitle").value = val;
          if (st.pending) st.pending.title = val;
        } else {
          if ($("ebody")) $("ebody").value = val;
          if (st.pending) st.pending.body = val;
        }
        paintCardStale();
      };
    });
  });
}
async function reloadCardAndReapply() {
  const pendingTitle = ($("etitle") && $("etitle").value) || (st.pending && st.pending.title) || "";
  const pendingBody = ($("ebody") && $("ebody").value) || (st.pending && st.pending.body) || "";
  const base = st.card || {};
  const baseTitle = cardTitleOf(base);
  const baseBody = base.body || "";
  const j = await api("api/card?" + q({ d: st.deck, p: st.path.concat(st.pick).join("/") }));
  if (!j.ok) { if ($("cerr")) $("cerr").textContent = j.error || "could not reload"; return; }
  const freshTitle = cardTitleOf(j);
  const freshBody = j.body || "";
  const clashes = [];
  let title = freshTitle;
  if (pendingTitle !== baseTitle) {
    if (freshTitle === baseTitle || pendingTitle === freshTitle) title = pendingTitle;
    else { title = pendingTitle; clashes.push({ kind: "title", yours: pendingTitle, theirs: freshTitle, pick: "yours" }); }
  }
  let body = freshBody;
  if (pendingBody !== baseBody) {
    if (freshBody === baseBody || pendingBody === freshBody) body = pendingBody;
    else { body = pendingBody; clashes.push({ kind: "body", yours: pendingBody, theirs: freshBody, pick: "yours" }); }
  }
  st.card = j;
  st.pending = { title, body };
  st.cardClash = clashes;
  st.staleSave = false;
  st.edit = true;
  drawCard("changed since you opened it — your edits were kept");
}

function drawCard(err) {
  if (typeof luxBeforeCard === "function") luxBeforeCard();
  drawCardBase(err);
  if (typeof luxAfterCard === "function") luxAfterCard();
  if (typeof reportDriveDirty === "function") reportDriveDirty();
}
function drawCardBase(err) {
  const s = $("card");
  const crumbs = [...st.path, st.pick && (st.card && st.card.header ? st.card.header.title || st.pick : st.pick)].filter(Boolean);
  $("crumbs").innerHTML = (deckOf() ? esc(deckOf().name) + (crumbs.length ? " / " : "") : "") + crumbs.map((x, i, a) => i === a.length - 1 ? `<b>${esc(x)}</b>` : esc(x)).join(" / ");
  if (!st.pick) { s.innerHTML = '<div class="empty">Pick a card from the lit column.</div>'; s.onkeydown = null; return; }
  if (isMdName(st.pick)) return drawMd(err);
  if (!/\.rosedoc$/i.test(st.pick)) {
    s.innerHTML = `<div class="pc"><div class="top"><h2>${esc(st.pick)}</h2></div><div class="body" style="color:var(--dbx-mute)">${/\.dxe$/i.test(st.pick) ? "A .dxe envelope. Read-only here; open it in File Cabinet." : "Not a rosedoc. Open it in File Cabinet."}</div></div>`;
    return;
  }
  const c = st.card;
  if (!c || c.error) { s.innerHTML = `<div class="empty">${esc(c ? c.error : "…")}</div>`; return; }
  const cr = st.crate || {};
  const t = cardTitleOf(c);
  const crateTag = cr.crate || (cr.view && cr.view.crate) || (c.rosedoc && c.rosedoc.crate) || "";
  if (st.edit) {
    const tpl = tplOf(c);  /* DBX_TPL */
    const shownTitle = (st.pending && st.pending.title != null) ? st.pending.title : t;
    const shownBody = (st.pending && st.pending.body != null) ? st.pending.body : c.body;
    s.innerHTML = `<div class="pc write"><div class="top"><div class="top-meta">${crateTag ? `<span class="tag">${esc(crateTag)}</span>` : ""}<span class="top-actions"><span class="savestate ok" id="savestate">Saved</span><button type="button" class="more rw-overflow-btn" id="cardmenu" aria-label="Card menu" aria-haspopup="menu" aria-expanded="false" data-tip="More">${ico("more")}</button><button type="button" id="cx">Cancel</button><button type="button" class="go rw-btn-primary" id="cs" data-tip="Save (Ctrl+S)">${ico("check")}Save</button></span></div><input id="etitle" value="${esc(shownTitle)}" aria-label="Card title"${tpl ? " hidden" : ""}></div>
      ${tpl ? tplEditHTML(c, tpl, shownBody, err) : `<textarea id="ebody" aria-label="Card text">${esc(shownBody)}</textarea>
      <p class="err" id="cerr">${esc(err || "")}</p>`}</div>`;
    const sync = () => {
      const dirty = tpl ? tplDirty(c, tpl) : ($("etitle").value !== t || $("ebody").value !== c.body);
      $("savestate").textContent = dirty ? "Unsaved" : "Saved";
      $("savestate").className = "savestate" + (dirty ? " dirty" : " ok");
    };
    $("etitle").oninput = sync;
    $("ebody").oninput = sync;
    if (tpl) $("tplface").oninput = sync;
    $("cx").onclick = () => { st.edit = false; drawCard(); };
    $("cs").onclick = () => driveTrackSave(async () => {
      const face = tpl ? tplRead($("tplface")) : null;
      const pendingTitle = tpl ? (face[tpl.title_field] || t) : $("etitle").value;
      const pendingBody = tpl ? tplJoin(tpl, c.body, $("ebody").value) : $("ebody").value;
      st.pending = { title: pendingTitle, body: pendingBody, face: face };
      const j = await api("api/save", Object.assign({ d: st.deck, p: st.path.concat(st.pick).join("/"), title: pendingTitle, body: pendingBody, stamp: c.stamp }, face ? { face: face } : {}));
      if (!j.ok) {
        $("cerr").textContent = j.error || "could not save";
        if (j.status === 409 || j.stale || /changed/.test(j.error || "")) {
          st.staleSave = true;
          paintCardStale();
        }
        return;
      }
      st.card = j; st.edit = false; st.pending = null; st.cardClash = null; st.staleSave = false;
      if (!applyCabinetFromSave(j) && st.crate && st.crate.ok) {
        applyCabinetFromSave(await api("api/crate?" + q({ d: st.deck, p: st.path.concat(st.pick).join("/") })));
      }
      await loadXidx(true);
      await loadCols(); drawCols(); drawCard();
      if (typeof dbxToast === "function") dbxToast("Card saved");
    });
    s.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key && (e.key.toLowerCase() === "s" || e.key === "Enter")) { e.preventDefault(); const b = $("cs"); if (b) b.click(); }
      if (e.key === "Escape") { e.preventDefault(); const b = $("cx"); if (b) b.click(); }
    };
    $("ebody").focus();
    sync();
    bindCardMenuBtn();
    if (st.staleSave || (st.cardClash && st.cardClash.length) || (c.page_stashes && c.page_stashes.length)) paintCardStale();
    return;
  }
  s.innerHTML = `<div class="pc"><div class="top"><div class="top-meta">${crateTag ? `<span class="tag">${esc(crateTag)}</span>` : ""}<span class="top-actions"><span class="savestate ok">Saved</span><button type="button" class="more rw-overflow-btn" id="cardmenu" aria-label="Card menu" aria-haspopup="menu" aria-expanded="false" data-tip="More">${ico("more")}</button>${typeof luxCardActs === "function" ? luxCardActs() : ""}<button type="button" class="go rw-btn-primary" id="ce" data-tip="Edit (Ctrl+E)">${ico("pencil")}Edit</button></span></div><h2>${esc(t)}</h2></div>
    ${tplFace(c) || mainCard(c.body)}
    <div class="cab${st.cabOpen ? " open" : ""}${st.cabEdit && st.cab ? " editing" : ""}"><div class="cab-head"><button type="button" class="cab-line" id="cabtog"><span class="chev">${st.cabOpen ? "▾" : "▸"}</span><span id="cabline">${esc(cabLine(cr))}</span></button>
    ${st.cabEdit && st.cab ? '<span class="cab-badge">EDITING</span>' : ""}<span class="savestate ${st.cab && st.cab.dirty ? "dirty" : "ok"}" id="cabsave">${st.cab && st.cab.dirty ? "Unsaved" : "Saved"}</span>
    ${st.cabEdit && st.cab
      ? '<button type="button" id="cabcancel" data-tip="Drop these edits">Cancel</button><button type="button" class="go" id="cabdone" data-tip="Save and go back to the chips (Ctrl+Shift+E)">Done</button>'
      : `<button type="button" class="go" id="cabsavebtn"${st.cab && st.cab.dirty ? "" : " hidden"}>Save</button>${st.cab ? '<button type="button" class="cab-editbtn is-quiet" id="cabeditbtn" data-tip="Edit every section at once (Ctrl+Shift+E). Each section also edits in place with its pencil." aria-label="Edit all sections at once"><span class="cab-editbtn-t">Edit all</span></button>' : ""}`}</div>
    <div class="cab-body"${st.cabOpen ? "" : " hidden"}>${st.cabOpen ? cabinetBody(cr) : ""}</div></div></div>`;
  s.onkeydown = null;
  bindCardMenuBtn();
  $("ce").onclick = () => { st.edit = true; drawCard(); };
  $("cabtog").onclick = () => { st.cabOpen = !st.cabOpen; drawCard(); };
  const saveBtn = $("cabsavebtn");
  if (saveBtn) saveBtn.onclick = () => { readFieldInputsIntoView(); saveAllCab(); };
  const editBtn = $("cabeditbtn");
  if (editBtn) editBtn.onclick = () => cabEnterEdit();
  const doneBtn = $("cabdone");
  if (doneBtn) doneBtn.onclick = () => cabDone();
  const cancelBtn = $("cabcancel");
  if (cancelBtn) cancelBtn.onclick = () => cabCancel();
  if (st.cabOpen) {
    if (st.cabEdit && st.cab) {
      bindCabinet();
      const sels = cabFocusSelector(st.cabFocus);
      st.cabFocus = null;
      const addKind = st.cabAddFocus;
      st.cabAddFocus = null;
      let el = null;
      if (addKind) {
        focusAddRow(addKind);
      } else {
        for (const sel of sels) { el = document.querySelector(".pc .cab-body " + sel); if (el) break; }
        if (el) { el.focus(); if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" }); }
      }
    } else bindCabRead();
  }
}

async function refresh() { await loadCols(); await loadCard(); drawMenu(); drawCols(); drawCard(); applySplit(); hereSoon(); announceActive(); }

/* DBX_MDEDIT 20261119: loose markdown in a bin (AGENTS.md, README.md, notes beside the cards).
   Read view renders it like a card page; Edit opens a plain textarea, Save / Ctrl+S / Ctrl+Enter writes it through
   POST api/md-save with the sha256 stamp from the read (409 when it changed elsewhere). The server keeps
   the file's line endings and BOM state. Esc cancels. */
const isMdName = (n) => !!n && /\.(md|markdown)$/i.test(n);
const mdRel = () => st.path.concat(st.pick).join("/");
function mdReset() { st.mdEdit = false; st.mdPending = null; st.mdStale = false; }
function mdDirty() {
  if (!st.mdEdit || !st.md || st.md.error) return false;
  const eb = $("mbody");
  return eb ? eb.value !== st.md.body : st.mdPending != null && st.mdPending !== st.md.body;
}
async function loadMd() {
  const rel = mdRel();
  if (st.md && st.md.rel !== rel) mdReset();
  const j = await api("api/md?" + q({ d: st.deck, p: rel }));
  st.md = j.ok ? j : { error: j.error || "could not read it", rel };
  if (j.ok) announceActive();
  if (j.ok) { try { await loadXidx(); } catch (e) { /* chips and picture captions just stay plain */ } }
}
function drawMd(err) {
  if (typeof luxBeforeCard === "function") luxBeforeCard();
  drawMdBase(err);
  if (typeof luxAfterCard === "function") luxAfterCard();
}
function drawMdBase(err) {
  const s = $("card"), m = st.md;
  if (!m || m.error) { s.innerHTML = `<div class="empty">${esc(m ? m.error : "…")}</div>`; return; }
  const shape = `${m.eol}${m.bom ? " · BOM" : ""}`;
  if (st.mdEdit) {
    const shown = st.mdPending != null ? st.mdPending : m.body;
    s.innerHTML = `<div class="pc write mdpc"><div class="top"><h2>${esc(m.name)}</h2><span class="md-kind" data-tip="Line endings kept as they are">MARKDOWN · ${esc(shape)}</span><span class="savestate ok" id="savestate">Saved</span><button type="button" id="mx">Cancel</button><button type="button" class="go rw-btn-primary" id="ms">${ico("check")}Save</button></div>
      <textarea id="mbody" aria-label="${esc(m.name)}" spellcheck="true">${esc(shown)}</textarea>
      ${st.mdStale ? `<div class="stale-note" id="mstale"><p>${esc(m.name)} was changed elsewhere since you opened it. Your text is still here.</p><button type="button" id="mtheirs">Load theirs (drop mine)</button><button type="button" class="go" id="mmine">Keep mine (save over theirs)</button></div>` : ""}
      <p class="err" id="merr">${esc(err || "")}</p></div>`;
    const sync = () => {
      const dirty = $("mbody").value !== m.body;
      $("savestate").textContent = dirty ? "Unsaved" : "Saved";
      $("savestate").className = "savestate" + (dirty ? " dirty" : " ok");
      st.mdPending = $("mbody").value;
    };
    $("mbody").oninput = sync;
    $("mx").onclick = async () => {
      if (mdDirty() && !(await dbxConfirm(`Drop your edits to ${m.name}?`))) return;
      mdReset(); drawCard(); hereSoon();
    };
    $("ms").onclick = () => saveMd(m.stamp);
    if ($("mtheirs")) $("mtheirs").onclick = async () => { mdReset(); await loadMd(); drawCard(); hereSoon(); };
    if ($("mmine")) $("mmine").onclick = async () => {
      const mine = $("mbody").value;
      const j = await api("api/md?" + q({ d: st.deck, p: mdRel() }));
      if (!j.ok) { $("merr").textContent = j.error || "could not reload"; return; }
      st.md = j; st.mdPending = mine; st.mdStale = false;
      await saveMd(j.stamp);
    };
    s.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key && (e.key.toLowerCase() === "s" || e.key === "Enter")) { e.preventDefault(); const b = $("ms"); if (b) b.click(); }
      if (e.key === "Escape") { e.preventDefault(); const b = $("mx"); if (b) b.click(); }
    };
    $("mbody").focus();
    sync();
    return;
  }
  s.innerHTML = `<div class="pc mdpc"><div class="top"><h2>${esc(m.name)}</h2><span class="md-kind">MARKDOWN · ${esc(shape)}</span><span class="savestate ok">Saved</span><button type="button" class="go rw-btn-primary" id="me" data-tip="Edit (Ctrl+E)">${ico("pencil")}Edit</button></div>
    ${mainCard(m.body)}<p class="err">${esc(err || "")}</p></div>`;
  s.onkeydown = null;
  $("me").onclick = () => { st.mdEdit = true; st.mdPending = null; drawCard(); hereSoon(); };
}
async function saveMd(stamp) {
  const body = $("mbody") ? $("mbody").value : (st.mdPending || "");
  st.mdPending = body;
  const j = await api("api/md-save", { d: st.deck, p: mdRel(), body, stamp });
  if (!j.ok) {
    if (j.status === 409 || j.stale) { st.mdStale = true; drawMd(j.error); }
    else if ($("merr")) $("merr").textContent = j.error || "could not save";
    return;
  }
  st.md = j; mdReset();
  await loadCols(); drawCols(); drawCard(); hereSoon();
  if (typeof dbxToast === "function") dbxToast("Saved " + (j.name || "file"));
}
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !e.key || e.key.toLowerCase() !== "e") return;
  if (isModalOpen($("namesheet")) || isModalOpen($("movesheet")) || isModalOpen($("sheet"))) return;
  if ($("binsheet") && !$("binsheet").hidden) return;
  const t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  if (isMdName(st.pick) && !st.mdEdit && st.md && !st.md.error) {
    e.preventDefault(); st.mdEdit = true; st.mdPending = null; drawCard(); hereSoon();
    return;
  }
  if (st.pick && !st.edit && st.card && !isMdName(st.pick)) {
    e.preventDefault();
    const b = $("ce");
    if (b) b.click();
    else { st.edit = true; drawCard(); }
  }
});


let s0 = 0;
drag($("split"), (dx, done, start) => {
  if (typeof luxDragSplit === "function" && luxDragSplit(dx, done, start)) return;
  if (start) s0 = $("cols").getBoundingClientRect().width;
  const w = Math.max(W_FIRST, Math.min(window.innerWidth - CARD_MIN - 5, s0 + dx));
  $("cols").style.width = w + "px"; $("cols").style.maxWidth = "none";
  if (done) localStorage.setItem(wk("dbx.split"), Math.round(w));
});
window.addEventListener("resize", applySplit);

function bindCardMenuBtn() {
  const mb = $("cardmenu");
  if (!mb || !st.pick) return;
  mb.onclick = (e) => {
    e.stopPropagation();
    if (st.menu && st.menu.overflow) { closeCardMenu(); return; }
    const title = cardTitleOf(st.card || {}) || st.pick;
    openCardMenu(cabPath(), title, mb);
  };
}
function closeCardMenu() {
  const m = $("ctx");
  if (m) m.hidden = true;
  st.menu = null;
  document.querySelectorAll('[aria-haspopup="menu"][aria-expanded="true"]').forEach((n) => n.setAttribute("aria-expanded", "false"));
  document.querySelectorAll(".it.is-ctx").forEach((n) => n.classList.remove("is-ctx"));
}
function itemRel(depth, name) { return st.path.slice(0, depth).concat(name).join("/"); }
function openCardMenuFromItem(depth, it, at) {
  openItemMenuFromEl(depth, it, at);
}
function pageDirty() {
  if (mdDirty()) return true;
  if (!st.edit || !st.card || st.card.error) return false;
  const et = $("etitle"), eb = $("ebody");
  if (et && eb) return et.value !== cardTitleOf(st.card) || eb.value !== st.card.body;
  return !!(st.pending);
}
function thisCardDirty(rel) {
  return rel === cabPath() && (pageDirty() || !!(st.cab && (st.cab.dirty || (st.metaRefused && Object.keys(st.metaRefused).length))));
}
function placeMenu(at) {
  const m = $("ctx");
  m.hidden = false;
  let x, y;
  if (at && at.clientX != null) { x = at.clientX; y = at.clientY; }
  else if (at && at.getBoundingClientRect) {
    const r = at.getBoundingClientRect();
    x = r.right - m.getBoundingClientRect().width; y = r.bottom + 6;
  } else { x = 16; y = 16; }
  const box = m.getBoundingClientRect();
  if (x + box.width > window.innerWidth - 8) x = window.innerWidth - box.width - 8;
  if (y + box.height > window.innerHeight - 8) y = window.innerHeight - box.height - 8;
  m.style.left = Math.max(8, x) + "px";
  m.style.top = Math.max(8, y) + "px";
}
function openCardMenu(rel, title, at) {
  openItemMenu("card", rel, title, at, true);
  if (at && at.setAttribute) at.setAttribute("aria-expanded", "true");
}
async function onCardMenuAct(act) {
  await onItemMenuAct(act);
}
async function warnDirty(rel, next) {
  if (!thisCardDirty(rel)) return true;
  return dbxConfirm("This card has unsaved edits. " + next);
}
async function deleteCardRel(rel, title) {
  const who = title || rel;
  const msg = "Move \u201c" + who + "\u201d to the trash? The card and its notes will go to _trash and can be put back later.";
  if (!(await warnDirty(rel, msg))) return;
  if (thisCardDirty(rel)) { /* already confirmed, including the trash wording */ }
  else if (!(await dbxConfirm(msg))) return;
  const j = await api("api/delete-card", { d: st.deck, p: rel });
  if (!j.ok) { dbxAlert(j.error || "could not delete"); return; }
  if (rel === cabPath()) {
    st.pick = null; st.card = null; st.cab = null; st.edit = false; st.pending = null; st.cabOpen = true; st.crate = null;
  }
  await refresh();
  if (typeof dbxToast === "function") dbxToast("Moved \u201c" + who + "\u201d to _trash");
}
function closeMoveSheet() {
  closeModal($("movesheet"));
  st.move = null;
}
async function openMoveSheet(rel, title, kind, did, otherDeck) {
  if (kind !== "bin" && !(await warnDirty(rel, "Move this card anyway?"))) return;
  const deck = did || st.deck;
  const j = await api("api/bins?" + q({ d: deck }));
  if (!j.ok) { dbxAlert(j.error || "could not list bins"); return; }
  const parts = rel.split("/").filter(Boolean);
  const name = parts.pop();
  const here = parts.join("/");
  st.move = { rel: rel, title: title || name, name: name, to: here, kind: kind === "bin" ? "bin" : "card", d: deck, toD: deck };
  $("movewho").textContent = "Moving \u201c" + (title || name) + "\u201d";
  $("movenew").value = "";
  $("moveerr").textContent = "";
  /* DBX_MOVEDECK 20261208: cards can go to a bin in another deck; same sheet, pick the deck first */
  const drow = $("movedeckrow"), dsel = $("movedeck");
  drow.hidden = st.move.kind !== "card";
  if (!drow.hidden) {
    const list = visibleDecks().slice();
    if (!list.some((x) => x.id === deck)) { const cur = (st.decks || []).find((x) => x.id === deck); if (cur) list.unshift(cur); }
    dsel.innerHTML = list.map((x) => `<option value="${esc(x.id)}"${x.id === deck ? " selected" : ""}>${esc(x.title || x.name || x.id)}${x.id === deck ? " (this deck)" : ""}</option>`).join("");
    dsel.onchange = async () => {
      const to = dsel.value || deck;
      const jb = await api("api/bins?" + q({ d: to }));
      if (!jb.ok) { $("moveerr").textContent = jb.error || "could not list bins"; return; }
      st.move.toD = to;
      st.move.to = to === deck ? here : "";
      moveBinsInto(jb.bins || [], st.move.to);
    };
  }
  moveBinsInto(j.bins || [], here);
  openModal($("movesheet"));
  if (otherDeck && !drow.hidden) dsel.focus();
}
function moveBinsInto(bins, here) {
  const box = $("movebins");
  box.innerHTML = (bins || []).map((b) => {
    const label = b.rel ? b.rel : b.name;
    const on = (b.rel || "") === here ? " on" : "";
    return `<div class="it here${on}" data-rel="${esc(b.rel || "")}" data-tip="${esc(b.rel || b.name)}"><span>${esc(label)}</span></div>`;
  }).join("");
  box.onclick = (e) => {
    const it = e.target.closest(".it.here"); if (!it) return;
    st.move.to = it.dataset.rel || "";
    box.querySelectorAll(".it.here").forEach((n) => n.classList.toggle("on", n === it));
  };
}
async function commitMove() {
  const mv = st.move;
  if (!mv) return;
  $("moveerr").textContent = "";
  const from = mv.d || st.deck;
  if (mv.kind === "card" && mv.toD && mv.toD !== from) {  /* DBX_MOVEDECK 20261208 */
    const jd = await api("api/move-card-deck", { d: from, p: mv.rel, to_d: mv.toD, to: mv.to || "", make: $("movenew").value || "" });
    if (!jd.ok) { $("moveerr").textContent = jd.error || "could not move"; return; }
    closeMoveSheet();
    if (from === st.deck && mv.rel === cabPath()) {
      st.pick = null; st.card = null; st.cab = null; st.edit = false; st.pending = null; st.cabOpen = true; st.crate = null;
    }
    await refresh();
    return;
  }
  const ep = mv.kind === "bin" ? "api/move-bin" : "api/move-card";
  const j = await api(ep, { d: mv.d || st.deck, p: mv.rel, to: mv.to || "", make: $("movenew").value || "" });
  if (!j.ok) { $("moveerr").textContent = j.error || "could not move"; return; }
  closeMoveSheet();
  if (j.same) { await refresh(); return; }
  if (mv.kind === "bin" && j.rel) rewritePrefix(mv.rel, j.rel);
  if (mv.kind !== "bin" && mv.rel === cabPath() && j.rel) {
    const bits = String(j.rel).split("/").filter(Boolean);
    st.pick = bits.pop() || mv.name;
    st.path = bits;
    st.edit = false; st.pending = null;
  }
  await refresh();
}


const ctxEl = $("ctx");
if (ctxEl) ctxEl.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (b) onCardMenuAct(b.dataset.act);
});
$("movecancel").onclick = () => closeMoveSheet();
$("moveok").onclick = () => commitMove();
$("movesheet").addEventListener("click", (e) => { if (e.target.id === "movesheet") closeMoveSheet(); });

/* DBX_BACKNAV 20261120: in-app history of deck/bin/card. Wiki links (goCrate) and
   column picks push a place; Back/Forward restore it without pushing again.
   Scroll of the card pane is kept on each entry. Stacks are per mindset for the
   window session (sessionStorage). */
const nv = (typeof makeNavHist === "function") ? makeNavHist({ cap: 100 }) : null;
function placeNow() {
  const el = $("card");
  return { deck: st.deck || "", path: (st.path || []).slice(), pick: st.pick || "", scroll: el ? el.scrollTop : 0 };
}
function histKey() { return wk("dbx.navhist." + (st.mindset || "session")); }
function histStore() {
  if (!nv) return;
  try { sessionStorage.setItem(histKey(), JSON.stringify(nv.snapshot())); } catch (e) { /* session only */ }
}
function histLoad(mid) {
  if (!nv) return;
  try {
    const raw = sessionStorage.getItem(wk("dbx.navhist." + (mid || "session")));
    if (raw) nv.load(JSON.parse(raw));
    else nv.clear();
  } catch (e) { nv.clear(); }
  histPaint();
}
function histPaint() {
  const b = $("navback"), f = $("navfwd");
  if (b) { b.disabled = !(nv && nv.canBack()); b.hidden = b.disabled; }
  if (f) { f.disabled = !(nv && nv.canFwd()); f.hidden = f.disabled; }
}
function histCaptureScroll() {
  if (!nv || !nv.current()) return;
  const cur = nv.current();
  const el = $("card");
  nv.replace(Object.assign({}, cur, { scroll: el ? el.scrollTop : cur.scroll || 0 }));
}
function histCommit() {
  if (!nv || nv.isRestoring()) return;
  nv.push(placeNow());
  histPaint();
  histStore();
}
function histPlaceGone(entry) {
  if (!entry || entry.deck !== st.deck) return true;
  if (entry.pick) {
    if (isMdName(entry.pick)) return !!(st.md && st.md.error);
    if (/\.rosedoc$/i.test(entry.pick)) return !st.card || !!st.card.error;
    return false;
  }
  if (entry.path && entry.path.length) {
    const last = st.cols && st.cols[entry.path.length];
    return !last;
  }
  return !deckOf();
}
async function histApply(entry) {
  const card = entry.pick ? (entry.path || []).concat([entry.pick]).join("/") : "";
  await goFocus({ deck: entry.deck, bin: (entry.path || []).join("/"), card });
  if (histPlaceGone(entry)) return false;
  const el = $("card");
  if (el && entry.scroll) el.scrollTop = entry.scroll;
  return true;
}
async function histGo(dir) {
  if (!nv || nv.isRestoring()) return;
  if (dir < 0 && !nv.canBack()) return;
  if (dir > 0 && !nv.canFwd()) return;
  if (!(await leaveOk())) return;
  histCaptureScroll();
  nv.setRestoring(true);
  try {
    for (let n = 0; n < 80; n++) {
      const entry = dir < 0 ? nv.back() : nv.forward();
      if (!entry) break;
      if (await histApply(entry)) break;
    }
  } finally {
    nv.setRestoring(false);
    histPaint();
    histStore();
  }
}
if ($("navback")) $("navback").onclick = () => { histGo(-1); };
if ($("navfwd")) $("navfwd").onclick = () => { histGo(1); };
if (nv) {
  nv.bindKeys(() => { histGo(-1); }, () => { histGo(1); }, (target) => {
    const a = target || document.activeElement;
    const tag = a && a.tagName ? a.tagName.toLowerCase() : "";
    return tag === "input" || tag === "textarea" || tag === "select" || !!(a && a.isContentEditable);
  });
}


/* DBX_FOLLOW 20261119: this window tells DATBOX where it is (api/here, so agents can run `dbx.py here`),
   and with Follow on it goes where an agent points it (`dbx.py view goto`, or any dbx.py write).
   It never jumps while you are editing or typing; it shows a "who → where" button instead. */
const FOLLOW_KEY = wk("dbx.follow"), FOLLOW_MS = 2500;
const fw = { rev: -1, pending: null, busy: false, soon: 0 };
function followOn() { try { return localStorage.getItem(FOLLOW_KEY) !== "off"; } catch (e) { return true; } }
function followBlocked() {
  if (st.edit || st.cabEdit || st.mdEdit || (st.cab && st.cab.dirty)) return true;
  if (isModalOpen($("sheet")) || isModalOpen($("movesheet")) || $("xlpick") || document.querySelector("dialog.rw-dialog[open]")) return true;
  const a = document.activeElement, tag = a && a.tagName ? a.tagName.toLowerCase() : "";
  return tag === "input" || tag === "textarea" || tag === "select" || !!(a && a.isContentEditable);
}
function hereBody() {
  let body;
  if (isMdName(st.pick)) {
    const ok = st.md && !st.md.error;
    body = { d: st.deck, bin: st.path.join("/"), card: st.path.concat(st.pick).join("/"), title: ok ? st.md.name : "", crate: "", editing: !!st.mdEdit };
  } else {
    const card = st.pick && /\.rosedoc$/i.test(st.pick) ? st.path.concat(st.pick).join("/") : "";
    const ok = card && st.card && !st.card.error;
    body = { d: st.deck, bin: st.path.join("/"), card, title: ok ? cardTitleOf(st.card) : "", crate: ok ? ownCrate() : "", editing: !!(st.edit || st.cabEdit) };
  }
  if (st.mindset) body.mindset = st.mindset;
  return body;
}
function paintFollow() {
  const b = $("followbtn"), g = $("followgo");
  if (!b || !g) return;
  const on = followOn();
  if (!b.firstElementChild) b.innerHTML = ico("follow") + "<span>Follow</span><i class=\"lux-dot\" aria-hidden=\"true\"></i>";
  b.setAttribute("aria-pressed", on ? "true" : "false");
  b.setAttribute("data-tip", on ? "Following agents: datBOX goes where an agent points it. Click to stop." : "Follow is off. Click to follow agents.");
  const p = on ? fw.pending : null;
  g.hidden = !p;
  if (p) { g.textContent = (p.by || "agent") + " → " + (p.title || p.card || p.bin || "deck root"); g.setAttribute("data-tip", "Go where the agent is"); }
}
async function goFocus(f) {
  if (!f || !f.deck) return;
  if (!st.decks.some((d) => d.id === f.deck)) await loadDecks();
  if (!st.decks.some((d) => d.id === f.deck)) return;
  const bits = String(f.card || "").split("/").filter(Boolean);
  st.deck = f.deck; localStorage.setItem(wk("dbx.deck"), st.deck);
  if (bits.length) { st.pick = bits.pop(); st.path = bits; }
  else { st.path = String(f.bin || "").split("/").filter(Boolean); st.pick = null; st.card = null; }
  st.adding = null; st.terr = ""; st.edit = false; st.pending = null; st.cabEdit = false; st.tab = "all"; mdReset();
  await refresh();
  histCommit();
}
async function followTick() {
  if (fw.busy || document.hidden) return;
  fw.busy = true;
  try {
    const here = hereBody();
    const j = await api("api/here", here);
    if (!j || !j.ok) return;
    const rev = +j.rev || 0, seen = fw.rev;
    if (seen < 0 || rev <= seen) { fw.rev = Math.max(rev, seen); return; }
    fw.rev = rev;
    const f = j.focus || {}, l = j.last || {};
    let moved = false;
    if (followOn() && (+f.rev || 0) > seen && f.deck) {
      if (followBlocked()) fw.pending = f;
      else { fw.pending = null; await goFocus(f); moved = true; }
    }
    if (!moved && (+l.rev || 0) > seen && l.deck === st.deck && !followBlocked()) {
      if (l.card && l.card === here.card) await refresh();
      else { await loadCols(); drawCols(); }
    }
  } catch (e) { /* the window keeps working without follow */ }
  finally { fw.busy = false; paintFollow(); }
}
function hereSoon() { clearTimeout(fw.soon); fw.soon = setTimeout(followTick, 300); }
$("followbtn").onclick = () => {
  try { localStorage.setItem(FOLLOW_KEY, followOn() ? "off" : "on"); } catch (e) { /* convenience only */ }
  if (!followOn()) fw.pending = null;
  paintFollow();
};
$("followgo").onclick = async () => {
  const p = fw.pending;
  if (!p) return paintFollow();
  if (!(await leaveOk())) return;
  fw.pending = null; paintFollow();
  await goFocus(p);
};
document.addEventListener("visibilitychange", () => { if (!document.hidden) followTick(); });
setInterval(followTick, FOLLOW_MS);
/* DBX_MINDSET 20261120: when seated on the Surface, restore this mindset's last deck/bin/card.
   Standalone (no mindset id) keeps the old boot: last deck from localStorage, bin at the root. */
let mindsetApplied = false;
function mindsetId(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,23}$/.test(s) ? s : "";
}
function mindsetFromDesk() {
  try { if (window.__DESK_EMBED && window.__DESK_EMBED.mindset) return mindsetId(window.__DESK_EMBED.mindset); } catch (e) {}
  try { return mindsetId(new URLSearchParams(location.search).get("mindset")); } catch (e) { return ""; }
}
function seatedOnDesk() {
  try { return !!(window.__DESK_EMBED || (window.parent && window.parent !== window)); } catch (e) { return false; }
}
function waitMindset(ms) {
  const already = mindsetId(st.mindset) || mindsetFromDesk();
  if (already) { st.mindset = already; return Promise.resolve(already); }
  if (!seatedOnDesk()) return Promise.resolve("");
  return new Promise((resolve) => {
    let done = false;
    const finish = (id) => {
      if (done) return;
      done = true;
      window.removeEventListener("desk-mindset", onEvt);
      window.removeEventListener("message", onMsg);
      resolve(id || "");
    };
    const take = (raw) => { const id = mindsetId(raw); if (id) { st.mindset = id; finish(id); return true; } return false; };
    const onEvt = (e) => { take(e && e.detail && e.detail.id); };
    const onMsg = (e) => {
      const d = (e && e.data) || {};
      if (d.desk === "cc.srf" && d.t === "mindset") take(d.id);
    };
    window.addEventListener("desk-mindset", onEvt);
    window.addEventListener("message", onMsg);
    setTimeout(() => { take(mindsetFromDesk()); finish(st.mindset); }, ms || 500);
  });
}
async function restoreMindsetView() {
  const mid = mindsetId(st.mindset) || mindsetFromDesk();
  if (!mid) return false;
  st.mindset = mid;
  const j = await api("api/view");
  if (!j || !j.ok) return false;
  const slot = (j.mindsets && j.mindsets[mid]) || j.page || {};
  if (!slot.deck) return false;
  await goFocus(slot);
  mindsetApplied = true;
  return true;
}
async function onDeskMindset(id) {
  id = mindsetId(id);
  if (!id) return;
  if (id === st.mindset && mindsetApplied) return;
  fw.busy = true;
  try {
    if (st.mindset && id !== st.mindset) {
      histCaptureScroll();
      histStore();
      try { await api("api/here", hereBody()); } catch (e) { /* still switch */ }
    }
    st.mindset = id;
    histLoad(id);
    if (nv) nv.setRestoring(true);
    try {
      await restoreMindsetView();
    } finally {
      if (nv) {
        nv.setRestoring(false);
        if (!nv.current()) histCommit();
        else histPaint();
      }
    }
  } finally { fw.busy = false; paintFollow(); }
}
window.addEventListener("desk-mindset", (e) => { onDeskMindset(e && e.detail && e.detail.id); });
window.addEventListener("message", (e) => {
  const d = (e && e.data) || {};
  if (d.desk === "cc.srf" && d.t === "mindset") onDeskMindset(d.id);
});
const bootReady = (async () => {
  await loadDecks();
  await waitMindset(500);
  histLoad(st.mindset);
  if (nv) nv.setRestoring(true);
  try {
    if (!mindsetApplied) {
      if (!(await restoreMindsetView())) await refresh();
    }
  } finally {
    if (nv) {
      nv.setRestoring(false);
      if (!nv.current()) histCommit();
      else histPaint();
    }
  }
})();
(async () => {  // STEP4D1: ?crate= / #crate= opens that card once the usual boot has settled
  try { await bootReady; } catch (e) { return; }
  const want = deepCrate(location.search, location.hash);
  if (want) { await jumpCrate(want); dropCrateParam(); }
})();
window.addEventListener("hashchange", () => {
  const want = deepCrate("", location.hash);
  if (want) jumpCrate(want).then(dropCrateParam);
});
window.addEventListener("message", (e) => {
  const d = (e && e.data) || {};
  if (d.desk !== "cc.srf" || d.t !== "open-path" || !d.path) return;
  try { if (!window.__DESK_EMBED || e.source !== window.parent || e.origin !== window.__DESK_EMBED.desk) return; } catch (err) { return; }
  jumpCrate(d.path);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("piclook")) { closeLookPop(); return; }
  const p = e.target;
  if ((e.key === "Enter" || e.key === " ") && p && p.classList && p.classList.contains("md-pic") && p.getAttribute("data-look")) { e.preventDefault(); toggleLook(p); }
});


/* DBX_BINMGR 20261122: right-click / long-press menus, titles, bin manager. No lookbehind. */
const HOLD_MS = 550;
function itemRelOf(depth, name) { return st.path.slice(0, depth).concat(name).join("/"); }
function closeAllPop() {
  closeCardMenu();
  closeModal($("namesheet"));
  if ($("binsheet")) $("binsheet").hidden = true;
  if (st.nameAsk && st.nameAsk.resolve) { const r = st.nameAsk.resolve; st.nameAsk = null; r(null); }
}
function rewritePrefix(oldRel, newRel) {
  const oldP = String(oldRel || "").split("/").filter(Boolean);
  const newP = String(newRel || "").split("/").filter(Boolean);
  const fixPath = (path) => {
    const cur = (path || []).slice();
    if (oldP.length && cur.length >= oldP.length && oldP.every((n, i) => cur[i] === n)) return newP.concat(cur.slice(oldP.length));
    return cur;
  };
  st.path = fixPath(st.path);
  if (nv && typeof nv.snapshot === "function" && typeof nv.load === "function") {
    const snap = nv.snapshot();
    if (snap && Array.isArray(snap.stack)) {
      snap.stack = snap.stack.map((pl) => Object.assign({}, pl, { path: fixPath(pl.path || []) }));
      nv.load(snap);
      histStore();
    }
  }
}
function leaveGone(oldRel) {
  const oldP = String(oldRel || "").split("/").filter(Boolean);
  if (oldP.length && st.path.length >= oldP.length && oldP.every((n, i) => st.path[i] === n)) {
    st.path = oldP.slice(0, -1);
    st.pick = null; st.card = null; st.edit = false; st.pending = null; st.cab = null; st.crate = null;
  }
}
// cc.spl: a rom menu never takes a text field (input, textarea, contenteditable); those get the shared text menu.
function isTextTarget(t) {
  return !!(t && t.closest && (t.closest("input, textarea, select") || t.isContentEditable));
}
function bindHoldMenu(el, opener) {
  let t = 0, pid = 0, x0 = 0, y0 = 0, held = false;
  const clear = () => { if (t) { clearTimeout(t); t = 0; } };
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || isTextTarget(e.target)) return;
    clear(); held = false; pid = e.pointerId; x0 = e.clientX; y0 = e.clientY;
    t = setTimeout(() => { held = true; t = 0; opener(e); }, HOLD_MS);
  });
  const cancel = (e) => {
    if (pid && e.pointerId !== pid) return;
    if (e.type === "pointermove" && (Math.abs((e.clientX || 0) - x0) > 12 || Math.abs((e.clientY || 0) - y0) > 12)) clear();
    if (e.type !== "pointermove") {
      if (held && (e.type === "pointerup" || e.type === "pointercancel")) { e.preventDefault(); e.stopPropagation(); st.skipClick = Date.now() + 400; }
      clear(); pid = 0;
    }
  };
  ["pointerup", "pointercancel", "pointermove", "lostpointercapture"].forEach((ty) => el.addEventListener(ty, cancel));
}
function openItemMenuFromEl(depth, it, at) {
  const kind = it.dataset.k || "";
  const rel = itemRelOf(depth, it.dataset.n);
  it.classList.add("is-ctx");
  openItemMenu(kind, rel, it.dataset.t || it.dataset.n, at);
}
async function openItemMenu(kind, rel, title, at, overflow) {
  st.menu = { kind: kind, rel: rel || "", title: title || rel || "", overflow: !!overflow };
  const m = $("ctx");
  if (!m) return;
  const where = $("ctxwhere");
  if (where) where.textContent = (title && rel && title !== rel) ? (title + "  \u00b7  " + rel) : (title || rel || "this deck");
  const btns = [];
  const isBin = kind === "bin" || kind === "col";
  const isCard = kind === "card";
  const isBlank = kind === "blank";
  if (isBin || isBlank) {
    btns.push(["new-folder", "New folder"]);
    btns.push(["new-card", "New card"]);
    btns.push(["new-tpl", "New card from template\u2026"]);
  }
  if (isBin) { btns.push(["rename", "Rename folder\u2026"]); btns.push(["title", "Set title\u2026"]); btns.push(["move", "Move to\u2026"]); }
  if (isCard) { btns.push(["title", "Set title\u2026"]); btns.push(["move", "Move to bin\u2026"]); btns.push(["movedeck", "Move to another deck\u2026"]); }
  if (isBin || isCard) { btns.push(["reveal", "Reveal in File Cabinet", true]); btns.push(["delete", isBin ? "Move bin to trash\u2026" : "Move to trash\u2026"]); }
  if (typeof luxMenuRows === "function") luxMenuRows(btns, kind, rel, !!overflow);
  m.querySelectorAll("button, .rw-menu-sep").forEach((b) => b.remove());
  btns.forEach((row) => {
    appendMenuBtn(m, row[0], row[1], row[2]);
  });
  placeMenu(at);
  if ((isBin || isCard) && rel) {
    const link = await api("api/bin-link?" + q({ d: st.deck, p: rel }));
    const btn = m.querySelector("[data-act=reveal]");
    if (btn && link && link.ok && link.linked) {
      btn.hidden = false;
      btn.setAttribute("data-tip", "Open in " + (link.name || "File Cabinet"));
      st.menu.link = link;
      placeMenu(at);
    }
  }
  const first = m.querySelector("button:not([hidden])");
  if (first) first.focus();
}
function askName(opts) {
  return new Promise((resolve) => {
    if (st.nameAsk && st.nameAsk.resolve) st.nameAsk.resolve(null);
    st.nameAsk = { resolve: resolve };
    $("nametitle").textContent = opts.title || "Name";
    $("namewhere").textContent = opts.where || "";
    $("namelab").textContent = opts.label || "Name";
    $("namehint").textContent = opts.hint || "";
    $("nameerr").textContent = "";
    $("namein").value = opts.value || "";
    $("nameok").textContent = opts.ok || "OK";
    openModal($("namesheet"));
    $("namein").focus();
    try { $("namein").select(); } catch (e) { /* ignore */ }
  });
}
function finishName(val) {
  const ask = st.nameAsk;
  st.nameAsk = null;
  closeModal($("namesheet"));
  if (ask && ask.resolve) ask.resolve(val);
}
async function onItemMenuAct(act) {
  const tgt = st.menu;
  if (tgt && tgt.kind === "deck") {
    const id = tgt.deck;
    closeCardMenu();
    return onDeckMenuAct(act, id);
  }
  closeCardMenu();
  if (!tgt) return;
  const kind = tgt.kind, rel = tgt.rel, title = tgt.title;
  if (typeof luxMenuAct === "function" && await luxMenuAct(act, kind, rel, title)) return;
  if (act === "new-folder") {
    const parent = (kind === "bin" || kind === "col") ? rel : rel;
    const name = await askName({ title: "New folder", where: parent || "(deck root)", label: "Folder name", hint: "This becomes the folder name on disk.", ok: "Create" });
    if (!name) return;
    const j = await api("api/new-bin", { d: st.deck, p: parent || "", name: name });
    if (!j.ok) { dbxAlert(j.error || "could not make that folder"); return; }
    await refresh();
    return;
  }
  if (act === "new-tpl") { tplOpen(rel || ""); return; }  /* DBX_TPL */
  if (act === "new-card") {
    const parent = (kind === "bin" || kind === "col" || kind === "blank") ? (rel || "") : "";
    const parts = String(parent).split("/").filter(Boolean);
    if (kind === "bin") {
      if (!(await leaveOk())) return;
      st.path = parts;
      st.pick = null;
      st.card = null;
      st.edit = false;
    }
    st.adding = { kind: "card", depth: parts.length };
    st.terr = "";
    if (kind === "bin") await refresh();
    else drawCols();
    return;
  }
  if (act === "rename") {
    const cur = String(rel || "").split("/").filter(Boolean).pop() || "";
    const name = await askName({ title: "Rename folder", where: rel, value: cur, label: "Folder name", hint: "The display title stays unless you change it separately. Old paths keep working.", ok: "Rename" });
    if (!name || name === cur) return;
    const j = await api("api/rename-bin", { d: st.deck, p: rel, name: name });
    if (!j.ok) { dbxAlert(j.error || "could not rename"); return; }
    rewritePrefix(rel, j.rel);
    await refresh();
    return;
  }
  if (act === "title") {
    if (kind === "card") {
      if (!(await warnDirty(rel, "Change the title anyway?"))) return;
      const card = await api("api/card?" + q({ d: st.deck, p: rel }));
      if (!card.ok) { dbxAlert(card.error || "could not read that card"); return; }
      const now = (card.header && card.header.title) || title || "";
      const next = await askName({ title: "Set title", where: rel, value: now, label: "Card title", hint: "This is the card's title, not the folder name.", ok: "Save" });
      if (next == null) return;
      const j = await api("api/save", { d: st.deck, p: rel, title: next, body: card.body, stamp: card.stamp });
      if (!j.ok) { dbxAlert(j.error || "could not save the title"); return; }
      await refresh();
      return;
    }
    const next = await askName({ title: "Set title", where: rel, value: title && title !== rel ? title : "", label: "Display title", hint: "Shown in the columns. The folder name on disk stays the same.", ok: "Save" });
    if (next == null) return;
    const j = await api("api/title-bin", { d: st.deck, p: rel, title: next });
    if (!j.ok) { dbxAlert(j.error || "could not set the title"); return; }
    await refresh();
    return;
  }
  if (act === "move") {
    if (kind === "card") await openMoveSheet(rel, title);
    else await openMoveSheet(rel, title, "bin");
    return;
  }
  if (act === "movedeck" && kind === "card") {  /* DBX_MOVEDECK 20261208 */
    await openMoveSheet(rel, title, "card", undefined, true);
    return;
  }
  if (act === "delete") {
    if (kind === "card") { await deleteCardRel(rel, title); return; }
    const who = title || rel;
    if (!(await dbxConfirm("Move \u201c" + who + "\u201d and everything in it to the trash? It will go to _trash and can be put back later. Nothing is deleted for good."))) return;
    const j = await api("api/delete-bin", { d: st.deck, p: rel });
    if (!j.ok) { dbxAlert(j.error || "could not move that bin to the trash"); return; }
    leaveGone(rel);
    await refresh();
    return;
  }
  if (act === "reveal") {
    const link = tgt.link;
    const de = window.__DESK_EMBED;
    const dk = deckOf();
    if (!link || !link.linked) { dbxAlert("This is not inside a File Cabinet connector."); return; }
    const tail = String(link.rel || rel || "").replace(/\//g, "\\");
    const base = (dk && dk.path) ? String(dk.path).replace(/[\\/]+$/, "") : (link.path || "");
    const abs = tail ? (base + "\\" + tail) : base;
    if (de && de.post) {
      de.post("reveal", { path: abs, connector: link.connector || "" });
      de.post("active", { path: abs });
    } else {
      dbxAlert("This lives in File Cabinet connector \u201c" + (link.name || link.connector || "") + "\u201d.\n" + abs);
    }
  }
}
function deckLabel(d) {
  return (d && (d.title || d.name)) || "";
}
function deckHidden(d) {
  const h = d && d.hidden;
  return h === true || h === "true" || h === "yes" || h === 1 || h === "1";
}
function visibleDecks() {
  return (st.decks || []).filter((d) => !deckHidden(d));
}
function deckFolderName(d) {
  const p = String((d && d.path) || "").replace(/[\\/]+$/, "");
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i >= 0 ? p.slice(i + 1) : p;
}
function bindDeckPicker() {
  const menu = $("menu");
  if (!menu || menu.dataset.deckMenuBound) return;
  menu.dataset.deckMenuBound = "1";
  menu.addEventListener("contextmenu", (e) => {
    const d = e.target.closest(".d[data-id]");
    if (!d) return;
    e.preventDefault();
    openDeckMenu(d.dataset.id, e);
  });
  bindHoldMenu(menu, (e) => {
    const d = e.target.closest && e.target.closest(".d[data-id]");
    if (d) openDeckMenu(d.dataset.id, { clientX: e.clientX, clientY: e.clientY });
  });
}

function mgrState() {
  if (!st.mgr) st.mgr = { mode: "bins", showHidden: false, filter: "", open: {}, kids: {}, decks: [], full: {}, tempOpen: null };
  return st.mgr;
}
function mgrOpenKey(did) { return "dbx.mgr.open." + did; }
function loadOpen(did) {
  const mgr = mgrState();
  if (Object.prototype.hasOwnProperty.call(mgr.open, did)) return mgr.open[did];
  try {
    const raw = localStorage.getItem(mgrOpenKey(did));
    const arr = raw ? JSON.parse(raw) : [];
    mgr.open[did] = Array.isArray(arr) ? arr : [];
  } catch (e) {
    mgr.open[did] = [];
  }
  return mgr.open[did];
}
function saveOpen(did) {
  try { localStorage.setItem(mgrOpenKey(did), JSON.stringify(loadOpen(did))); } catch (e) { /* ignore */ }
}
function isOpen(did, rel) {
  const mgr = mgrState();
  if (mgr.tempOpen) return mgr.tempOpen.indexOf(did + "\t" + (rel || "")) >= 0;
  return loadOpen(did).indexOf(rel || "") >= 0;
}
function setOpen(did, rel, on) {
  const list = loadOpen(did);
  const key = rel || "";
  const i = list.indexOf(key);
  if (on && i < 0) list.push(key);
  if (!on && i >= 0) list.splice(i, 1);
  mgrState().open[did] = list;
  saveOpen(did);
}
async function fetchKids(did, rel) {
  const mgr = mgrState();
  const key = did + "\t" + (rel || "");
  if (mgr.kids[key]) return mgr.kids[key];
  const j = await api("api/list?" + q({ d: did, p: rel || "" }));
  const items = (j && j.ok) ? (j.items || []).filter((it) => it.kind === "bin").map((it) => {
    const row = { kind: "bin", name: it.name, title: it.title || it.name, rel: (rel ? rel + "/" : "") + it.name, count: it.count || 0 };
    if (it.bins != null) row.bins = it.bins;
    if (it.cards != null) row.cards = it.cards;
    return row;
  }) : [];
  mgr.kids[key] = items;
  return items;
}
function cacheTreeFromBins(did, bins) {
  const mgr = mgrState();
  const byParent = {};
  (bins || []).forEach((b) => {
    const rel = b.rel || "";
    if (!rel) return;
    const parts = String(rel).split("/").filter(Boolean);
    const parent = parts.slice(0, -1).join("/");
    (byParent[parent] = byParent[parent] || []).push({
      kind: "bin", name: b.name, title: b.title || b.name, rel: rel,
      count: (b.bins || 0) + (b.cards || 0), bins: b.bins || 0, cards: b.cards || 0
    });
  });
  Object.keys(byParent).forEach((parent) => { mgr.kids[did + "\t" + parent] = byParent[parent]; });
  if (!mgr.kids[did + "\t"]) mgr.kids[did + "\t"] = byParent[""] || [];
}
async function ensureBins(did) {
  const mgr = mgrState();
  mgr.full = mgr.full || {};
  if (mgr.full[did]) return mgr.full[did];
  const j = await api("api/bins?" + q({ d: did }));
  const bins = (j && j.ok) ? (j.bins || []) : [];
  mgr.full[did] = bins;
  cacheTreeFromBins(did, bins);
  return bins;
}
/* DBX_MGRCHROME 20261122: one hand-made icon set, currentColor, one stroke, one viewBox. */
var DBX_ICO = {
  open: '<rect x="4" y="5" width="10" height="14" rx="1.5"/><path d="M12 12h8"/><path d="M17 9l3 3-3 3"/>',
  title: '<rect x="5" y="4" width="14" height="16" rx="1.5"/><path d="M8 8h8"/><path d="M8 12h8"/><path d="M8 16h5"/>',
  rename: '<rect x="2.75" y="6" width="18.5" height="12" rx="2.5"/><path d="M12 8.5v7"/><path d="M10.4 8.5h3.2M10.4 15.5h3.2"/><path d="M5.75 12h3M15.25 12h3"/>',
  move: '<path d="M4 9h5l2 2h9v9H4V9z"/><path d="M9 16h8"/><path d="M14 13l3 3-3 3"/>',
  up: '<path d="M12 19V6"/><path d="M6 12l6-6 6 6"/>',
  down: '<path d="M12 5v13"/><path d="M6 12l6 6 6-6"/>',
  hide: '<path d="M3 12s3.6-6 9-6 9 6 9 6-3.6 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.2"/><path d="M4 4l16 16"/>',
  unhide: '<path d="M3 12s3.6-6 9-6 9 6 9 6-3.6 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.2"/>',
  trash: '<path d="M5 8h14"/><path d="M10 8V5h4v3"/><path d="M7 8l1 12h8l1-12"/>',
  reveal: '<path d="M4 9h5l2 2h9v9H4V9z"/><path d="M12 17V8"/><path d="M9 11l3-3 3 3"/>',
  folderPlus: '<path d="M4 9h5l2 2h9v9H4V9z"/><path d="M12 13v6"/><path d="M9 16h6"/>',
  deckPlus: '<rect x="5" y="7" width="12" height="12" rx="1.5"/><path d="M8 5h10.5a1.5 1.5 0 0 1 1.5 1.5V16"/><path d="M11 13h4"/><path d="M13 11v4"/>',
  cardPlus: '<rect x="6" y="4" width="12" height="16" rx="1.5"/><path d="M12 9v6"/><path d="M9 12h6"/>',
  chevRight: '<path d="M9 6l6 6-6 6"/>',
  chevDown: '<path d="M6 9l6 6 6-6"/>',
  unfold: '<path d="M6 7l6 5 6-5"/><path d="M6 13l6 5 6-5"/>',
  fold: '<path d="M6 10l6-5 6 5"/><path d="M6 17l6-5 6 5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  link: '<path d="M10 13.5l4-4"/><path d="M8.5 10H7A3.5 3.5 0 1 0 7 17h3"/><path d="M15.5 14H17A3.5 3.5 0 1 0 17 7h-3"/>',
  tag: '<path d="M3 12.5L12.5 3h8.5v8.5L11.5 21 3 12.5z"/><circle cx="16.2" cy="7.8" r="1.2"/>',
  hash: '<path d="M9 5l-2 14"/><path d="M17 5l-2 14"/><path d="M6 9h14"/><path d="M4 15h14"/>',
  crateId: '<rect x="5" y="6" width="14" height="12" rx="2"/><path d="M8 10h8"/><path d="M8 14h5"/>',
  lock: '<rect x="6" y="11" width="12" height="10" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  x: '<path d="M7 7l10 10M17 7L7 17"/>',
  pencil: '<path d="M16.2 4.3a2.05 2.05 0 0 1 2.9 2.9L8.4 17.9l-3.9 1 1-3.9Z"/><path d="m14.3 6.2 3.5 3.5"/>',
  check: '<path d="m4.75 12.5 4.75 4.75L19.25 7"/>',
  pop: '<path d="M12.5 4.5H6.5A2 2 0 0 0 4.5 6.5v11A2 2 0 0 0 6.5 19.5h11a2 2 0 0 0 2-2v-6"/><path d="M10.5 13.5 19.5 4.5"/><path d="M14.75 4.5h4.75v4.75"/>',
  copyPath: '<rect x="8.5" y="3.5" width="12" height="12" rx="2"/><path d="M15.5 18.5a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2"/><path d="m12.6 11.4 3.8-3.8"/>',
  cabinet: '<rect x="4.5" y="3.5" width="15" height="17" rx="2"/><path d="M4.5 12h15"/><path d="M10 7.75h4M10 16.25h4"/>',
  more: '<circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  rose: '<path d="M12 12C10.07 10.97 8.96 9.38 8.96 7.84C8.96 6.3 10.32 5.05 12 5.05C13.68 5.05 15.04 6.3 15.04 7.84C15.04 9.38 13.93 10.97 12 12Z"/><path d="M12 12C13.03 10.07 14.62 8.96 16.16 8.96C17.7 8.96 18.95 10.32 18.95 12C18.95 13.68 17.7 15.04 16.16 15.04C14.62 15.04 13.03 13.93 12 12Z"/><path d="M12 12C13.93 13.03 15.04 14.62 15.04 16.16C15.04 17.7 13.68 18.95 12 18.95C10.32 18.95 8.96 17.7 8.96 16.16C8.96 14.62 10.07 13.03 12 12Z"/><path d="M12 12C10.97 13.93 9.38 15.04 7.84 15.04C6.3 15.04 5.05 13.68 5.05 12C5.05 10.32 6.3 8.96 7.84 8.96C9.38 8.96 10.97 10.07 12 12Z"/>',
  folder: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
  folderOpen: '<path d="M3.5 17.5v-10a2 2 0 0 1 2-2h3.6l2 2.2h6.4a2 2 0 0 1 2 2v1.3"/><path d="M3.5 17.5 6 11.8a1.5 1.5 0 0 1 1.4-1h12.3a1 1 0 0 1 .9 1.4l-2.3 5.8a1.5 1.5 0 0 1-1.4 1H5a1.5 1.5 0 0 1-1.5-1.5Z"/>',
  cardIc: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  file: '<path d="M6.5 3.5h7l4.5 4.5v10.5a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M13.5 3.5V8H18"/>',
  deck: '<rect x="4" y="8" width="13" height="12" rx="2"/><path d="M7.5 4.5H18a2 2 0 0 1 2 2V16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  rail: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
  back: '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  fwd: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  follow: '<circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  tpl: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 9.5h16M9.5 9.5V20"/>',
  cols: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.2 4.5v15M14.8 4.5v15"/>',
  loose: '<circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="17" r="2.5"/><path d="M8.5 7H13a3 3 0 0 1 3 3v1"/><path d="M15.5 17H11a3 3 0 0 1-3-3v-1"/>',
  keys: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  note: '<path d="M5 4.5h14a1 1 0 0 1 1 1v9l-5 5H5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Z"/><path d="M15 19.5v-5h5"/>',
  wiki: '<path d="M4 5.5A2 2 0 0 1 6 3.5h13v15H6a2 2 0 0 0-2 2Z"/><path d="M4 20.5h15"/><path d="M8.5 8h6M8.5 11.5h4"/>',
  backlink: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};
var DBX_ICO_ACT = {
  "go": "open", "open-deck": "open",
  "title": "rename", "title-deck": "rename",
  "rename": "pencil", "rename-deck": "pencil",
  "move": "move", "movedeck": "deck",
  "up": "up", "up-deck": "up",
  "down": "down", "down-deck": "down",
  "hide-deck": "hide", "unhide-deck": "unhide",
  "trash": "trash", "trash-deck": "trash", "delete": "trash", "delete-deck": "trash",
  "reveal": "reveal", "reveal-deck": "reveal",
  "new-folder": "folderPlus", "new-card": "cardPlus", "new-tpl": "tpl", "new-deck": "deckPlus",
  "open-card": "open", "edit-card": "pencil", "copy-path": "copyPath", "copy-crate": "crateId", "pop-card": "pop", "toggle-cab": "cabinet", "add-link": "link", "new-window": "pop", "keys": "keys", "columns": "cols", "loose": "loose", "new-deck-here": "deckPlus"
};
function ico(name) {
  const inner = DBX_ICO[name];
  if (!inner) return "";
  return '<svg class="ico rw-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + inner + "</svg>";
}
function icoName(act) { return DBX_ICO_ACT[act] || act; }
function icoBtn(act, label, opts) {
  opts = opts || {};
  const cls = "ico-btn" + (opts.danger ? " is-danger" : "");
  const bits = ['type="button"', 'class="' + cls + '"', 'data-bact="' + esc(act) + '"', 'data-tip="' + esc(label) + '"', 'aria-label="' + esc(label) + '"'];
  if (opts.rel != null) bits.push('data-rel="' + esc(opts.rel) + '"');
  if (opts.did) bits.push('data-did="' + esc(opts.did) + '"');
  return "<button " + bits.join(" ") + ">" + ico(icoName(act)) + "</button>";
}
function appendMenuBtn(m, act, label, hidden) {
  if (act === "-") { const d = document.createElement("div"); d.className = "rw-menu-sep"; d.setAttribute("role", "separator"); m.appendChild(d); return d; }
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("role", "menuitem");
  b.dataset.act = act;
  if (act === "delete" || act === "delete-deck" || act === "trash" || act === "trash-deck") b.classList.add("is-danger");
  b.innerHTML = ico(icoName(act));
  const span = document.createElement("span");
  span.className = "ctx-lab";
  span.textContent = label;
  b.appendChild(span);
  const key = typeof luxKeyFor === "function" ? luxKeyFor(act) : "";
  if (key) { const k = document.createElement("kbd"); k.className = "ctx-key"; k.textContent = key; b.appendChild(k); }
  if (hidden) b.hidden = true;
  m.appendChild(b);
  return b;
}
function decorateIcoText(id, icon, label) {
  const el = $(id);
  if (!el) return;
  el.classList.add("ico-text");
  el.innerHTML = ico(icon) + "<span>" + esc(label) + "</span>";
  el.setAttribute("data-tip", label);
  el.setAttribute("aria-label", label);
}

function twistyHtml(did, rel, hasKids, open) {
  if (!hasKids) return '<span class="twisty-none" aria-hidden="true"></span>';
  const lab = open ? "Collapse" : "Expand";
  return '<button type="button" class="twisty" data-bact="twisty" data-did="' + esc(did) + '" data-rel="' + esc(rel || "") + '" aria-expanded="' + (open ? "true" : "false") + '" aria-label="' + lab + '" data-tip="' + lab + '">' + ico(open ? "chevDown" : "chevRight") + "</button>";
}
function mgrPad(depth) {
  return "--mgr-indent:" + (12 + Math.min(24, depth) * 18) + "px";
}
function mgrGroup(label) {
  return '<div class="mgr-group">' + esc(label) + "</div>";
}
function mgrCountLabel(n, word) {
  const v = Number(n) || 0;
  return v + " " + (v === 1 ? word : word + "s");
}
function mgrChips(cards, bins, fallback, extraMute) {
  const bits = [];
  if (cards != null && Number(cards) > 0) bits.push('<span class="bin-chip">' + esc(mgrCountLabel(cards, "card")) + "</span>");
  if (bins != null && Number(bins) > 0) bits.push('<span class="bin-chip">' + esc(mgrCountLabel(bins, "bin")) + "</span>");
  if (!bits.length && fallback != null) bits.push('<span class="bin-meta-quiet">' + esc(String(fallback)) + "</span>");
  if (!bits.length && cards != null && bins != null && Number(cards) === 0 && Number(bins) === 0) bits.push('<span class="bin-meta-quiet">empty</span>');
  if (extraMute) bits.push('<span class="bin-chip is-mute">' + esc(extraMute) + "</span>");
  return bits.join("");
}
function mgrRowHtml(opts) {
  const depth = opts.depth || 0;
  const cls = ["bin-row"].concat(opts.cls || []);
  if (depth > 0) cls.push("is-nested");
  const chips = opts.chips || "";
  const whisper = opts.whisper ? '<span class="bin-id">' + esc(opts.whisper) + "</span>" : "";
  const meta = (chips || whisper) ? '<div class="bin-meta">' + chips + whisper + "</div>" : "";
  const title = '<div class="bin-title">' + esc(opts.title) + "</div>";
  const tip = opts.tip ? ' data-tip="' + esc(opts.tip) + '"' : "";
  return '<div class="' + cls.join(" ") + '" data-kind="' + esc(opts.kind) + '" data-did="' + esc(opts.did) + '" data-rel="' + esc(opts.rel || "") + '" data-n="' + esc(opts.name || "") + '" data-title="' + esc(opts.title) + '" style="' + mgrPad(depth) + '"' + tip + ">" + (opts.twisty || "") + '<div class="bin-body">' + title + meta + "</div>" + (opts.acts || "") + "</div>";
}

async function openDeckMenu(id, at) {
  const d = (st.decks || []).find((x) => x.id === id);
  if (!d) return;
  st.menu = { kind: "deck", rel: "", title: deckLabel(d), deck: id };
  const m = $("ctx");
  if (!m) return;
  const where = $("ctxwhere");
  if (where) where.textContent = deckLabel(d) + (d.path ? "  \u00b7  " + d.path : "");
  const hidden = deckHidden(d);
  const btns = [
    ["open-deck", "Open"],
    ["title-deck", "Set title\u2026"],
    ["rename-deck", "Rename folder\u2026"],
    ["reveal-deck", "Reveal in File Cabinet", true],
    [hidden ? "unhide-deck" : "hide-deck", hidden ? "Unhide" : "Hide"],
    ["delete-deck", "Move deck to trash\u2026"]
  ];
  if (id === st.deck) btns.shift();
  btns.splice(btns.length - 1, 0, ["-"]);
  m.querySelectorAll("button, .rw-menu-sep").forEach((b) => b.remove());
  btns.forEach((row) => {
    appendMenuBtn(m, row[0], row[1], row[2]);
  });
  placeMenu(at);
  const link = await api("api/bin-link?" + q({ d: id, p: "" }));
  const btn = m.querySelector("[data-act=reveal-deck]");
  if (btn && link && link.ok && link.linked) {
    btn.hidden = false;
    btn.setAttribute("data-tip", "Open in " + (link.name || "File Cabinet"));
    st.menu.link = link;
    placeMenu(at);
  }
  const first = m.querySelector("button:not([hidden])");
  if (first) first.focus();
}

async function onDeckMenuAct(act, id) {
  $("binerr") && ($("binerr").textContent = "");
  const d = (st.decks || []).find((x) => x.id === id) || (st.mgr && (st.mgr.decks || []).find((x) => x.id === id));
  if (act === "open-deck") {
    if (!(await leaveOk())) return;
    histCaptureScroll();
    st.deck = id; localStorage.setItem(wk("dbx.deck"), st.deck);
    st.path = []; st.pick = null; st.card = null; st.edit = false; st.cabOpen = true; mdReset();
    if ($("binsheet")) $("binsheet").hidden = true;
    await refresh(); histCommit();
    return;
  }
  if (act === "title-deck") {
    const next = await askName({ title: "Set deck title", where: d ? (d.path || id) : id, value: d ? (d.title || d.name || "") : "", label: "Display title", hint: "The folder on disk and the deck id stay the same.", ok: "Save" });
    if (next == null) return;
    const j = await api("api/title-deck", { d: id, title: next });
    if (!j.ok) { if ($("binerr")) $("binerr").textContent = j.error || "could not set the title"; else dbxAlert(j.error || "could not set the title"); return; }
    await loadDecks(); drawMenu(); if ($("binsheet") && !$("binsheet").hidden) await drawMgr(); await refresh();
    return;
  }
  if (act === "rename-deck") {
    const cur = d ? deckFolderName(d) : "";
    const name = await askName({ title: "Rename deck folder", where: d ? (d.path || "") : "", value: cur, label: "Folder name", hint: "The deck id stays the same. Old folder paths keep working. If the folder cannot be moved safely, only a title can be set.", ok: "Rename" });
    if (!name || name === cur) return;
    const j = await api("api/rename-deck", { d: id, name: name });
    if (!j.ok) {
      const msg = j.error || "could not rename";
      if ($("binerr") && $("binsheet") && !$("binsheet").hidden) $("binerr").textContent = msg;
      else dbxAlert(msg + (j.title_only ? " The folder was left in place." : ""));
      return;
    }
    await loadDecks(); drawMenu(); if ($("binsheet") && !$("binsheet").hidden) await drawMgr(); await refresh();
    return;
  }
  if (act === "hide-deck" || act === "unhide-deck") {
    const hide = act === "hide-deck";
    if (hide && !(await dbxConfirm("Hide \u201c" + deckLabel(d || { name: id }) + "\u201d from the deck switcher? It stays on disk. You can unhide it from the deck manager."))) return;
    const j = await api("api/hide-deck", { d: id, hidden: hide });
    if (!j.ok) { if ($("binerr")) $("binerr").textContent = j.error || "could not hide that deck"; else dbxAlert(j.error || "could not hide that deck"); return; }
    await loadDecks(); drawMenu(); if ($("binsheet") && !$("binsheet").hidden) await drawMgr();
    return;
  }
  if (act === "delete-deck") {
    const who = deckLabel(d || { name: id });
    if (!(await dbxConfirm("Move the deck \u201c" + who + "\u201d and everything in it to the trash? It can be put back later. Nothing is deleted for good."))) return;
    const j = await api("api/delete-deck", { d: id });
    if (!j.ok) { if ($("binerr")) $("binerr").textContent = j.error || "could not move that deck to the trash"; else dbxAlert(j.error || "could not move that deck to the trash"); return; }
    if (st.deck === id) {
      await loadDecks();
      const next = visibleDecks()[0];
      st.deck = next ? next.id : "";
      localStorage.setItem(wk("dbx.deck"), st.deck);
      st.path = []; st.pick = null; st.card = null;
    } else {
      await loadDecks();
    }
    drawMenu();
    if ($("binsheet") && !$("binsheet").hidden) await drawMgr();
    await refresh();
    return;
  }
  if (act === "reveal-deck") {
    const link = (st.menu && st.menu.link) || await api("api/bin-link?" + q({ d: id, p: "" }));
    if (!link || !link.ok || !link.linked) return;
    const abs = String(link.path || "") + (link.rel ? ((String(link.path || "").indexOf("/") >= 0 && String(link.path).indexOf("\\") < 0) ? "/" : "\\") + String(link.rel).replace(/\//g, (String(link.path || "").indexOf("/") >= 0 && String(link.path).indexOf("\\") < 0) ? "/" : "\\") : "");
    const de = window.dex || window.parent && window.parent.dex;
    if (de && de.post) {
      de.post("reveal", { path: abs, connector: link.connector || "" });
      de.post("active", { path: abs });
    } else {
      dbxAlert("This lives in File Cabinet connector \u201c" + (link.name || link.connector || "") + "\u201d.\n" + abs);
    }
  }
}

async function openBinMgr() {
  if (!deckOf()) { dbxAlert("Open a deck first."); return; }
  mgrState().mode = "bins";
  openMgr();
}
async function openDeckMgr() {
  mgrState().mode = "decks";
  openMgr();
}
async function openMgr() {
  $("binerr").textContent = "";
  const title = $("mgrtitle");
  const hint = $("mgrhint");
  const mgr = mgrState();
  if (title) title.textContent = mgr.mode === "decks" ? "Deck manager" : "Bin manager";
  if (hint) {
    hint.textContent = "Titles are display names. Rename changes the folder.";
    hint.setAttribute("data-tip", mgr.mode === "decks"
      ? "A display title is separate from the folder on disk. Hide drops a deck from the switcher but does not move it. Rename changes the folder and keeps the deck id."
      : "A display title is separate from the folder name on disk. Rename changes the folder and keeps old paths working.");
  }
  const lab = $("mgrhiddenlab");
  if (lab) lab.hidden = mgr.mode !== "decks";
  const nb = $("binnew"); if (nb) nb.hidden = mgr.mode !== "bins";
  const nd = $("decknew"); if (nd) nd.hidden = mgr.mode !== "decks";
  if ($("mgrfilter")) $("mgrfilter").placeholder = mgr.mode === "decks" ? "Find a deck or bin" : "Find a bin";
  if ($("mgrhidden")) $("mgrhidden").checked = !!mgr.showHidden;
  $("binsheet").hidden = false;
  await drawMgr();
}
async function applyFilterState() {
  const mgr = mgrState();
  const qtext = (mgr.filter || "").trim().toLowerCase();
  mgr.tempOpen = null;
  if (!qtext) return;
  const keys = [];
  const decks = mgr.mode === "decks" ? (mgr.showHidden ? (mgr.decks || []) : (mgr.decks || []).filter((d) => !deckHidden(d))) : (deckOf() ? [deckOf()] : []);
  for (const d of decks) {
    const bins = await ensureBins(d.id);
    const hits = bins.filter((b) => {
      const title = String(b.title || b.name || "").toLowerCase();
      const name = String(b.name || "").toLowerCase();
      const rel = String(b.rel || "").toLowerCase();
      return title.indexOf(qtext) >= 0 || name.indexOf(qtext) >= 0 || rel.indexOf(qtext) >= 0;
    });
    const deckHit = deckLabel(d).toLowerCase().indexOf(qtext) >= 0 || String(d.name || "").toLowerCase().indexOf(qtext) >= 0;
    if (hits.length || deckHit) keys.push(d.id + "\t");
    hits.forEach((b) => {
      const parts = String(b.rel || "").split("/").filter(Boolean);
      let acc = "";
      keys.push(d.id + "\t");
      for (let i = 0; i < parts.length; i++) {
        keys.push(d.id + "\t" + acc);
        acc = acc ? acc + "/" + parts[i] : parts[i];
      }
    });
  }
  mgr.tempOpen = keys;
  mgr.filterHits = qtext;
}
function rowMatchesFilter(did, rel, title, name) {
  const mgr = mgrState();
  const qtext = (mgr.filter || "").trim().toLowerCase();
  if (!qtext) return true;
  if (mgr.tempOpen && rel && mgr.tempOpen.indexOf(did + "\t" + rel) < 0) {
    /* still show ancestors of a hit */
    const prefix = did + "\t" + rel;
    if (mgr.tempOpen.some((k) => k === did + "\t" || (rel && (k === prefix || k.indexOf(prefix + "/") === 0 || (k.length > (did + "\t").length && String(k.slice((did + "\t").length)).indexOf(rel + "/") === 0))))) return true;
    const lab = String(title || name || "").toLowerCase();
    return lab.indexOf(qtext) >= 0;
  }
  const lab = String(title || name || "").toLowerCase();
  const r = String(rel || "").toLowerCase();
  return !qtext || lab.indexOf(qtext) >= 0 || r.indexOf(qtext) >= 0;
}

function binActs(rel, did) {
  const o = { rel: rel, did: did || "" };
  return '<div class="bin-acts">' +
    icoBtn("go", "Open", o) +
    icoBtn("title", "Set title", o) +
    icoBtn("rename", "Rename folder", o) +
    icoBtn("move", "Move to", o) +
    icoBtn("up", "Move up", o) +
    icoBtn("down", "Move down", o) +
    icoBtn("reveal", "Reveal in File Cabinet", o) +
    icoBtn("trash", "Move to trash", { rel: rel, did: did || "", danger: true }) +
    "</div>";
}
function deckActs(id, hidden) {
  const o = { did: id, rel: "" };
  return '<div class="bin-acts">' +
    icoBtn("open-deck", "Open", o) +
    icoBtn("title-deck", "Set title", o) +
    icoBtn("rename-deck", "Rename folder", o) +
    icoBtn("up-deck", "Move up", o) +
    icoBtn("down-deck", "Move down", o) +
    icoBtn(hidden ? "unhide-deck" : "hide-deck", hidden ? "Unhide" : "Hide", o) +
    icoBtn("reveal-deck", "Reveal in File Cabinet", o) +
    icoBtn("trash-deck", "Move deck to trash", { did: id, rel: "", danger: true }) +
    "</div>";
}

async function renderBinBranch(did, rel, depth, into) {
  const kids = await fetchKids(did, rel);
  const mgr = mgrState();
  const qtext = (mgr.filter || "").trim().toLowerCase();
  for (const b of kids) {
    if (qtext && !rowMatchesFilter(did, b.rel, b.title, b.name)) continue;
    const open = isOpen(did, b.rel);
    const hasKids = (b.bins || 0) > 0 || (b.count || 0) > 0;
    let chips;
    if (b.cards != null || b.bins != null) chips = mgrChips(b.cards, b.bins);
    else chips = mgrChips(null, null, mgrCountLabel(b.count || 0, "item"));
    const whisper = (b.title && b.name && b.title !== b.name) ? b.name : "";
    into.push(mgrRowHtml({
      kind: "bin", did: did, rel: b.rel, name: b.name, title: b.title || b.name, depth: depth,
      cls: ["is-bin"], chips: chips, whisper: whisper,
      twisty: twistyHtml(did, b.rel, hasKids, open),
      acts: binActs(b.rel, did),
      tip: b.rel
    }));
    if (open && hasKids) await renderBinBranch(did, b.rel, depth + 1, into);
  }
}

async function drawMgr() {
  const box = $("binlist");
  if (!box) return;
  const mgr = mgrState();
  await applyFilterState();
  const html = [];
  if (mgr.mode === "decks") {
    const j = await api("api/decks?all=1&counts=1");
    if (!j.ok) { $("binerr").textContent = j.error || "could not list decks"; return; }
    mgr.decks = j.decks || [];
    st.decks = mgr.decks;
    const rows = mgr.showHidden ? mgr.decks : mgr.decks.filter((d) => !deckHidden(d));
    const qtext = (mgr.filter || "").trim().toLowerCase();
    const vis = rows.filter((d) => !deckHidden(d));
    const hid = rows.filter((d) => deckHidden(d));
    const paint = async (d) => {
      const label = deckLabel(d);
      const open = isOpen(d.id, "");
      const hidden = deckHidden(d);
      if (qtext) {
        const deckHit = label.toLowerCase().indexOf(qtext) >= 0 || String(d.name || "").toLowerCase().indexOf(qtext) >= 0;
        const branch = mgr.tempOpen && mgr.tempOpen.some((k) => k === d.id + "\t" || k.indexOf(d.id + "\t") === 0);
        if (!deckHit && !branch) return;
      }
      html.push(mgrRowHtml({
        kind: "deck", did: d.id, rel: "", name: d.name || d.id, title: label, depth: 0,
        cls: ["is-deck"].concat(hidden ? ["is-hidden"] : []),
        chips: mgrChips(d.cards, d.bins, null, hidden ? "hidden" : ""),
        whisper: "",
        twisty: twistyHtml(d.id, "", true, open),
        acts: deckActs(d.id, hidden),
        tip: d.path || d.id
      }));
      if (open) await renderBinBranch(d.id, "", 1, html);
    };
    if (vis.length) {
      html.push(mgrGroup(mgr.showHidden ? "Visible" : "Decks"));
      for (const d of vis) await paint(d);
    }
    if (hid.length) {
      html.push(mgrGroup("Hidden"));
      for (const d of hid) await paint(d);
    }
    if (!html.length) html.push('<div class="mgr-empty">No decks to show.</div>');
  } else {
    const d = deckOf();
    if (!d) { $("binerr").textContent = "Open a deck first."; return; }
    const top = await fetchKids(d.id, "");
    st.binRows = top;
    html.push(mgrGroup(deckLabel(d)));
    html.push(mgrRowHtml({
      kind: "bin", did: d.id, rel: "", name: "", title: "Open this deck", depth: 0,
      cls: ["is-root"], chips: "", whisper: "",
      twisty: '<span class="twisty-none" aria-hidden="true"></span>',
      acts: '<div class="bin-acts">' + icoBtn("go", "Open", { rel: "", did: d.id }) + "</div>"
    }));
    await renderBinBranch(d.id, "", 1, html);
    if (html.filter((h) => h.indexOf("class=\"bin-row") >= 0).length <= 1 && (mgr.filter || "").trim()) html.push('<div class="mgr-empty">No bins match.</div>');
  }
  box.innerHTML = html.join("");
}

async function drawBinMgr() { return drawMgr(); }

async function onBinMgrAct(act, rel, did) {
  $("binerr").textContent = "";
  const mgr = mgrState();
  if (act === "twisty") {
    const deck = did || st.deck;
    const open = isOpen(deck, rel || "");
    setOpen(deck, rel || "", !open);
    mgr.tempOpen = null;
    if (!open) await fetchKids(deck, rel || "");
    await drawMgr();
    return;
  }
  if (act === "open-deck" || act === "title-deck" || act === "rename-deck" || act === "hide-deck" || act === "unhide-deck" || act === "trash-deck" || act === "reveal-deck") {
    if (act === "trash-deck") return onDeckMenuAct("delete-deck", did);
    return onDeckMenuAct(act, did);
  }
  if (act === "up-deck" || act === "down-deck") {
    const all = (mgr.decks || st.decks || []).map((d) => d.id);
    const vis = (mgr.showHidden ? (mgr.decks || st.decks || []) : visibleDecks()).map((d) => d.id);
    const i = vis.indexOf(did);
    const j = act === "up-deck" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= vis.length) return;
    const a = all.indexOf(vis[i]);
    const b = all.indexOf(vis[j]);
    if (a < 0 || b < 0) return;
    const tmp = all[a]; all[a] = all[b]; all[b] = tmp;
    const r = await api("api/order-decks", { ids: all });
    if (!r.ok) { $("binerr").textContent = r.error || "could not reorder"; return; }
    await loadDecks(); drawMenu(); await drawMgr();
    return;
  }
  if (act === "go") {
    if (!(await leaveOk())) return;
    if (did && did !== st.deck) {
      st.deck = did; localStorage.setItem(wk("dbx.deck"), st.deck);
    }
    st.path = String(rel || "").split("/").filter(Boolean);
    st.pick = null; st.card = null; st.edit = false;
    $("binsheet").hidden = true;
    await refresh(); histCommit();
    return;
  }
  if (act === "move") {
    const deck = did || st.deck;
    const title = (rel || "").split("/").filter(Boolean).pop() || rel;
    const rowEl = document.querySelector(".bin-row[data-did=\"" + (window.CSS && CSS.escape ? CSS.escape(deck) : deck) + "\"][data-rel=\"" + (window.CSS && CSS.escape ? CSS.escape(rel || "") : (rel || "")) + "\"]");
    const lab = (rowEl && rowEl.dataset.title) || title;
    await openMoveSheet(rel, lab, "bin", deck);
    return;
  }
  if (act === "reveal") {
    const deck = did || st.deck;
    const link = await api("api/bin-link?" + q({ d: deck, p: rel || "" }));
    if (!link || !link.ok || !link.linked) { $("binerr").textContent = "This is not inside a File Cabinet connector."; return; }
    const de = window.__DESK_EMBED;
    const tail = String(link.rel || rel || "").replace(/\//g, "\\");
    const base = (link.path || "").replace(/[\\/]+$/, "");
    const abs = tail ? (base + "\\" + tail) : base;
    if (de && de.post) {
      de.post("reveal", { path: abs, connector: link.connector || "" });
      de.post("active", { path: abs });
    } else {
      dbxAlert("This lives in File Cabinet connector \u201c" + (link.name || link.connector || "") + "\u201d.\n" + abs);
    }
    return;
  }
  const rows = st.binRows || [];
  const row = rows.find((b) => (b.rel || "") === rel) || { rel: rel, name: String(rel || "").split("/").filter(Boolean).pop() };
  if (did && did !== st.deck && (act === "title" || act === "rename" || act === "up" || act === "down" || act === "trash")) {
    /* operate on that deck's bin */
    st._mgrDeck = did;
  } else {
    st._mgrDeck = st.deck;
  }
  const deck = st._mgrDeck || st.deck;
  if (act === "title") {
    const next = await askName({ title: "Set title", where: rel, value: (row && row.title) || "", label: "Display title", hint: "The folder name on disk stays the same.", ok: "Save" });
    if (next == null) return;
    const j = await api("api/title-bin", { d: deck, p: rel, title: next });
    if (!j.ok) { $("binerr").textContent = j.error || "could not set the title"; return; }
    mgr.kids = {}; mgr.full = {};
    await drawMgr(); await refresh();
    return;
  }
  if (act === "rename") {
    const cur = String(rel || "").split("/").filter(Boolean).pop() || "";
    const name = await askName({ title: "Rename folder", where: rel, value: cur, label: "Folder name", hint: "Old paths keep working.", ok: "Rename" });
    if (!name || name === cur) return;
    const j = await api("api/rename-bin", { d: deck, p: rel, name: name });
    if (!j.ok) { $("binerr").textContent = j.error || "could not rename"; return; }
    if (deck === st.deck) rewritePrefix(rel, j.rel);
    mgr.kids = {}; mgr.full = {};
    await drawMgr(); await refresh();
    return;
  }
  if (act === "up" || act === "down") {
    const parent = String(rel || "").split("/").filter(Boolean).slice(0, -1).join("/");
    const kids = await fetchKids(deck, parent);
    const names = kids.map((b) => b.name);
    const name = String(rel || "").split("/").filter(Boolean).pop();
    const i = names.indexOf(name);
    if (i < 0) return;
    const j = act === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= names.length) return;
    const tmp = names[i]; names[i] = names[j]; names[j] = tmp;
    const r = await api("api/order-bins", { d: deck, p: parent, names: names });
    if (!r.ok) { $("binerr").textContent = r.error || "could not reorder"; return; }
    mgr.kids = {}; mgr.full = {};
    await drawMgr(); await refresh();
    return;
  }
  if (act === "trash") {
    const who = (row && (row.title || row.name)) || rel;
    if (!(await dbxConfirm("Move \u201c" + who + "\u201d and everything in it to the trash? It can be put back later."))) return;
    const j = await api("api/delete-bin", { d: deck, p: rel });
    if (!j.ok) { $("binerr").textContent = j.error || "could not move that bin to the trash"; return; }
    if (deck === st.deck) leaveGone(rel);
    mgr.kids = {}; mgr.full = {};
    await drawMgr(); await refresh();
  }
}

function bindBinMgr() {
  const btn = $("binmgrbtn");
  if (btn) btn.onclick = () => { if (!$("binsheet").hidden && mgrState().mode === "bins") { $("binsheet").hidden = true; return; } openBinMgr(); };
  const dbtn = $("deckmgrbtn");
  if (dbtn) dbtn.onclick = () => { if (!$("binsheet").hidden && mgrState().mode === "decks") { $("binsheet").hidden = true; return; } openDeckMgr(); };
  if ($("binclose")) $("binclose").onclick = () => { $("binsheet").hidden = true; };
  if ($("binsheet")) $("binsheet").addEventListener("click", (e) => { if (e.target.id === "binsheet") $("binsheet").hidden = true; });
  if ($("binlist")) {
    $("binlist").addEventListener("click", (e) => {
      const b = e.target.closest("[data-bact]");
      if (b) {
        onBinMgrAct(b.dataset.bact, b.dataset.rel || "", b.dataset.did || "");
        return;
      }
      const row = e.target.closest(".bin-row[data-kind]");
      if (!row) return;
      $("binlist").querySelectorAll(".bin-row.is-on").forEach((n) => n.classList.remove("is-on"));
      row.classList.add("is-on");
    });
    $("binlist").addEventListener("contextmenu", (e) => {
      const row = e.target.closest(".bin-row");
      if (!row) return;
      e.preventDefault();
      if (row.dataset.kind === "deck") openDeckMenu(row.dataset.did, e);
      else if (row.dataset.kind === "bin" && row.dataset.rel) {
        st.deckForMenu = row.dataset.did || st.deck;
        openItemMenu("bin", row.dataset.rel, row.dataset.title || row.dataset.n || row.dataset.rel, e);
      }
    });
    bindHoldMenu($("binlist"), (e) => {
      const row = e.target.closest && e.target.closest(".bin-row");
      if (!row) return;
      const ev = { clientX: e.clientX, clientY: e.clientY };
      if (row.dataset.kind === "deck") openDeckMenu(row.dataset.did, ev);
      else if (row.dataset.kind === "bin" && row.dataset.rel) openItemMenu("bin", row.dataset.rel, row.dataset.title || row.dataset.n || row.dataset.rel, ev);
    });
  }
  decorateIcoText("binnew", "folderPlus", "New folder");
  decorateIcoText("decknew", "deckPlus", "New deck");
  decorateIcoText("mgrexpand", "unfold", "Expand all");
  decorateIcoText("mgrcollapse", "fold", "Collapse all");
  if ($("binnew")) $("binnew").onclick = async () => {
    const name = await askName({ title: "New bin", where: "(deck root)", label: "Folder name", ok: "Create" });
    if (!name) return;
    const j = await api("api/new-bin", { d: st.deck, p: "", name: name });
    if (!j.ok) { $("binerr").textContent = j.error || "could not make that bin"; return; }
    mgrState().kids = {}; mgrState().full = {};
    await drawMgr(); await refresh();
  };
  if ($("decknew")) $("decknew").onclick = () => { openSheet(); };
  if ($("mgrexpand")) $("mgrexpand").onclick = async () => {
    const mgr = mgrState();
    const decks = mgr.mode === "decks" ? (mgr.showHidden ? (mgr.decks || st.decks || []) : visibleDecks()) : (deckOf() ? [deckOf()] : []);
    for (const d of decks) {
      const bins = await ensureBins(d.id);
      mgr.open[d.id] = [""].concat(bins.map((b) => b.rel).filter(Boolean));
      saveOpen(d.id);
    }
    mgr.tempOpen = null;
    await drawMgr();
  };
  if ($("mgrcollapse")) $("mgrcollapse").onclick = async () => {
    const mgr = mgrState();
    const decks = mgr.mode === "decks" ? (mgr.decks || st.decks || []) : (deckOf() ? [deckOf()] : []);
    decks.forEach((d) => { mgr.open[d.id] = []; saveOpen(d.id); });
    mgr.tempOpen = null;
    await drawMgr();
  };
  if ($("mgrhidden")) $("mgrhidden").onchange = async () => {
    mgrState().showHidden = !!$("mgrhidden").checked;
    await drawMgr();
  };
  let filtT = 0;
  if ($("mgrfilter")) $("mgrfilter").addEventListener("input", () => {
    const el = $("mgrfilter");
    clearTimeout(filtT);
    filtT = setTimeout(async () => { mgrState().filter = el.value || ""; await drawMgr(); }, 160);
  });
  if ($("namecancel")) $("namecancel").onclick = () => finishName(null);
  if ($("nameok")) $("nameok").onclick = () => {
    const v = ($("namein").value || "").trim();
    if (!v) { $("nameerr").textContent = "give it a name"; return; }
    finishName(v);
  };
  if ($("namein")) $("namein").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); $("nameok").click(); }
    if (e.key === "Escape") { e.preventDefault(); finishName(null); }
  });
  if ($("namesheet")) $("namesheet").addEventListener("click", (e) => { if (e.target.id === "namesheet") finishName(null); });
  const ctx = $("ctx");
  if (ctx) ctx.addEventListener("keydown", (e) => {
    const items = [...ctx.querySelectorAll("button:not([hidden])")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!items.length) return;
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1) + items.length) % items.length].focus();
    }
  });
}
bindBinMgr();
bindDeckPicker();

function bindPromptDialogs() {
  [["namesheet", () => finishName(null)], ["sheet", closeSheet], ["movesheet", closeMoveSheet]].forEach((row) => {
    const el = $(row[0]);
    if (!el || el.dataset.dlgBound) return;
    el.dataset.dlgBound = "1";
    el.addEventListener("cancel", (e) => { e.preventDefault(); row[1](); });
  });
}
bindPromptDialogs();

/* DBX_TPL 20261208: card templates. A template (store/templates/*.yaml) names a card type and its fixed face fields.
   "+ new from template" (header) and "New card from template…" (right-click on a bin) pick one, ask for its fields,
   and mint a normal rosedoc in the bin you're in. A card whose header says template: <id> reads as a game-card face;
   Edit shows the same fields over the page text. Notes, tags, links and the Cabinet stay the card's own. */
let TPLS = null;
async function loadTpls(force) {
  if (TPLS && !force) return TPLS;
  const j = await api("api/templates");
  TPLS = j && j.ok ? (j.templates || []) : [];
  return TPLS;
}
function tplOf(c) {
  const id = c && c.header && c.header.template;
  return (id && TPLS && TPLS.find((t) => t.id === id)) || null;
}
function tplSplit(tpl, body) {
  body = String(body || "");
  const k = body.indexOf("{{/div}}");
  if (!tpl || !String(tpl.skeleton || "").trim() || k < 0) return { skel: "", rest: body };
  let end = body.indexOf("\n", k); end = end < 0 ? body.length : end + 1;
  return { skel: body.slice(0, end), rest: body.slice(end).replace(/^\n+/, "") };
}
function tplJoin(tpl, oldBody, rest) {
  const { skel } = tplSplit(tpl, oldBody);
  if (!skel) return rest;
  return skel.replace(/\n+$/, "") + "\n" + (rest.trim() ? "\n" + rest.replace(/\n+$/, "") + "\n" : "");
}
function tplVal(c, tpl, key) {
  if (key === "title") return (c.header && c.header.title) || "";
  return (c.header && c.header[key]) || "";
}
function tplLabel(tpl, key) { const f = tpl.fields.find((x) => x.key === key); return f ? f.label : key; }
function tplFace(c) {
  const tpl = tplOf(c);
  if (!tpl) return "";
  const cr = st.crate || {};
  const crate = cr.crate || (cr.view && cr.view.crate) || (c.rosedoc && c.rosedoc.crate) || "";
  const rest = tplSplit(tpl, c.body).rest;
  const bodyHTML = rest.trim() ? `<div class="md tpl-text">${mdRender(rest)}</div>` : "";
  const v = (k) => esc(tplVal(c, tpl, k));
  if (tpl.look === "lorecard") {
    const strip = /^#[0-9a-fA-F]{3,8}$/.test((c.header && c.header.strip) || "") ? c.header.strip : "";
    const foot = ["from", "maker"].filter((k) => tplVal(c, tpl, k))
      .map((k) => `<span class="tpl-fk">${esc(tplLabel(tpl, k))}</span><span class="tpl-fv">${v(k)}</span>`).join("");
    return `<div class="tpl-stage"><article class="tpl-face tpl-lorecard"${strip ? ` style="--strip:${strip}"` : ""} aria-label="${esc(tpl.name)}">`
      + `<div class="tpl-marks"><span class="tpl-kicker">${v("class") || "card"}</span><span class="tpl-house">${v("house")}</span></div>`
      + `<h3 class="tpl-title">${v("title")}</h3>`
      + (tplVal(c, tpl, "line") ? `<p class="tpl-line tpl-quip">${v("line")}</p>` : "")
      + bodyHTML
      + (foot ? `<div class="tpl-foot">${foot}</div>` : "")
      + (crate ? `<div class="tpl-id">${esc(crate)}</div>` : "")
      + `</article></div>`;
  }
  const rows = tpl.fields.filter((f) => !f.body && f.key !== tpl.title_field)
    .map((f) => `<dt>${esc(f.label)}</dt><dd${tplVal(c, tpl, f.key) ? "" : ' class="empty"'}>${esc(tplVal(c, tpl, f.key) || "—")}</dd>`).join("");
  return `<div class="tpl-stage"><article class="tpl-face tpl-sheet" aria-label="${esc(tpl.name)}">`
    + `<div class="tpl-marks"><span class="tpl-kicker">${esc(tpl.name)}</span></div>`
    + `<h3 class="tpl-title">${v(tpl.title_field)}</h3>`
    + `<dl class="tpl-rows">${rows}</dl>`
    + bodyHTML
    + (crate ? `<div class="tpl-id">${esc(crate)}</div>` : "")
    + `</article></div>`;
}
function tplInputs(tpl, pre, vals) {
  return tpl.fields.filter((f) => !f.body).map((f) => {
    const id = pre + f.key, val = esc(vals[f.key] || "");
    return `<label class="tpl-lab" for="${id}">${esc(f.label)}</label>`
      + (f.long ? `<textarea class="tpl-in" id="${id}" data-k="${f.key}" rows="3">${val}</textarea>`
               : `<input class="tpl-in" id="${id}" data-k="${f.key}" value="${val}" autocomplete="off"${f.kind === "color" ? ' placeholder="#c4552a" spellcheck="false"' : ""}>`);
  }).join("");
}
function tplRead(box) {
  const o = {};
  box.querySelectorAll(".tpl-in").forEach((el) => { o[el.dataset.k] = el.value; });
  return o;
}
/* edit side of a templated card: face fields, then the page text under the face */
function tplEditHTML(c, tpl, shownBody, err) {
  const vals = {};
  tpl.fields.forEach((f) => { vals[f.key] = tplVal(c, tpl, f.key); });
  if (st.pending && st.pending.face) Object.assign(vals, st.pending.face);
  const bf = tpl.fields.find((f) => f.body);
  return `<div class="tpl-edit" id="tplface">${tplInputs(tpl, "tplf-", vals)}</div>`
    + `<label class="tpl-lab tpl-bodylab" for="ebody">${esc(bf ? bf.label : "Page")}</label>`
    + `<textarea id="ebody" aria-label="${esc(bf ? bf.label : "Card text")}">${esc(tplSplit(tpl, shownBody).rest)}</textarea>`
    + `<p class="err" id="cerr">${esc(err || "")}</p>`;
}
function tplDirty(c, tpl) {
  const face = tplRead($("tplface"));
  if (Object.keys(face).some((k) => face[k] !== tplVal(c, tpl, k))) return true;
  return $("ebody").value !== tplSplit(tpl, c.body).rest;
}
/* picker + fill form */
let TPL_AT = null;
async function tplOpen(parent) {
  if (!st.deck) return;
  TPL_AT = { parent: String(parent || ""), tpl: null };
  await loadTpls(true);
  tplDrawPick();
  openModal($("tplsheet"));
}
function tplWhere() {
  const dk = deckOf();
  return "Goes in: " + (dk ? dk.name : "") + (TPL_AT.parent ? " / " + TPL_AT.parent.split("/").join(" / ") : "");
}
function tplDrawPick() {
  TPL_AT.tpl = null;
  $("tpltitle").textContent = "New card from template";
  $("tplwhere").textContent = tplWhere();
  $("tplerr").textContent = "";
  $("tplback").hidden = true; $("tplok").hidden = true;
  const list = TPLS || [];
  $("tplbody").innerHTML = list.length
    ? `<div class="tpl-pick" role="list">${list.map((t, i) => `<button type="button" class="tpl-opt" role="listitem" data-i="${i}"><b>${esc(t.name)}</b><span>${esc(t.fields.map((f) => f.label).join(" · "))}</span></button>`).join("")}</div>`
    : '<p class="hint">No templates yet. Put a template .yaml in the store\'s templates folder.</p>';
  $("tplbody").querySelectorAll(".tpl-opt").forEach((b) => { b.onclick = () => tplDrawFill(list[+b.dataset.i]); });
}
function tplDrawFill(tpl) {
  TPL_AT.tpl = tpl;
  $("tpltitle").textContent = "New " + tpl.name;
  $("tplerr").textContent = "";
  $("tplback").hidden = false; $("tplok").hidden = false;
  const bodies = tpl.fields.filter((f) => f.body).map((f) => `<label class="tpl-lab" for="tpln-${f.key}">${esc(f.label)}</label><textarea class="tpl-in" id="tpln-${f.key}" data-k="${f.key}" rows="4"></textarea>`).join("");
  $("tplbody").innerHTML = `<div class="tpl-form">${tplInputs(tpl, "tpln-", {})}${bodies}</div>`;
  const first = $("tplbody").querySelector(".tpl-in");
  if (first) first.focus();
}
async function tplCreate() {
  const at = TPL_AT;
  if (!at || !at.tpl) return;
  const j = await api("api/new-from-template", { d: st.deck, p: at.parent, template: at.tpl.id, fields: tplRead($("tplbody")) });
  if (!j.ok) { $("tplerr").textContent = j.error || "could not make that card"; return; }
  closeModal($("tplsheet"));
  if (!(await leaveOk())) return;
  st.path = at.parent.split("/").filter(Boolean); st.pick = j.name; st.edit = false; st.cabOpen = true; st.adding = null;
  await loadXidx(true);
  refresh().then(histCommit);
}
if (typeof document !== "undefined" && $("tplsheet")) {
  $("tplbtn").onclick = () => { if (isModalOpen($("tplsheet"))) closeModal($("tplsheet")); else tplOpen(st.path.join("/")); };
  $("tplback").onclick = () => tplDrawPick();
  $("tplcancel").onclick = () => closeModal($("tplsheet"));
  $("tplok").onclick = () => tplCreate();
  $("tplsheet").addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && TPL_AT && TPL_AT.tpl) { e.preventDefault(); tplCreate(); }
  });
}

/* WWW_HOUSES 20261213: label/value memory for Cabinet meta (api/suggest: one shared cab_suggest.yaml with CAB,
   seeded from every card in her decks). Labels suggest per house; values suggest for the label being typed. */
function sugBank() { return st.sug || {}; }
function sugOptions(list) {
  return (list || []).slice(-200).reverse().map((w) => '<option value="' + esc(w) + '"></option>').join("");
}
function paintSugLists() {
  let box = $("dbxsug");
  if (!box) { box = document.createElement("div"); box.id = "dbxsug"; box.hidden = true; document.body.appendChild(box); }
  const bank = sugBank();
  box.innerHTML = ["io", "cu", "ab", "dx"].map((h) => '<datalist id="dbxsl-' + h + '">' + sugOptions((bank[h] || {}).labels) + "</datalist>").join("")
    + '<datalist id="dbxsv"></datalist>';
}
function sugValues(h, label) {
  const vals = (sugBank()[h] || {}).values || {};
  const lab = String(label || "").trim();
  if (lab && vals[lab]) return vals[lab];
  const low = lab.toLowerCase();
  const key = Object.keys(vals).find((k) => k.toLowerCase() === low);
  if (key) return vals[key];
  return lab ? [] : [].concat(...Object.values(vals));
}
function sugFillValues(input) {
  const dl = $("dbxsv");
  if (!dl || !input) return;
  let h = input.dataset.h || "", label = "";
  if (input.id === "secaddval") {
    const kind = $("secaddkind"), lab = $("secaddlab");
    h = String((kind && kind.value) || "io|input").split("|")[0];
    label = lab ? lab.value : "";
  } else {
    const lab = document.querySelector('input[data-sf="lab"][data-h="' + h + '"][data-i="' + (input.dataset.i || "") + '"]');
    label = lab ? lab.value : "";
  }
  dl.innerHTML = sugOptions(sugValues(h, label));
}
async function loadSuggest() {
  try {
    const j = await api("api/suggest");
    if (j && j.ok) { st.sug = j.houses || {}; paintSugLists(); }
  } catch (e) { /* memory is a nicety; the form works without it */ }
}
document.addEventListener("focusin", (e) => {
  const el = e.target;
  if (el && el.tagName === "INPUT" && el.getAttribute("list") === "dbxsv") sugFillValues(el);
});
paintSugLists();
loadSuggest();

/* WWW_HOUSES 20261213: New window. On the Surface desk it is the cc.dbx~win2 pop-out (full size, its own place on
   the desk); in a Deck Host window it is another Deck Host window; in a browser tab it is a new tab. */
function dbxNewWindowUrl() { return location.origin + location.pathname + "?win=win2"; }
function dbxNewWindow() {
  const url = dbxNewWindowUrl();
  if (seatedOnDesk()) {
    try { window.parent.postMessage({ desk: "cc.srf", t: "popout", url, key: "win2", title: "DATBOX 2", w: 1100, h: 700 }, "*"); return "desk"; } catch (e) { /* fall through */ }
  }
  const host = window.pywebview && window.pywebview.api;
  if (host && typeof host.new_window === "function") {
    try { host.new_window(url, 0, 0, 0, 0, "DATBOX 2", ""); return "deckhost"; } catch (e) { /* fall through */ }
  }
  window.open(url, "_blank");
  return "tab";
}
(function wireNewWindow() {
  const btn = $("newwinbtn");
  if (DBX_WIN) {
    const n = DBX_WIN === "win2" ? "2" : DBX_WIN;
    document.title = "datBOX " + n;
    const mark = document.querySelector(".dex-shell-mark");
    if (mark) mark.textContent = "datBOX " + n;
    if (btn) btn.hidden = true;
    return;
  }
  if (btn) btn.onclick = (e) => { e.preventDefault(); dbxNewWindow(); };
})();
paintFollow();
if (typeof luxInit === "function") luxInit();

/* Drive it with Grok: answer the desk's save-state query before it closes this window. */
function driveInlineDraftsDirty() {
  const text = (v) => String(v == null ? "" : v);
  const nl = (v) => text(v).replace(/\r\n?/g, "\n");
  const changed = (el, saved, normalize) => {
    const now = nl(el.value), before = nl(saved);
    if (now === before) return false;
    return !(normalize && normalize(now) === normalize(before));
  };
  const trim = (v) => v.trim();
  const words = (v) => v.replace(/\s+/g, " ").trim();

  /* New entries remember their text across repaints, including while the cabinet is folded. */
  const forms = {
    meta: [["secaddlab", "lab"], ["secaddval", "val"]],
    tags: [["secaddfrom", "from"], ["secaddrel", "rel"], ["secaddto", "to"]],
    crates: [["secaddlrel", "rel"], ["secaddcrate", "q"]],
    notes: [["secaddntitle", "title"], ["secaddnbody", "body"]],
    stamps: [["secaddstitle", "title"], ["secaddswhen", "when"]]
  };
  for (const id of Object.keys(forms)) {
    const a = st.secAdd && st.secAdd[id];
    for (const [field, key] of forms[id]) {
      const el = $(field);
      if (el) {
        if (id === "stamps" && key === "when") {
          /* A new stamp starts with the current time; only a date the person changed counts. */
          if (a && a.whenEdited && el.value !== a.whenInitial) return true;
          if (el.validity && el.validity.badInput) return true;
        } else if (nl(el.value) !== "") return true;
      } else if (a && secOn(id) && st.cab && !st.cabEdit) {
        if (id === "stamps" && key === "when") {
          if (a.whenEdited && a.when !== a.whenInitial) return true;
        } else if (nl(a[key]) !== "") return true;
      }
    }
  }
  const stampAdd = st.secAdd && st.secAdd.stamps;
  if (stampAdd && secOn("stamps") && st.cab && !st.cabEdit) {
    const g = $("secaddsgrain");
    if ((g ? g.value : (stampAdd.grain || "day")) !== "day") return true;
  }

  for (const el of Array.from(document.querySelectorAll(
    "#addflabel,#addfval,#addfrom,#addrel,#addto,#addntitle,#addnbody,#secaddpin,.cab .chip-add"
  ))) {
    if (nl(el.value) !== "") return true;
  }

  const fields = document.querySelectorAll("[data-sf],[data-tf],[data-lf],[data-nf],[data-tsf]");
  for (const el of Array.from(fields)) {
    const d = el.dataset;
    if (d.sf) {
      const f = metaSavedField(d.h, d.i);
      if (!f) continue;
      if (d.sf === "lab") {
        if (changed(el, f.label, trim)) return true;
      } else if (el.type === "checkbox") {
        const on = f.value === true || /^(1|true|yes)$/i.test(String(f.value));
        if (!!el.checked !== on) return true;
      } else if (changed(el, metaFieldText(f))) return true;
    } else if (d.tf || d.lf) {
      const t = d.tf ? tagsSavedThread(d.i) : linksSavedThread(d.i);
      if (!t) continue;
      const k = d.tf || d.lf;
      if (changed(el, k === "rel" ? (t.rel || "is") : t[k], trim)) return true;
    } else if (d.nf) {
      const n = notesSavedBits(d.nid);
      if (!n) continue;
      if (changed(el, n[d.nf], d.nf === "title" ? words : null)) return true;
    } else if (d.tsf) {
      const s = stampsSavedRow(d.sid);
      if (!s) continue;
      if (d.tsf === "title" && changed(el, s.title, words)) return true;
      if (d.tsf === "at" && (changed(el, stampLocal(s.at)) || (el.validity && el.validity.badInput))) return true;
      if (d.tsf === "grain" && changed(el, s.grain || "day")) return true;
    }
  }
  return false;
}
function driveDirtyState() {
  let title = "", item = "";
  if (st.pick) {
    const md = isMdName(st.pick);
    if (md) title = (st.md && st.md.name) || st.pick;
    else if (st.card && !st.card.error) title = cardTitleOf(st.card);
    else title = String(st.pick).replace(/\.rosedoc$/i, "");
    const dk = deckOf();
    if (dk && dk.path) {
      const base = String(dk.path).replace(/[\\/]+$/, "");
      const sep = base.indexOf("\\") < 0 && base.indexOf("/") >= 0 ? "/" : "\\";
      item = base + sep + st.path.concat(st.pick).join(sep);
    } else item = st.path.concat(st.pick).join("/");
  }
  let templateDirty = false;
  if (st.edit && st.card && !st.card.error && $("tplface") && $("ebody")) {
    const tpl = tplOf(st.card);
    templateDirty = !!(tpl && tplDirty(st.card, tpl));
  }
  return {
    dirty: !!(pageDirty() || templateDirty || (st.cab && st.metaRefused && Object.keys(st.metaRefused).length) || (st.cab && st.cab.dirty) || driveInlineDraftsDirty() ||
      driveSaves.count > 0 || (st.secPending || 0) > 0),
    title: String(title || "").replace(/\s+/g, " ").trim(),
    item
  };
}
function reportDriveDirty() {
  if (!driveSaves.ready) return;
  let state;
  try { state = driveDirtyState(); }
  catch (err) {
    state = { dirty: true, title: st.pick ? String(st.pick) : "", item: "" };
  }
  document.documentElement.dataset.dirty = state.dirty ? "true" : "false";
  if (state.title) document.documentElement.dataset.documentTitle = state.title;
  else delete document.documentElement.dataset.documentTitle;
  window.__rosewoodDirty = state.dirty;
  const de = window.__DESK_EMBED;
  if (!de || window.parent === window) return;
  const key = JSON.stringify(state);
  if (key === driveSaves.last) return;
  driveSaves.last = key;
  de.post("dirty", Object.assign({}, state));
}


/* Count each multi-step save as one operation, including lookups before and after its writes. */
{ const original = saveAllCab; saveAllCab = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = metaAddCommit; metaAddCommit = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = tagsThreadAddCommit; tagsThreadAddCommit = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = linksAddCommit; linksAddCommit = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = linksRedCommit; linksRedCommit = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = linksPlainCommit; linksPlainCommit = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = notesAddCommit; notesAddCommit = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = stampsAddCommit; stampsAddCommit = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }
{ const original = saveMd; saveMd = function (...args) { return driveTrackSave(() => original.apply(this, args)); }; }

window.addEventListener("message", (e) => {
  const de = window.__DESK_EMBED;
  const d = e.data;
  if (!de || !d || typeof d !== "object" || d.desk !== "cc.srf" || d.t !== "query-dirty") return;
  if (e.source !== window.parent || e.origin !== de.desk) return;
  reportDriveDirty();
  let state;
  try { state = driveDirtyState(); }
  catch (err) { state = { dirty: true, title: st.pick ? String(st.pick) : "", item: "" }; }
  de.post("dirty-state", { query_id: d.query_id, dirty: state.dirty, title: state.title, item: state.item });
});
(() => {
  driveSaves.ready = true;
  /* Reactive cabinet actions change state in their handlers; report after the handler has run. */
  const later = () => queueMicrotask(reportDriveDirty);
  ["input", "change", "compositionend", "submit", "reset"].forEach((type) => {
    document.addEventListener(type, () => { reportDriveDirty(); later(); });
  });
  ["click", "keydown", "keyup", "focusout", "drop"].forEach((type) => {
    document.addEventListener(type, later, true);
    document.addEventListener(type, later);
    window.addEventListener(type, later);
  });
  if (typeof MutationObserver === "function") {
    new MutationObserver((records) => {
      if (records.some((r) => r.type === "childList" ? (r.addedNodes.length || r.removedNodes.length) :
          !(r.target === document.documentElement && (r.attributeName === "data-dirty" || r.attributeName === "data-document-title")))) {
        reportDriveDirty();
      }
    }).observe(document.documentElement, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open", "class"]
    });
  }
  /* Some cabinet actions only update state; catch those changes as well. */
  setInterval(reportDriveDirty, 500);
  reportDriveDirty();
})();
