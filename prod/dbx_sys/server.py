#!/usr/bin/env python3
"""DATBOX - cc.dbx. Decks of rosedocs shown as bins in columns, with a card view.

Plain folders and plain rosedocs on disk; this is only a different front end.
Bound to 127.0.0.1 by default (DBX_HOST / DBX_PORT). Optional LAN uses DBX_HOST=0.0.0.0 and DBX_LAN_FILE (Surface lan.local passphrase gate).
Writes: store/decks.yaml (title/order/hidden too), store/deck-aliases.yaml, a card's file.md (body/title),
new bins / new rosedocs (same layout as THE FILE CABINET), and cabinet data on a card
via the shared library (fields, pins, threads, notes). Page saves also write tags:
from body #hashtags and add any missing CU pins (add-only).
Cards can be moved to another bin, or moved to the deck's _trash/ folder (recoverable).
Loose markdown in a bin (AGENTS.md, README.md, notes; DBX_MDEDIT 20261119) reads and saves too
(GET /api/md, POST /api/md-save), with the same stamp check, its line endings and BOM state kept.
Follow (DBX_FOLLOW 20261119): store/view.yaml says where the open window is (page:), where an
agent asked it to go (focus:), and the last agent write (last:). Per-mindset slots (DBX_MINDSET
20261120) remember deck+bin+card for each Surface mindset; page/focus/last stay the open window.
dbx.py at the rom root uses these same functions to work on the files directly. See README.md.
"""
from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import sys
import re
import secrets
import tempfile
import threading
import time
import unicodedata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from contextlib import nullcontext
from typing import Any
from urllib.parse import parse_qs, quote, urlparse
import urllib.request

SKU = "cc.dbx"
HERE = Path(__file__).resolve().parent
ROM = HERE.parents[1]                      # .../Maker_CC/DATBOX
STORE = Path(os.environ.get("DBX_STORE") or (ROM / "store"))
DECKS = STORE / "decks.yaml"
HOST = os.environ.get("DBX_HOST", "127.0.0.1")
PORT = int(os.environ.get("DBX_PORT", "43186"))
LAN_FILE = os.environ.get("DBX_LAN_FILE", "")  # LAN lock: path to a *.local with SURFACE_LAN_PASS=, shared with the Surface
LAN_PASS = ""
if LAN_FILE:
    # DATBOX's own lan_gate.py (beside this file). The Surface folder is NOT put on sys.path: it has its own
    # server.py, which would shadow this one for `import server` in deckmgr / binmgr / pocket once on the LAN.
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    import lan_gate
    for _ln in Path(LAN_FILE).read_text(encoding="utf-8-sig").splitlines():
        if _ln.strip().startswith("SURFACE_LAN_PASS="):
            LAN_PASS = _ln.split("=", 1)[1].strip()
LOCK = threading.Lock()
MAX_TEXT = 4_000_000
TFC_URL = (os.environ.get("DBX_TFC_URL") or "http://127.0.0.1:43179").rstrip("/")  # DBX_LEDGER 20261022


def _add_cabs() -> None:
    env = os.environ.get("MYPI_ROOT", "").strip()
    root = None
    if env:
        root = Path(os.path.expandvars(os.path.expanduser(env))).resolve()
    else:
        here = Path(__file__).resolve().parent
        for p in (here, *here.parents):
            cfg = p / "mypi.yaml"
            if not cfg.is_file():
                continue
            raw = ""
            for line in cfg.read_text(encoding="utf-8").splitlines():
                s = line.split("#", 1)[0].strip()
                if s.startswith("root:"):
                    raw = s.split(":", 1)[1].strip().strip("'").strip('"')
                    break
            if not raw:
                break
            root = Path(os.path.expandvars(os.path.expanduser(raw)))
            if not root.is_absolute():
                root = (cfg.parent / root).resolve()
            break
    if root is None:
        return
    lib = root / "libs" / "cabs"
    if str(lib) not in sys.path:
        sys.path.insert(0, str(lib))
    vendor = lib / "vendor"
    if vendor.is_dir() and str(vendor) not in sys.path:
        sys.path.insert(0, str(vendor))


_add_cabs()
# Public export: fall back to the cabinet library vendored beside this file
# (prod/dbx_sys/vendor/cabs) when no shared .mypi library is found, so a fresh
# clone runs standalone. A shared library found above still wins.
_BUNDLED_CABS = HERE / "vendor" / "cabs"
if _BUNDLED_CABS.is_dir():
    for _p in (_BUNDLED_CABS, _BUNDLED_CABS / "vendor"):
        if _p.is_dir() and str(_p) not in sys.path:
            sys.path.append(str(_p))
try:
    import rosedoc_cabs as cabs_lib
    import find as find_lib
    import notechips as notes_lib
except Exception:
    cabs_lib = None
    find_lib = None
    notes_lib = None
try:
    import cab_suggest as suggest_lib  # WWW_HOUSES 20261213: label/value memory shared with CAB
except Exception:
    suggest_lib = None
import connections as conn_lib  # noqa: E402  the shared connections list (read-only here)
import pictures as pic_lib  # noqa: E402  ROSEIMG1: the shared image library (crate -> picture)

try:
    CONNECTORS = Path(os.environ.get("DBX_TFC_CONNECTORS") or conn_lib.path())
except (FileNotFoundError, OSError):
    # Standalone copy with no shared mypi.yaml: use a local list in store/ (may be absent = no connectors).
    CONNECTORS = STORE / "connectors.yaml"

# DBX binmgr path 20261208: the lan_gate block above adds this folder to sys.path only when DBX_LAN_FILE is set,
# so dbx.py (which clears it and loads this file as dbx_server) failed on `import binmgr`. Add it always.
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import binmgr
import deckmgr
import pocket
import tplmgr  # DBX_TPL 20261208: card templates (store/templates/*.yaml)


def _stash_page(folder: Path, payload: dict[str, Any], error: str) -> str:
    d = folder / "notes"
    d.mkdir(parents=True, exist_ok=True)
    ts = int(time.time())
    path = d / f"_stale-page-{ts}.json"
    n = 1
    while path.exists():
        path = d / f"_stale-page-{ts}-{n}.json"
        n += 1
    rec = {"schema": "cc.dbx.page.stale.v1", "saved_at": ts, "error": error,
           "title": payload.get("title") or "", "body": payload.get("body") or "",
           "stamp": payload.get("stamp") or ""}
    text = json.dumps(rec, ensure_ascii=False, indent=2) + "\n"
    tmp = path.with_name(path.name + f".tmp-{os.getpid()}")
    tmp.write_bytes(text.encode("utf-8"))
    os.replace(tmp, path)
    return path.name


def _clear_page_stashes(folder: Path) -> None:
    d = folder / "notes"
    if not d.is_dir():
        return
    for p in d.glob("_stale-page-*.json"):
        try:
            p.unlink()
        except OSError:
            pass


def _page_stashes(folder: Path) -> list[dict[str, Any]]:
    d = folder / "notes"
    if not d.is_dir():
        return []
    out: list[dict[str, Any]] = []
    for p in sorted(d.glob("_stale-page-*.json")):
        try:
            rec = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            rec = {}
        if not isinstance(rec, dict):
            rec = {}
        out.append({
            "file": p.name,
            "saved_at": rec.get("saved_at"),
            "error": rec.get("error") or "",
            "title": rec.get("title") or "",
            "body": rec.get("body") if isinstance(rec.get("body"), str) else "",
        })
    return out


STATIC = {"/": "index.html", "/index.html": "index.html", "/app.css": "app.css", "/app.js": "app.js", "/navhist.js": "navhist.js", "/pic-ink.js": "pic-ink.js", "/lux.css": "lux.css", "/lux.js": "lux.js"}


# ---------- tiny YAML (list-of-maps files only) ----------

def _val(raw: str) -> str:
    raw = raw.strip()
    if raw.startswith('"'):
        try:
            return str(json.loads(raw))
        except ValueError:
            return raw.strip('"')
    if raw.startswith("'") and raw.endswith("'") and len(raw) >= 2:
        return raw[1:-1].replace("''", "'")
    return raw


def read_rows(path: Path, key: str) -> list[dict[str, str]]:
    try:
        text = path.read_text(encoding="utf-8-sig")
    except OSError:
        return []
    rows: list[dict[str, str]] = []
    inside = False
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith((" ", "-")):
            inside = line.split(":", 1)[0].strip() == key
            continue
        if not inside:
            continue
        s = line.strip()
        if s.startswith("- "):
            rows.append({})
            s = s[2:]
        if rows and ":" in s:
            k, v = s.split(":", 1)
            rows[-1][k.strip()] = _val(v)
    return rows


