# DBX_BINMGR 20261122: bin titles, folder rename, move, trash, aliases.
# Titles live in each folder's bin.yaml (already documented in AGENTS.md for order:).
# A real rename updates view.yaml paths and keeps hidden _aliases.yaml so old
# paths still resolve. Trash goes to _trash/<stamp>/..., never a hard delete.
from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import time
from pathlib import Path
from typing import Any

BIN_SCHEMA = "cc.dbx.bin.v1"
ALIAS_SCHEMA = "cc.dbx.aliases.v1"
ALIAS_NAME = "_aliases.yaml"
BIN_FILE = "bin.yaml"
NAME_RE = re.compile(r'[\\/<>:"|?*\x00-\x1f]')


def _S():
    import server as S
    return S


def posix_rel(rel: str) -> str:
    return "/".join(x for x in str(rel or "").replace("\\", "/").split("/") if x)


def _ok(**kw: Any) -> dict[str, Any]:
    return {"ok": True, **kw}


def _err(msg: str) -> dict[str, Any]:
    return {"ok": False, "error": msg}


def bin_folder(did: str, rel: str, *, resolve: bool = True) -> tuple[Path | None, Path | None, str]:
    """Return (deck root, folder, resolved rel) or (None/None, rel) on failure."""
    S = _S()
    root = S.deck_root(did)
    if root is None:
        return None, None, rel
    rel = posix_rel(rel)
    if resolve:
        rel = resolve_rel(root, rel)
    folder = S.plain_folder(root, rel)
    return root, folder, rel


def load_aliases(root: Path) -> list[dict[str, str]]:
    S = _S()
    rows = S.read_rows(root / ALIAS_NAME, "aliases")
    out: list[dict[str, str]] = []
    for r in rows:
        frm = posix_rel(r.get("from") or "")
        to = posix_rel(r.get("to") or "")
        if frm and to and frm != to:
            out.append({"from": frm, "to": to})
    return out


def resolve_rel(root: Path, rel: str) -> str:
    rel = posix_rel(rel)
    if not rel:
        return ""
    aliases = load_aliases(root)
    if not aliases:
        return rel
    seen: set[str] = set()
    for _ in range(32):
        if rel in seen:
            break
        seen.add(rel)
        hit: tuple[str, str] | None = None
        for row in aliases:
            frm, to = row["from"], row["to"]
            if rel == frm or rel.startswith(frm + "/"):
                if hit is None or len(frm) > len(hit[0]):
                    hit = (frm, to)
        if not hit:
            break
        frm, to = hit
        rel = to + rel[len(frm):]
    return rel


def remember_alias(root: Path, frm: str, to: str) -> None:
    S = _S()
    frm, to = posix_rel(frm), posix_rel(to)
    if not frm or not to or frm == to:
        return
    rows = load_aliases(root)
    next_rows: list[dict[str, str]] = []
    seen_from: set[str] = set()
    # Rewrite existing targets that pointed at the old path, then add from -> to.
    def rewrite(val: str) -> str:
        if val == frm or val.startswith(frm + "/"):
            return to + val[len(frm):]
        return val

    for row in rows:
        src = posix_rel(row["from"])
        dst = rewrite(posix_rel(row["to"]))
        if src == to or src == dst:
            continue
        next_rows.append({"from": src, "to": dst})
        seen_from.add(src)
    if frm not in seen_from:
        next_rows.append({"from": frm, "to": to})
    lines = [f"schema: {ALIAS_SCHEMA}", "aliases:"]
    for row in next_rows:
        lines.append("- from: " + json.dumps(row["from"], ensure_ascii=False))
        lines.append("  to: " + json.dumps(row["to"], ensure_ascii=False))
    S.atomic_write(root / ALIAS_NAME, "\n".join(lines) + "\n")


