#!/usr/bin/env python3
"""dbx.py - DATBOX (cc.dbx) for any agent. Works on the card files directly, server up or down.

It loads prod/dbx_sys/server.py as a library and calls the same functions the DATBOX window
uses, so a card written here is byte-for-byte what the window would write. See README.md.

Read (never moves the window):
    python dbx.py decks
    python dbx.py ls [BIN] [--deck D]            one bin: its bins and cards ("" = deck root)
    python dbx.py tree [--deck D]                every bin and card in a deck
    python dbx.py find TEXT [--deck D]           cards whose title contains TEXT, all decks
    python dbx.py show CARD [--json]             page, fields, pins, threads, notes, backlinks
    python dbx.py backlinks CARD
    python dbx.py here                           where the DATBOX window is right now
    python dbx.py view show                      the whole view.yaml (page, focus, last)
    python dbx.py loose-ends [--deck D ...]      CU thread words and metadata [[links]] with no card;
                                                 thread, metadata or both; 2+ distinct cards = called for

Write (one confirmation line; the open window follows unless --no-focus):
    python dbx.py newdeck --name N [--path P]      create a deck in .mypi\\decks (or at --path)
    python dbx.py new BIN --title T [--body TEXT | --body-file F | --body -] [--house H]
    python dbx.py write CARD (--body TEXT | --body-file F | --body - | --append TEXT) [--title T]
    python dbx.py house CARD io|cu|ab|dx|tps|none
    python dbx.py field CARD --house io|cu|ab|dx --label L --value V [--type input|textbox|bool|time]
    python dbx.py field CARD --house H --label L --remove
    python dbx.py pin CARD WORD [--remove]
    python dbx.py thread CARD --from X --rel R --to Y [--remove]
    python dbx.py link CARD TARGET [--rel "related to"] [--remove]
    python dbx.py stamp CARD --title T [--at EPOCH|YYYY-MM-DD|now] [--grain clock|hour|day|month|year]
    python dbx.py note CARD --house io|cu|ab|dx|tps --title T [--body B | --body-file F | --body -]
                      [--classification C] [--on NOTE_ID [--rel insight|counter|echo]]
    python dbx.py view goto CARD | --bin BIN     point the window somewhere without writing
    python dbx.py md show FILE [--deck D]        a loose .md in a bin (AGENTS.md, README.md ...)
    python dbx.py md write FILE (--body TEXT | --body-file F | --body - | --append TEXT)
                                                 same stamp check as the window; keeps CRLF/LF and BOM state

Only when the owner explicitly asks (the flag is required):
    python dbx.py move CARD --to BIN [--make NEW_BIN] --owner-asked
    python dbx.py move-deck CARD --to-deck DECK --to BIN [--make NEW_BIN] --owner-asked
                                                 another deck; crate, notes and links go with it
    python dbx.py trash CARD --owner-asked      moves to <deck>/_trash/<stamp>/..., never deletes
    python dbx.py title-bin BIN --title T        display title in the bin's bin.yaml (folder name unchanged)
    python dbx.py rename-bin BIN --name NEW      rename the folder on disk; old paths stay aliased
    python dbx.py move-bin BIN --to BIN [--make NEW] --owner-asked
    python dbx.py trash-bin BIN --owner-asked   moves the bin to _trash, never deletes
    python dbx.py title-deck DECK --title T      display title in store/decks.yaml (folder unchanged)
    python dbx.py rename-deck DECK --name NEW    rename the deck folder on disk; id stays, old paths aliased
    python dbx.py hide-deck DECK                 drop it from the switcher; folder stays put
    python dbx.py unhide-deck DECK
    python dbx.py trash-deck DECK --owner-asked  moves the deck folder to _trash, never deletes

CARD is a crate id (crate.0123456789ABCDEF, ^crate.... also works), a path inside the deck
(bin/sub/name.rosedoc, ".rosedoc" optional), or an exact title. BIN is a '/' path inside the
deck ("" or "/" for the deck root). --deck takes a deck id or name; it can be left out when
there is one deck, or when a crate id or title already says which deck.

Global: --deck D   --by NAME (who you are; default $DBX_BY or "agent")   --no-focus   --json
Env: DBX_STORE points at another store folder (decks.yaml + view.yaml), used for scratch tests.
     DBX_DECKS_HOME points a new deck at a temp folder instead of .mypi\\decks.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

ROM = Path(__file__).resolve().parent
SYS = ROM / "prod" / "dbx_sys"
os.environ.pop("DBX_LAN_FILE", None)  # the CLI never opens the LAN gate

_spec = importlib.util.spec_from_file_location("dbx_server", SYS / "server.py")
S = importlib.util.module_from_spec(_spec)
sys.modules["dbx_server"] = S
_spec.loader.exec_module(S)  # type: ignore[union-attr]

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
    except (AttributeError, ValueError):
        pass

HOUSES = ("io", "cu", "ab", "dx", "tps")
FIELD_HOUSES = ("io", "cu", "ab", "dx")
HEX = re.compile(r"^\^?(?:crate\.)?([0-9A-Fa-f]{16})$")


class Fail(Exception):
    def __init__(self, msg: str, code: int = 1) -> None:
        super().__init__(msg)
        self.code = code



# ---------- safe writes ----------
# Every write still goes through the server's / shared library's own code. This process only
# swaps the three low-level file writers for one that (1) refuses if a file changed since this
# command first read it (the owner edits live), (2) keeps the file's existing line endings, and
# (3) writes UTF-8 with no BOM through a temp file + os.replace, so no .bak or partial files.
_SEEN: dict[str, bytes] = {}


def _key(path: Path) -> str:
    return str(Path(path).resolve()).lower()


def _remember(path: Path) -> None:
    try:
        _SEEN.setdefault(_key(path), Path(path).read_bytes())
    except OSError:
        pass


def _checked_write(path: Path, text: str, final_newline: bool) -> None:
    path = Path(path)
    seen = _SEEN.get(_key(path))
    if seen is not None and path.exists() and path.read_bytes() != seen:
        raise Fail(f"{path} changed since this command read it; nothing written. Read it again and retry.")
    if final_newline and text and not text.endswith("\n") and not (
        S.cabs_lib is not None and isinstance(text, getattr(S.cabs_lib, "ExactText", ()))
    ):
        text += "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    _SERVER_WRITE(path, text)  # keeps CRLF/LF, no BOM, temp file + os.replace
    _SEEN[_key(path)] = path.read_bytes()


_SERVER_WRITE = S.atomic_write


def guard_writes(args: argparse.Namespace) -> None:
    """Snapshot the target card's files (and note masters) before the command reads anything."""
    ref = getattr(args, "card", "")
    if ref:
        _d, _r, folder = card_of(args, ref)
        for path in folder.rglob("*"):
            if path.is_file():
                _remember(path)
    if S.notes_lib is not None:
        try:
            for path in S.notes_lib.blotters().glob("*.rosebin/*.chip"):
                _remember(path)
        except OSError:
            pass
    S.atomic_write = lambda path, text: _checked_write(path, text, False)
    if S.cabs_lib is not None:
        S.cabs_lib._atomic = lambda path, text: _checked_write(path, text, True)
    if S.notes_lib is not None:
        def chip_write(path: Path, text: str, eol: str = "\n") -> tuple[int, int]:
            _checked_write(path, text, False)
            st = Path(path).stat()
            return (st.st_mtime_ns, st.st_size)
        S.notes_lib.cs.write_atomic = chip_write


