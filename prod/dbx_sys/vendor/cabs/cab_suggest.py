"""Cabinet label/value suggestion memory (OIX DevOps suggest_remember, YAML only).

One seam decides where the memory lives: suggest_path(). Today it is one shared file for
every cabinet on this PC, %LOCALAPPDATA%\\DeckHost\\cab_suggest.yaml (CAB_SUGGEST_FILE
overrides it, for tests). A per-cabinet memory later only changes suggest_path().

Field houses only (IO, CU, AB, DX). TPS holds stamps, never lines, so it has no memory here.
Used by DATBOX (cc.dbx) and CAB (cc.cab):

  get(roots)                  the bank, seeded once from the cards under roots, plus a live harvest
  remember(house, label, value)
  remember_cabinets(body)     every line field in a cabinets save body ({io: {fields: [...]}, ...})
"""
from __future__ import annotations

import os
import sys
import threading
import time
from pathlib import Path
from typing import Any, Iterable

_HERE = Path(__file__).resolve().parent
_VENDOR = _HERE / "vendor"
if _VENDOR.is_dir() and str(_VENDOR) not in sys.path:
    sys.path.append(str(_VENDOR))

import yaml  # noqa: E402  vendored PyYAML beside this file

HOUSES = ("io", "cu", "ab", "dx")
MAX_WORD = 120
MAX_LABELS = 400
MAX_VALUES = 60
HARVEST_FILES = 6000
HARVEST_SECONDS = 4.0
HARVEST_TTL = 120.0
_LOCK = threading.Lock()
_CACHE: dict[str, Any] = {"key": None, "at": 0.0, "bank": None}


# ---------- the seam ----------

def suggest_path(scope: Any = None) -> Path:
    """Where the memory lives. scope is ignored today (one shared file per PC)."""
    env = os.environ.get("CAB_SUGGEST_FILE", "").strip()
    if env:
        return Path(os.path.expandvars(os.path.expanduser(env)))
    local = os.environ.get("LOCALAPPDATA") or os.environ.get("HOME") or ""
    return Path(local) / "DeckHost" / "cab_suggest.yaml"


# ---------- bank ----------

def empty() -> dict[str, dict[str, Any]]:
    return {h: {"labels": [], "values": {}} for h in HOUSES}


def _word(raw: Any) -> str:
    if isinstance(raw, bool) or raw is None:
        return ""
    s = " ".join(str(raw).split())
    return s if 0 < len(s) <= MAX_WORD else ""


def _add(bank: dict, house: str, label: Any, value: Any = None) -> bool:
    house = str(house or "").strip().lower()
    lab = _word(label)
    if house not in bank or not lab:
        return False
    row = bank[house]
    changed = False
    if lab not in row["labels"]:
        row["labels"].append(lab)
        del row["labels"][:-MAX_LABELS]
        changed = True
    val = _word(value)
    if val:
        vals = row["values"].setdefault(lab, [])
        if val not in vals:
            vals.append(val)
            del vals[:-MAX_VALUES]
            changed = True
    return changed


def _merge(into: dict, other: dict) -> dict:
    for h in HOUSES:
        src = (other or {}).get(h) or {}
        for lab in src.get("labels") or []:
            _add(into, h, lab)
        for lab, vals in (src.get("values") or {}).items():
            for v in vals or []:
                _add(into, h, lab, v)
    return into


def load(path: Path | None = None) -> dict:
    dest = path or suggest_path()
    bank = empty()
    try:
        doc = yaml.safe_load(dest.read_text(encoding="utf-8")) if dest.is_file() else None
    except (OSError, yaml.YAMLError):
        doc = None
    if isinstance(doc, dict):
        _merge(bank, doc)
    return bank


def dump(bank: dict) -> str:
    head = "# cabinet label/value memory (DATBOX + CAB). One shared file; safe to delete.\n"
    body = {h: {"labels": list(bank[h]["labels"]), "values": dict(bank[h]["values"])} for h in HOUSES}
    return head + yaml.safe_dump(body, allow_unicode=True, sort_keys=False, default_flow_style=False, width=4096)