def read_bin_meta(folder: Path) -> dict[str, Any]:
    S = _S()
    meta: dict[str, Any] = {"title": "", "order": 10**9, "has_file": False}
    f = folder / BIN_FILE
    if not f.is_file():
        return meta
    try:
        fields = S.flat_fields(f.read_text(encoding="utf-8-sig"))
    except OSError:
        return meta
    meta["has_file"] = True
    title = " ".join(str(fields.get("title") or "").split())[:200]
    meta["title"] = title
    try:
        meta["order"] = int(fields.get("order") or 10**9)
    except ValueError:
        meta["order"] = 10**9
    return meta


def write_bin_meta(folder: Path, *, title: str | None = None, order: int | None = None) -> dict[str, Any]:
    """Create or update bin.yaml, keeping unknown keys and the file's line endings."""
    S = _S()
    path = folder / BIN_FILE
    try:
        raw = path.read_text(encoding="utf-8-sig") if path.is_file() else ""
    except OSError:
        raw = ""
    lines = [ln for ln in raw.split("\n")]
    # drop a trailing empty from split on final newline; we'll add one back
    if lines and lines[-1] == "":
        lines.pop()
    have = {"schema": False, "title": False, "order": False}
    out: list[str] = []
    for ln in lines:
        if not ln.strip() or ln.lstrip().startswith("#") or ":" not in ln:
            out.append(ln)
            continue
        key = ln.split(":", 1)[0].strip().lower()
        if key == "schema":
            have["schema"] = True
            out.append(f"schema: {BIN_SCHEMA}")
            continue
        if key == "title":
            have["title"] = True
            if title is None:
                out.append(ln)
            elif title:
                out.append("title: " + json.dumps(title, ensure_ascii=False))
            # empty title drops the key
            continue
        if key == "order":
            have["order"] = True
            if order is None:
                out.append(ln)
            else:
                out.append("order: " + str(int(order)))
            continue
        out.append(ln)
    if not have["schema"]:
        out.insert(0, f"schema: {BIN_SCHEMA}")
    if title and not have["title"]:
        # after schema if present
        insert_at = 1 if out and out[0].startswith("schema:") else 0
        out.insert(insert_at, "title: " + json.dumps(title, ensure_ascii=False))
    if order is not None and not have["order"]:
        out.append("order: " + str(int(order)))
    # If the file would only have schema and nothing else, leave a schema+order default
    text = "\n".join(out).rstrip() + "\n"
    S.atomic_write(path, text)
    return read_bin_meta(folder)


def display_name(folder: Path) -> str:
    meta = read_bin_meta(folder)
    return meta["title"] or folder.name


def _bin_name_ok(raw: str) -> str:
    raw = re.sub(r"\s+", "-", str(raw or "").strip())
    if not raw:
        return ""
    if raw in (".", "..") or ".." in raw or NAME_RE.search(raw):
        return ""
    if len(raw) > 120 or raw.endswith(".") or raw.lower().endswith((".rosedoc", ".dxe")):
        return ""
    if raw.startswith(("_", ".")):
        return ""
    return raw


def _count_visible(folder: Path) -> int:
    S = _S()
    try:
        return sum(1 for k in folder.iterdir() if S.visible(k))
    except OSError:
        return 0


def _counts(folder: Path) -> dict[str, int]:
    S = _S()
    bins = cards = files = 0
    try:
        kids = list(folder.iterdir())
    except OSError:
        kids = []
    for c in kids:
        if not S.visible(c):
            continue
        if c.is_dir() and S.is_rosedoc(c):
            cards += 1
        elif c.is_dir() and not S.is_dxe(c):
            bins += 1
        else:
            files += 1
    return {"bins": bins, "cards": cards, "files": files, "count": bins + cards + files}


def list_bins(did: str) -> dict[str, Any]:
    """Visible bins including the deck root, with titles and counts (move picker + manager)."""
    S = _S()
    root = S.deck_root(did)
    if root is None:
        return _err("no such deck, or its folder is not on this machine")
    bins: list[dict[str, Any]] = [{
        "rel": "", "name": "(deck root)", "title": "", "order": 0,
        **_counts(root),
    }]

    def walk(folder: Path, rel: str) -> None:
        try:
            kids = list(folder.iterdir())
        except OSError:
            return
        for child in sorted(kids, key=lambda p: (S.order_of(p), p.name.lower())):
            if not S.visible(child) or not child.is_dir() or S.is_rosedoc(child) or S.is_dxe(child):
                continue
            path = f"{rel}/{child.name}" if rel else child.name
            meta = read_bin_meta(child)
            bins.append({
                "rel": path,
                "name": child.name,
                "title": meta["title"],
                "order": meta["order"] if meta["has_file"] else S.order_of(child),
                **_counts(child),
            })
            walk(child, path)

    walk(root, "")
    return _ok(bins=bins)