def flat_fields(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in text.split("\n"):
        if not line or line[0] in " \t-#" or ":" not in line:
            continue
        k, v = line.split(":", 1)
        out[k.strip()] = _val(v)
    return out


def _set_head_tags(head: str | None, slugs: list[str]) -> str | None:
    """Replace tags:/tag: from the body list; keep every other header key."""
    lines: list[str] = []
    if head is not None:
        for row in head.split("\n"):
            key = row.split(":", 1)[0].strip().lower()
            if key in ("tags", "tag"):
                continue
            lines.append(row)
    if slugs:
        lines.append("tags: " + ", ".join(slugs))
    if not lines:
        return None
    return "\n".join(lines)


def _crate_id_of(folder: Path) -> str:
    try:
        m = CRATE_ID.search((folder / "rosedoc.yaml").read_text(encoding="utf-8-sig"))
    except OSError:
        m = None
    if not m:
        return ""
    return "crate." + m.group(1)[6:].upper()


def _pack_card(did: str, rel: str, folder: Path, pins_pending: list[str] | None = None) -> dict[str, Any]:
    """Card payload plus the cabinet view and sigs the open strip needs."""
    card = read_card(did, rel)
    if cabs_lib is not None:
        packed = crate_pack(folder, _crate_id_of(folder))
        card.update({
            "crate": packed.get("crate") or "",
            "view": packed.get("view"),
            "meta_sig": packed.get("meta_sig"),
            "cu_sig": packed.get("cu_sig"),
            "notes_sig": packed.get("notes_sig"),
            "stashes": packed.get("stashes") or [],
        })
    if pins_pending:
        card["pins_pending"] = pins_pending
    return card


def atomic_write(path: Path, text: str) -> None:
    exact = cabs_lib is not None and isinstance(text, getattr(cabs_lib, "ExactText", ()))
    # Preserve an existing file's newline convention; new files are UTF-8/LF, never BOM.
    try:
        before = path.read_bytes()
    except FileNotFoundError:
        before = None
    if exact:
        cabs_lib._check_exact(path, text)
        data = text.encode("utf-8")
    else:
        eol = "\r\n" if before is not None and b"\r\n" in before else "\n"
        data = text.replace("\r\n", "\n").replace("\r", "\n").replace("\n", eol).encode("utf-8")
    fd, tmp = tempfile.mkstemp(prefix="." + path.name + ".", suffix=".dbxtmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        current = path.read_bytes() if path.exists() else None
        if current != before:
            raise OSError("file changed before replace; reload before writing")
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


# ---------- decks ----------

def load_decks() -> list[dict[str, str]]:
    return read_rows(DECKS, "decks")


def save_decks(rows: list[dict[str, Any]]) -> None:
    STORE.mkdir(parents=True, exist_ok=True)
    out = ["schema: cc.dbx.decks.v1", "sku: cc.dbx", "decks:"]
    keys = ("id", "name", "path", "title", "order", "hidden", "connector", "templates")
    for r in rows:
        first = True
        extra = [k for k in r.keys() if k not in keys]
        for k in (*keys, *extra):
            if k not in r:
                continue
            v = r[k]
            if k == "hidden":
                if not deckmgr._truthy(v):
                    continue
                v = True
            elif k == "order":
                try:
                    v = int(v)
                except (TypeError, ValueError):
                    continue
            else:
                if v is None or v == "":
                    continue
                v = str(v)
            out.append(("- " if first else "  ") + k + ": " + json.dumps(v, ensure_ascii=False))
            first = False
    atomic_write(DECKS, "\n".join(out) + "\n")


def connectors() -> list[dict[str, str]]:
    return conn_lib.brief(CONNECTORS)


# ROSEIMG1 20261125: ![caption](crate.HEX) on a card. The card stores only the crate; the shared
# image library says which connection and path hold that still, and the bytes come from File
# Cabinet's raw door over loopback. No path or port is ever written into a card.
PICTURE_MAX = 40_000_000


def picture_bytes(crate: str) -> tuple[int, str, bytes] | tuple[int, dict[str, Any]]:
    hit = pic_lib.resolve(crate, conn_lib.rows(CONNECTORS))  # IMGLIB: catalog-backed, a miss answers at once
    if not hit or not hit.get("picture"):
        return 404, {"ok": False, "error": "no picture with that crate in your connections", "crate": pic_lib.norm_crate(crate)}
    url = TFC_URL + "/api/raw?c=" + quote(hit["connection"]) + "&p=" + quote(hit["picture"])
    try:
        with urllib.request.urlopen(url, timeout=20) as r:
            ctype = r.headers.get("Content-Type") or "application/octet-stream"
            data = r.read(PICTURE_MAX + 1)
    except Exception:  # noqa: BLE001 - the cabinet may be closed; the card shows a quiet placeholder
        return 502, {"ok": False, "offline": True, "error": "the cabinet did not answer", "crate": hit["crate"]}
    if len(data) > PICTURE_MAX or not ctype.lower().startswith("image/"):
        return 502, {"ok": False, "error": "the cabinet did not send a picture", "crate": hit["crate"]}
    return 200, ctype, data


# STEP4D 20261125: the quiet look at a picture from a card. The shared catalog gives the title and caption at once;
# File Cabinet's plate (asked over loopback, read-only) adds the tags and the facts read from the file. If the cabinet
# is closed or slow the look simply has the title and caption.
LOOK_TIMEOUT = 1.5
LOOK_REST = 15.0  # after a failed ask, don't wait on a closed cabinet again for this long
_look_down_until = 0.0


def _tfc_json(path: str) -> dict[str, Any] | None:
    if (urlparse(TFC_URL).hostname or "").lower() not in ("127.0.0.1", "localhost", "::1"):
        return None
    global _look_down_until
    if time.monotonic() < _look_down_until:
        return None
    try:
        with urllib.request.urlopen(TFC_URL + path, timeout=LOOK_TIMEOUT) as r:
            j = json.loads(r.read(2_000_000).decode("utf-8", "replace"))
    except Exception:  # noqa: BLE001 - the cabinet may be closed
        _look_down_until = time.monotonic() + LOOK_REST
        return None
    return j if isinstance(j, dict) and j.get("ok") else None


def picture_look(crate: str) -> tuple[int, dict[str, Any]]:
    hit = pic_lib.resolve(crate, conn_lib.rows(CONNECTORS))
    if not hit:
        return 404, {"ok": False, "error": "no picture with that crate in your connections", "crate": pic_lib.norm_crate(crate)}
    out: dict[str, Any] = {"ok": True, "crate": hit["crate"], "kind": hit.get("kind") or "",
                           "title": hit.get("title") or "", "caption": hit.get("caption") or "",
                           "tags": [], "facts": None, "c": hit.get("connection") or "", "p": hit.get("rel") or "",
                           "tfc_url": TFC_URL, "live": False}
    if out["kind"] == "still" and out["c"] and out["p"]:
        plate = _tfc_json("/api/pictures/plate?c=" + quote(out["c"]) + "&p=" + quote(out["p"]))
        if plate:
            out.update(live=True, title=plate.get("title") or out["title"], caption=plate.get("caption") if plate.get("caption") is not None else out["caption"],
                       tags=[str(x) for x in (plate.get("tags") or []) if str(x).strip()][:12],
                       facts=plate.get("facts") if isinstance(plate.get("facts"), dict) else None)
    return 200, out


def deck_root(did: str) -> Path | None:
    for r in load_decks():
        if r.get("id") == did:
            p = Path(r.get("path", ""))
            return p if p.is_absolute() and p.is_dir() else None
    return None


# ---------- path safety ----------

def is_rosedoc(p: Path) -> bool:
    return p.name.lower().endswith(".rosedoc")


def is_dxe(p: Path) -> bool:
    return p.name.lower().endswith(".dxe")


def under(root: Path, rel: str) -> Path | None:
    """rel is '/'-separated and must stay inside root. No '..', drive, backslash, hidden parts."""
    rel = str(rel or "")
    if "\\" in rel or ":" in rel or "\x00" in rel or rel.startswith("/"):
        return None
    parts = [x for x in rel.split("/") if x]
    for x in parts:
        if x in (".", "..") or x.startswith(("_", ".")):
            return None
    try:
        base = root.resolve()
        p = (base.joinpath(*parts)).resolve()
        p.relative_to(base)
    except (OSError, ValueError):
        return None
    return p


def plain_folder(root: Path, rel: str) -> Path | None:
    """A folder that may be listed / written into: no rosedoc or .dxe at or above it."""
    p = under(root, rel)
    if p is None or not p.is_dir():
        return None
    base = root.resolve()
    q = p
    while q != base:
        if is_rosedoc(q) or is_dxe(q):
            return None
        q = q.parent
    return p


def order_of(p: Path) -> int:
    for name in ("rosedoc.yaml", "bin.yaml"):
        f = p / name
        if f.is_file():
            try:
                v = flat_fields(f.read_text(encoding="utf-8-sig")).get("order", "")
                return int(v)
            except (OSError, ValueError):
                pass
    return 10**9


def visible(p: Path) -> bool:
    return not p.name.startswith(("_", ".")) and p.name.lower() != "bin.yaml"


def list_bin(did: str, rel: str) -> dict[str, Any]:
    root = deck_root(did)
    if root is None:
        return {"ok": False, "error": "no such deck, or its folder is not on this machine"}
    folder = plain_folder(root, rel)
    if folder is None:
        return {"ok": False, "error": "not a bin"}
    items: list[dict[str, Any]] = []
    for c in folder.iterdir():
        if not visible(c):
            continue
        if c.is_dir() and is_rosedoc(c):
            kind = "card"
        elif is_dxe(c):
            kind = "dxe"
        elif c.is_dir():
            kind = "bin"
        elif is_md(c) and c.is_file():
            kind = "md"  # DBX_MDEDIT: readable and editable in the window
        else:
            kind = "file"
        row: dict[str, Any] = {"name": c.name, "kind": kind, "order": order_of(c) if c.is_dir() else 10**9}
        if kind == "card":
            row["title"] = card_title(c)
        if kind == "bin":
            try:
                row["count"] = sum(1 for k in c.iterdir() if visible(k))
            except OSError:
                row["count"] = 0
        items.append(row)
    items.sort(key=lambda r: (r["order"], r["name"].lower()))
    return binmgr.enhance_list_bin({"ok": True, "items": items}, did, rel)


def browse(cid: str, rel: str) -> dict[str, Any]:
    row = next((r for r in connectors() if r["id"] == cid), None)
    if not row:
        return {"ok": False, "error": "no such connector"}
    root = Path(row["path"])
    if not root.is_dir():
        return {"ok": False, "error": "that folder is not on this machine"}
    folder = plain_folder(root, rel)
    if folder is None:
        return {"ok": False, "error": "not a folder"}
    kids = sorted((c.name for c in folder.iterdir()
                   if c.is_dir() and visible(c) and not is_rosedoc(c) and not is_dxe(c)), key=str.lower)
    return {"ok": True, "folders": kids, "path": str(folder)}


def decks_home() -> Path:
    """Where a name-only new deck is created. Override with DBX_DECKS_HOME (scratch tests)."""
    env = os.environ.get("DBX_DECKS_HOME", "").strip()
    if env:
        p = Path(os.path.expandvars(os.path.expanduser(env)))
    else:
        _shared = ROM.parents[1] / ".mypi"
        # Standalone copy (no shared .mypi beside the ROM collection): keep new decks in a
        # DATBOX-decks folder next to this folder (decks cannot live inside DATBOX itself).
        p = (_shared / "decks") if _shared.is_dir() else (ROM.parent / "DATBOX-decks")
    return _resolve_maybe_missing(p)


def deck_slug(name: str) -> str:
    raw = unicodedata.normalize("NFKD", str(name or "").strip().lower())
    raw = "".join(ch for ch in raw if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", "-", raw).strip("-")[:80].strip("-")


def _resolve_maybe_missing(p: Path) -> Path:
    p = Path(p)
    if p.exists():
        return p.resolve()
    parts: list[str] = []
    q = p
    while not q.exists() and q != q.parent:
        parts.append(q.name)
        q = q.parent
    try:
        base = q.resolve() if q.exists() else q
    except OSError:
        base = q
    for name in reversed(parts):
        base = base / name
    return base


def _norm(p: Path) -> str:
    try:
        s = str(p.resolve() if p.exists() else _resolve_maybe_missing(p))
    except OSError:
        s = str(p)
    return os.path.normcase(s)


def _is_same(a: Path, b: Path) -> bool:
    return _norm(a) == _norm(b)


def _is_inside(child: Path, parent: Path) -> bool:
    c, p = _norm(child), _norm(parent)
    if c == p:
        return True
    for s in ("\\", "/"):
        if c.startswith(p.rstrip("\\/") + s):
            return True
    return False


def _is_local_absolute(p: Path) -> bool:
    s = str(p)
    if s.startswith("\\\\") or s.startswith("//"):
        return False
    if os.name == "nt":
        return bool(p.drive) and p.drive.endswith(":") and p.is_absolute()
    return p.is_absolute()


def _deck_path_error(folder: Path, rows: list[dict[str, str]] | None = None) -> str:
    if not _is_local_absolute(folder):
        return "that path has to be a full local folder path"
    for part in folder.parts:
        if part.lower() in ("!be_imported", "tfc-library"):
            return "that folder can't be a deck"
    if _is_inside(folder, ROM):
        return "that folder is inside DATBOX itself"
    if _is_same(folder, decks_home()):
        return "that folder is the decks folder itself; pick a folder inside it"
    if rows is None:
        rows = load_decks()
    for r in rows:
        raw = r.get("path") or ""
        if not raw:
            continue
        root = Path(raw)
        if not root.is_absolute():
            continue
        if _is_same(folder, root):
            return "that folder is already a deck"
        if _is_inside(folder, root):
            return "that folder is inside an existing deck"
        if _is_inside(root, folder):
            return "that folder already contains a deck"
    for a in (folder, *folder.parents):
        if is_rosedoc(a) or is_dxe(a):
            return "that folder can't be a deck"
    return ""


def _connector_warning(folder: Path) -> str:
    hits: list[tuple[int, str]] = []
    for c in connectors():
        raw = c.get("path") or ""
        if not raw:
            continue
        root = Path(raw)
        if not root.is_absolute():
            continue
        if _is_inside(folder, root):
            hits.append((len(_norm(root)), c.get("name") or root.name))
    if not hits:
        return ""
    hits.sort(reverse=True)
    name = hits[0][1]
    return (f"that folder is inside the File Cabinet connector {name!r}; "
            "notes on its cards would become chips")


def _resolve_advanced(raw: str) -> tuple[Path | None, str]:
    raw = str(raw or "").strip().strip('"').strip("'")
    if not raw:
        return None, "give a folder path"
    raw = os.path.expandvars(os.path.expanduser(raw))
    p = Path(raw)
    if _is_local_absolute(p):
        return _resolve_maybe_missing(p), ""
    if p.drive or str(p).startswith(("\\", "/")):
        return None, "that path has to be a full local folder path, or a subfolder of the decks folder"
    rel = raw.replace("\\", "/")
    if ":" in rel or rel.startswith("/") or "\x00" in rel:
        return None, "that path has to be a full local folder path, or a subfolder of the decks folder"
    parts = [x for x in rel.split("/") if x]
    if not parts or any(x in (".", "..") for x in parts):
        return None, "that path has to be a full local folder path, or a subfolder of the decks folder"
    return _resolve_maybe_missing(decks_home().joinpath(*parts)), ""


def add_deck(body: dict[str, Any]) -> dict[str, Any]:
    name = " ".join(str(body.get("name") or "").split())[:80]
    if not name:
        return {"ok": False, "error": "give the deck a name"}
    raw_path = str(body.get("path") or "").strip()
    cid = str(body.get("connector") or "")
    created = False
    folder: Path | None = None
    must_not_exist = False
    if cid and not raw_path:
        row = next((r for r in connectors() if r["id"] == cid), None)
        if not row:
            return {"ok": False, "error": "no such connector"}
        folder = plain_folder(Path(row["path"]), str(body.get("rel") or ""))
        if folder is None:
            return {"ok": False, "error": "that folder can't be a deck"}
    elif raw_path:
        folder, err = _resolve_advanced(raw_path)
        if err:
            return {"ok": False, "error": err}
    else:
        slug = deck_slug(name)
        if not slug:
            return {"ok": False, "error": "that name doesn't make a folder name"}
        folder = _resolve_maybe_missing(decks_home() / slug)
        must_not_exist = True
    if folder is None:
        return {"ok": False, "error": "that folder can't be a deck"}
    with LOCK:
        rows = load_decks()
        if folder.exists() and not folder.is_dir():
            return {"ok": False, "error": "that path is not a folder"}
        if must_not_exist and folder.exists():
            return {"ok": False, "error": "a folder with that name is already there"}
        err = _deck_path_error(folder, rows)
        if err:
            return {"ok": False, "error": err}
        warning = _connector_warning(folder)
        if not folder.exists():
            try:
                folder.mkdir(parents=True, exist_ok=False)
                created = True
            except FileExistsError:
                return {"ok": False, "error": "a folder with that name is already there"}
            except OSError as e:
                return {"ok": False, "error": "could not make the folder: " + str(e)}
        if any(_is_same(Path(r.get("path") or ""), folder) for r in rows if r.get("path")):
            if created:
                try:
                    folder.rmdir()
                except OSError:
                    pass
            return {"ok": False, "error": "that folder is already a deck"}
        rid = secrets.token_hex(4)
        rows.append({"id": rid, "name": name, "path": str(folder)})
        try:
            save_decks(rows)
        except BaseException:
            if created:
                try:
                    folder.rmdir()
                except OSError:
                    pass
            raise
    out: dict[str, Any] = {"ok": True, "id": rid, "name": name, "path": str(folder), "decks": load_decks()}
    if warning:
        out["warning"] = warning
    return out


# ---------- cards ----------

def split_page(text: str) -> tuple[str | None, str]:
    """(header block or None, body). Matches THE FILE CABINET's _page_text layout."""
    if text.startswith("---\n"):
        end = text.find("\n---\n", 4)
        if end >= 0:
            head = text[4:end]
            body = text[end + 5:]
            if body.startswith("\n"):
                body = body[1:]
            return head, body
    return None, text


def card_title(folder: Path) -> str:
    try:
        head, _ = split_page((folder / "file.md").read_text(encoding="utf-8-sig"))
    except OSError:
        head = None
    return flat_fields(head or "").get("title") or folder.name[: -len(".rosedoc")]


def card_folder(did: str, rel: str) -> Path | None:
    root = deck_root(did)
    if root is None:
        return None
    rel = binmgr.resolve_rel(root, binmgr.posix_rel(rel))
    p = under(root, rel)
    if p is None or not p.is_dir() or not is_rosedoc(p):
        return None
    if plain_folder(root, "/".join(rel.split("/")[:-1])) is None:
        return None
    return p if (p / "file.md").is_file() else None


def read_card(did: str, rel: str) -> dict[str, Any]:
    folder = card_folder(did, rel)
    if folder is None:
        return {"ok": False, "error": "not a rosedoc in this deck"}
    raw = (folder / "file.md").read_bytes()
    text = raw.decode("utf-8-sig", errors="replace").replace("\r\n", "\n")
    head, body = split_page(text)
    try:
        rd = (folder / "rosedoc.yaml").read_text(encoding="utf-8-sig")
    except OSError:
        rd = ""
    return {"ok": True, "name": folder.name, "header": flat_fields(head or ""),
            "rosedoc": flat_fields(rd), "body": body, "stamp": hashlib.sha256(raw).hexdigest(),
            "page_stashes": _page_stashes(folder)}


# DBX_MDEDIT 20261119: loose markdown in a deck (AGENTS.md, README.md, notes beside the cards) reads and
# saves here like a card page: a sha256 stamp guards against edits made elsewhere, the file keeps its
# line endings and BOM state, and the write is a temp file + os.replace in the same folder.
MD_SUFFIXES = (".md", ".markdown")


def is_md(p: Path) -> bool:
    return p.name.lower().endswith(MD_SUFFIXES)


def md_file(did: str, rel: str) -> Path | None:
    """A .md file directly in a bin of this deck (not a card's own file.md, not hidden, not a link out)."""
    root = deck_root(did)
    if root is None:
        return None
    rel = binmgr.resolve_rel(root, binmgr.posix_rel(rel))
    p = under(root, rel)
    if p is None or not is_md(p) or not p.is_file() or Path(root, *rel.split("/")).is_symlink():
        return None
    if plain_folder(root, "/".join(rel.split("/")[:-1])) is None:
        return None
    return p


def _md_shape(raw: bytes) -> tuple[bool, str]:
    """(has BOM, line ending to write back: CRLF only when every newline already is one)."""
    lf, crlf = raw.count(b"\n"), raw.count(b"\r\n")
    return raw.startswith(b"\xef\xbb\xbf"), ("\r\n" if crlf and crlf == lf else "\n")


def read_md(did: str, rel: str) -> dict[str, Any]:
    f = md_file(did, rel)
    if f is None:
        return {"ok": False, "error": "not a markdown file in this deck"}
    raw = f.read_bytes()
    if len(raw) > MAX_TEXT:
        return {"ok": False, "error": "too large to edit here; open it in File Cabinet"}
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return {"ok": False, "error": "not UTF-8 text; open it in File Cabinet"}
    bom, eol = _md_shape(raw)
    return {"ok": True, "kind": "md", "name": f.name, "rel": "/".join(x for x in rel.split("/") if x),
            "body": text.replace("\r\n", "\n"), "stamp": hashlib.sha256(raw).hexdigest(),
            "eol": "CRLF" if eol == "\r\n" else "LF", "bom": bom, "size": len(raw)}


def _md_replace(f: Path, data: bytes, before: bytes) -> None:
    fd, tmp = tempfile.mkstemp(prefix="." + f.name + ".", suffix=".dbxtmp", dir=str(f.parent))
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        if f.read_bytes() != before:  # last look, right before the swap
            raise OSError("file changed before replace; reload before writing")
        os.replace(tmp, f)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def save_md(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    did, rel = str(body.get("d") or ""), str(body.get("p") or "")
    new = body.get("body")
    if not isinstance(new, str) or "\x00" in new or len(new.encode("utf-8")) > MAX_TEXT:
        return 400, {"ok": False, "error": "that text cannot be stored"}
    with LOCK:
        f = md_file(did, rel)
        if f is None:
            return 400, {"ok": False, "error": "not a markdown file in this deck"}
        raw = f.read_bytes()
        if hashlib.sha256(raw).hexdigest() != str(body.get("stamp") or ""):
            return 409, {"ok": False, "stale": True,
                         "error": "this file was changed elsewhere since you opened it; reload it first"}
        try:
            raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            return 400, {"ok": False, "error": "not UTF-8 text; open it in File Cabinet"}
        bom, eol = _md_shape(raw)
        text = new.replace("\r\n", "\n").replace("\r", "\n")
        if raw.endswith(b"\n") and text and not text.endswith("\n"):
            text += "\n"
        data = (b"\xef\xbb\xbf" if bom else b"") + text.replace("\n", eol).encode("utf-8")
        if data == raw:
            return 200, read_md(did, rel)
        _md_replace(f, data, raw)
        return 200, read_md(did, rel)


# DBX_LEDGER 20261022: the cabinet ledger is the crate report (disk via the shared library).
CRATE_ID = re.compile(r"^crate:\s*['\"]?(crate\.[0-9A-Fa-f]{16})", re.M)



def _cabinet_root_of(folder: Path) -> Path | None:
    if find_lib is None:
        return None
    try:
        return find_lib.cabinet_root(folder)
    except Exception:
        return None


def crate_pack(folder: Path, crate: str = "") -> dict[str, Any]:
    """Crate view plus the signatures the strip needs to save safely."""
    root = _cabinet_root_of(folder)
    view = cabs_lib.crate_view(folder, root)
    extra: dict[str, Any] = {}
    try:
        cabs = cabs_lib.read_cabinets(folder, root)
        extra = {
            "meta_sig": cabs.get("meta_sig"),
            "cu_sig": cabs.get("cu_sig"),
            "notes_sig": cabs.get("notes_sig"),
            "stashes": cabs.get("stashes") or [],
            "chips": bool(cabs.get("chips")),
        }
    except Exception:
        extra = {}
    if isinstance(view, dict):
        view["eras"] = crate_eras(folder)
    return {
        "ok": True,
        "crate": crate or str((view or {}).get("crate") or ""),
        "view": view,
        **extra,
    }


def crate_eras(folder: Path) -> list[dict[str, Any]]:
    """DBX_RAIL 20261213: TPS events (meta.yaml tps.eras, written by CAB's PIN EVENT), read-only here."""
    try:
        meta = cabs_lib.load_yaml(cabs_lib._read(folder / cabs_lib.META)) or {}
    except Exception:
        return []
    tps = meta.get("tps") if isinstance(meta, dict) else None
    rows = tps.get("eras") if isinstance(tps, dict) else None
    out: list[dict[str, Any]] = []
    for item in rows if isinstance(rows, list) else []:
        if not isinstance(item, dict):
            continue
        title = " ".join(str(item.get("title") or "").split())[:120]
        if not title:
            continue
        try:
            at = int(item.get("at") or 0)
        except (TypeError, ValueError):
            at = 0
        out.append({"id": str(item.get("id") or "")[:80], "code": str(item.get("code") or "")[:16], "title": title,
                    "perspective": " ".join(str(item.get("perspective") or "").split())[:200],
                    "body": str(item.get("body") or "").replace("\r\n", "\n").strip()[:4000], "at": at})
    return out


def cab_suggest() -> dict[str, Any]:
    """WWW_HOUSES 20261213: label/value memory per field house (IO CU AB DX), seeded from every deck."""
    if suggest_lib is None:
        return {"ok": False, "error": "suggestion memory not available"}
    roots = [str(root) for root in (deck_root(str(r.get("id") or "")) for r in load_decks()) if root]
    return {"ok": True, "houses": suggest_lib.get(roots)}


def save_cabinets(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    if cabs_lib is None:
        return 500, {"ok": False, "error": "cabinet library not available"}
    did, rel = str(body.get("d") or ""), str(body.get("p") or "")
    keys = ("io", "ab", "dx", "cu", "tps", "notes", "meta_sig", "cu_sig", "notes_sig")
    payload = {k: body[k] for k in keys if k in body}
    if not payload:
        return 400, {"ok": False, "error": "nothing to save"}
    with LOCK:
        folder = card_folder(did, rel)
        if folder is None:
            return 400, {"ok": False, "error": "not a rosedoc in this deck"}
        try:
            result = cabs_lib.write_cabinets(folder, payload, _cabinet_root_of(folder))
        except TimeoutError:
            return 400, {"ok": False, "error": "the cabinet is busy; try again"}
        if not result.get("ok"):
            return (409 if result.get("stale") else 400), result
        if suggest_lib is not None:
            try:
                suggest_lib.remember_cabinets(payload)
            except Exception:  # noqa: BLE001 - memory never blocks a save
                pass
        crate = ""
        try:
            m = CRATE_ID.search((folder / "rosedoc.yaml").read_text(encoding="utf-8-sig"))
            if m:
                crate = "crate." + m.group(1)[6:].upper()
        except OSError:
            crate = ""
        return 200, crate_pack(folder, crate)


def save_cab_note(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    if cabs_lib is None or notes_lib is None:
        return 500, {"ok": False, "error": "cabinet library not available"}
    did, rel = str(body.get("d") or ""), str(body.get("p") or "")
    item = body.get("note") if isinstance(body.get("note"), dict) else body
    if not isinstance(item, dict):
        return 400, {"ok": False, "error": "a note is needed"}
    note: dict[str, Any] = {}
    for k in ("id", "house", "title", "classification", "body", "on", "rel", "pins", "threads", "author"):
        if k in item:
            note[k] = item[k]
    house = str(note.get("house") or "io").strip().lower()
    if house not in ("io", "cu", "ab", "dx", "tps"):
        return 400, {"ok": False, "error": "a note needs a cabinet"}
    note["house"] = house
    title = " ".join(str(note.get("title") or "").split())[:200]
    if not title:
        return 400, {"ok": False, "error": "a note needs a title"}
    note["title"] = title
    if "body" in note:
        note["body"] = str(note.get("body") or "").replace("\r\n", "\n").replace("\r", "\n")
        if len(note["body"]) > 100_000:
            return 400, {"ok": False, "error": "a note is too long"}
    raw_rev = body.get("base_rev", item.get("rev"))
    try:
        base_rev = int(raw_rev) if raw_rev not in (None, "") else None
    except (TypeError, ValueError):
        base_rev = None
    with LOCK:
        folder = card_folder(did, rel)
        if folder is None:
            return 400, {"ok": False, "error": "not a rosedoc in this deck"}
        root = _cabinet_root_of(folder)
        if root is None:
            return 400, {"ok": False, "error": "this card is not inside a cabinet"}
        try:
            saved = notes_lib.save(root, folder, note, base_rev)
        except notes_lib.Stale as e:
            err = str(e) or "changed since you opened it"
            stashed = cabs_lib.stash_cabinets(folder, {"note": note, "base_rev": base_rev}, err)
            return 409, {"ok": False, "stale": True, "error": err, "stashed": stashed}
        except ValueError as e:
            if type(e).__name__ == "UnsafeFile":
                return 400, {"ok": False, "error": str(e), "refused": True}
            raise
        except KeyError as e:
            return 400, {"ok": False, "error": str(e)}
        crate = ""
        try:
            m = CRATE_ID.search((folder / "rosedoc.yaml").read_text(encoding="utf-8-sig"))
            if m:
                crate = "crate." + m.group(1)[6:].upper()
        except OSError:
            crate = ""
        packed = crate_pack(folder, crate)
        packed["note"] = notes_lib.public(saved, folder)
        return 200, packed


def read_crate(did: str, rel: str) -> dict[str, Any]:
    folder = card_folder(did, rel)
    if folder is None:
        return {"ok": False, "error": "not a rosedoc in this deck"}
    try:
        m = CRATE_ID.search((folder / "rosedoc.yaml").read_text(encoding="utf-8-sig"))
    except OSError:
        m = None
    if not m:
        return {"ok": False, "error": "no crate id in rosedoc.yaml"}
    crate = "crate." + m.group(1)[6:].upper()
    disk_view = None
    if cabs_lib is not None:
        try:
            root = _cabinet_root_of(folder)  # standalone-safe: no shared mypi.yaml means no connector root
            packed = crate_pack(folder, crate)
            if isinstance(packed.get("view"), dict) and packed["view"].get("ok"):
                return packed
            disk_view = packed.get("view")
        except Exception:
            disk_view = None
    try:
        with urllib.request.urlopen(TFC_URL + "/api/crate.json?crate=" + quote(crate), timeout=45) as r:
            view = json.loads(r.read().decode("utf-8"))
        if isinstance(view, dict) and view.get("ok"):
            return {"ok": True, "crate": crate, "view": view}
        if isinstance(disk_view, dict) and disk_view.get("ok"):
            return {"ok": True, "crate": crate, "view": disk_view}
        return {"ok": False, "crate": crate, "error": (view or {}).get("error") if isinstance(view, dict) else "cabinet said no"}
    except Exception:  # noqa: BLE001 - HTTP is only a fallback now
        if isinstance(disk_view, dict) and disk_view.get("ok"):
            return {"ok": True, "crate": crate, "view": disk_view}
        return {"ok": False, "offline": True, "crate": crate, "error": "cabinet offline"}


def save_card(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    did, rel = str(body.get("d") or ""), str(body.get("p") or "")
    new_body = body.get("body")
    if not isinstance(new_body, str) or "\x00" in new_body or len(new_body.encode("utf-8")) > MAX_TEXT:
        return 400, {"ok": False, "error": "that page cannot be stored"}
    title = " ".join(str(body.get("title") or "").replace("\x00", "").split())[:200]
    with LOCK:
        folder = card_folder(did, rel)
        if folder is None:
            return 400, {"ok": False, "error": "not a rosedoc in this deck"}
        lock_cm = cabs_lib.cabinet_lock(folder) if cabs_lib is not None else nullcontext()
        try:
            with lock_cm:
                return _save_card_locked(folder, did, rel, title, new_body, body)
        except TimeoutError:
            return 503, {"ok": False, "error": "the card is busy; try again"}


def _save_card_locked(folder: Path, did: str, rel: str, title: str, new_body: str, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        f = folder / "file.md"
        raw = f.read_bytes()
        if hashlib.sha256(raw).hexdigest() != str(body.get("stamp") or ""):
            err = "this card was changed elsewhere since you opened it; reload it first"
            stashed = _stash_page(folder, {"title": title, "body": new_body, "stamp": body.get("stamp")}, err)
            return 409, {"ok": False, "error": err, "stale": True, "stashed": stashed}
        text = raw.decode("utf-8-sig").replace("\r\n", "\n")
        head, _old = split_page(text)
        tpl_id = flat_fields(head or "").get("template", "")
        if tpl_id and "face" in body:  # DBX_TPL 20261208: a templated card's face fields edit in its header
            head, face_title = tplmgr.face_head(head, tpl_id, body.get("face"))
            if face_title:
                title = face_title
        old_title = flat_fields(head or "").get("title", "")
        if head is not None and title and title != old_title:
            rows, found = [], False
            for row in head.split("\n"):
                if row.startswith("title:") or row.startswith("title :"):
                    if not found:
                        rows.append("title: " + json.dumps(title, ensure_ascii=False))
                        found = True
                    continue
                rows.append(row)
            if not found:
                rows.insert(0, "title: " + json.dumps(title, ensure_ascii=False))
            head = "\n".join(rows)
        elif head is None and title:
            head = "title: " + json.dumps(title, ensure_ascii=False)
        nb = new_body.replace("\r\n", "\n").replace("\r", "\n")
        if nb and not nb.endswith("\n"):
            nb += "\n"
        slugs: list[str] = cabs_lib.extract_hash_tags(nb) if cabs_lib is not None else []
        head = _set_head_tags(head, slugs)
        page = ("---\n" + head + "\n---\n\n" + nb) if head is not None else nb
        if f.read_bytes() != raw:
            return 409, {"ok": False, "stale": True, "error": "file.md changed before writing; reload it first"}
        atomic_write(f, page)
        _clear_page_stashes(folder)
        pins_pending: list[str] | None = None
        if slugs and cabs_lib is not None:
            root = _cabinet_root_of(folder)
            result = cabs_lib.add_missing_pins(folder, slugs, root)
            if not result.get("ok"):
                result = cabs_lib.add_missing_pins(folder, slugs, root)
            if not result.get("ok"):
                pins_pending = list(result.get("pending") or slugs)
        return 200, _pack_card(did, rel, folder, pins_pending)


# ---------- new bin / new rosedoc (same rules + layout as THE FILE CABINET) ----------

def file_stem(name: str) -> str:
    raw = str(name or "").strip().lower()
    if raw.endswith(".rosedoc"):
        raw = raw[: -len(".rosedoc")].strip()
    raw = re.sub(r"[^a-z0-9_-]+", "-", raw).strip("-")
    return raw[:80].strip("-")


def _page_text(title: str) -> str:
    return "---\ntitle: " + json.dumps(title, ensure_ascii=False) + "\n---\n\n"


def mint_package(folder: Path, title: str) -> None:
    stamp = int(time.time())
    alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
    page = "pg-" + "".join(secrets.choice(alphabet) for _ in range(9))
    marker = "\n".join([
        "rosedoc: 1",
        "crate: crate." + secrets.token_hex(8).upper(),
        "title: " + json.dumps(title, ensure_ascii=False),
        "created: " + str(stamp),
        'page_id: "' + page + '"',
        "order: 0",
        'mark: ""',
        "updated: " + str(stamp),
        "sku: " + SKU,
        "",
    ])
    meta = (
        "io:\n  fields: []\nab:\n  fields: []\ndx:\n  fields: []\n"
        "tps:\n  stamps:\n"
        f"    - {{ id: created-{stamp}, title: created, at: {stamp}, grain: day }}\n"
    )
    for name, text in (("file.md", _page_text(title)), ("rosedoc.yaml", marker), ("meta.yaml", meta),
                       ("cu-tags.yaml", "next: 1\nthoughts: []\n"), ("cabinet.notes", "")):
        (folder / name).write_bytes(text.encode("utf-8"))


def _target(did: str, rel: str) -> tuple[Path | None, Path | None]:
    root = deck_root(did)
    if root is None:
        return None, None
    return root, plain_folder(root, rel)


def new_bin(did: str, rel: str, name: str) -> dict[str, Any]:
    root, folder = _target(did, rel)
    if root is None:
        return {"ok": False, "error": "no such deck"}
    if folder is None:
        return {"ok": False, "error": "not a folder"}
    raw = re.sub(r"\s+", "-", str(name or "").strip())
    if not raw:
        return {"ok": False, "error": "give the folder a name"}
    if raw in (".", "..") or ".." in raw or re.search(r'[\\/<>:"|?*\x00-\x1f]', raw):
        return {"ok": False, "error": "no slashes, '..' or <>:\"|?* in folder names"}
    if len(raw) > 120 or raw.endswith(".") or raw.lower().endswith((".rosedoc", ".dxe")):
        return {"ok": False, "error": "that folder name will not work"}
    dest = folder / raw
    try:
        if dest.resolve().parent != folder.resolve():
            return {"ok": False, "error": "that path is outside the deck"}
    except OSError:
        return {"ok": False, "error": "that folder name will not work"}
    low = raw.lower()
    with LOCK:
        if dest.exists() or any(c.name.lower() == low for c in folder.iterdir()):
            return {"ok": False, "error": "that name is already here"}
        try:
            dest.mkdir()
        except OSError:
            return {"ok": False, "error": "could not make that folder"}
    return {"ok": True, "rel": dest.resolve().relative_to(root.resolve()).as_posix(), "name": dest.name}


def new_card(did: str, rel: str, name: str) -> dict[str, Any]:
    root, folder = _target(did, rel)
    if root is None:
        return {"ok": False, "error": "no such deck"}
    if folder is None:
        return {"ok": False, "error": "not a folder"}
    title = " ".join(str(name or "").split())[:200]
    if re.search(r'[\\/<>:"|?*\x00-\x1f]', title) or ".." in title:
        return {"ok": False, "error": "no slashes, '..' or <>:\"|?* in rosedoc names"}
    stem = file_stem(title) or "untitled"
    dest = folder / (stem + ".rosedoc")
    with LOCK:
        low = dest.name.lower()
        if dest.exists() or any(c.name.lower() == low for c in folder.iterdir()):
            return {"ok": False, "error": "that name is already here"}
        try:
            dest.mkdir()
            mint_package(dest, title or "Untitled")
        except OSError:
            return {"ok": False, "error": "could not make that rosedoc"}
    return {"ok": True, "rel": dest.resolve().relative_to(root.resolve()).as_posix(), "name": dest.name}


TRASH_DIR = "_trash"


def list_bins(did: str) -> dict[str, Any]:
    """Visible bins in this deck, including the deck root, for the move picker and bin manager."""
    return binmgr.list_bins(did)


def _trash_dest(root: Path, folder: Path) -> Path | None:
    try:
        rel = folder.resolve().relative_to(root.resolve())
    except (OSError, ValueError):
        return None
    ts = time.strftime("%Y%m%d-%H%M%S")
    dest = root / TRASH_DIR / ts / rel
    n = 2
    while dest.exists():
        dest = root / TRASH_DIR / f"{ts}-{n}" / rel
        n += 1
    return dest


def delete_card(did: str, rel: str) -> dict[str, Any]:
    """Move a rosedoc package to the deck's _trash folder. Nothing is removed for good."""
    if cabs_lib is None:
        return {"ok": False, "error": "cabinet library not available"}
    root = deck_root(did)
    if root is None:
        return {"ok": False, "error": "no such deck"}
    folder = card_folder(did, rel)
    if folder is None:
        return {"ok": False, "error": "not a rosedoc in this deck"}
    dest = _trash_dest(root, folder)
    if dest is None:
        return {"ok": False, "error": "could not move that card to the trash"}
    result = cabs_lib.move_package(folder, dest, _cabinet_root_of(folder))
    if not result.get("ok"):
        return result
    try:
        trash_rel = dest.resolve().relative_to(root.resolve()).as_posix()
    except (OSError, ValueError):
        trash_rel = dest.as_posix()
    return {"ok": True, "trash": trash_rel, "name": dest.name, "chips": result.get("chips") or 0}


def move_card(did: str, rel: str, to: str, make: str = "") -> dict[str, Any]:
    """Move a rosedoc package into another bin in this deck. Refuse if the name is taken."""
    if cabs_lib is None:
        return {"ok": False, "error": "cabinet library not available"}
    root = deck_root(did)
    if root is None:
        return {"ok": False, "error": "no such deck"}
    folder = card_folder(did, rel)
    if folder is None:
        return {"ok": False, "error": "not a rosedoc in this deck"}
    dest_bin = plain_folder(root, to)
    if dest_bin is None:
        return {"ok": False, "error": "that bin is not here"}
    if make:
        made = new_bin(did, to, make)
        if not made.get("ok"):
            return made
        dest_bin = plain_folder(root, str(made.get("rel") or ""))
        if dest_bin is None:
            return {"ok": False, "error": "could not make that bin"}
    dest = dest_bin / folder.name
    try:
        dest_r = dest.resolve()
        dest_r.relative_to(root.resolve())
        if dest_r.parent != dest_bin.resolve():
            return {"ok": False, "error": "that path is outside the deck"}
        if dest_r == folder.resolve():
            return {"ok": True, "rel": rel, "name": folder.name, "chips": 0, "same": True}
    except (OSError, ValueError):
        return {"ok": False, "error": "that path is outside the deck"}
    result = cabs_lib.move_package(folder, dest, _cabinet_root_of(folder))
    if not result.get("ok"):
        return result
    try:
        new_rel = dest.resolve().relative_to(root.resolve()).as_posix()
    except (OSError, ValueError):
        return {"ok": False, "error": "moved, but could not read the new path"}
    return {"ok": True, "rel": new_rel, "name": dest.name, "chips": result.get("chips") or 0}


def move_card_deck(did: str, rel: str, to_did: str, to: str, make: str = "") -> dict[str, Any]:
    """DBX_MOVEDECK 20261208: move a rosedoc package into a bin in ANOTHER deck.

    The whole .rosedoc folder moves (page, rosedoc.yaml crate, meta, cu-tags, notes/), so the
    crate id, fields, pins, threads and links stay; note chips get their doc: repointed.
    Both decks must sit under the same cabinet root, or note chips could not be repointed."""
    if cabs_lib is None:
        return {"ok": False, "error": "cabinet library not available"}
    if not to_did or to_did == did:
        return move_card(did, rel, to, make)
    root = deck_root(did)
    to_root = deck_root(to_did)
    if root is None or to_root is None:
        return {"ok": False, "error": "no such deck"}
    folder = card_folder(did, rel)
    if folder is None:
        return {"ok": False, "error": "not a rosedoc in this deck"}
    dest_bin = plain_folder(to_root, to)
    if dest_bin is None:
        return {"ok": False, "error": "that bin is not in the other deck"}
    src_cab = _cabinet_root_of(folder)
    dst_cab = _cabinet_root_of(dest_bin)
    def _same(a: Path | None, b: Path | None) -> bool:
        try:
            return (a is None and b is None) or (a is not None and b is not None and a.resolve() == b.resolve())
        except OSError:
            return False
    if not _same(src_cab, dst_cab):
        return {"ok": False, "error": "those decks live in different cabinets; the card's notes could not follow it"}
    if make:
        made = new_bin(to_did, to, make)
        if not made.get("ok"):
            return made
        dest_bin = plain_folder(to_root, str(made.get("rel") or ""))
        if dest_bin is None:
            return {"ok": False, "error": "could not make that bin"}
    dest = dest_bin / folder.name
    try:
        dest_r = dest.resolve()
        dest_r.relative_to(to_root.resolve())
        if dest_r.parent != dest_bin.resolve():
            return {"ok": False, "error": "that path is outside the deck"}
    except (OSError, ValueError):
        return {"ok": False, "error": "that path is outside the deck"}
    result = cabs_lib.move_package(folder, dest, src_cab)
    if not result.get("ok"):
        return result
    _XL_INDEX["at"] = 0.0
    try:
        new_rel = dest.resolve().relative_to(to_root.resolve()).as_posix()
    except (OSError, ValueError):
        return {"ok": False, "error": "moved, but could not read the new path"}
    return {"ok": True, "d": to_did, "rel": new_rel, "name": dest.name, "chips": result.get("chips") or 0,
            "from_d": did, "from": rel}


# ---------- crate links (DBX_XLINK 20261119) ----------
# Read-only. A crate links to another through a CU thread whose from/to is crate.<16 hex>, or inline in
# card text as ^crate.<hex>, [[crate.<hex>]] or [[Title]]. Nothing here writes; backlinks are computed.

XL_HEX = re.compile(r"^(?:crate\.)?([0-9A-Fa-f]{16})$")
XL_INLINE = re.compile(r"(?<![A-Za-z0-9._:/-])\^((?:crate\.)?[0-9A-Fa-f]{16})\b|\[\[\s*([^\[\]\n|]{1,200}?)\s*(?:\|[^\[\]\n]*)?\]\]")
# STEP4C 20261125: ![caption](crate.HEX) on a card is a picture embed, counted apart from mentions (a still's "used on").
XL_EMBED = re.compile(r"!\[[^\]\n]*\]\((?:crate\.)?([0-9A-Fa-f]{16})\)")
XL_HOUSES = ("io", "cu", "ab", "dx", "tps")
_XL_CARDS: dict[str, tuple[tuple, dict[str, Any]]] = {}
_XL_INDEX: dict[str, Any] = {"at": 0.0, "rows": []}
_XL_LOCK = threading.Lock()
XL_TTL = 4.0


def xl_norm(raw: Any) -> str:
    m = XL_HEX.match(str(raw or "").strip())
    return ("crate." + m.group(1).upper()) if m else ""


def _xl_mt(p: Path) -> int:
    try:
        return p.stat().st_mtime_ns
    except OSError:
        return 0


def _xl_card(folder: Path) -> dict[str, Any] | None:
    """One card's id, title, house, threads, inline refs and meta crate refs; re-read only when its files change."""
    key = (_xl_mt(folder / "rosedoc.yaml"), _xl_mt(folder / "file.md"), _xl_mt(folder / "cu-tags.yaml"),
           _xl_mt(folder / "meta.yaml"))
    hit = _XL_CARDS.get(str(folder))
    if hit is not None and hit[0] == key:
        return hit[1]
    crate = _crate_id_of(folder)
    if not crate:
        _XL_CARDS[str(folder)] = (key, {})
        return {}
    try:
        text = (folder / "file.md").read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        text = ""
    head, body = split_page(text)
    hd = flat_fields(head or "")
    house = str(hd.get("house") or "").strip().lower()
    refs: list[str] = []
    names: list[str] = []
    for m in XL_INLINE.finditer(body):
        if m.group(1):
            c = xl_norm(m.group(1))
            if c:
                refs.append(c)
        else:
            c = xl_norm(m.group(2))
            if c:
                refs.append(c)
            else:
                names.append(" ".join(m.group(2).split()).lower())
    embeds: list[str] = []
    for m in XL_EMBED.finditer(body):
        c = xl_norm(m.group(1))
        if c and c not in embeds:
            embeds.append(c)
    threads: list[dict[str, str]] = []
    if cabs_lib is not None:
        try:
            cu = cabs_lib.load_yaml(cabs_lib._read(folder / cabs_lib.CU)) or {}
            for t in cabs_lib._threads_out(cu if isinstance(cu, dict) else {}):
                threads.append({"from": t.get("from") or "", "rel": t.get("rel") or "", "to": t.get("to") or ""})
        except Exception:  # noqa: BLE001 - a bad cu file just has no links
            threads = []
    metas = _xl_meta_refs(folder, crate)
    rec = {"crate": crate, "title": hd.get("title") or folder.name[: -len(".rosedoc")],
           "house": house if house in XL_HOUSES else "", "refs": refs, "names": names, "threads": threads,
           "embeds": embeds, "metas": metas, "meta_links": _xl_meta_links(folder)}
    _XL_CARDS[str(folder)] = (key, rec)
    return rec


# DBX_METAINCOMING 20261126: a Cabinet meta value that is a crate id (crate.HEX, one per comma item) is a
# read-only reference. Collected here so the target card can list it; nothing is ever written for it.
def _xl_meta_refs(folder: Path, crate: str) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    if cabs_lib is None:
        return out
    try:
        meta = cabs_lib.load_yaml(cabs_lib._read(folder / cabs_lib.META)) or {}
        if not isinstance(meta, dict):
            return out
        for h in ("io", "cu", "ab", "dx"):
            for f in cabs_lib._fields_out(meta.get(h)):
                if f.get("type") != "input":
                    continue
                val = f.get("value")
                items = val if isinstance(val, list) else str(val if val is not None else "").split(",")
                label = str(f.get("label") or "")
                for it in items:
                    c = xl_norm(it)
                    if c and c != crate and not any(m["crate"] == c and m["label"] == label for m in out):
                        out.append({"crate": c, "label": label, "house": h})
    except Exception:  # noqa: BLE001 - a bad meta file just has no refs
        return []
    return out


# Explicit wiki links in Cabinet metadata: [[Title]] or [[Title|display text]]. Plain values are not links.
_LE_META_LINK = re.compile(r"\[\[\s*([^\[\]\n|]+?)\s*(?:\|[^\[\]\n]*)?\]\]")
_LE_THREAD_LINK = re.compile(r"^\[\[\s*([^\]|]+?)\s*(?:\|[^\]]*)?\]\]$")


def le_thread_word(end: Any) -> Any:
    """A thread can hold a red link as [[Title]]; its target is the title."""
    if not isinstance(end, str):
        return end
    m = _LE_THREAD_LINK.match(end.strip())
    return m.group(1).strip() if m else end


def _xl_meta_links(folder: Path) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    if cabs_lib is None:
        return out

    def walk(val: Any, house: str, label: str) -> None:
        if isinstance(val, str):
            for m in _LE_META_LINK.finditer(val):
                out.append({"target": " ".join(m.group(1).split()), "house": house, "label": label,
                            "link": m.group(0)})
        elif isinstance(val, list):
            for item in val:
                walk(item, house, label)

    try:
        meta = cabs_lib.load_yaml(cabs_lib._read(folder / cabs_lib.META)) or {}
        if isinstance(meta, dict):
            for h in ("io", "cu", "ab", "dx"):
                for f in cabs_lib._fields_out(meta.get(h)):
                    if f.get("type") in ("input", "textbox"):
                        walk(f.get("value"), h, str(f.get("label") or ""))
    except Exception:  # noqa: BLE001 - a bad meta file just has no links
        return []
    return out


def _xl_walk(root: Path, rel: str, out: list[tuple[str, Path]], depth: int = 0) -> None:
    if depth > 12:
        return
    try:
        kids = list(os.scandir(root))
    except OSError:
        return
    for k in kids:
        if k.name.startswith(("_", ".")):
            continue
        try:
            if not k.is_dir():
                continue
        except OSError:
            continue
        r = f"{rel}/{k.name}" if rel else k.name
        if k.name.lower().endswith(".rosedoc"):
            out.append((r, Path(k.path)))
        elif not k.name.lower().endswith(".dxe"):
            _xl_walk(Path(k.path), r, out, depth + 1)



def deck_label(row: dict[str, Any] | None) -> str:
    """Display name for the crate index and view_doc: title, else the folder name."""
    return deckmgr.display_name(row)


def _xl_stills() -> list[dict[str, Any]]:
    """Every packed still in her connections as a crate row, from the shared picture catalog (no walk here).

    A picture is not a card: no house, no threads, and its title is a name, not a key (see xlFind in app.js).
    """
    out: list[dict[str, Any]] = []
    try:
        rows = conn_lib.rows(CONNECTORS)
        offset = 0
        while offset < 20000:
            got = pic_lib.find("", rows=rows, kinds_on=["still"], limit=2000, offset=offset)
            faces = got.get("faces") or []
            for f in faces:
                if f.get("crate"):
                    out.append({"crate": f["crate"], "title": f.get("title") or f.get("name") or f["crate"], "house": "",
                                "kind": "still", "caption": f.get("caption") or "", "deck": f.get("connection") or "",
                                "deck_name": f.get("connection_name") or "", "path": f.get("rel") or "",
                                "threads": [], "refs": [], "names": [], "embeds": [], "metas": []})
            offset += len(faces)
            if not faces or offset >= int(got.get("total") or 0):
                break
    except Exception:  # noqa: BLE001 - no picture library or catalog, no stills; cards are unaffected
        return []
    return out


def crate_rows() -> list[dict[str, Any]]:
    with _XL_LOCK:
        if time.time() - _XL_INDEX["at"] < XL_TTL:
            return _XL_INDEX["rows"]
        rows: list[dict[str, Any]] = []
        seen: set[str] = set()
        for d in load_decks():
            root = deck_root(d.get("id", ""))
            if root is None:
                continue
            found: list[tuple[str, Path]] = []
            _xl_walk(root, "", found)
            for rel, folder in found:
                rec = _xl_card(folder)
                if not rec or not rec.get("crate"):
                    continue
                seen.add(str(folder))
                rows.append({**rec, "deck": d.get("id", ""), "deck_name": deck_label(d), "path": rel})
        have = {r["crate"] for r in rows}
        for s in _xl_stills():
            if s["crate"] not in have:  # a card that holds the same crate keeps it
                have.add(s["crate"])
                rows.append(s)
        for k in [k for k in _XL_CARDS if k not in seen]:
            _XL_CARDS.pop(k, None)
        _XL_INDEX.update(at=time.time(), rows=rows)
        return rows


def crate_index() -> dict[str, Any]:
    keep = ("crate", "title", "house", "deck", "deck_name", "path", "kind", "caption")  # kind/caption: stills only
    return {"ok": True, "crates": [{k: r[k] for k in keep if k in r} for r in crate_rows()]}


def crate_backlinks(crate: str) -> dict[str, Any]:
    want = xl_norm(crate)
    if not want:
        return {"ok": False, "error": "not a crate id"}
    rows = crate_rows()
    target = next((r for r in rows if r["crate"] == want), None)
    tname = " ".join(str(target["title"]).split()).lower() if target and target.get("kind") != "still" else ""
    out: list[dict[str, Any]] = []
    for r in rows:
        if r["crate"] == want:
            continue
        base = {"crate": r["crate"], "title": r["title"], "house": r["house"], "deck": r["deck"], "path": r["path"]}
        for t in r["threads"]:
            if xl_norm(t["to"]) == want:
                out.append({**base, "kind": "thread", "rel": t["rel"] or "is"})
            elif xl_norm(t["from"]) == want:
                out.append({**base, "kind": "thread", "rel": t["rel"] or "is", "reverse": True})
        if want in r["refs"] or (tname and tname in r["names"]):
            out.append({**base, "kind": "text", "rel": "mentions"})
        if want in r.get("embeds", ()):
            out.append({**base, "kind": "embed", "rel": "embeds"})
        for m in r.get("metas", ()):
            if m.get("crate") == want:
                out.append({**base, "kind": "meta", "rel": m.get("label") or "meta", "meta_house": m.get("house") or ""})
        if tname:  # DBX_SYMMETA 20261209 (DBX·R 3): a plain-word thread elsewhere that names this card's title
            for t in r["threads"]:
                f, to = str(t.get("from") or ""), str(t.get("to") or "")
                if xl_norm(f) or xl_norm(to):
                    continue
                if " ".join(f.split()).lower() == tname or " ".join(to.split()).lower() == tname:
                    out.append({**base, "kind": "word", "rel": t.get("rel") or "is", "from": f, "to": to})
    return {"ok": True, "crate": want, "links": out}


# ---------- wiki index (DBX_LUX 20261227) ----------
# Read-only. What each card carries (fields, pins, threads, stamps, a page excerpt) so the window can
# browse metadata like a wiki, and the same loose ends dbx.py loose-ends reports. Nothing here writes.
_WIKI_CARDS: dict[str, tuple[tuple, dict[str, Any]]] = {}
_WIKI_ID = re.compile(r"^(?:[a-z]+[-_.])?(?:id|ven|sku|key)$", re.I)
_WIKI_AKA = re.compile(r"^(?:aka|alias|aliases|also[-_ ]known[-_ ]as)$", re.I)


def _wiki_card(folder: Path) -> dict[str, Any]:
    key = (_xl_mt(folder / "file.md"), _xl_mt(folder / "cu-tags.yaml"), _xl_mt(folder / "meta.yaml"))
    hit = _WIKI_CARDS.get(str(folder))
    if hit is not None and hit[0] == key:
        return hit[1]
    fields: list[dict[str, str]] = []
    pins: list[str] = []
    stamps: list[dict[str, Any]] = []
    try:
        text = (folder / "file.md").read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        text = ""
    head, body = split_page(text)
    hd = flat_fields(head or "")
    for t in str(hd.get("tags") or "").split(","):
        t = t.strip().lstrip("#")
        if t and t not in pins:
            pins.append(t)
    lines = [ln.strip() for ln in body.splitlines() if ln.strip() and not ln.lstrip().startswith(("#", "{{", "!["))]
    excerpt = " ".join(lines)[:220]
    if cabs_lib is not None:
        try:
            meta = cabs_lib.load_yaml(cabs_lib._read(folder / cabs_lib.META)) or {}
            if isinstance(meta, dict):
                for h in ("io", "cu", "ab", "dx"):
                    for f in cabs_lib._fields_out(meta.get(h)):
                        if f.get("type") != "input" or not f.get("label"):
                            continue
                        val = f.get("value")
                        val = ", ".join(str(x) for x in val) if isinstance(val, list) else str(val if val is not None else "")
                        if val.strip():
                            fields.append({"house": h, "label": f["label"], "value": val[:400]})
                for t in cabs_lib._stamps_out(meta.get("tps")):
                    stamps.append({"title": t["title"], "at": t["at"], "grain": t["grain"]})
        except Exception:  # noqa: BLE001
            pass
        try:
            cu = cabs_lib.load_yaml(cabs_lib._read(folder / cabs_lib.CU)) or {}
            for t in cabs_lib._thoughts_out(cu if isinstance(cu, dict) else {}):
                if t["leaf"] not in pins:
                    pins.append(t["leaf"])
        except Exception:  # noqa: BLE001
            pass
    ids, aka = [], []
    for f in fields:
        lab = f["label"].strip()
        if _WIKI_ID.match(lab) and "," not in f["value"]:
            ids.append(f["value"].strip())
        if _WIKI_AKA.match(lab):
            aka.extend(x.strip() for x in f["value"].split(",") if x.strip())
    rec = {"fields": fields, "pins": pins, "stamps": stamps, "ids": ids, "aka": aka, "excerpt": excerpt}
    _WIKI_CARDS[str(folder)] = (key, rec)
    return rec


def _le_norm(s: Any) -> str:
    return " ".join(str(s or "").split()).lower()


def le_source(sources: Any) -> str:
    have = set(sources)
    if "thread" in have and "metadata" in have:
        return "both"
    return "metadata" if "metadata" in have else "thread"


def loose_ends(did: str = "") -> dict[str, Any]:
    """Same rule as dbx.py loose-ends: thread words and metadata links with no card; on 2+ cards, called for."""
    return loose_ends_for([did] if did else [])


def loose_ends_for(picks: list[str]) -> dict[str, Any]:
    rows = [r for r in crate_rows() if r.get("deck") and r.get("kind") != "still"]
    housed: set[str] = set()
    for r in rows:
        housed.add(_le_norm(r.get("title")))
        stem = Path(str(r.get("path") or "")).name
        stem = stem[:-8] if stem.endswith(".rosedoc") else stem
        housed.update((_le_norm(stem), _le_norm(stem.replace("-", " ").replace("_", " "))))
    words: dict[str, dict[str, Any]] = {}

    def add(r: dict[str, Any], end: Any, source: str, link: dict[str, str] | None = None) -> None:
        key = _le_norm(end)
        if not key or key in housed or key.startswith("crate.") or re.match(r"^\^?(?:crate\.)?[0-9A-Fa-f]{16}$", key):
            return
        w = words.setdefault(key, {"word": " ".join(str(end).split()), "cards": {}, "sources": []})
        if source not in w["sources"]:
            w["sources"].append(source)
        c = w["cards"].setdefault(r["crate"], {"crate": r["crate"], "title": r["title"], "deck": r["deck"],
                                               "deck_name": r["deck_name"], "sources": []})
        if source not in c["sources"]:
            c["sources"].append(source)
        if link is not None:
            detail = {"house": link["house"], "label": link["label"], "link": link["link"]}
            details = c.setdefault("metadata", [])
            if detail not in details:
                details.append(detail)

    for r in rows:
        if picks and r["deck"] not in picks:
            continue
        for t in r.get("threads") or []:
            for end in (t.get("from"), t.get("to")):
                add(r, le_thread_word(end), "thread")
        for link in r.get("meta_links") or []:
            add(r, link["target"], "metadata", link)
    out = [{"word": w["word"], "source": le_source(w["sources"]),
            "sources": [s for s in ("thread", "metadata") if s in w["sources"]],
            "cards": list(w["cards"].values())} for w in words.values()]
    called = sorted((w for w in out if len(w["cards"]) >= 2), key=lambda w: (-len(w["cards"]), w["word"].lower()))
    single = sorted((w for w in out if len(w["cards"]) < 2), key=lambda w: w["word"].lower())
    return {"ok": True, "called_for": called, "single": single}


def wiki_index(did: str = "") -> dict[str, Any]:
    root = deck_root(did) if did else None
    if root is None:
        return {"ok": False, "error": "no such deck, or its folder is not on this machine"}
    cards = []
    for r in crate_rows():
        if r.get("deck") != did or r.get("kind") == "still":
            continue
        rec = _wiki_card(root / r["path"])
        cards.append({"crate": r["crate"], "title": r["title"], "house": r["house"], "deck": did, "path": r["path"],
                      "threads": r.get("threads") or [], **rec})
    le = loose_ends(did)
    return {"ok": True, "deck": did, "cards": cards, "loose": {"called_for": le["called_for"], "single": le["single"]}}


# ---------- follow (DBX_FOLLOW 20261119) ----------
# store/view.yaml, three blocks plus an optional per-mindset map (DBX_MINDSET 20261120):
#   page:  where the open DATBOX window is (the page reports it; agents read it with `dbx.py here`)
#   focus: where an agent asked the window to go (the page follows when its Follow button is on)
#   last:  the last write an agent made (the page reloads that card if it is showing it)
#   mindsets: keyed by Surface mindset id; each slot is that mindset's last deck/bin/card.
#             page/focus/last stay global so agents still see the open window. A standalone
#             window (no mindset id) only updates page, as before.
# rev bumps on every focus/last change, never on page reports. Read from disk on every call so the
# server, dbx.py and a LAN instance all see the same file.

VIEW = STORE / "view.yaml"
VIEW_SCHEMA = "cc.dbx.view.v1"
VIEW_BLOCKS = {
    "page": ("deck", "bin", "card", "title", "crate", "editing", "at"),
    "focus": ("deck", "bin", "card", "title", "crate", "by", "at", "rev"),
    "last": ("deck", "card", "title", "crate", "what", "by", "at", "rev"),
}
VIEW_INTS = ("at", "rev")
VIEW_BEAT = 30  # seconds: an unchanged page report is rewritten at most this often
VIEW_MINDSET_KEYS = ("deck", "bin", "card", "title", "crate", "at")
VIEW_MINDSET_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,23}$")


def _mindset_id(raw: Any) -> str:
    """Surface profile ids are accounts.clean_name: lowercase, digits, dashes, max 24."""
    s = str(raw or "").strip().lower()
    return s if VIEW_MINDSET_ID.fullmatch(s) else ""


class _ViewLock:
    """Small cross-process lock (store/.view.lock, O_EXCL). A lock older than 10 s is stale."""

    def __init__(self) -> None:
        self.path = STORE / ".view.lock"
        self.fd = -1

    def __enter__(self) -> "_ViewLock":
        STORE.mkdir(parents=True, exist_ok=True)
        end = time.time() + 3.0
        while True:
            try:
                self.fd = os.open(str(self.path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                return self
            except FileExistsError:
                try:
                    if time.time() - self.path.stat().st_mtime > 10:
                        self.path.unlink()
                        continue
                except OSError:
                    pass
                if time.time() > end:
                    raise TimeoutError("view.yaml is busy; try again")
                time.sleep(0.05)

    def __exit__(self, *exc: Any) -> None:
        try:
            os.close(self.fd)
        except OSError:
            pass
        try:
            self.path.unlink()
        except OSError:
            pass


def _view_cast(key: str, raw: str) -> Any:
    if key in VIEW_INTS:
        try:
            return int(raw)
        except ValueError:
            return 0
    if key == "editing":
        return raw in ("true", "1", "yes")
    return raw


def read_view() -> dict[str, Any]:
    out: dict[str, Any] = {"rev": 0, "page": {}, "focus": {}, "last": {}, "mindsets": {}}
    try:
        text = VIEW.read_text(encoding="utf-8-sig")
    except OSError:
        return out
    block = ""
    mid = ""
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#") or ":" not in line:
            continue
        k, v = line.split(":", 1)
        if not line.startswith((" ", "\t")):
            block = ""
            mid = ""
            k = k.strip()
            if k in VIEW_BLOCKS and not v.strip():
                block = k
            elif k == "mindsets" and not v.strip():
                block = "mindsets"
            elif k == "rev":
                out["rev"] = _view_cast("rev", _val(v))
            continue
        if block == "mindsets":
            indent = len(line) - len(line.lstrip(" \t"))
            key = k.strip()
            if indent <= 2 and not v.strip():
                mid = _mindset_id(key)
                if mid:
                    out["mindsets"].setdefault(mid, {})
                else:
                    mid = ""
            elif mid and key in VIEW_MINDSET_KEYS:
                out["mindsets"][mid][key] = _view_cast(key, _val(v))
            continue
        if block:
            k = k.strip()
            if k in VIEW_BLOCKS[block]:
                out[block][k] = _view_cast(k, _val(v))
    return out


def _write_view(v: dict[str, Any]) -> None:
    lines = ["schema: " + VIEW_SCHEMA, "rev: " + str(int(v.get("rev") or 0))]
    for block, keys in VIEW_BLOCKS.items():
        row = v.get(block) or {}
        lines.append(block + ":")
        for k in keys:
            if k not in row:
                continue
            val = row[k]
            if isinstance(val, bool):
                lines.append(f"  {k}: " + ("true" if val else "false"))
            elif k in VIEW_INTS:
                lines.append(f"  {k}: " + str(int(val or 0)))
            else:
                lines.append(f"  {k}: " + json.dumps(" ".join(str(val or "").split())[:300], ensure_ascii=False))
    minds = v.get("mindsets") or {}
    ids = sorted(i for i in minds if _mindset_id(i) and any(k in (minds[i] or {}) for k in VIEW_MINDSET_KEYS))
    if ids:
        lines.append("mindsets:")
        for mid in ids:
            row = minds[mid] or {}
            lines.append(f"  {mid}:")
            for k in VIEW_MINDSET_KEYS:
                if k not in row:
                    continue
                val = row[k]
                if k in VIEW_INTS:
                    lines.append(f"    {k}: " + str(int(val or 0)))
                else:
                    lines.append(f"    {k}: " + json.dumps(" ".join(str(val or "").split())[:300], ensure_ascii=False))
    STORE.mkdir(parents=True, exist_ok=True)
    atomic_write(VIEW, "\n".join(lines) + "\n")


def view_doc() -> dict[str, Any]:
    v = read_view()
    names = {d.get("id", ""): deck_label(d) for d in load_decks()}
    now = int(time.time())
    for b in ("page", "focus", "last"):
        row = v.get(b) or {}
        if row.get("deck"):
            row["deck_name"] = names.get(row["deck"], "")
        if row.get("at"):
            row["age_s"] = max(0, now - int(row["at"]))
    for mid, row in (v.get("mindsets") or {}).items():
        if row.get("deck"):
            row["deck_name"] = names.get(row["deck"], "")
        if row.get("at"):
            row["age_s"] = max(0, now - int(row["at"]))
    return {"ok": True, **v}


def _place(did: str, rel: str) -> dict[str, Any]:
    """deck + rel (a card or a bin) -> the view fields, or an error."""
    root = deck_root(did)
    if root is None:
        return {"ok": False, "error": "no such deck, or its folder is not on this machine"}
    rel = binmgr.resolve_rel(root, binmgr.posix_rel(rel))
    if rel and rel.lower().endswith(MD_SUFFIXES):  # DBX_MDEDIT: a loose .md file is a place too
        f = md_file(did, rel)
        if f is None:
            return {"ok": False, "error": "not a markdown file in this deck"}
        return {"ok": True, "deck": did, "bin": "/".join(rel.split("/")[:-1]), "card": rel,
                "title": f.name, "crate": ""}
    if rel and rel.lower().endswith(".rosedoc"):
        folder = card_folder(did, rel)
        if folder is None:
            return {"ok": False, "error": "not a rosedoc in this deck"}
        return {"ok": True, "deck": did, "bin": "/".join(rel.split("/")[:-1]), "card": rel,
                "title": card_title(folder), "crate": _crate_id_of(folder)}
    if plain_folder(root, rel) is None:
        return {"ok": False, "error": "not a bin"}
    return {"ok": True, "deck": did, "bin": rel, "card": "", "title": "", "crate": ""}


def set_here(body: dict[str, Any]) -> dict[str, Any]:
    """The open window reports where it is. Cheap: rewrites the file only on change or every VIEW_BEAT s.
    If body includes a valid Surface mindset id, that mindset's saved deck/bin/card is updated too."""
    did = str(body.get("d") or "")
    page = {"deck": did, "bin": "/".join(x for x in str(body.get("bin") or "").split("/") if x),
            "card": "/".join(x for x in str(body.get("card") or "").split("/") if x),
            "title": " ".join(str(body.get("title") or "").split())[:200],
            "crate": xl_norm(body.get("crate")) if body.get("crate") else "",
            "editing": bool(body.get("editing"))}
    mid = _mindset_id(body.get("mindset") or body.get("m") or "")
    now = int(time.time())
    with LOCK, _ViewLock():
        v = read_view()
        old = v.get("page") or {}
        same = all(old.get(k, "" if k != "editing" else False) == page[k] for k in page)
        mind_same = True
        if mid:
            saved = (v.get("mindsets") or {}).get(mid) or {}
            slot = {k: page[k] for k in ("deck", "bin", "card", "title", "crate")}
            mind_same = all(saved.get(k, "") == slot[k] for k in slot)
        if not same or not mind_same or now - int(old.get("at") or 0) >= VIEW_BEAT:
            page["at"] = now
            v["page"] = page
            if mid:
                slot = {k: page[k] for k in ("deck", "bin", "card", "title", "crate")}
                slot["at"] = now
                v.setdefault("mindsets", {})[mid] = slot
            _write_view(v)
    return view_doc()


def set_focus(did: str, rel: str, by: str) -> dict[str, Any]:
    """An agent points the window at a card or bin. Followed only when the window's Follow is on."""
    got = _place(did, rel)
    if not got.get("ok"):
        return got
    with LOCK, _ViewLock():
        v = read_view()
        v["rev"] = int(v.get("rev") or 0) + 1
        v["focus"] = {k: got[k] for k in ("deck", "bin", "card", "title", "crate")}
        v["focus"].update(by=" ".join(str(by or "agent").split())[:48], at=int(time.time()), rev=v["rev"])
        _write_view(v)
    return view_doc()


def note_write(did: str, rel: str, what: str, by: str, check: bool = True) -> None:
    """Record an agent write in last: (bumps rev) so an open window showing that card reloads it.
    check=False is for a card that is no longer there (trashed): the path is recorded as given."""
    got = _place(did, rel) if check else {"ok": True, "deck": did, "card": rel, "title": "", "crate": ""}
    if not got.get("ok"):
        return
    with LOCK, _ViewLock():
        v = read_view()
        v["rev"] = int(v.get("rev") or 0) + 1
        v["last"] = {k: got[k] for k in ("deck", "card", "title", "crate")}
        v["last"].update(what=" ".join(str(what or "").split())[:80],
                         by=" ".join(str(by or "agent").split())[:48], at=int(time.time()), rev=v["rev"])
        _write_view(v)


# ---------- http ----------

class Handler(BaseHTTPRequestHandler):
    server_version = "DATBOX/1"

    def log_message(self, fmt: str, *args: Any) -> None:
        pass

    def _json(self, code: int, doc: dict[str, Any]) -> None:
        raw = json.dumps(doc, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _q(self) -> dict[str, str]:
        return {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}

    def _locked(self) -> bool:
        if not LAN_FILE or self.client_address[0] in ("127.0.0.1", "::1"):
            return False
        if not LAN_PASS:
            self.send_error(403)
            return True
        # DBX_POCKET 20261128: iOS may fetch the home-screen icon without the cookie.
        # Only the static icon files are opened; the page, scripts, manifest and APIs stay locked.
        path = urlparse(self.path).path
        if self.command in ("GET", "HEAD") and pocket.is_public_icon(path):
            return False
        return not lan_gate.gate(self, LAN_PASS, "dbx_lan", "DATBOX")

    def do_GET(self) -> None:
        if self._locked():
            return
        path, q = urlparse(self.path).path, self._q()
        try:
            if path in STATIC:
                f = HERE / STATIC[path]
                raw = f.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", (mimetypes.guess_type(f.name)[0] or "text/plain") + "; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.wfile.write(raw)
                return
            if path == "/pocket" or path.startswith("/pocket/"):  # DBX_POCKET 20261128: the phone's portrait page
                code, ctype, raw, cache = pocket.static(path)
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", cache)
                self.end_headers()
                self.wfile.write(raw)
                return
            if path == "/api/pocket/find":
                return self._json(*pocket.find(q.get("q", ""), q.get("limit", "30")))
            if path == "/api/pocket/last":  # DBX_POCKET 20261128: last saved cards, all visible decks, by max page/cabinet mtime
                return self._json(*pocket.last_saved(q.get("limit", "20"), q.get("offset", "0")))
            if path == "/api/health":
                return self._json(200, {"ok": True, "sku": SKU, "service": "datbox"})
            if path == "/api/decks":
                all_flag = (q.get("all") or "").lower() in ("1", "true", "yes")
                counts = (q.get("counts") or "").lower() in ("1", "true", "yes")
                r = deckmgr.list_decks(include_hidden=all_flag, counts=counts)
                r["home"] = str(decks_home())
                return self._json(200, r)
            if path == "/api/connectors":
                return self._json(200, {"ok": True, "connectors": connectors()})
            if path == "/api/picture":
                got = picture_bytes(q.get("crate", ""))
                if len(got) == 2:
                    return self._json(got[0], got[1])
                code, ctype, raw = got
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.wfile.write(raw)
                return
            if path == "/api/picture-look":  # STEP4D: title, caption, tags and facts of a picture, for the quiet look
                return self._json(*picture_look(q.get("crate", "")))
            if path == "/api/browse":
                r = browse(q.get("c", ""), q.get("p", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/list":
                r = list_bin(q.get("d", ""), q.get("p", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path in ("/api/bins", "/api/bin-tree"):
                r = list_bins(q.get("d", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/bin-link":  # DBX_BINMGR: File Cabinet connector, if any
                r = binmgr.connector_of(q.get("d", ""), q.get("p", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/crate":  # DBX_LEDGER 20261022
                return self._json(200, read_crate(q.get("d", ""), q.get("p", "")))
            if path == "/api/card":
                r = read_card(q.get("d", ""), q.get("p", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/md":  # DBX_MDEDIT 20261119
                r = read_md(q.get("d", ""), q.get("p", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/suggest":  # WWW_HOUSES 20261213
                return self._json(200, cab_suggest())
            if path == "/api/crate-index":  # DBX_XLINK 20261119
                return self._json(200, crate_index())
            if path == "/api/wiki":  # DBX_LUX 20261227: read-only wiki index for one deck
                r = wiki_index(q.get("d", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/loose-ends":
                return self._json(200, loose_ends(q.get("d", "")))
            if path == "/api/backlinks":
                r = crate_backlinks(q.get("crate", ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/templates":  # DBX_TPL 20261208
                return self._json(200, tplmgr.listing())
            if path == "/api/view":  # DBX_FOLLOW 20261119
                return self._json(200, view_doc())
            return self._json(404, {"ok": False, "error": "not here"})
        except Exception as e:  # noqa: BLE001
            return self._json(500, {"ok": False, "error": type(e).__name__})

    def do_POST(self) -> None:
        if self._locked():
            return
        path = urlparse(self.path).path
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_TEXT + 65536:
                return self._json(413, {"ok": False, "error": "too large"})
            body = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._json(400, {"ok": False, "error": "bad request"})
        try:
            if path == "/api/decks":
                r = add_deck(body)
                return self._json(200 if r["ok"] else 400, r)
            if path in ("/api/save", "/api/cabinets", "/api/new-card", "/api/new-from-template", "/api/delete-card", "/api/move-card", "/api/move-card-deck",
                        "/api/title-bin", "/api/rename-bin", "/api/move-bin", "/api/delete-bin", "/api/order-bins",
                        "/api/title-deck", "/api/rename-deck", "/api/order-decks", "/api/hide-deck", "/api/delete-deck"):
                _XL_INDEX["at"] = 0.0  # DBX_XLINK: this server just wrote; next index/backlinks re-walks
            if path == "/api/pocket/capture":  # DBX_POCKET 20261128: one call, a new card, first line is the title
                return self._json(*pocket.capture(body))
            if path == "/api/here":  # DBX_FOLLOW 20261119: the open window says where it is
                try:
                    return self._json(200, set_here(body))
                except TimeoutError as e:
                    return self._json(503, {"ok": False, "error": str(e)})
            if path == "/api/view":  # an agent asks the window to go somewhere
                try:
                    r = set_focus(str(body.get("d") or ""), str(body.get("p") or ""), str(body.get("by") or "agent"))
                except TimeoutError as e:
                    return self._json(503, {"ok": False, "error": str(e)})
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/save":
                return self._json(*save_card(body))
            if path == "/api/md-save":  # DBX_MDEDIT 20261119
                return self._json(*save_md(body))
            if path == "/api/cabinets":
                return self._json(*save_cabinets(body))
            if path == "/api/cab-note":
                return self._json(*save_cab_note(body))
            if path == "/api/new-bin":
                r = new_bin(str(body.get("d") or ""), str(body.get("p") or ""), str(body.get("name") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/new-card":
                r = new_card(str(body.get("d") or ""), str(body.get("p") or ""), str(body.get("name") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/new-from-template":  # DBX_TPL 20261208
                r = tplmgr.new_from_template(body)
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/delete-card":
                r = delete_card(str(body.get("d") or ""), str(body.get("p") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/move-card":
                r = move_card(str(body.get("d") or ""), str(body.get("p") or ""),
                              str(body.get("to") or ""), str(body.get("make") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/move-card-deck":  # DBX_MOVEDECK 20261208
                r = move_card_deck(str(body.get("d") or ""), str(body.get("p") or ""), str(body.get("to_d") or ""),
                                   str(body.get("to") or ""), str(body.get("make") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/title-bin":  # DBX_BINMGR 20261122
                r = binmgr.title_bin(str(body.get("d") or ""), str(body.get("p") or ""), str(body.get("title") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/rename-bin":
                r = binmgr.rename_bin(str(body.get("d") or ""), str(body.get("p") or ""), str(body.get("name") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/move-bin":
                r = binmgr.move_bin(str(body.get("d") or ""), str(body.get("p") or ""),
                                    str(body.get("to") or ""), str(body.get("make") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/delete-bin":
                r = binmgr.delete_bin(str(body.get("d") or ""), str(body.get("p") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/order-bins":
                names = body.get("names") if isinstance(body.get("names"), list) else []
                r = binmgr.order_bins(str(body.get("d") or ""), str(body.get("p") or ""), [str(n) for n in names])
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/title-deck":  # DBX_DECKMGR 20261122
                r = deckmgr.title_deck(str(body.get("d") or ""), str(body.get("title") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/rename-deck":
                r = deckmgr.rename_deck(str(body.get("d") or ""), str(body.get("name") or ""))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/order-decks":
                ids = body.get("ids") if isinstance(body.get("ids"), list) else []
                r = deckmgr.order_decks([str(i) for i in ids])
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/hide-deck":
                hidden = body.get("hidden", True)
                if isinstance(hidden, str):
                    hidden = hidden.lower() in ("1", "true", "yes", "on")
                r = deckmgr.hide_deck(str(body.get("d") or ""), bool(hidden))
                return self._json(200 if r["ok"] else 400, r)
            if path == "/api/delete-deck":
                r = deckmgr.delete_deck(str(body.get("d") or ""))
                return self._json(200 if r["ok"] else 400, r)
            return self._json(404, {"ok": False, "error": "not here"})
        except Exception as e:  # noqa: BLE001
            return self._json(500, {"ok": False, "error": type(e).__name__})


LOOPBACK_HOSTS = ("127.0.0.1", "localhost", "::1")


def bind_refusal(host: str, lan_pass: str) -> str:
    """Why this server must not bind `host`, or "" when it may. Anything but loopback needs the LAN passphrase."""
    if host in LOOPBACK_HOSTS:
        return ""
    if not lan_pass:
        return (f"DATBOX: refusing to bind {host} without a LAN passphrase "
                "(set DBX_LAN_FILE to a *.local file with SURFACE_LAN_PASS=)")
    return ""


def main() -> None:
    why = bind_refusal(HOST, LAN_PASS)
    if why:
        print(why, file=sys.stderr, flush=True)
        raise SystemExit(2)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    lan = "LAN gate on" if HOST not in LOOPBACK_HOSTS else "loopback"
    print(f"DATBOX - {SKU} - http://{HOST}:{PORT}/ ({lan})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
