/* PICINK 20261125: line art takes the skin's ink.
   An <img> cannot inherit CSS color, so this paints the picture in the rom:
   - Monochrome black (or near-black) art on a transparent ground — including a
     Sketchbook "plain" PNG — uses the picture as a CSS mask over --dex-role-ink
     (green on PHOSPHOR TERMINAL, dark ink on a light skin).
   - An SVG is fetched, scripts and event handlers are stripped, then inlined.
     Pure black / near-black fills and strokes (and currentColor) become
     currentColor so they inherit the same ink; other colors are left alone.
     A full-bleed white or black background rect is dropped so the art stays
     transparent.
   The file on disk is never rewritten. A per-picture opt-out (for example
   `ink: false` on the still) can come later; it is not built yet. */
(function (root) {
  "use strict";
  var INK = "var(--dex-role-ink)";
  var NEAR_BLACK = 24;
  var NEAR_WHITE = 240;
  var SVG_MAX = 2000000;
  var KILL = { script: 1, foreignobject: 1, iframe: 1, embed: 1, object: 1, audio: 1, video: 1 };
  var COLOR_ATTRS = { fill: 1, stroke: 1, color: 1, "stop-color": 1, "flood-color": 1, "lighting-color": 1, "solid-color": 1 };
  var SKIP_BLEED = { title: 1, desc: 1, defs: 1, metadata: 1, style: 1, script: 1 };

  function parseColor(raw) {
    var s = String(raw || "").trim().toLowerCase();
    if (!s || s === "none" || s === "transparent") return { kind: "none" };
    if (s === "currentcolor") return { kind: "current" };
    if (s === "inherit" || s === "context-fill" || s === "context-stroke") return { kind: "other" };
    if (s.indexOf("var(") === 0) return { kind: "other" };
    if (s === "black") return { kind: "rgb", r: 0, g: 0, b: 0, a: 1 };
    if (s === "white") return { kind: "rgb", r: 255, g: 255, b: 255, a: 1 };
    var hex = /^#([0-9a-f]{3,8})$/.exec(s);
    if (hex) {
      var h = hex[1], r, g, b, a = 1;
      if (h.length === 3 || h.length === 4) {
        r = parseInt(h.charAt(0) + h.charAt(0), 16);
        g = parseInt(h.charAt(1) + h.charAt(1), 16);
        b = parseInt(h.charAt(2) + h.charAt(2), 16);
        if (h.length === 4) a = parseInt(h.charAt(3) + h.charAt(3), 16) / 255;
      } else if (h.length === 6 || h.length === 8) {
        r = parseInt(h.slice(0, 2), 16);
        g = parseInt(h.slice(2, 4), 16);
        b = parseInt(h.slice(4, 6), 16);
        if (h.length === 8) a = parseInt(h.slice(6, 8), 16) / 255;
      } else return { kind: "other" };
      return { kind: "rgb", r: r, g: g, b: b, a: a };
    }
    var fn = /^(rgba?|hsla?)\(\s*([^\)]+)\)$/.exec(s);
    if (fn) {
      var parts = fn[2].split(/[\s,\/]+/).filter(Boolean);
      if (fn[1] === "rgb" || fn[1] === "rgba") {
        if (parts.length < 3) return { kind: "other" };
        return {
          kind: "rgb",
          r: chan(parts[0], 255),
          g: chan(parts[1], 255),
          b: chan(parts[2], 255),
          a: parts[3] != null ? chan(parts[3], 1) : 1
        };
      }
    }
    return { kind: "other" };
  }

  function chan(v, scale) {
    var t = String(v);
    if (t.charAt(t.length - 1) === "%") return Math.max(0, Math.min(scale, parseFloat(t) / 100 * scale));
    return Math.max(0, Math.min(scale, parseFloat(t)));
  }

  function isNearBlack(c) {
    return !!(c && c.kind === "rgb" && c.r <= NEAR_BLACK && c.g <= NEAR_BLACK && c.b <= NEAR_BLACK);
  }

  function isNearWhite(c) {
    return !!(c && c.kind === "rgb" && c.r >= NEAR_WHITE && c.g >= NEAR_WHITE && c.b >= NEAR_WHITE);
  }

  function rewriteColorValue(v) {
    var c = parseColor(v);
    if (c.kind === "current") return { value: "currentColor", alpha: 1, changed: false };
    if (isNearBlack(c)) return { value: "currentColor", alpha: c.a, changed: true };
    return null;
  }

  function rewriteStyleText(css) {
    return String(css || "").replace(/@import[^;]*;?/gi, "").replace(
      /(^|[{;\s])((?:fill|stroke|color|stop-color|flood-color|lighting-color|solid-color)\s*:\s*)([^;}\n]+)/gi,
      function (_m, pre, prop, val) {
        var got = rewriteColorValue(val.trim());
        return pre + prop + (got ? got.value : val);
      }
    );
  }

  function tagOf(el) {
    return String(el && el.tagName || "").toLowerCase().replace(/^.*:/, "");
  }

  function sanitize(root) {
    var nodes = [root], walk = root.querySelectorAll ? root.querySelectorAll("*") : [];
    var i, el, attrs, j, n, v, tag;
    for (i = 0; i < walk.length; i++) nodes.push(walk[i]);
    for (i = nodes.length - 1; i >= 0; i--) {
      el = nodes[i];
      tag = tagOf(el);
      if (KILL[tag]) {
        if (el.parentNode) el.parentNode.removeChild(el);
        continue;
      }
      attrs = el.attributes ? Array.prototype.slice.call(el.attributes) : [];
      for (j = 0; j < attrs.length; j++) {
        n = attrs[j].name;
        v = attrs[j].value || "";
        if (n.slice(0, 2).toLowerCase() === "on") el.removeAttribute(n);
        if (/(^|:)href$|^src$/i.test(n) && /^\s*javascript:/i.test(v)) el.removeAttribute(n);
        if (/^\s*data:text\/html/i.test(v)) el.removeAttribute(n);
      }
      if (tag === "style") el.textContent = rewriteStyleText(el.textContent);
    }
  }

  function recolor(root) {
    var nodes = [root], walk = root.querySelectorAll ? root.querySelectorAll("*") : [];
    var i, el, name, got, opName, style, parts, p, k, nv;
    for (i = 0; i < walk.length; i++) nodes.push(walk[i]);
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      for (name in COLOR_ATTRS) {
        if (!COLOR_ATTRS.hasOwnProperty(name) || !el.getAttribute || !el.hasAttribute(name)) continue;
        got = rewriteColorValue(el.getAttribute(name));
        if (!got || !got.changed) continue;
        el.setAttribute(name, got.value);
        if (got.alpha < 1 && name !== "color") {
          opName = name === "fill" ? "fill-opacity" : name === "stroke" ? "stroke-opacity" : "opacity";
          if (!el.hasAttribute(opName)) el.setAttribute(opName, String(got.alpha));
        }
      }
      style = el.getAttribute && el.getAttribute("style");
      if (style) {
        parts = style.split(";");
        for (k = 0; k < parts.length; k++) {
          p = parts[k].split(":");
          if (p.length < 2) continue;
          name = p[0].trim().toLowerCase();
          if (!COLOR_ATTRS[name]) continue;
          got = rewriteColorValue(p.slice(1).join(":").trim());
          if (got && got.changed) {
            p = [p[0], " " + got.value];
            parts[k] = p[0] + ":" + p[1];
            if (got.alpha < 1 && name !== "color") {
              opName = name === "fill" ? "fill-opacity" : name === "stroke" ? "stroke-opacity" : "opacity";
              if (!el.hasAttribute(opName) && style.indexOf(opName) < 0) {
                parts.push(opName + ": " + got.alpha);
              }
            }
          }
        }
        nv = parts.join(";").replace(/;+$/, "");
        if (nv) el.setAttribute("style", nv);
      }
    }
    if (root.removeAttribute && root.hasAttribute && root.hasAttribute("color") && tagOf(root) === "svg") {
      var rootColor = parseColor(root.getAttribute("color"));
      if (isNearBlack(rootColor) || rootColor.kind === "current") root.removeAttribute("color");
    }
  }

  function num(v, fallback) {
    if (v == null || v === "") return fallback;
    var n = parseFloat(v);
    return isFinite(n) ? n : fallback;
  }

  function viewBoxOf(svg) {
    var vb = (svg.getAttribute("viewBox") || svg.getAttribute("viewbox") || "").trim().split(/[\s,]+/);
    if (vb.length === 4) return { x: num(vb[0], 0), y: num(vb[1], 0), w: num(vb[2], 0), h: num(vb[3], 0) };
    var w = num(svg.getAttribute("width"), 0), h = num(svg.getAttribute("height"), 0);
    if (w > 0 && h > 0) return { x: 0, y: 0, w: w, h: h };
    return null;
  }

  function pxLen(v, fallback) {
    if (v == null || v === "") return fallback;
    var s = String(v).trim();
    if (s.charAt(s.length - 1) === "%") return fallback;
    var n = parseFloat(s);
    return isFinite(n) && n > 0 ? n : fallback;
  }

  function sizeInk(el, w, h) {
    /* Keep the natural aspect: cap at the picture's own size, shrink only when the
       column is narrower (same as a plain <img> with width:auto; max-width:100%). */
    if (!el || !el.style || !w || !h) return;
    el.style.aspectRatio = w + " / " + h;
    el.style.width = w + "px";
    el.style.maxWidth = "100%";
    el.style.height = "auto";
  }

  function fitSvg(svg) {
    var par = (svg.getAttribute("preserveAspectRatio") || "").trim();
    if (!par || /^none$/i.test(par)) svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    var box = viewBoxOf(svg);
    var w = pxLen(svg.getAttribute("width"), box && box.w);
    var h = pxLen(svg.getAttribute("height"), box && box.h);
    if (w && h) sizeInk(svg, w, h);
  }

  function isFullBleed(el, box) {
    if (!box || box.w <= 0 || box.h <= 0) return false;
    var x = num(el.getAttribute("x"), 0), y = num(el.getAttribute("y"), 0);
    var w = num(el.getAttribute("width"), NaN), h = num(el.getAttribute("height"), NaN);
    if (!isFinite(w) || !isFinite(h)) return false;
    var tol = Math.max(0.51, Math.max(box.w, box.h) * 0.005);
    return Math.abs(x - box.x) <= tol && Math.abs(y - box.y) <= tol &&
      Math.abs(w - box.w) <= tol && Math.abs(h - box.h) <= tol;
  }

  function bleedFill(el) {
    var fill = el.getAttribute("fill") || (el.style && el.style.fill) || "#000";
    var c = parseColor(fill);
    if (!(isNearBlack(c) || isNearWhite(c) || c.kind === "none")) return false;
    var sw = el.getAttribute("stroke-width") || "0";
    var st = parseColor(el.getAttribute("stroke") || "none");
    if (st.kind !== "none" && num(sw, 0) > 0 && !isNearBlack(st) && !isNearWhite(st)) return false;
    return true;
  }

  function dropBleed(svg) {
    var box = viewBoxOf(svg);
    if (!box) return false;
    var kids = svg.children ? Array.prototype.slice.call(svg.children) : [];
    var i, el, tag;
    for (i = 0; i < kids.length; i++) {
      el = kids[i];
      tag = tagOf(el);
      if (SKIP_BLEED[tag]) continue;
      if (tag === "rect" && isFullBleed(el, box) && bleedFill(el)) {
        if (el.parentNode) el.parentNode.removeChild(el);
        return true;
      }
      break;
    }
    return false;
  }

  function inkSvgText(text) {
    if (typeof DOMParser === "undefined") return null;
    var doc, svg;
    try { doc = new DOMParser().parseFromString(String(text || ""), "image/svg+xml"); }
    catch (e) { return null; }
    svg = doc && doc.documentElement;
    if (!svg || tagOf(svg) !== "svg") return null;
    if (svg.querySelector && svg.querySelector("parsererror")) return null;
    sanitize(svg);
    recolor(svg);
    dropBleed(svg);
    return svg;
  }

  function isInkableRaster(img) {
    var w = img.naturalWidth, h = img.naturalHeight, c, ctx, d, i, visible, mw, mh;
    if (!w || !h) return false;
    try {
      c = document.createElement("canvas");
      mw = Math.min(w, 128);
      mh = Math.min(h, 128);
      c.width = mw;
      c.height = mh;
      ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return false;
      ctx.drawImage(img, 0, 0, mw, mh);
      d = ctx.getImageData(0, 0, mw, mh).data;
    } catch (e) {
      return false;
    }
    visible = 0;
    for (i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue;
      visible += 1;
      if (d[i] > NEAR_BLACK || d[i + 1] > NEAR_BLACK || d[i + 2] > NEAR_BLACK) return false;
    }
    return visible > 0;
  }

  function maskUrl(src) {
    var u = String(src || "").replace(/\\/g, "/").replace(/"/g, "%22");
    return 'url("' + u + '")';
  }

  function applyMask(img) {
    if (!img || !img.parentNode || (img.parentNode.classList && img.parentNode.classList.contains("pic-ink-face"))) {
      if (img) img.setAttribute("data-pic-ink", "mask");
      return;
    }
    var face = document.createElement("span");
    face.className = "pic-ink-face";
    face.style.setProperty("--pic-mask", maskUrl(img.currentSrc || img.src));
    sizeInk(face, img.naturalWidth, img.naturalHeight);
    img.parentNode.insertBefore(face, img);
    face.appendChild(img);
    img.setAttribute("data-pic-ink", "mask");
  }

  function copyData(from, to) {
    if (!from || !to || !from.attributes) return;
    var attrs = from.attributes, i, n;
    for (i = 0; i < attrs.length; i++) {
      n = attrs[i].name;
      if (n === "src" || n === "srcset" || n === "loading" || n === "decoding") continue;
      if (n === "class" || n === "style" || n === "alt" || n.indexOf("data-") === 0 || n.indexOf("aria-") === 0) {
        try { to.setAttribute(n, attrs[i].value); } catch (e) {}
      }
    }
    if (from.alt && to.setAttribute) to.setAttribute("aria-label", from.alt);
  }

  function inlineSvg(img, text) {
    var svg = inkSvgText(text);
    if (!svg || !img.parentNode) return false;
    var adopted = svg;
    try {
      if (document.importNode) adopted = document.importNode(svg, true);
    } catch (e) { adopted = svg; }
    adopted.classList.add("pic-ink");
    adopted.setAttribute("data-pic-ink", "svg");
    adopted.style.color = INK;
    if (!adopted.getAttribute("role")) adopted.setAttribute("role", "img");
    copyData(img, adopted);
    fitSvg(adopted);
    img.parentNode.replaceChild(adopted, img);
    return true;
  }

  function looksSvg(src, typ) {
    typ = String(typ || "").toLowerCase();
    if (typ.indexOf("svg") >= 0) return true;
    return /\.svg(\?|#|$)/i.test(String(src || ""));
  }

  function afterRaster(img) {
    if (!img.complete) {
      img.addEventListener("load", function once() {
        img.removeEventListener("load", once);
        afterRaster(img);
      });
      return;
    }
    if (isInkableRaster(img)) applyMask(img);
    else img.setAttribute("data-pic-ink", "no");
  }

  function paint(img) {
    if (!img || !img.tagName || img.tagName.toLowerCase() !== "img") return;
    var st = img.getAttribute("data-pic-ink");
    if (st && st !== "pending") return;
    if (!img.src && !img.currentSrc) return;
    if (st === "pending") return;
    img.setAttribute("data-pic-ink", "pending");
    var src = img.currentSrc || img.src;
    if (img.complete && img.naturalWidth && isInkableRaster(img)) {
      applyMask(img);
      return;
    }
    if (typeof fetch !== "function") {
      afterRaster(img);
      return;
    }
    fetch(src, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error("no");
      var typ = r.headers.get("content-type") || "";
      if (looksSvg(src, typ)) {
        return r.text().then(function (t) {
          if (t.length > SVG_MAX) { afterRaster(img); return; }
          if (!inlineSvg(img, t)) afterRaster(img);
        });
      }
      if (r.body && r.body.cancel) try { r.body.cancel(); } catch (e) {}
      afterRaster(img);
    }).catch(function () { afterRaster(img); });
  }

  function onLoad(ev) {
    var t = ev && ev.target;
    if (!t || !t.classList) return;
    if (t.classList.contains("md-pic-img") || t.closest && (t.closest(".still-mat") || t.closest(".stage"))) {
      paint(t);
    }
  }

  function watch(doc) {
    doc = doc || (typeof document !== "undefined" ? document : null);
    if (!doc || !doc.addEventListener || doc.documentElement && doc.documentElement.getAttribute("data-pic-ink-watch")) return;
    if (doc.documentElement) doc.documentElement.setAttribute("data-pic-ink-watch", "1");
    doc.addEventListener("load", onLoad, true);
    function maybe(img) {
      if (!img || !img.classList) return;
      if (img.classList.contains("md-pic-img") || (img.closest && (img.closest(".still-mat") || img.closest(".stage")))) {
        paint(img);
      }
    }
    function walkAdd(n) {
      if (!n || n.nodeType !== 1) return;
      if (n.tagName && n.tagName.toLowerCase() === "img") { maybe(n); return; }
      var list = n.querySelectorAll && n.querySelectorAll("img");
      if (list) {
        var i;
        for (i = 0; i < list.length; i++) maybe(list[i]);
      }
    }
    function scan() {
      var list = doc.querySelectorAll ? doc.querySelectorAll("img.md-pic-img, .still-mat img, .stage img") : [];
      var i;
      for (i = 0; i < list.length; i++) paint(list[i]);
      if (typeof MutationObserver !== "undefined") {
        var root = doc.body || doc.documentElement;
        if (root) new MutationObserver(function (recs) {
          var i, j, ns;
          for (i = 0; i < recs.length; i++) {
            ns = recs[i].addedNodes;
            for (j = 0; j < ns.length; j++) walkAdd(ns[j]);
          }
        }).observe(root, { childList: true, subtree: true });
      }
    }
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", scan);
    else scan();
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { watch(document); });
    else watch(document);
  }

  var api = {
    parseColor: parseColor,
    sizeInk: sizeInk,
    fitSvg: fitSvg,
    isNearBlack: isNearBlack,
    isNearWhite: isNearWhite,
    rewriteColorValue: rewriteColorValue,
    rewriteStyleText: rewriteStyleText,
    isFullBleed: isFullBleed,
    viewBoxOf: viewBoxOf,
    inkSvgText: inkSvgText,
    isInkableRaster: isInkableRaster,
    applyMask: applyMask,
    paint: paint,
    watch: watch,
    INK: INK
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.picInk = api;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
