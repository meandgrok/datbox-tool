# DBX_DECKMGR 20261122: deck titles, folder rename, hide, order, recoverable trash.
# Titles, order and hidden live on each row in store/decks.yaml (schema cc.dbx.decks.v1).
# The deck id never changes. A real folder rename updates path: and keeps
# store/deck-aliases.yaml so old absolute paths still resolve. Hide is a flag
# only ? the folder is not moved. Trash goes to <parent>/_trash/<stamp>/...,
# never a hard delete. If a folder rename cannot be done safely (for example
# the folder is a File Cabinet connector root), only a title change is offered.
from __future__ import annotations

import json
import os
import re
import shutil
import time
from pathlib import Path
from typing import Any

ALIAS_SCHEMA = "cc.dbx.deck-aliases.v1"
TRASH_SCHEMA = "cc.dbx.deck-trash.v1"
NAME_RE = re.compile(r'[\\/<>:"|?*\x00-\x1f]')


def _S():
    import server as S
    return S


def _ok(**kw: Any) -> dict[str, Any]:
    return {"ok": True, **kw}


def _err(msg: str, **kw: Any) -> dict[str, Any]:
    return {"ok": False, "error": msg, **kw}


def _truthy(v: Any) -> bool:
    if v is True or v == 1:
        return True
    return str(v or "").strip().lower() in ("true", "yes", "1", "on")


def _norm(path: Path | str) -> str:
    S = _S()
    try:
        return S._norm(Path(path))
    except Exception:
        return os.path.normcase(os.path.normpath(str(path)))


def _is_same(a: Path | str, b: Path | str) -> bool:
    S = _S()
    try:
        return S._is_same(Path(a), Path(b))
    except Exception:
        return _norm(a) == _norm(b)


def folder_name_ok(name: str) -> str:
    name = " ".join(str(name or "").split()).strip()
    if not name:
        return ""
    if name in (".", "..") or name.startswith((".", "_")):
        return ""
    if NAME_RE.search(name) or name.endswith("."):
        return ""
    if len(name) > 80:
        return ""
    return name


def is_hidden_row(row: dict[str, Any] | None) -> bool:
    return _truthy((row or {}).get("hidden"))


def display_name(row: dict[str, Any] | None) -> str:
    row = row or {}
    return str(row.get("title") or row.get("name") or "").strip()


def row_of(did: str) -> dict[str, Any] | None:
    did = str(did or "").strip()
    if not did:
        return None
    for r in _S().load_decks():
        if r.get("id") == did:
            return dict(r)
    return None


def count_deck(root: Path) -> dict[str, int]:
    """Visible bins and rosedoc cards under a deck root. Read-only."""
    S = _S()
    bins = 0
    cards = 0

    def walk(folder: Path) -> None:
        nonlocal bins, cards
        try:
            kids = list(folder.iterdir())
        except OSError:
            return
        for child in kids:
            if not S.visible(child) or not child.is_dir():
                continue
            if S.is_rosedoc(child):
                cards += 1
            elif not S.is_dxe(child):
                bins += 1
                walk(child)

    if root is not None and root.is_dir():
        walk(root)
    return {"bins": bins, "cards": cards}


def present(row: dict[str, Any], *, counts: bool = False) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": row.get("id") or "",
        "name": row.get("name") or "",
        "path": row.get("path") or "",
        "title": str(row.get("title") or "").strip(),
        "hidden": is_hidden_row(row),
    }
    if row.get("order") not in (None, ""):
        try:
            out["order"] = int(row["order"])
        except (TypeError, ValueError):
            pass
    if row.get("connector"):
        out["connector"] = row["connector"]
    if row.get("templates"):
        out["templates"] = row["templates"]
    if counts:
        p = Path(out["path"]) if out["path"] else None
        if p is not None and p.is_absolute() and p.is_dir():
            out.update(count_deck(p))
        else:
            out["bins"] = 0
            out["cards"] = 0
    return out


def list_decks(*, include_hidden: bool = False, counts: bool = False) -> dict[str, Any]:
    rows = _S().load_decks()
    presented = [present(r, counts=counts) for r in rows]
    hidden_n = sum(1 for r in presented if r.get("hidden"))
    if not include_hidden:
        presented = [r for r in presented if not r.get("hidden")]
    return _ok(decks=presented, hidden=hidden_n, home=str(_S().decks_home()))