# ---------- finding things ----------

def deck_of(tok: str) -> dict[str, str]:
    decks = S.load_decks()
    if not tok:
        if len(decks) == 1:
            return decks[0]
        raise Fail("more than one deck; pass --deck ID or NAME (see: dbx.py decks)", 2)
    low = tok.strip().lower()
    hit = [d for d in decks if d.get("id", "").lower() == low] or [d for d in decks if d.get("name", "").lower() == low]
    if len(hit) != 1:
        raise Fail(f"no deck called {tok!r} (see: dbx.py decks)", 2)
    return hit[0]


def clean_rel(rel: str) -> str:
    return "/".join(x for x in str(rel or "").replace("\\", "/").split("/") if x)


def card_of(args: argparse.Namespace, ref: str) -> tuple[str, str, Path]:
    """(deck id, rel path, folder) for a crate id, a path, or an exact title."""
    ref = str(ref or "").strip()
    if not ref:
        raise Fail("which card? give a crate id, a path or a title", 2)
    only = deck_of(args.deck)["id"] if args.deck else ""
    m = HEX.match(ref)
    if m:
        want = "crate." + m.group(1).upper()
        rows = [r for r in S.crate_rows() if r["crate"] == want and (not only or r["deck"] == only)]
        if not rows:
            raise Fail(f"no card with {want}")
        r = rows[0]
        return r["deck"], r["path"], S.card_folder(r["deck"], r["path"])
    rel = clean_rel(ref)
    if "/" in rel or rel.lower().endswith(".rosedoc"):
        if not rel.lower().endswith(".rosedoc"):
            rel += ".rosedoc"
        decks = [only] if only else [d["id"] for d in S.load_decks()]
        hits = [(d, S.card_folder(d, rel)) for d in decks]
        hits = [(d, f) for d, f in hits if f is not None]
        if len(hits) == 1:
            return hits[0][0], rel, hits[0][1]
        if len(hits) > 1:
            raise Fail(f"{rel} is in more than one deck; pass --deck", 2)
        raise Fail(f"no card at {rel}")
    low = " ".join(ref.split()).lower()
    rows = [r for r in S.crate_rows() if not only or r["deck"] == only]
    hit = [r for r in rows if " ".join(str(r["title"]).split()).lower() == low]
    if not hit:
        hit = [r for r in rows if r["path"].split("/")[-1][: -len(".rosedoc")].lower() == low]
    if len(hit) == 1:
        r = hit[0]
        return r["deck"], r["path"], S.card_folder(r["deck"], r["path"])
    if len(hit) > 1:
        lines = "\n".join(f"  {r['crate']}  {r['deck_name']}: {r['path']}" for r in hit)
        raise Fail(f"{len(hit)} cards are titled {ref!r}; use a crate id:\n{lines}", 2)
    raise Fail(f"no card titled {ref!r} (try: dbx.py find {ref!r})")


def bin_of(args: argparse.Namespace, rel: str) -> tuple[str, str]:
    d = deck_of(args.deck)
    root = S.deck_root(d["id"])
    if root is None:
        raise Fail(f"deck {d['name']} is not on this machine")
    rel = clean_rel(rel)
    if S.plain_folder(root, rel) is None:
        raise Fail(f"no bin at {rel or '(deck root)'} in {d['name']}")
    return d["id"], rel


def text_arg(args: argparse.Namespace, name: str = "body") -> str | None:
    val = getattr(args, name, None)
    path = getattr(args, name + "_file", None)
    if path and val is not None:
        raise Fail("give only one of --body and --body-file", 2)
    if path:
        return Path(path).read_bytes().decode("utf-8-sig")
    if val == "-":
        return sys.stdin.buffer.read().decode("utf-8-sig")
    return val


def cab_root(folder: Path) -> Path | None:
    return S._cabinet_root_of(folder)


def read_cabs(folder: Path) -> dict[str, Any]:
    if S.cabs_lib is None:
        raise Fail("the shared cabinet library (.mypi/libs/cabs) did not load")
    return S.cabs_lib.read_cabinets(folder, cab_root(folder))


# ---------- output / follow ----------

def out(args: argparse.Namespace, doc: Any, line: str) -> int:
    if args.json:
        print(json.dumps(doc, ensure_ascii=False, indent=2))
    else:
        print(line)
    return 0


def after_write(args: argparse.Namespace, did: str, rel: str, what: str) -> None:
    try:
        S.note_write(did, rel, what, args.by)
        if args.focus:
            S.set_focus(did, rel, args.by)
    except (TimeoutError, OSError) as e:  # the write itself already landed
        print(f"(written, but view.yaml was not updated: {e})", file=sys.stderr)


def need(r: dict[str, Any]) -> dict[str, Any]:
    if not r.get("ok"):
        msg = r.get("error") or "that did not work"
        if r.get("stashed"):
            msg += f" (your version was kept in notes/{r['stashed']})"
        raise Fail(msg)
    return r


def save_cabs(did: str, rel: str, payload: dict[str, Any]) -> dict[str, Any]:
    code, r = S.save_cabinets({"d": did, "p": rel, **payload})
    return need(r)


