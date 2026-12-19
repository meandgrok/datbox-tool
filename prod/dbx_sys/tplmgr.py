"""DATBOX card templates (DBX_TPL 20261208).

A template is one small YAML file in <store>/templates/ that names a card type and its fixed face fields.
"New card from template" mints a normal rosedoc (same package as New card) and writes the face fields
into the card's header, so notes, tags, links and the Cabinet all work the way they do on any card.
Template files are read with the small reader below (top-level keys, a fields: list, a skeleton: | block).
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import server

KEY_RX = re.compile(r"^[a-z][a-z0-9_]{0,31}$")
RESERVED = {"title", "template", "environment", "tags", "crate"}
MAX_FIELD = 20_000


def templates_dir() -> Path:
    return server.STORE / "templates"


def _parse(text: str) -> dict[str, Any]:
    doc: dict[str, Any] = {"fields": []}
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip() or line.lstrip().startswith("#"):
            i += 1
            continue
        if line.startswith((" ", "-")):
            i += 1
            continue
        k, _, v = line.partition(":")
        k, v = k.strip(), v.strip()
        if k == "fields":
            i += 1
            while i < len(lines) and (not lines[i].strip() or lines[i].startswith((" ", "-"))):
                s = lines[i].strip()
                i += 1
                if not s or s.startswith("#"):
                    continue
                if s.startswith("- "):
                    doc["fields"].append({})
                    s = s[2:]
                if doc["fields"] and ":" in s:
                    fk, fv = s.split(":", 1)
                    doc["fields"][-1][fk.strip()] = server._val(fv)
            continue
        if v == "|":
            i += 1
            buf: list[str] = []
            while i < len(lines) and (not lines[i].strip() or lines[i].startswith("  ")):
                buf.append(lines[i][2:] if lines[i].startswith("  ") else "")
                i += 1
            doc[k] = "\n".join(buf).strip("\n") + "\n"
            continue
        doc[k] = server._val(v)
        i += 1
    return doc


def _truthy(v: Any) -> bool:
    return str(v or "").strip().lower() in ("1", "true", "yes", "on")


def load(tid: str = "") -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    d = templates_dir()
    if not d.is_dir():
        return out
    for f in sorted(d.glob("*.yaml")):
        try:
            doc = _parse(f.read_text(encoding="utf-8-sig"))
        except OSError:
            continue
        t = str(doc.get("template") or f.stem).strip().lower()
        if not KEY_RX.match(t) or (tid and t != tid):
            continue
        fields = []
        for x in doc.get("fields") or []:
            key = str(x.get("key") or "").strip().lower()
            if not KEY_RX.match(key) or key in RESERVED - {"title"} or any(y["key"] == key for y in fields):
                continue
            fields.append({"key": key, "label": str(x.get("label") or key), "long": _truthy(x.get("long")),
                           "body": str(x.get("goes") or "").strip().lower() == "body",
                           "kind": str(x.get("kind") or "").strip().lower()})
        if not fields:
            continue
        tf = str(doc.get("title_field") or "").strip().lower()
        if not any(x["key"] == tf and not x["body"] for x in fields):
            tf = next((x["key"] for x in fields if not x["body"]), "")
        out.append({"id": t, "name": str(doc.get("name") or t), "look": str(doc.get("look") or "sheet"),
                    "title_field": tf, "environment": str(doc.get("environment") or ""),
                    "skeleton": str(doc.get("skeleton") or ""), "fields": fields, "file": f.name})
    return out


def listing() -> dict[str, Any]:
    return {"ok": True, "templates": load(), "where": str(templates_dir())}


HEX_RX = re.compile(r"^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$")


def _check(tpl: dict[str, Any], vals: dict[str, str]) -> str:
    for f in tpl["fields"]:
        if f.get("kind") == "color" and vals.get(f["key"]) and not HEX_RX.match(vals[f["key"]]):
            return f["label"] + " takes a colour like #bd0000"
    return ""


def _clean(v: Any, long: bool) -> str:
    s = str(v or "").replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n")
    if not long:
        s = " ".join(s.split())
    return s.strip()[:MAX_FIELD]


def _head_rows(tpl: dict[str, Any], vals: dict[str, str], title: str) -> list[str]:
    rows = ["title: " + json.dumps(title, ensure_ascii=False), "template: " + tpl["id"]]
    if tpl["environment"]:
        rows.append("environment: " + tpl["environment"])
    for f in tpl["fields"]:
        if f["body"] or f["key"] == "title":
            continue
        rows.append(f["key"] + ": " + json.dumps(vals.get(f["key"], ""), ensure_ascii=False))
    return rows


def _page(tpl: dict[str, Any], vals: dict[str, str], title: str) -> str:
    parts = [tpl["skeleton"].rstrip("\n")] if tpl["skeleton"].strip() else []
    for f in tpl["fields"]:
        if f["body"] and vals.get(f["key"]):
            parts.append(vals[f["key"]])
    body = "\n\n".join(parts)
    return "---\n" + "\n".join(_head_rows(tpl, vals, title)) + "\n---\n\n" + (body + "\n" if body else "")


def new_from_template(body: dict[str, Any]) -> dict[str, Any]:
    tid = str(body.get("template") or "").strip().lower()
    hit = load(tid) if tid else []
    if not hit:
        return {"ok": False, "error": "no template by that name"}
    tpl = hit[0]
    raw = body.get("fields") if isinstance(body.get("fields"), dict) else {}
    vals = {f["key"]: _clean(raw.get(f["key"]), f["long"]) for f in tpl["fields"]}
    title = " ".join(vals.get(tpl["title_field"], "").split())[:200]
    bad = _check(tpl, vals)
    if bad:
        return {"ok": False, "error": bad}
    if not title:
        lab = next((f["label"] for f in tpl["fields"] if f["key"] == tpl["title_field"]), "title")
        return {"ok": False, "error": "fill in " + lab + " first; it names the card"}
    r = server.new_card(str(body.get("d") or ""), str(body.get("p") or ""), title)
    if not r.get("ok"):
        return r
    root = server.deck_root(str(body.get("d") or ""))
    folder = Path(root, *r["rel"].split("/")) if root else None
    if folder is None or not (folder / "file.md").is_file():
        return {"ok": False, "error": "the card was made but its page was not found"}
    page = _page(tpl, vals, title)
    with server.LOCK:
        server.atomic_write(folder / "file.md", page)
    if "#" in page:  # #hashtags in the page become tags the same way a save makes them
        import hashlib
        _h, text = server.split_page(page)
        server.save_card({"d": body.get("d"), "p": r["rel"], "title": title, "body": text,
                          "stamp": hashlib.sha256((folder / "file.md").read_bytes()).hexdigest()})
    r["template"] = tpl["id"]
    return r


def face_head(head: str | None, tid: str, face: Any) -> tuple[str | None, str]:
    """Rewrite a templated card's face rows in its header. Returns (head, title) - title "" when unchanged."""
    if not isinstance(face, dict) or head is None:
        return head, ""
    hit = load(tid)
    if not hit:
        return head, ""
    tpl = hit[0]
    keys = [f["key"] for f in tpl["fields"] if not f["body"] and f["key"] != "title"]
    vals = {f["key"]: _clean(face.get(f["key"]), f["long"]) for f in tpl["fields"] if not f["body"] and f["key"] in face}
    if _check(tpl, vals):
        vals = {k: v for k, v in vals.items() if not any(f["key"] == k and f.get("kind") == "color" for f in tpl["fields"])}
    rows = head.split("\n")
    seen = set()
    for n, row in enumerate(rows):
        k = row.split(":", 1)[0].strip() if ":" in row and row[:1] not in " \t-#" else ""
        if k in keys and k in vals and k not in seen:
            rows[n] = k + ": " + json.dumps(vals[k], ensure_ascii=False)
            seen.add(k)
    for k in keys:
        if k in vals and k not in seen:
            rows.append(k + ": " + json.dumps(vals[k], ensure_ascii=False))
    title = " ".join(str(face.get(tpl["title_field"]) or "").split())[:200] if tpl["title_field"] in face else ""
    return "\n".join(rows), title