def _write_rows(rows: list[dict[str, Any]]) -> None:
    _S().save_decks(rows)


def _update_row(did: str, **fields: Any) -> dict[str, Any]:
    S = _S()
    with S.LOCK:
        rows = S.load_decks()
        hit = None
        for r in rows:
            if r.get("id") == did:
                hit = r
                break
        if hit is None:
            return _err("no such deck")
        for k, v in fields.items():
            if v is None:
                hit.pop(k, None)
            else:
                hit[k] = v
        _write_rows(rows)
    return _ok(**present(hit))


def title_deck(did: str, title: str) -> dict[str, Any]:
    if row_of(did) is None:
        return _err("no such deck")
    title = " ".join(str(title or "").split())[:80]
    r = _update_row(did, title=title if title else None)
    if r.get("ok"):
        r["title"] = title
    return r


def hide_deck(did: str, hidden: bool = True) -> dict[str, Any]:
    if row_of(did) is None:
        return _err("no such deck")
    r = _update_row(did, hidden=True if hidden else None)
    if r.get("ok"):
        r["hidden"] = bool(hidden)
    return r


def order_decks(ids: list[str]) -> dict[str, Any]:
    S = _S()
    want = [str(i) for i in (ids or []) if str(i)]
    seen: set[str] = set()
    ordered: list[str] = []
    for i in want:
        if i in seen:
            continue
        seen.add(i)
        ordered.append(i)
    with S.LOCK:
        rows = S.load_decks()
        by = {r.get("id"): r for r in rows if r.get("id")}
        missing = [i for i in ordered if i not in by]
        if missing:
            return _err("no such deck")
        rest = [r for r in rows if r.get("id") not in seen]
        new_rows = [by[i] for i in ordered] + rest
        for n, r in enumerate(new_rows):
            r["order"] = n
        _write_rows(new_rows)
    return list_decks(include_hidden=True, counts=False)


# ---------- aliases (old absolute paths) ----------

def _alias_path() -> Path:
    return _S().STORE / "deck-aliases.yaml"


def _read_aliases() -> list[dict[str, str]]:
    path = _alias_path()
    if not path.is_file():
        return []
    return _S().read_rows(path, "aliases")


def _write_aliases(rows: list[dict[str, str]]) -> None:
    out = ["schema: " + ALIAS_SCHEMA, "aliases:"]
    for r in rows:
        first = True
        for k in ("from", "to", "id"):
            if not r.get(k):
                continue
            out.append(("- " if first else "  ") + k + ": " + json.dumps(r[k], ensure_ascii=False))
            first = False
    _S().atomic_write(_alias_path(), "\n".join(out) + "\n")


def remember_alias(old: Path, new: Path, did: str) -> None:
    rows = _read_aliases()
    src = str(old)
    dest = str(new)
    # rewrite anything that already pointed at the old path, and chain
    for r in rows:
        if _is_same(r.get("to") or "", old) or _is_same(r.get("from") or "", old):
            r["to"] = dest
        if r.get("id") == did and _is_same(r.get("from") or "", old):
            r["to"] = dest
    if not any(_is_same(r.get("from") or "", old) for r in rows):
        rows.append({"from": src, "to": dest, "id": did})
    _write_aliases(rows)


def resolve_deck_path(path: str | Path) -> Path:
    """Follow store/deck-aliases.yaml if this absolute path was renamed."""
    cur = Path(path)
    aliases = _read_aliases()
    if not aliases:
        return cur
    seen: set[str] = set()
    for _ in range(8):
        key = _norm(cur)
        if key in seen:
            break
        seen.add(key)
        hit = next((r for r in aliases if r.get("from") and _is_same(r["from"], cur)), None)
        if not hit:
            break
        cur = Path(hit["to"])
    return cur


def _connector_at(folder: Path) -> dict[str, str] | None:
    S = _S()
    for c in S.connectors():
        raw = c.get("path") or ""
        if not raw:
            continue
        try:
            if _is_same(Path(raw), folder):
                return c
        except Exception:
            continue
    return None


def _clear_xindex() -> None:
    S = _S()
    try:
        S._XL_INDEX["at"] = 0.0
    except Exception:
        pass


