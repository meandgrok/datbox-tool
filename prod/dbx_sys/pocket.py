#!/usr/bin/env python3
"""DATBOX pocket (cc.dbx): the phone's small portrait page and its helper calls.

Served by the same DATBOX server (server.py), under /pocket. The pocket page itself is plain files in
pocket/ (index.html, app.css, app.js, md.js, manifest.webmanifest, icons). Three calls are new:

  POST /api/pocket/capture  {d, p, text, client_id?}  one call: mint a card in bin p of deck d, first line is
                            the title, then save the words. Only ever makes a NEW card; never edits or deletes.
  GET  /api/pocket/find?q=  title walk over the cards of every visible deck (the same walk dbx.py find uses).
                            Each hit includes has_cab when the desk crate_view parser finds real cabinet data
                            (not just the automatic "created" stamp).
  GET  /api/pocket/last     most recently saved cards across all visible decks, by the newest mtime of
                            file.md and the cabinet sidecars a save actually writes (meta.yaml,
                            cu-tags.yaml, cabinet.notes). Title and has_cab are read only for the page
                            of results.

Everything else the page needs already exists: /api/decks, /api/bins, /api/card, /api/save (sha-256 stamp
check; a stale save is refused with 409 and nothing is overwritten).

The page never posts /api/here or /api/view, so it does not move the desk window or any agent's focus.
Recent boxes and cards on this phone live in localStorage; Last saved comes from the server.
"""
from __future__ import annotations

import re
import sys
import threading
import time
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
DIR = HERE / "pocket"

FILES = {
    "index.html": "text/html; charset=utf-8",
    "app.css": "text/css; charset=utf-8",
    "app.js": "text/javascript; charset=utf-8",
    "md.js": "text/javascript; charset=utf-8",
    "manifest.webmanifest": "application/manifest+json; charset=utf-8",
    "icon-192.png": "image/png",
    "icon-512.png": "image/png",
    "apple-touch-icon.png": "image/png",
    "favicon.svg": "image/svg+xml",
}

# Icon files only: iOS may fetch apple-touch-icon without the passphrase cookie when
# adding the page to the Home Screen. Nothing else is opened this way.
PUBLIC_ICONS = frozenset(("icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon.svg"))

MAX_TEXT = 200_000          # characters in one quick write
TITLE_MAX = 80
FORBIDDEN = re.compile(r'[\\/<>:"|?*\x00-\x1f]')   # same set new_card refuses in a name
HEADING = re.compile(r"^#{1,6}\s+")
BULLET = re.compile(r"^[-*+]\s+")
CLIENT_ID = re.compile(r"^[A-Za-z0-9_-]{6,64}$")

_SEEN: dict[str, tuple[float, int, dict[str, Any]]] = {}   # client_id -> (when, code, doc): a retry answers the same
_SEEN_TTL = 600.0
_CAPTURE_LOCK = threading.Lock()


def _S():
    """The running server module. When started as `python server.py` that is __main__, not a second copy."""
    m = sys.modules.get("__main__")
    if m is not None and getattr(m, "SKU", "") == "cc.dbx" and hasattr(m, "new_card"):
        return m
    import server as S
    return S


# ---------- the page ----------

def is_public_icon(path: str) -> bool:
    """True only for the static icon files, never for the page, CSS, JS, manifest, or any API."""
    p = str(path or "").split("?", 1)[0]
    if not p.startswith("/pocket/"):
        return False
    name = p[len("/pocket/"):]
    return name in PUBLIC_ICONS and name in FILES and "/" not in name and "\\" not in name