# ---------- read commands ----------

def cmd_newdeck(args: argparse.Namespace) -> int:
    body: dict[str, Any] = {"name": args.name}
    if args.path:
        body["path"] = args.path
    r = need(S.add_deck(body))
    if r.get("warning"):
        print(r["warning"], file=sys.stderr)
    return out(args, r, f"new deck {r['name']}  {r['id']}  {r['path']}")


def cmd_decks(args: argparse.Namespace) -> int:
    rows = S.load_decks()
    if args.json:
        return out(args, rows, "")
    for d in rows:
        here = "" if S.deck_root(d.get("id", "")) else "   (folder not on this machine)"
        flag = "  [hidden]" if S.deckmgr.is_hidden_row(d) else ""
        label = S.deckmgr.display_name(d) or d.get("name") or ""
        print(f"{d.get('id')}  {label}  {d.get('path')}{flag}{here}")
    return 0


def cmd_ls(args: argparse.Namespace) -> int:
    did, rel = bin_of(args, args.bin)
    r = need(S.list_bin(did, rel))
    if args.json:
        return out(args, r, "")
    for it in r["items"]:
        kind = it["kind"]
        name = it.get("title") or it["name"] if kind in ("card", "bin") else it["name"]
        extra = f"  ({it.get('count', 0)})" if kind == "bin" else (f"  {rel + '/' if rel else ''}{it['name']}" if kind == "card" else "")
        print(f"{kind:5} {name}{extra}")
    return 0


def cmd_tree(args: argparse.Namespace) -> int:
    d = deck_of(args.deck)
    bins = need(S.list_bins(d["id"]))["bins"]
    doc = []
    for b in bins:
        items = S.list_bin(d["id"], b["rel"]).get("items") or []
        cards = [it for it in items if it["kind"] == "card"]
        doc.append({"bin": b["rel"], "cards": [{"name": c["name"], "title": c.get("title")} for c in cards]})
    if args.json:
        return out(args, doc, "")
    print(f"{d['name']} ({d['id']})")
    for row in doc:
        depth = row["bin"].count("/") + 1 if row["bin"] else 0
        print("  " * depth + (row["bin"].split("/")[-1] + "/" if row["bin"] else "(deck root)/"))
        for c in row["cards"]:
            print("  " * (depth + 1) + f"- {c['title']}  [{c['name']}]")
    return 0


def cmd_find(args: argparse.Namespace) -> int:
    only = deck_of(args.deck)["id"] if args.deck else ""
    low = args.text.lower()
    rows = [r for r in S.crate_rows() if (not only or r["deck"] == only)
            and (low in str(r["title"]).lower() or low in r["path"].lower() or low == r["crate"].lower())]
    if args.json:
        keep = ("crate", "title", "house", "deck", "deck_name", "path")
        return out(args, [{k: r[k] for k in keep} for r in rows], "")
    for r in rows:
        print(f"{r['crate']}  {r['title']}  ({r['deck_name']}: {r['path']})")
    if not rows:
        print("no matching cards")
    return 0