def enhance_list_bin(doc: dict[str, Any], did: str, rel: str) -> dict[str, Any]:
    """Add this bin's title onto a list_bin payload, and titles onto child bins."""
    if not doc.get("ok"):
        return doc
    root, folder, rel = bin_folder(did, rel)
    if folder is None or root is None:
        return doc
    meta = read_bin_meta(folder)
    doc["rel"] = rel
    doc["name"] = folder.name if rel else ""
    doc["title"] = meta["title"]
    items = doc.get("items") or []
    for it in items:
        if it.get("kind") != "bin":
            continue
        child = folder / str(it.get("name") or "")
        if child.is_dir():
            cm = read_bin_meta(child)
            if cm["title"]:
                it["title"] = cm["title"]
    return doc


def title_bin(did: str, rel: str, title: str) -> dict[str, Any]:
    title = " ".join(str(title or "").split())[:200]
    root, folder, rel = bin_folder(did, rel)
    if root is None:
        return _err("no such deck")
    if not rel or folder is None:
        return _err("pick a bin, not the deck root")
    meta = write_bin_meta(folder, title=title)
    return _ok(rel=rel, name=folder.name, title=meta["title"])


def order_bins(did: str, parent: str, names: list[str]) -> dict[str, Any]:
    S = _S()
    root, folder, rel = bin_folder(did, parent)
    if root is None or folder is None:
        return _err("not a bin")
    wanted = [str(n) for n in (names or [])]
    kids = [c for c in folder.iterdir() if S.visible(c) and c.is_dir() and not S.is_rosedoc(c) and not S.is_dxe(c)]
    by = {c.name: c for c in kids}
    # Only assign order to names that exist; unknown names are ignored.
    written = []
    for i, name in enumerate(wanted):
        child = by.get(name)
        if child is None:
            continue
        write_bin_meta(child, order=i)
        written.append(name)
    return _ok(parent=rel, names=written)


def _rewrite_view_paths(did: str, frm: str, to: str) -> int:
    S = _S()
    frm, to = posix_rel(frm), posix_rel(to)
    if not frm or frm == to:
        return 0
    changed = 0

    def fix(val: str) -> str:
        v = posix_rel(val)
        if v == frm or v.startswith(frm + "/"):
            return to + v[len(frm):]
        return val

    with S.LOCK, S._ViewLock():
        v = S.read_view()
        for block in ("page", "focus", "last"):
            row = v.get(block) or {}
            if row.get("deck") != did:
                continue
            before = (row.get("bin"), row.get("card"))
            if "bin" in row:
                row["bin"] = fix(str(row.get("bin") or ""))
            if "card" in row:
                row["card"] = fix(str(row.get("card") or ""))
            if (row.get("bin"), row.get("card")) != before:
                changed += 1
        minds = v.get("mindsets") or {}
        for mid, row in minds.items():
            if (row or {}).get("deck") != did:
                continue
            before = (row.get("bin"), row.get("card"))
            if "bin" in row:
                row["bin"] = fix(str(row.get("bin") or ""))
            if "card" in row:
                row["card"] = fix(str(row.get("card") or ""))
            if (row.get("bin"), row.get("card")) != before:
                changed += 1
        if changed:
            S._write_view(v)
    return changed


def _clear_xindex() -> None:
    S = _S()
    try:
        with S._XL_LOCK:
            S._XL_INDEX["at"] = 0.0
            S._XL_INDEX["rows"] = []
            S._XL_CARDS.clear()
    except Exception:
        pass