def save(bank: dict, path: Path | None = None) -> None:
    dest = path or suggest_path()
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".tmp-" + str(os.getpid()))
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(dump(bank))
    os.replace(tmp, dest)


def remember(house: str, label: Any, value: Any = None, path: Path | None = None) -> bool:
    with _LOCK:
        bank = load(path)
        if not _add(bank, house, label, value):
            return False
        save(bank, path)
        _CACHE["at"] = 0.0
        return True


def _fields(section: Any) -> list:
    if isinstance(section, dict):
        section = section.get("fields")
    return section if isinstance(section, list) else []


def _line_pairs(section: Any) -> Iterable[tuple[str, Any]]:
    for f in _fields(section):
        if not isinstance(f, dict):
            continue
        if str(f.get("type") or "input").lower() != "input":
            yield f.get("label"), None  # legacy text / yes-no / when: the label is still worth keeping
            continue
        yield f.get("label"), f.get("value")


def remember_cabinets(body: Any, path: Path | None = None) -> int:
    """Every field in a cabinets save body ({io: {fields: [...]}, cu: {...}, ...})."""
    if not isinstance(body, dict):
        return 0
    with _LOCK:
        bank = load(path)
        n = 0
        for h in HOUSES:
            for lab, val in _line_pairs(body.get(h)):
                n += 1 if _add(bank, h, lab, val) else 0
        if n:
            save(bank, path)
            _CACHE["at"] = 0.0
        return n


# ---------- harvest from her cards ----------

def _read_yaml(p: Path) -> Any:
    try:
        return yaml.safe_load(p.read_text(encoding="utf-8-sig"))
    except (OSError, yaml.YAMLError, ValueError):
        return None


def _harvest_card(bank: dict, folder: Path) -> None:
    meta = _read_yaml(folder / "meta.yaml")
    if isinstance(meta, dict):
        for h in ("io", "ab", "dx", "cu"):
            for lab, val in _line_pairs(meta.get(h)):
                _add(bank, h, lab, val)
    cu = _read_yaml(folder / "cu-tags.yaml")
    if isinstance(cu, dict):
        for lab, val in _line_pairs(cu.get("fields")):
            _add(bank, "cu", lab, val)


def harvest(roots: Iterable[Any]) -> dict:
    bank = empty()
    seen = 0
    stop = time.monotonic() + HARVEST_SECONDS
    for raw in roots or []:
        try:
            root = Path(str(raw)).expanduser()
        except (TypeError, ValueError):
            continue
        if not root.is_dir():
            continue
        for dirpath, dirnames, _files in os.walk(root):
            if seen >= HARVEST_FILES or time.monotonic() > stop:
                return bank
            here = Path(dirpath)
            if here.name.lower().endswith(".rosedoc"):
                _harvest_card(bank, here)
                seen += 1
                dirnames[:] = []
                continue
            dirnames[:] = [d for d in dirnames if not d.startswith((".", "_bak", "__")) and d != "node_modules"]
    return bank


def get(roots: Iterable[Any], path: Path | None = None) -> dict:
    """Saved memory (seeded from her cards the first time) plus a live harvest, cached briefly."""
    roots = [str(r) for r in (roots or []) if r]
    dest = path or suggest_path()
    key = (str(dest), tuple(sorted(roots)))
    with _LOCK:
        now = time.monotonic()
        if _CACHE["key"] == key and _CACHE["bank"] is not None and now - _CACHE["at"] < HARVEST_TTL:
            return _merge(load(dest), _CACHE["bank"])
    live = harvest(roots)
    with _LOCK:
        _CACHE.update(key=key, at=time.monotonic(), bank=live)
        bank = load(dest)
        if not dest.is_file():
            _merge(bank, live)
            try:
                save(bank, dest)  # first run: seed the shared memory from her existing cards
            except OSError:
                pass
        return _merge(bank, live)