def cmd_show(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    card = need(S.read_card(did, rel))
    # Read-only projection. Passing a connector root into crate_view would sync note pairs
    # (a "read" in the shared library may repair the other copy). An agent's show must not.
    view = S.cabs_lib.crate_view(folder, None) if S.cabs_lib else {}
    if S.notes_lib is not None:
        for path in sorted((folder / "notes").glob("*.chip")):
            if not S.notes_lib.is_main_chip(path):
                continue
            n, _raw, _eol = S.notes_lib._read_chip(path)
            if n is not None:
                view.setdefault("notes", []).append(S.notes_lib.public(n, folder))
    crate = S._crate_id_of(folder)
    back = S.crate_backlinks(crate) if crate else {"links": []}
    if getattr(args, "focus_explicit", False):
        need(S.set_focus(did, rel, args.by))
    doc = {"deck": did, "path": rel, "crate": crate, "header": card["header"], "rosedoc": card["rosedoc"],
           "body": card["body"], "stamp": card["stamp"], "cabinet": view, "backlinks": back.get("links") or [],
           "page_stashes": card.get("page_stashes") or []}
    if args.json:
        return out(args, doc, "")
    h = card["header"]
    print(f"# {h.get('title') or folder.name}")
    print(f"crate: {crate}   deck: {did}   path: {rel}" + (f"   house: {h['house']}" if h.get("house") else ""))
    if h.get("tags"):
        print(f"tags: {h['tags']}")
    print("-" * 60)
    print(card["body"].rstrip("\n") or "(empty page)")
    print("-" * 60)
    for house in ("io", "cu", "ab", "dx"):
        rows = (view.get("cu") or {}).get("fields") if house == "cu" else view.get(house)
        for f in rows or []:
            print(f"field {house}: {f.get('label')} = {f.get('value')!r}" + (f"  ({f.get('type')})" if f.get("type") != "input" else ""))
    cu = view.get("cu") or {}
    if cu.get("pins"):
        print("pins: " + ", ".join(p.get("leaf") or p.get("id") for p in cu["pins"]))
    for t in cu.get("threads") or []:
        print(f"thread: {t.get('from')} › {t.get('rel')} › {t.get('to')}")
    for s in view.get("tps") or []:
        print(f"stamp: {s.get('title')} @ {_stamp_when(s.get('at'))} ({s.get('grain')})")
    for n in view.get("notes") or []:
        who = f" [{n['id']}]" if n.get("id") else ""
        on = f" ↳ {n.get('rel')} on {n.get('on')}" if n.get("on") else ""
        print(f"note {n.get('house')}{who}: {n.get('title')}" + (f" · {n['classification']}" if n.get("classification") else "") + on)
        for line in str(n.get("body") or "").split("\n"):
            if line:
                print("    " + line)
    for b in doc["backlinks"]:
        print(f"linked from: {b['title']} ({b['crate']}) {'‹' if b.get('reverse') else '›'} {b['rel']}")
    if doc["page_stashes"]:
        print(f"!! {len(doc['page_stashes'])} rejected page save(s) kept in notes/_stale-page-*.json")
    return 0


def cmd_backlinks(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    r = need(S.crate_backlinks(S._crate_id_of(folder)))
    if args.json:
        return out(args, r, "")
    for b in r["links"]:
        print(f"{b['crate']}  {b['title']}  {b['kind']}: {'‹ ' if b.get('reverse') else ''}{b['rel']}  ({b['deck']}: {b['path']})")
    if not r["links"]:
        print("nothing links here")
    return 0


def _age(row: dict[str, Any]) -> str:
    a = row.get("age_s")
    if a is None:
        return "never"
    return f"{a}s ago" if a < 120 else f"{a // 60} min ago"


def cmd_here(args: argparse.Namespace) -> int:
    v = S.view_doc()
    p = v.get("page") or {}
    if args.json:
        return out(args, p, "")
    if not p.get("deck"):
        print("the DATBOX window has not reported yet (not open since follow was added)")
        return 0
    where = p.get("title") or p.get("card") or ("bin " + p["bin"] if p.get("bin") else "the deck root")
    line = f"The window is on {where} in {p.get('deck_name') or p['deck']}"
    if p.get("card"):
        line += f"  [{p['card']}{' ' + p['crate'] if p.get('crate') else ''}]"
    if p.get("editing"):
        line += "  EDITING - do not write this card now"
    line += f"  (seen {_age(p)})"
    if (p.get("age_s") or 0) > 90:
        line += "  - the window is closed, minimized or hidden, so this may be old"
    print(line)
    return 0


def cmd_view_show(args: argparse.Namespace) -> int:
    v = S.view_doc()
    if args.json:
        return out(args, v, "")
    print(f"rev {v.get('rev')}")
    for b in ("page", "focus", "last"):
        row = v.get(b) or {}
        print(f"{b}: " + (", ".join(f"{k}={row[k]}" for k in row if k not in ("age_s",)) + f" ({_age(row)})" if row else "(empty)"))
    return 0


def cmd_view_goto(args: argparse.Namespace) -> int:
    if args.card:
        did, rel, _f = card_of(args, args.card)
    elif args.bin is not None:
        did, rel = bin_of(args, args.bin)
    else:
        raise Fail("give a CARD or --bin BIN", 2)
    v = need(S.set_focus(did, rel, args.by))
    f = v.get("focus") or {}
    return out(args, v, f"{f.get('by')} pointed DATBOX at {f.get('title') or f.get('bin') or '(deck root)'} (rev {v.get('rev')})")


def md_of(args: argparse.Namespace, rel: str) -> tuple[str, str]:
    """(deck id, rel) of a loose markdown file in a bin (DBX_MDEDIT 20261119)."""
    rel = clean_rel(rel)
    if not rel.lower().endswith(S.MD_SUFFIXES):
        raise Fail("give the .md file's path inside the deck, e.g. lore/README.md", 2)
    decks = [deck_of(args.deck)["id"]] if args.deck else [d["id"] for d in S.load_decks()]
    hits = [d for d in decks if S.md_file(d, rel) is not None]
    if len(hits) > 1:
        raise Fail(f"{rel} is in more than one deck; pass --deck", 2)
    if not hits:
        raise Fail(f"no markdown file at {rel}")
    return hits[0], rel


def cmd_md_show(args: argparse.Namespace) -> int:
    did, rel = md_of(args, args.path)
    r = need(S.read_md(did, rel))
    if args.json:
        return out(args, r, "")
    print(f"{rel}  ({r['eol']}{', BOM' if r['bom'] else ''}, {r['size']} bytes)\n")
    print(r["body"], end="" if r["body"].endswith("\n") else "\n")
    return 0


def cmd_md_write(args: argparse.Namespace) -> int:
    did, rel = md_of(args, args.path)
    cur = need(S.read_md(did, rel))  # read right before the write: the stamp guards the owner's live edits
    body = text_arg(args)
    if args.append is not None:
        if body is not None:
            raise Fail("give --append OR --body/--body-file, not both", 2)
        old = cur["body"].rstrip("\n")
        body = (old + "\n\n" if old else "") + args.append
    if body is None:
        raise Fail("give --body, --body-file, --body - or --append", 2)
    code, r = S.save_md({"d": did, "p": rel, "body": body, "stamp": cur["stamp"]})
    need(r)
    after_write(args, did, rel, "markdown")
    return out(args, r, f"wrote {rel}")


# ---------- write commands ----------

def cmd_new(args: argparse.Namespace) -> int:
    did, rel = bin_of(args, args.bin)
    body = text_arg(args)
    if args.house and args.house not in HOUSES:
        raise Fail("house is io, cu, ab, dx or tps", 2)
    r = need(S.new_card(did, rel, args.title))
    crel = r["rel"]
    if args.house:
        _set_house(did, crel, args.house)
    if body:
        card = need(S.read_card(did, crel))
        code, res = S.save_card({"d": did, "p": crel, "title": card["header"].get("title", ""), "body": body, "stamp": card["stamp"]})
        need(res)
    after_write(args, did, crel, "new card")
    folder = S.card_folder(did, crel)
    return out(args, {"ok": True, "deck": did, "path": crel, "crate": S._crate_id_of(folder)},
               f"new card {crel}  {S._crate_id_of(folder)}")


def cmd_write(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    card = need(S.read_card(did, rel))  # read right before the write: the stamp guards the owner's live edits
    body = text_arg(args)
    if args.append is not None:
        if body is not None:
            raise Fail("give --append OR --body/--body-file, not both", 2)
        old = card["body"].rstrip("\n")
        body = (old + "\n\n" if old else "") + args.append
    if body is None:
        raise Fail("give --body, --body-file, --body - or --append", 2)
    title = args.title if args.title is not None else card["header"].get("title", "")
    code, r = S.save_card({"d": did, "p": rel, "title": title, "body": body, "stamp": card["stamp"]})
    need(r)
    after_write(args, did, rel, "page")
    extra = f"; pins still to add: {', '.join(r['pins_pending'])}" if r.get("pins_pending") else ""
    return out(args, r, f"wrote the page of {rel}{extra}")


def _set_house(did: str, rel: str, house: str) -> None:
    house = house.strip().lower()
    if house not in HOUSES + ("none",):
        raise Fail("house is io, cu, ab, dx, tps or none", 2)
    folder = S.card_folder(did, rel)
    if folder is None:
        raise Fail("not a rosedoc in this deck")
    lock = S.cabs_lib.cabinet_lock(folder) if S.cabs_lib else S.nullcontext()
    with S.LOCK, lock:
        f = folder / "file.md"
        raw = f.read_bytes()
        text = raw.decode("utf-8-sig").replace("\r\n", "\n")
        head, body = S.split_page(text)
        rows = [r for r in (head.split("\n") if head is not None else []) if r.split(":", 1)[0].strip().lower() != "house"]
        if house != "none":
            rows.append("house: " + house)
        page = ("---\n" + "\n".join(rows) + "\n---\n\n" + body) if rows else body
        if f.read_bytes() != raw:
            raise Fail("file.md changed while writing; run it again")
        S.atomic_write(f, page)


def cmd_house(args: argparse.Namespace) -> int:
    did, rel, _f = card_of(args, args.card)
    _set_house(did, rel, args.house)
    after_write(args, did, rel, "house")
    return out(args, {"ok": True}, f"house of {rel} is {args.house.lower()}")


def cmd_field(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    house = args.house.lower()
    if house not in FIELD_HOUSES:
        raise Fail("fields live in io, cu, ab or dx (tps has stamps: use dbx.py stamp)", 2)
    cabs = read_cabs(folder)
    fields = list((cabs["cu"] if house == "cu" else cabs[house]).get("fields") or [])
    hit = [i for i, f in enumerate(fields) if str(f.get("label") or "").strip().lower() == args.label.strip().lower()]
    if args.remove:
        if not hit:
            raise Fail(f"no {house} field {args.label!r}")
        fields.pop(hit[0])
        what = "removed"
    else:
        if args.value is None:
            raise Fail("give --value (or --remove)", 2)
        kind = args.type or (fields[hit[0]].get("type") if hit else "input")
        val: Any = args.value
        if kind == "bool":
            val = args.value.strip().lower() in ("true", "1", "yes", "on")
        if hit:
            fields[hit[0]] = {**fields[hit[0]], "type": kind, "value": val}
            what = "set"
        else:
            fields.append({"type": kind, "label": args.label, "value": val})
            what = "added"
    save_cabs(did, rel, {house: {"fields": fields}, "meta_sig": cabs["meta_sig"]})
    after_write(args, did, rel, f"{house} field")
    return out(args, {"ok": True}, f"{what} {house} field {args.label!r} on {rel}")


def cmd_pin(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    cabs = read_cabs(folder)
    pins = list(cabs["cu"].get("thoughts") or [])
    word = " ".join(args.word.split())
    have = [i for i, p in enumerate(pins) if str(p.get("leaf") or p.get("id") or "").lower() == word.lower()]
    if args.remove:
        if not have:
            raise Fail(f"no pin {word!r}")
        pins.pop(have[0])
    elif have:
        return out(args, {"ok": True}, f"pin {word!r} is already on {rel}")
    else:
        pins.append({"id": word, "at": int(time.time()), "leaf": word})
    save_cabs(did, rel, {"cu": {"thoughts": pins}, "cu_sig": cabs["cu_sig"]})
    after_write(args, did, rel, "pin")
    return out(args, {"ok": True}, f"{'removed' if args.remove else 'pinned'} {word!r} on {rel}")


def _threads(did: str, rel: str, folder: Path, frm: str, rel_word: str, to: str, remove: bool) -> str:
    cabs = read_cabs(folder)
    threads = list(cabs["cu"].get("threads") or [])
    rel_word = " ".join((rel_word or "is").split())
    key = (frm.lower(), rel_word.lower(), to.lower())
    have = [i for i, t in enumerate(threads) if (str(t.get("from")).lower(), str(t.get("rel") or "is").lower(), str(t.get("to")).lower()) == key]
    if remove:
        if not have:
            raise Fail("no such thread")
        threads.pop(have[0])
        verb = "removed"
    elif have:
        return "already there"
    else:
        threads.append({"id": "", "at": int(time.time()), "from": frm, "rel": rel_word, "to": to})
        verb = "added"
    save_cabs(did, rel, {"cu": {"threads": threads}, "cu_sig": cabs["cu_sig"]})
    return verb


def cmd_thread(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    verb = _threads(did, rel, folder, " ".join(args.frm.split()), args.rel, " ".join(args.to.split()), args.remove)
    if verb != "already there":
        after_write(args, did, rel, "thread")
    return out(args, {"ok": True}, f"thread {args.frm} › {args.rel} › {args.to}: {verb} on {rel}")


def cmd_link(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    me = S._crate_id_of(folder)
    tdid, trel, tfolder = card_of(argparse.Namespace(**{**vars(args), "deck": ""}), args.target)
    them = S._crate_id_of(tfolder)
    if not me or not them:
        raise Fail("both cards need a crate id in rosedoc.yaml")
    if me == them:
        raise Fail("a card cannot link to itself")
    verb = _threads(did, rel, folder, me, args.rel, them, args.remove)
    if verb != "already there":
        after_write(args, did, rel, "link")
    return out(args, {"ok": True, "from": me, "to": them},
               f"link {me} › {args.rel} › {them} ({S.card_title(tfolder)}): {verb}")


def _local_midnight(year: int, month: int, day: int) -> int:
    """Local midnight of a calendar date as epoch seconds, for years 0001-9999 on every platform.

    time.mktime refuses dates before 1970 on Windows, so the offset comes from the local timezone
    rules instead. The result matches mktime's local-midnight meaning."""
    import datetime as _dt
    naive = _dt.datetime(year, month, day)
    guess = int((naive - _dt.datetime(1970, 1, 1)).total_seconds())

    def offset_at(epoch: int) -> int:
        utc = _dt.datetime(1970, 1, 1) + _dt.timedelta(seconds=epoch)
        local = _dt.datetime.fromtimestamp(epoch) if epoch >= 0 else _dt.datetime(*time.localtime(epoch)[:6])
        return int((local - utc).total_seconds())

    try:
        first = offset_at(guess)
        epoch = guess - first
        second = offset_at(epoch)
        if second != first:  # the offset can differ across a DST change
            epoch = guess - second
        return epoch
    except (OverflowError, OSError, ValueError):
        return int(time.mktime(naive.timetuple()))


def _when(raw: str) -> int:
    raw = (raw or "now").strip().lower()
    if raw == "now":
        return int(time.time())
    if raw.isdigit() or (raw.startswith("-") and raw[1:].isdigit()):
        value = int(raw)
        if value == 0:
            raise Fail("--at 0 means no date; give now, epoch seconds, or YYYY-MM-DD", 2)
        return value
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", raw)
    if m:
        try:
            return _local_midnight(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except (ValueError, OverflowError, OSError):
            pass
    raise Fail("--at is now, epoch seconds, or YYYY-MM-DD (years 0001-9999)", 2)


def _stamp_when(at: Any) -> str:
    try:
        return time.strftime("%Y-%m-%d %H:%M %Z", time.localtime(int(at or 0))).replace("  ", " ")
    except (TypeError, ValueError, OverflowError, OSError):
        return S.cabs_lib._when(at) if S.cabs_lib is not None else str(at or "")


def cmd_stamp(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    cabs = read_cabs(folder)
    stamps = list(cabs["tps"].get("stamps") or [])
    at = _when(args.at)
    if args.remove:
        keep = [s for s in stamps if str(s.get("title")).lower() != args.title.lower()]
        if len(keep) == len(stamps):
            raise Fail(f"no stamp {args.title!r}")
        stamps = keep
    else:
        stamps.append({"title": args.title, "at": at, "grain": args.grain})
    save_cabs(did, rel, {"tps": {"stamps": stamps}, "meta_sig": cabs["meta_sig"]})
    after_write(args, did, rel, "stamp")
    return out(args, {"ok": True}, f"{'removed' if args.remove else 'stamped'} {args.title!r} on {rel}")


def cmd_note(args: argparse.Namespace) -> int:
    did, rel, folder = card_of(args, args.card)
    house = args.house.lower()
    if house not in HOUSES:
        raise Fail("a note's house is io, cu, ab, dx or tps", 2)
    body = text_arg(args) or ""
    note: dict[str, Any] = {"house": house, "title": args.title, "body": body}
    if args.classification:
        note["classification"] = args.classification
    if cab_root(folder) is not None:
        # In a File Cabinet connector: notes are chips (master in the shared blotters, carbon in notes/).
        note["author"] = args.author or args.by
        if args.on:
            note["on"] = args.on
            note["rel"] = args.rel or "insight"
        code, r = S.save_cab_note({"d": did, "p": rel, "note": note})
        need(r)
        nid = (r.get("note") or {}).get("id", "")
    else:
        # Outside every connector: notes stay in the card's own cabinet.notes.
        if args.on:
            raise Fail("--on (a note on a note) needs the card to be inside a File Cabinet connector", 2)
        cabs = read_cabs(folder)
        notes = [n for n in cabs.get("notes") or [] if not n.get("old")]
        notes.append(note)
        r = save_cabs(did, rel, {"notes": notes})
        nid = ""
        for n in r.get("notes") or []:
            if n.get("title") == args.title and n.get("house") == house:
                nid = n.get("note_id") or nid
    after_write(args, did, rel, f"{house} note")
    return out(args, {"ok": True, "id": nid}, f"added {house} note {args.title!r} to {rel}" + (f"  [{nid}]" if nid else ""))


def _asked(args: argparse.Namespace, what: str) -> None:
    if not args.owner_asked:
        raise Fail(f"{what} only when the owner explicitly asks for it. If they did, run it again with --owner-asked.", 2)


def cmd_move(args: argparse.Namespace) -> int:
    _asked(args, "Moving a card happens")
    did, rel, _f = card_of(args, args.card)
    args.deck = did
    _d, to = bin_of(args, args.to)
    r = need(S.move_card(did, rel, to, args.make or ""))
    if not r.get("same"):
        after_write(args, did, r["rel"], "moved")
    return out(args, r, f"moved {rel} -> {r['rel']}" + (f" ({r['chips']} note chips repointed)" if r.get("chips") else ""))


def cmd_move_deck(args: argparse.Namespace) -> int:  # DBX_MOVEDECK 20261208
    _asked(args, "Moving a card to another deck happens")
    did, rel, _f = card_of(args, args.card)
    to_did = deck_of(args.to_deck)["id"]
    if to_did == did:
        raise Fail("that card is already in that deck; use: dbx.py move", 2)
    args.deck = to_did
    _d, to = bin_of(args, args.to)
    r = need(S.move_card_deck(did, rel, to_did, to, args.make or ""))
    after_write(args, to_did, r["rel"], "moved from another deck")
    return out(args, r, f"moved {rel} -> {deck_of(to_did)['name']} ({to_did}): {r['rel']}"
               + (f" ({r['chips']} note chips repointed)" if r.get("chips") else ""))


def cmd_trash(args: argparse.Namespace) -> int:
    _asked(args, "Trashing a card happens")
    did, rel, _f = card_of(args, args.card)
    r = need(S.delete_card(did, rel))
    try:
        S.note_write(did, rel, "trashed", args.by, check=False)
    except (TimeoutError, OSError):
        pass
    return out(args, r, f"moved {rel} to {r['trash']} (recoverable; nothing was deleted)")


def cmd_title_bin(args: argparse.Namespace) -> int:
    did, rel = bin_of(args, args.bin)
    r = need(S.binmgr.title_bin(did, rel, args.title))
    return out(args, r, f"titled {r['rel']} {r.get('title')!r}")


def cmd_rename_bin(args: argparse.Namespace) -> int:
    did, rel = bin_of(args, args.bin)
    r = need(S.binmgr.rename_bin(did, rel, args.name))
    return out(args, r, f"renamed {rel} -> {r['rel']}" + (f" ({r['chips']} note chips repointed)" if r.get("chips") else ""))


def cmd_move_bin(args: argparse.Namespace) -> int:
    did, rel = bin_of(args, args.bin)
    r = need(S.binmgr.move_bin(did, rel, args.to, args.make or ""))
    return out(args, r, f"moved bin {rel} -> {r['rel']}" + (f" ({r['chips']} note chips repointed)" if r.get("chips") else ""))


def cmd_trash_bin(args: argparse.Namespace) -> int:
    _asked(args, "Trashing a bin happens")
    did, rel = bin_of(args, args.bin)
    r = need(S.binmgr.delete_bin(did, rel))
    return out(args, r, f"moved {rel} to {r['trash']} (recoverable; nothing was deleted)")


def cmd_title_deck(args: argparse.Namespace) -> int:
    d = deck_of(args.deck or args.deck_ref)
    r = need(S.deckmgr.title_deck(d["id"], args.title))
    return out(args, r, f"titled deck {r['id']} {r.get('title')!r}")


def cmd_rename_deck(args: argparse.Namespace) -> int:
    d = deck_of(args.deck or args.deck_ref)
    r = need(S.deckmgr.rename_deck(d["id"], args.name))
    extra = ""
    if r.get("note"):
        extra = " (" + r["note"] + ")"
    return out(args, r, f"renamed deck folder to {r.get('path')}{extra}")


def cmd_hide_deck(args: argparse.Namespace) -> int:
    d = deck_of(args.deck or args.deck_ref)
    r = need(S.deckmgr.hide_deck(d["id"], True))
    return out(args, r, f"hid deck {r['id']} (folder untouched)")


def cmd_unhide_deck(args: argparse.Namespace) -> int:
    d = deck_of(args.deck or args.deck_ref)
    r = need(S.deckmgr.hide_deck(d["id"], False))
    return out(args, r, f"unhid deck {r['id']}")


def cmd_trash_deck(args: argparse.Namespace) -> int:
    _asked(args, "Trashing a deck happens")
    d = deck_of(args.deck or args.deck_ref)
    r = need(S.deckmgr.delete_deck(d["id"]))
    return out(args, r, f"moved deck {r['id']} to {r['trash']} (recoverable; nothing was deleted)")


# ---------- parser ----------

def _le_norm(s: Any) -> str:  # DBX_LOOSEENDS 20261209
    return " ".join(str(s or "").split()).lower()


def cmd_loose_ends(args: argparse.Namespace) -> int:
    """Read only. Thread words and metadata links with no card; on 2+ cards, called for (across decks)."""
    picks = [deck_of(t)["id"] for t in (args.decks or [])]
    data = S.loose_ends_for(picks)

    def convert(w: dict[str, Any]) -> dict[str, Any]:
        refs = []
        for c in w["cards"]:
            ref = {"card": f"{c['title']} ({c['deck_name']})", "sources": list(c["sources"])}
            if c.get("metadata"):
                ref["metadata"] = [dict(m) for m in c["metadata"]]
            refs.append(ref)
        return {"word": w["word"], "source": w["source"], "sources": list(w["sources"]),
                "cards": [r["card"] for r in refs], "references": refs}

    called = [convert(w) for w in data["called_for"]]
    single = [convert(w) for w in data["single"]]
    if args.json:
        return out(args, {"called_for": called, "single": single}, "")
    names = {d["id"]: (S.deckmgr.display_name(d) or d.get("name") or d["id"]) for d in S.load_decks()}
    scope = ", ".join(names.get(i, i) for i in picks) if picks else "all decks"
    total = len(called) + len(single)
    print(f"loose ends in {scope}: {total} thread words and metadata links with no card")
    print(f"\ncalled for (on 2+ cards): {len(called)}")
    for heading, group in ((None, called), (f"\non one card: {len(single)}", single)):
        if heading:
            print(heading)
        for w in group:
            label = {"thread": "thread", "metadata": "metadata", "both": "thread + metadata"}[w["source"]]
            refs = []
            for r in w["references"]:
                detail = " + ".join(r["sources"])
                refs.append(f"{r['card']} ({detail})" if w["source"] == "both" else r["card"])
            print(f"  {w['word']}  [{label}]  <- {', '.join(refs)}")
    return 0


def build() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--deck", default=argparse.SUPPRESS, help="deck id or name")
    common.add_argument("--by", default=argparse.SUPPRESS, help="who is writing (default $DBX_BY or 'agent')")
    common.add_argument("--json", action="store_true", default=argparse.SUPPRESS)
    fg = common.add_mutually_exclusive_group()
    fg.add_argument("--no-focus", dest="focus", action="store_false", default=argparse.SUPPRESS,
                    help="do not move the open window")
    fg.add_argument("--focus", dest="focus", action="store_true", default=argparse.SUPPRESS,
                    help="point the open window at the touched card")
    p = argparse.ArgumentParser(prog="dbx.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
                                parents=[common])
    sub = p.add_subparsers(dest="cmd", required=True)

    def add(name: str, fn, help_: str) -> argparse.ArgumentParser:
        sp = sub.add_parser(name, help=help_, parents=[common])
        sp.set_defaults(fn=fn)
        return sp

    def body_args(sp: argparse.ArgumentParser) -> None:
        sp.add_argument("--body", default=None, help="text, or - for stdin")
        sp.add_argument("--body-file", default=None, help="a UTF-8 file")

    add("decks", cmd_decks, "list decks")
    sp = add("newdeck", cmd_newdeck, "create a new deck folder and register it")
    sp.add_argument("--name", required=True); sp.add_argument("--path", default="")
    sp = add("ls", cmd_ls, "list one bin"); sp.add_argument("bin", nargs="?", default="")
    add("tree", cmd_tree, "every bin and card in a deck")
    sp = add("find", cmd_find, "find cards by title"); sp.add_argument("text")
    sp = add("show", cmd_show, "show a card"); sp.add_argument("card")
    sp = add("backlinks", cmd_backlinks, "what links to a card"); sp.add_argument("card")
    add("here", cmd_here, "where the DATBOX window is")
    vw = sub.add_parser("view", help="follow state")
    vsub = vw.add_subparsers(dest="vcmd", required=True)
    sp = vsub.add_parser("show", parents=[common]); sp.set_defaults(fn=cmd_view_show)
    sp = vsub.add_parser("goto", parents=[common]); sp.set_defaults(fn=cmd_view_goto)
    sp.add_argument("card", nargs="?", default=""); sp.add_argument("--bin", default=None)

    md = sub.add_parser("md", help="loose markdown files in a bin")
    msub = md.add_subparsers(dest="mcmd", required=True)
    sp = msub.add_parser("show", parents=[common]); sp.set_defaults(fn=cmd_md_show); sp.add_argument("path")
    sp = msub.add_parser("write", parents=[common]); sp.set_defaults(fn=cmd_md_write); sp.add_argument("path")
    body_args(sp); sp.add_argument("--append", default=None)

    sp = add("new", cmd_new, "mint a card in a bin"); sp.add_argument("bin")
    sp.add_argument("--title", required=True); body_args(sp); sp.add_argument("--house", default="")
    sp = add("write", cmd_write, "write a card's page"); sp.add_argument("card")
    body_args(sp); sp.add_argument("--append", default=None); sp.add_argument("--title", default=None)
    sp = add("house", cmd_house, "set the card's house: line"); sp.add_argument("card"); sp.add_argument("house")
    sp = add("field", cmd_field, "set, add or remove a field"); sp.add_argument("card")
    sp.add_argument("--house", required=True); sp.add_argument("--label", required=True)
    sp.add_argument("--value", default=None); sp.add_argument("--type", choices=("input", "textbox", "bool", "time"), default=None)
    sp.add_argument("--remove", action="store_true")
    sp = add("pin", cmd_pin, "add or remove a CU pin"); sp.add_argument("card"); sp.add_argument("word")
    sp.add_argument("--remove", action="store_true")
    sp = add("thread", cmd_thread, "add or remove a CU thread"); sp.add_argument("card")
    sp.add_argument("--from", dest="frm", required=True); sp.add_argument("--rel", default="is")
    sp.add_argument("--to", required=True); sp.add_argument("--remove", action="store_true")
    sp = add("link", cmd_link, "link this card's crate to another crate"); sp.add_argument("card"); sp.add_argument("target")
    sp.add_argument("--rel", default="related to"); sp.add_argument("--remove", action="store_true")
    sp = add("stamp", cmd_stamp, "add or remove a TPS stamp"); sp.add_argument("card")
    sp.add_argument("--title", required=True); sp.add_argument("--at", default="now")
    sp.add_argument("--grain", choices=("clock", "hour", "day", "month", "year"), default="day")
    sp.add_argument("--remove", action="store_true")
    sp = add("note", cmd_note, "add a note"); sp.add_argument("card")
    sp.add_argument("--house", required=True); sp.add_argument("--title", required=True); body_args(sp)
    sp.add_argument("--classification", default=""); sp.add_argument("--on", default="")
    sp.add_argument("--rel", default=""); sp.add_argument("--author", default="")
    sp = add("move", cmd_move, "move a card to another bin (owner asked)"); sp.add_argument("card")
    sp.add_argument("--to", required=True); sp.add_argument("--make", default="")
    sp.add_argument("--owner-asked", action="store_true")
    sp = add("move-deck", cmd_move_deck, "move a card into a bin in another deck (owner asked)"); sp.add_argument("card")
    sp.add_argument("--to-deck", required=True); sp.add_argument("--to", required=True); sp.add_argument("--make", default="")
    sp.add_argument("--owner-asked", action="store_true")
    sp = add("trash", cmd_trash, "move a card to _trash (owner asked)"); sp.add_argument("card")
    sp.add_argument("--owner-asked", action="store_true")
    sp = add("title-bin", cmd_title_bin, "set a bin's display title in bin.yaml"); sp.add_argument("bin")
    sp.add_argument("--title", required=True)
    sp = add("rename-bin", cmd_rename_bin, "rename a bin folder on disk"); sp.add_argument("bin")
    sp.add_argument("--name", required=True)
    sp = add("move-bin", cmd_move_bin, "move a bin (owner asked)"); sp.add_argument("bin")
    sp.add_argument("--to", required=True); sp.add_argument("--make", default="")
    sp.add_argument("--owner-asked", action="store_true")
    sp = add("trash-bin", cmd_trash_bin, "move a bin to _trash (owner asked)"); sp.add_argument("bin")
    sp.add_argument("--owner-asked", action="store_true")
    sp = add("title-deck", cmd_title_deck, "set a deck's display title in decks.yaml"); sp.add_argument("deck_ref")
    sp.add_argument("--title", required=True)
    sp = add("rename-deck", cmd_rename_deck, "rename a deck folder on disk"); sp.add_argument("deck_ref")
    sp.add_argument("--name", required=True)
    sp = add("hide-deck", cmd_hide_deck, "hide a deck from the switcher (folder stays)"); sp.add_argument("deck_ref")
    sp = add("unhide-deck", cmd_unhide_deck, "show a hidden deck in the switcher again"); sp.add_argument("deck_ref")
    sp = add("trash-deck", cmd_trash_deck, "move a deck to _trash (owner asked)"); sp.add_argument("deck_ref")
    sp.add_argument("--owner-asked", action="store_true")
    sp = sub.add_parser("loose-ends", help="CU thread words and metadata [[links]] with no card; shows where each comes from (read only)",  # DBX_LOOSEENDS 20261209
                        description="List words used in CU threads and [[links]] written in Cabinet metadata (IO, CU, AB, DX) "
                                    "that have no matching card or page. Each entry shows whether it comes from threads, "
                                    "metadata or both, and the cards that reference it. A name on two or more distinct "
                                    "cards, counting both sources, is called for. Plain metadata values are ignored.")
    sp.set_defaults(fn=cmd_loose_ends)
    sp.add_argument("--deck", dest="decks", action="append", default=[], help="deck id or name (repeat; default all decks)")
    sp.add_argument("--json", action="store_true", default=argparse.SUPPRESS)
    return p


def main(argv: list[str] | None = None) -> int:
    raw = sys.argv[1:] if argv is None else argv
    args = build().parse_args(raw)
    args.focus_explicit = "--focus" in raw
    for k, v in (("deck", ""), ("by", os.environ.get("DBX_BY") or "agent"), ("json", False), ("focus", True)):
        if not hasattr(args, k):
            setattr(args, k, v)
    try:
        if args.cmd in ("newdeck", "new", "write", "house", "field", "pin", "thread", "link", "stamp", "note", "move", "trash",
                        "title-bin", "rename-bin", "move-bin", "trash-bin",
                        "title-deck", "rename-deck", "hide-deck", "unhide-deck", "trash-deck"):
            if args.cmd in ("move", "trash", "move-bin", "trash-bin", "trash-deck"):
                _asked(args, "Moving/trashing a card, bin or deck happens")
            guard_writes(args)
        return int(args.fn(args) or 0)
    except Fail as e:
        print(str(e), file=sys.stderr)
        return e.code
    except TimeoutError as e:
        print(f"busy: {e}", file=sys.stderr)
        return 1
    except (OSError, UnicodeError) as e:
        print(f"not written: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