def _repoint_chips(old_abs: Path, new_abs: Path) -> int:
    S = _S()
    if S.cabs_lib is None:
        return 0
    root = S._cabinet_root_of(new_abs) or S._cabinet_root_of(old_abs)
    if root is None:
        return 0
    try:
        return int(S.cabs_lib.repoint_doc_chips(old_abs, new_abs, root) or 0)
    except Exception:
        return 0


def _case_only_rename(src: Path, dest: Path) -> bool:
    """True when dest is the same folder as src, requested with a different spelling."""
    if src.name == dest.name:
        return False
    if src.name.lower() != dest.name.lower():
        return False
    try:
        return src.resolve().parent == dest.parent.resolve()
    except OSError:
        return os.path.normcase(str(src.parent)) == os.path.normcase(str(dest.parent))


def _hop_case(src: Path, dest: Path) -> Path:
    """Two-step rename so Windows can change only the case. Rolls back if step 2 fails."""
    parent = src.resolve().parent
    final = parent / dest.name
    tmp = parent / (".__dbxren_" + secrets.token_hex(4))
    n = 2
    while tmp.exists():
        tmp = parent / (".__dbxren_" + secrets.token_hex(4) + "-" + str(n))
        n += 1
    shutil.move(str(src), str(tmp))
    try:
        shutil.move(str(tmp), str(final))
    except OSError:
        try:
            shutil.move(str(tmp), str(src))
        except OSError as e:
            raise OSError("could not finish the rename and could not put the folder back: " + str(e))
        raise
    return final


def _move_tree(src: Path, dest: Path) -> dict[str, Any]:
    try:
        dest.parent.mkdir(parents=True, exist_ok=True)
        src_r = src.resolve()
    except OSError:
        return _err("could not move that folder")
    case_only = _case_only_rename(src_r, dest)
    if not case_only:
        try:
            dest_r = dest.resolve() if dest.exists() else dest
            if dest_r == src_r or src_r in dest_r.parents:
                return _err("cannot move a folder into itself")
            taken = dest.exists() or any(
                c.name.lower() == dest.name.lower() for c in dest.parent.iterdir() if c.resolve() != src_r
            )
            if taken:
                return _err("that name is already here")
        except OSError:
            return _err("could not move that folder")
    try:
        if case_only:
            new_abs = _hop_case(src_r, dest)
        else:
            shutil.move(str(src_r), str(dest))
            try:
                new_abs = dest.resolve()
            except OSError:
                new_abs = dest
    except OSError as e:
        return _err("could not move that folder" + ((": " + str(e)) if str(e) else ""))
    chips = _repoint_chips(src_r, new_abs)
    return _ok(from_abs=src_r, to_abs=new_abs, chips=chips)


def rename_bin(did: str, rel: str, name: str) -> dict[str, Any]:
    S = _S()
    root, folder, rel = bin_folder(did, rel)
    if root is None:
        return _err("no such deck")
    if not rel or folder is None:
        return _err("pick a bin, not the deck root")
    new_name = _bin_name_ok(name)
    if not new_name:
        return _err("no slashes, '..' or <>:\"|?* in folder names")
    dest = folder.parent / new_name
    try:
        if dest.resolve().parent != folder.resolve().parent:
            return _err("that path is outside the deck")
    except OSError:
        return _err("that folder name will not work")
    if dest.resolve() == folder.resolve() and dest.name == folder.name:
        return _ok(rel=rel, name=folder.name, same=True, chips=0)
    moved = _move_tree(folder, dest)
    if not moved.get("ok"):
        return moved
    new_rel = posix_rel(str(Path(rel).with_name(moved["to_abs"].name).as_posix()) if "/" in rel else moved["to_abs"].name)
    # with_name on a posix rel: "a/b/c". wait Path('a/b/c') on Windows may be messy.
    parts = rel.split("/")
    parts[-1] = moved["to_abs"].name
    new_rel = "/".join(parts)
    remember_alias(root, rel, new_rel)
    views = _rewrite_view_paths(did, rel, new_rel)
    _clear_xindex()
    return _ok(rel=new_rel, name=moved["to_abs"].name, from_rel=rel, chips=moved.get("chips") or 0, views=views)


