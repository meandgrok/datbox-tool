/* DATBOX pocket: a tiny safe markdown renderer for the read view. No lookbehind (older iOS).
   HTML is escaped first; no raw HTML passthrough. Links must be http, https, or mailto. */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escAttr(s) {
    return esc(s).replace(/"/g, "&quot;");
  }

  function safeUrl(u) {
    var s = String(u || "").trim();
    var i, c;
    if (!s) return "";
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      if (c <= 32 || c === 34 || c === 39 || c === 60 || c === 62) return "";
    }
    var low = s.toLowerCase();
    if (low.indexOf("https://") === 0 || low.indexOf("http://") === 0 || low.indexOf("mailto:") === 0) return s;
    return "";
  }

  function inlineMd(s) {
    var holds = [];
    function keep(html) {
      holds.push(html);
      return "\u0001" + (holds.length - 1) + "\u0001";
    }
    s = String(s);
    s = s.replace(/`([^`\n]+)`/g, function (_, code) {
      return keep("<code>" + esc(code) + "</code>");
    });
    s = s.replace(/\[([^\]]{1,300})\]\(([^)\s]{1,2000})\)/g, function (_, text, href) {
      var u = safeUrl(href);
      if (!u) return text;
      return keep("<a href=\"" + esc(u) + "\" target=\"_blank\" rel=\"noopener noreferrer\">" + esc(text) + "</a>");
    });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, function (_, t) { return keep("<strong>" + esc(t) + "</strong>"); });
    s = s.replace(/__([^_\n]+)__/g, function (_, t) { return keep("<strong>" + esc(t) + "</strong>"); });
    s = s.replace(/\*([^*\n]+)\*/g, function (_, t) { return keep("<em>" + esc(t) + "</em>"); });
    s = s.replace(/(^|[^A-Za-z0-9])_([^_\n]+)_(?![A-Za-z0-9])/g, function (_, pre, t) {
      return pre + keep("<em>" + esc(t) + "</em>");
    });
    s = esc(s);
    s = s.replace(/\u0001(\d+)\u0001/g, function (_, i) { return holds[+i]; });
    return s;
  }

  function isFence(line) { return /^```([A-Za-z0-9_-]*)[ \t]*$/.test(line); }
  function isHr(line) { return /^(\*\s*\*\s*\*|-{3,}|_{3,})[ \t]*$/.test(line); }
  function isHeading(line) { return /^#{1,4}[ \t]+/.test(line); }
  function isQuote(line) { return /^>[ \t]?/.test(line); }
  function isList(line) { return /^[ \t]*([-*+]|\d+\.)[ \t]+/.test(line); }
  function isBlock(line) { return isFence(line) || isHr(line) || isHeading(line) || isQuote(line) || isList(line); }

  function renderMd(src) {
    var text = String(src == null ? "" : src).replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\s+$/, "");
    if (!text) return "";
    var lines = text.split("\n");
    var html = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      var fm = line.match(/^```([A-Za-z0-9_-]*)[ \t]*$/);
      if (fm) {
        var buf = [];
        i += 1;
        while (i < lines.length && !/^```[ \t]*$/.test(lines[i])) { buf.push(lines[i]); i += 1; }
        if (i < lines.length) i += 1;
        html.push("<pre><code>" + esc(buf.join("\n")) + "</code></pre>");
        continue;
      }
      if (isHr(line)) { html.push("<hr>"); i += 1; continue; }
      var hm = line.match(/^(#{1,4})[ \t]+(.+?)[ \t]*#*[ \t]*$/);
      if (hm) {
        var lvl = hm[1].length;
        html.push("<h" + lvl + ">" + inlineMd(hm[2]) + "</h" + lvl + ">");
        i += 1;
        continue;
      }
      if (isQuote(line)) {
        var q = [];
        while (i < lines.length && isQuote(lines[i])) {
          q.push(lines[i].replace(/^>[ \t]?/, ""));
          i += 1;
        }
        html.push("<blockquote>" + inlineMd(q.join("\n")).replace(/\n/g, "<br>") + "</blockquote>");
        continue;
      }
      if (isList(line)) {
        var items = [];
        var ordered = /^\s*\d+\./.test(line);
        while (i < lines.length) {
          var lm = lines[i].match(/^[ \t]*([-*+]|\d+\.)[ \t]+(.*)$/);
          if (!lm) break;
          var thisOrd = /^\d+\./.test(lm[1]);
          if (items.length && thisOrd !== ordered) break;
          var body = lm[2];
          var ck = body.match(/^\[([ xX])\][ \t]+(.*)$/);
          items.push({ check: ck ? (ck[1] !== " ") : null, text: ck ? ck[2] : body });
          i += 1;
        }
        var tag = ordered ? "ol" : "ul";
        var bits = ["<" + tag + ">"];
        items.forEach(function (it) {
          if (it.check === null) {
            bits.push("<li>" + inlineMd(it.text) + "</li>");
          } else {
            bits.push("<li class=\"pk-md-check\"><input type=\"checkbox\" disabled" +
              (it.check ? " checked" : "") + "><span>" + inlineMd(it.text) + "</span></li>");
          }
        });
        bits.push("</" + tag + ">");
        html.push(bits.join(""));
        continue;
      }
      if (!line.trim()) { i += 1; continue; }
      var p = [];
      while (i < lines.length && lines[i].trim() && !isBlock(lines[i])) {
        p.push(lines[i]);
        i += 1;
      }
      html.push("<p>" + inlineMd(p.join("\n")).replace(/\n/g, "<br>") + "</p>");
    }
    return html.join("");
  }

  var api = { esc: esc, safeUrl: safeUrl, inlineMd: inlineMd, renderMd: renderMd };
  root.DBXP = root.DBXP || {};
  root.DBXP.esc = esc;
  root.DBXP.safeUrl = safeUrl;
  root.DBXP.renderMd = renderMd;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : typeof global !== "undefined" ? global : this);