def rename_deck(did: str, name: str) -> dict[str, Any]:
    """Rename the deck folder on disk. Id stays. Title/name stay unless empty."""
    row = row_of(did)
    if row is None:
        return _err("no such deck")
    slug = folder_name_ok(name)
    if not slug:
        return _err("that is not a good folder name")
    raw = row.get("path") or ""
    folder = Path(raw) if raw else None
    if folder is None or not folder.is_absolute() or not folder.is_dir():
        return _err("that deck's folder is not on this machine", title_only=True)
    if folder.name == slug:
        return _ok(id=did, path=str(folder), name=row.get("name") or "", title=row.get("title") or "", unchanged=True)
    dest = folder.parent / slug
    import binmgr as B
    case_only = B._case_only_rename(folder, dest)
    if not case_only and dest.exists():
        return _err("a folder with that name is already there", title_only=True)
    conn = _connector_at(folder)
    if conn is not None:
        return _err(
            "that deck folder is a File Cabinet connector, so the folder was left in place. Set a display title instead.",
            title_only=True,
        )
    S = _S()
    err = None
    try:
        # refuse if the dest would be illegal as a new deck path, but skip the
        # "already a deck" check on the current folder itself.
        others = [r for r in S.load_decks() if r.get("id") != did]
        if hasattr(S, "_deck_path_error"):
            err = S._deck_path_error(dest, others)
    except Exception:
        err = None
    if err:
        return _err(err, title_only=True)
    moved = B._move_tree(folder, dest)
    if not moved.get("ok"):
        msg = moved.get("error") or "could not rename the folder"
        if "already" in msg:
            msg = "a folder with that name is already there"
        return _err(msg, title_only=True)
    dest = moved["to_abs"]
    if not dest.is_dir():
        return _err("the folder did not arrive at its new name", title_only=True)
    remember_alias(folder, dest, did)
    r = _update_row(did, path=str(dest))
    _clear_xindex()
    if not r.get("ok"):
        return r
    r["from"] = str(folder)
    r["path"] = str(dest)
    r["views"] = "ids-unchanged"
    r["note"] = "deck id, view.yaml, Surface seats and crate links stay on the id; old folder paths are aliased"
    return r


def _trash_record_path() -> Path:
    return _S().STORE / "deck-trash.yaml"


def _read_trash() -> list[dict[str, str]]:
    path = _trash_record_path()
    if not path.is_file():
        return []
    return _S().read_rows(path, "items")


def _write_trash(rows: list[dict[str, str]]) -> None:
    out = ["schema: " + TRASH_SCHEMA, "items:"]
    for r in rows:
        first = True
        for k in ("id", "name", "title", "from", "path", "at"):
            if not r.get(k):
                continue
            out.append(("- " if first else "  ") + k + ": " + json.dumps(r[k], ensure_ascii=False))
            first = False
    _S().atomic_write(_trash_record_path(), "\n".join(out) + "\n")


def _trash_dest(folder: Path) -> Path:
    ts = time.strftime("%Y%m%d-%H%M%S")
    dest = folder.parent / "_trash" / ts / folder.name
    n = 2
    while dest.exists():
        dest = folder.parent / "_trash" / f"{ts}-{n}" / folder.name
        n += 1
    return dest


def delete_deck(did: str) -> dict[str, Any]:
    """Move the deck folder to a recoverable trash and drop it from the registry."""
    row = row_of(did)
    if row is None:
        return _err("no such deck")
    raw = row.get("path") or ""
    folder = Path(raw) if raw else None
    if folder is None or not folder.is_absolute() or not folder.is_dir():
        return _err("that deck's folder is not on this machine")
    conn = _connector_at(folder)
    if conn is not None:
        return _err(
            "that deck folder is a File Cabinet connector, so it was left in place. Hide it instead if you want it off the switcher."
        )
    dest = _trash_dest(folder)
    try:
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(folder), str(dest))
    except OSError as e:
        return _err("could not move that deck to the trash: " + str(e))
    if not dest.is_dir() or folder.exists():
        return _err("the folder did not move to the trash")
    remember_alias(folder, dest, did)
    rec = {
        "id": did,
        "name": row.get("name") or "",
        "title": row.get("title") or "",
        "from": str(folder),
        "path": str(dest),
        "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
    }
    S = _S()
    with S.LOCK:
        rows = [r for r in S.load_decks() if r.get("id") != did]
        _write_rows(rows)
        trash_rows = _read_trash()
        trash_rows.append(rec)
        _write_trash(trash_rows)
    _clear_xindex()
    return _ok(id=did, trash=str(dest), from_path=str(folder), name=row.get("name") or "")