def move_bin(did: str, rel: str, to: str, make: str = "") -> dict[str, Any]:
    S = _S()
    root, folder, rel = bin_folder(did, rel)
    if root is None:
        return _err("no such deck")
    if not rel or folder is None:
        return _err("pick a bin, not the deck root")
    dest_rel = posix_rel(to)
    dest_rel = resolve_rel(root, dest_rel)
    dest_bin = S.plain_folder(root, dest_rel)
    if dest_bin is None:
        return _err("that bin is not here")
    if make:
        made = S.new_bin(did, dest_rel, make)
        if not made.get("ok"):
            return made
        dest_rel = posix_rel(str(made.get("rel") or ""))
        dest_bin = S.plain_folder(root, dest_rel)
        if dest_bin is None:
            return _err("could not make that bin")
    try:
        dest_bin_r = dest_bin.resolve()
        src_r = folder.resolve()
        if dest_bin_r == src_r or src_r in dest_bin_r.parents:
            return _err("cannot move a folder into itself")
        if dest_bin_r == src_r.parent:
            new_rel = (dest_rel + "/" + folder.name).lstrip("/")
            if new_rel == rel:
                return _ok(rel=rel, name=folder.name, same=True, chips=0)
    except OSError:
        return _err("that path is outside the deck")
    dest = dest_bin / folder.name
    moved = _move_tree(folder, dest)
    if not moved.get("ok"):
        return moved
    new_rel = (dest_rel + "/" + moved["to_abs"].name).lstrip("/")
    remember_alias(root, rel, new_rel)
    views = _rewrite_view_paths(did, rel, new_rel)
    _clear_xindex()
    return _ok(rel=new_rel, name=moved["to_abs"].name, from_rel=rel, chips=moved.get("chips") or 0, views=views)


def delete_bin(did: str, rel: str) -> dict[str, Any]:
    """Move a bin (and everything in it) to _trash/<stamp>/<old path>. Nothing is deleted."""
    S = _S()
    root, folder, rel = bin_folder(did, rel)
    if root is None:
        return _err("no such deck")
    if not rel or folder is None:
        return _err("pick a bin, not the deck root")
    dest = S._trash_dest(root, folder)
    if dest is None:
        return _err("could not move that bin to the trash")
    moved = _move_tree(folder, dest)
    if not moved.get("ok"):
        return moved
    try:
        trash_rel = moved["to_abs"].relative_to(root.resolve()).as_posix()
    except (OSError, ValueError):
        trash_rel = moved["to_abs"].as_posix()
    # Alias the old path to the trash location so stale links can still be found.
    remember_alias(root, rel, trash_rel)
    views = _rewrite_view_paths(did, rel, trash_rel)
    _clear_xindex()
    return _ok(trash=trash_rel, name=moved["to_abs"].name, from_rel=rel, chips=moved.get("chips") or 0, views=views)


def connector_of(did: str, rel: str) -> dict[str, Any]:
    """If this bin or card sits inside a File Cabinet connector, return its id/name/path."""
    S = _S()
    root = S.deck_root(did)
    if root is None:
        return _ok(linked=False)
    rel = resolve_rel(root, posix_rel(rel))
    folder = S.under(root, rel) if rel else root
    if folder is None:
        return _ok(linked=False)
    hits: list[tuple[int, dict[str, str]]] = []
    for c in S.connectors():
        raw = c.get("path") or ""
        if not raw:
            continue
        croot = Path(raw)
        if not croot.is_absolute():
            continue
        try:
            if S._is_inside(folder, croot):
                hits.append((len(S._norm(croot)), c))
        except Exception:
            continue
    if not hits:
        return _ok(linked=False)
    hits.sort(reverse=True)
    c = hits[0][1]
    try:
        inside = folder.resolve().relative_to(Path(c["path"]).resolve()).as_posix()
    except (OSError, ValueError):
        inside = rel
    return _ok(linked=True, connector=c.get("id") or "", name=c.get("name") or "", path=c.get("path") or "", rel=inside)