def static(path: str) -> tuple[int, str, bytes, str]:
    """(status, content-type, bytes, cache-control) for /pocket, /pocket/ and /pocket/<file>."""
    p = str(path or "").split("?", 1)[0]
    if p in ("/pocket", "/pocket/"):
        name = "index.html"
    elif p.startswith("/pocket/"):
        name = p[len("/pocket/"):]
    else:
        name = ""
    ctype = FILES.get(name)
    if not ctype:
        return 404, "text/plain; charset=utf-8", b"not here", "no-store"
    try:
        raw = (DIR / name).read_bytes()
    except OSError:
        return 404, "text/plain; charset=utf-8", b"not here", "no-store"
    if name in PUBLIC_ICONS:
        cache = "public, max-age=86400"
    elif ctype.startswith(("text/", "application/")):
        cache = "no-cache"
    else:
        cache = "private, max-age=3600"
    return 200, ctype, raw, cache


# ---------- quick write: title from the first line ----------

def _strip_marks(line: str) -> str:
    s = HEADING.sub("", line.strip())
    return BULLET.sub("", s).strip()


def clean_title(line: str) -> str:
    """A first line made safe for a card name: no marks, no characters new_card refuses, one space between words."""
    s = FORBIDDEN.sub(" ", _strip_marks(line))
    s = " ".join(s.split())
    while ".." in s:
        s = s.replace("..", ".")
    return s


def _shorten(s: str) -> str:
    if len(s) <= TITLE_MAX:
        return s
    cut = s[:TITLE_MAX]
    sp = cut.rfind(" ")
    if sp >= TITLE_MAX // 2:
        cut = cut[:sp]
    return cut.rstrip(" .,;:-") or cut


def split_capture(text: str, now: float | None = None) -> tuple[str, str]:
    """(title, body). When the first line is short and clean it IS the title and the rest is the body.
    Otherwise (long, or had marks that cannot go in a name) the title is a tidy cut of it and the body keeps
    every word she wrote, so nothing is lost."""
    t = str(text or "").replace("\r\n", "\n").replace("\r", "\n").strip("\n")
    lines = t.split("\n")
    first_i = 0
    for i, ln in enumerate(lines):
        if ln.strip():
            first_i = i
            break
    first = lines[first_i] if lines else ""
    plain = " ".join(_strip_marks(first).split())
    title = clean_title(first)
    rest = "\n".join(lines[first_i + 1:]).strip("\n")
    if title and title == plain and len(title) <= TITLE_MAX:
        return title, rest
    title = _shorten(title)
    if not title:
        title = "Pocket note " + time.strftime("%Y-%m-%d %H%M", time.localtime(now if now is not None else time.time()))
    return title, t.strip("\n")


def _remember(cid: str, code: int, doc: dict[str, Any]) -> None:
    if not cid:
        return
    now = time.time()
    for k in [k for k, v in _SEEN.items() if now - v[0] > _SEEN_TTL]:
        _SEEN.pop(k, None)
    _SEEN[cid] = (now, code, doc)


def capture(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    S = _S()
    did, rel = str(body.get("d") or ""), str(body.get("p") or "")
    text = body.get("text")
    cid = str(body.get("client_id") or "")
    if cid and not CLIENT_ID.match(cid):
        cid = ""
    if not isinstance(text, str) or "\x00" in text:
        return 400, {"ok": False, "error": "that text cannot be stored"}
    if not text.strip():
        return 400, {"ok": False, "error": "write something first"}
    if len(text) > MAX_TEXT:
        return 400, {"ok": False, "error": "that is too long for one quick write"}
    with _CAPTURE_LOCK:
        if cid and cid in _SEEN and time.time() - _SEEN[cid][0] <= _SEEN_TTL:
            return _SEEN[cid][1], _SEEN[cid][2]
        row = S.deckmgr.row_of(did)
        if row is None or S.deck_root(did) is None:
            return 400, {"ok": False, "error": "that box is not here any more"}
        if S.deckmgr.is_hidden_row(row):
            return 400, {"ok": False, "error": "that deck is hidden"}
        title, content = split_capture(text)
        made = None
        name = title
        for n in range(1, 60):
            name = title if n == 1 else f"{title} {n}"
            made = S.new_card(did, rel, name)
            if made.get("ok"):
                break
            if made.get("error") != "that name is already here":
                return 400, {"ok": False, "error": made.get("error") or "could not make that card"}
        else:
            return 409, {"ok": False, "error": "too many cards with that title in this bin; start with a different line"}
        new_rel = str(made["rel"])
        stamp = ""
        if content.strip():
            card = S.read_card(did, new_rel)
            if not card.get("ok"):
                return 500, {"ok": False, "error": "the card was made but could not be read back", "minted": new_rel}
            code, saved = S.save_card({"d": did, "p": new_rel, "title": name, "body": content, "stamp": card["stamp"]})
            if code != 200 or not saved.get("ok"):
                return 500, {"ok": False, "error": "the card was made but the words did not save; they are still in your box",
                             "minted": new_rel}
            stamp = str(saved.get("stamp") or "")
        else:
            card = S.read_card(did, new_rel)
            stamp = str(card.get("stamp") or "")
        try:
            S._XL_INDEX["at"] = 0.0   # the next title search walks again and sees this card
        except Exception:  # noqa: BLE001
            pass
        doc = {"ok": True, "d": did, "p": new_rel, "name": made.get("name"), "title": name, "stamp": stamp}
        _remember(cid, 200, doc)
        return 200, doc


# ---------- cabinet, read only here ----------
# This module never writes cabinet data. These helpers only read through the same crate_view
# parser the desk uses (via server.read_crate / cabs_lib.crate_view). The phone page adds a cabinet note
# itself (pocket/app.js): one POST to the desk's one-note call, a new chip each time, never an edit or a whole list.

_HEADER_SKIP = {"title", "tags", "tag"}
_CREATED = "created"


def _field_filled(row: Any) -> bool:
    if not isinstance(row, dict):
        return False
    if str(row.get("label") or "").strip():
        return True
    val = row.get("value")
    if val in (None, "", [], {}):
        return False
    if val is False:
        return True
    return True


def _stamp_is_created(row: Any) -> bool:
    if not isinstance(row, dict):
        return True
    return str(row.get("title") or "").strip().lower() == _CREATED


def cabinet_has(view: Any) -> bool:
    """True when a crate_view holds filed cabinet data, not just the automatic created stamp."""
    if not isinstance(view, dict) or not view.get("ok"):
        return False
    headers = view.get("headers") or {}
    if isinstance(headers, dict):
        for k, v in headers.items():
            if str(k).strip().lower() in _HEADER_SKIP:
                continue
            if str(v or "").strip():
                return True
    for house in ("io", "ab", "dx"):
        rows = view.get(house) or []
        if isinstance(rows, list) and any(_field_filled(r) for r in rows):
            return True
    cu = view.get("cu") or {}
    if isinstance(cu, dict):
        if any(_field_filled(r) for r in (cu.get("fields") or [])):
            return True
        if cu.get("pins") or cu.get("threads"):
            return True
    notes = view.get("notes") or []
    if isinstance(notes, list):
        for n in notes:
            if not isinstance(n, dict):
                continue
            if str(n.get("title") or "").strip() or str(n.get("body") or "").strip():
                return True
    for s in view.get("tps") or []:
        if not _stamp_is_created(s):
            return True
    return False


def _card_has_cab(did: str, rel: str) -> bool:
    S = _S()
    folder = S.card_folder(did, rel) if hasattr(S, "card_folder") else None
    if folder is None or getattr(S, "cabs_lib", None) is None:
        return False
    try:
        root = S._cabinet_root_of(folder) if hasattr(S, "_cabinet_root_of") else None
        view = S.cabs_lib.crate_view(folder, root)
    except Exception:  # noqa: BLE001 - a bad package just has no cabinet mark
        return False
    return cabinet_has(view)


# ---------- title search ----------

def find(q: str, limit: Any = 30) -> tuple[int, dict[str, Any]]:
    S = _S()
    words = " ".join(str(q or "").lower().split()).split(" ")
    words = [w for w in words if w]
    try:
        cap = max(1, min(50, int(limit)))
    except (TypeError, ValueError):
        cap = 30
    if not words:
        return 200, {"ok": True, "results": []}
    hidden = {str(r.get("id")) for r in S.load_decks() if S.deckmgr.is_hidden_row(r)}
    hits: list[tuple[int, str, dict[str, Any]]] = []
    for r in S.crate_rows():
        if r.get("kind") == "still" or str(r.get("deck")) in hidden:
            continue
        title = str(r.get("title") or "")
        low = title.lower()
        path = str(r.get("path") or "")
        plow = path.lower()
        if not all((w in low) or (w in plow) for w in words):
            continue
        score = 0 if low.startswith(words[0]) else (1 if all(w in low for w in words) else 2)
        parent = path.rsplit("/", 1)[0] if "/" in path else ""
        hits.append((score, low, {"crate": r.get("crate") or "", "title": title, "d": r.get("deck") or "",
                                  "deck_name": r.get("deck_name") or "", "p": path, "bin": parent}))
    hits.sort(key=lambda h: (h[0], h[1]))
    results = [h[2] for h in hits[:cap]]
    for row in results:
        row["has_cab"] = _card_has_cab(str(row.get("d") or ""), str(row.get("p") or ""))
    return 200, {"ok": True, "results": results, "total": len(hits)}

# ---------- last saved (all visible decks, by newest page/cabinet mtime) ----------

# Files whose mtime counts as "saved". Capture and /api/save write file.md.
# A cabinet-data save at the desk (meta, pins/threads, or a cabinet note) writes
# the other three. The cabs library does not touch rosedoc.yaml, so it is left out.
_SAVED_FILES = ("file.md", "meta.yaml", "cu-tags.yaml", "cabinet.notes")


def _card_saved_at(folder: Path) -> float | None:
    """Newest mtime among the page and cabinet sidecars. Stats only; missing files are skipped."""
    newest: float | None = None
    for name in _SAVED_FILES:
        try:
            mt = (folder / name).stat().st_mtime
        except OSError:
            continue
        if newest is None or mt > newest:
            newest = mt
    return newest


def _card_title(folder: Path, rel: str) -> str:
    """Title from the page front matter, without reading cabinet files."""
    S = _S()
    try:
        text = (folder / "file.md").read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        text = ""
    head, _body = S.split_page(text)
    title = str(S.flat_fields(head or "").get("title") or "").strip() if head is not None else ""
    if title:
        return title
    name = folder.name
    if name.lower().endswith(".rosedoc"):
        name = name[: -len(".rosedoc")]
    return name or rel


def last_saved(limit: Any = 20, offset: Any = 0) -> tuple[int, dict[str, Any]]:
    """Newest-first saved cards across every visible deck. Stats page and cabinet files only; parses the page of hits."""
    S = _S()
    try:
        cap = max(1, min(50, int(limit)))
    except (TypeError, ValueError):
        cap = 20
    try:
        off = max(0, int(offset))
    except (TypeError, ValueError):
        off = 0
    hidden = {str(r.get("id")) for r in S.load_decks() if S.deckmgr.is_hidden_row(r)}
    found: list[tuple[float, str, str, str, Path]] = []
    for d in S.load_decks():
        did = str(d.get("id") or "")
        if not did or did in hidden:
            continue
        root = S.deck_root(did)
        if root is None:
            continue
        cards: list[tuple[str, Path]] = []
        S._xl_walk(root, "", cards)
        name = S.deck_label(d)
        for rel, folder in cards:
            at = _card_saved_at(folder)
            if at is None:
                continue
            found.append((at, did, name, rel, folder))
    found.sort(key=lambda r: (-r[0], r[3]))
    total = len(found)
    page = found[off:off + cap]
    results: list[dict[str, Any]] = []
    for at, did, name, rel, folder in page:
        parent = rel.rsplit("/", 1)[0] if "/" in rel else ""
        results.append({
            "title": _card_title(folder, rel),
            "d": did,
            "p": rel,
            "deck_name": name,
            "bin": parent,
            "at": int(at),
            "has_cab": _card_has_cab(did, rel),
        })
    return 200, {"ok": True, "results": results, "total": total, "more": (off + len(results)) < total}
