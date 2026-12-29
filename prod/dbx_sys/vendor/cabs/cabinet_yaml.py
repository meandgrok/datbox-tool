"""Complete reading and minimal rewriting of cabinet YAML files.

Uses the PyYAML already bundled with datBOX. A write reads the whole file or
refuses; untouched entries keep their original text, including comments.
"""
from __future__ import annotations

import copy
import difflib
import json
import math
import re
import sys
from pathlib import Path
from typing import Any

_VENDOR = str(Path(__file__).resolve().parent / "vendor")
if _VENDOR not in sys.path:
    sys.path.append(_VENDOR)
import yaml  # noqa: E402


class UnsafeFile(ValueError):
    """The file cannot be rewritten without risking its contents."""


_NL = "\n"


def _split(text: str) -> list[str]:
    if not text:
        return []
    parts = text.split(_NL)
    out = [p + _NL for p in parts[:-1]]
    if parts[-1]:
        out.append(parts[-1])
    return out


class CabinetLoader(yaml.SafeLoader):
    """Standard YAML, keeping datBOX's scalar meaning: dates, yes/no and
    leading-zero strings stay text unless they are plain numbers."""
    yaml_implicit_resolvers: dict = {}

    def construct_mapping(self, node, deep=False):
        if not isinstance(node, yaml.MappingNode):
            return super().construct_mapping(node, deep=deep)
        out = {}
        for kn, vn in node.value:
            if not isinstance(kn, yaml.ScalarNode):
                raise yaml.constructor.ConstructorError(None, None, "a key is not plain text", kn.start_mark)
            if kn.tag == "tag:yaml.org,2002:merge":
                raise yaml.constructor.ConstructorError(None, None, "merge keys are not supported", kn.start_mark)
            k = self.construct_object(kn, deep=deep)
            if not isinstance(k, str):
                k = kn.value
            if k in out:
                raise yaml.constructor.ConstructorError(None, None, f"the key {k!r} appears twice", kn.start_mark)
            out[k] = self.construct_object(vn, deep=deep)
        return out


_IMPLICIT = [
    ("tag:yaml.org,2002:null", r"^(?:~|null|Null|NULL|)$", ["~", "n", "N", ""]),
    ("tag:yaml.org,2002:bool", r"^(?:true|True|TRUE|false|False|FALSE)$", list("tTfF")),
    ("tag:yaml.org,2002:int", r"^(?:0|-?[1-9][0-9]*)$", list("-0123456789")),
    ("tag:yaml.org,2002:float",
     r"^(?:[-+]?(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$",
     list("-+0123456789.")),
]
CabinetLoader.yaml_implicit_resolvers = {}
for _tag, _rx, _first in _IMPLICIT:
    CabinetLoader.add_implicit_resolver(_tag, re.compile(_rx, re.X), _first)

_TAGS = {
    "tag:yaml.org,2002:null", "tag:yaml.org,2002:bool", "tag:yaml.org,2002:int",
    "tag:yaml.org,2002:float", "tag:yaml.org,2002:str", "tag:yaml.org,2002:seq",
    "tag:yaml.org,2002:map",
}


class CabinetDumper(yaml.SafeDumper):
    # Quote strings that other apps (standard YAML) would read as dates,
    # booleans or numbers.
    yaml_implicit_resolvers = yaml.SafeDumper.yaml_implicit_resolvers

    def increase_indent(self, flow=False, indentless=False):
        return super().increase_indent(flow, False)


def _str_rep(dumper, value):
    style = None
    if "\n" in value and not any(
        (ord(c) < 32 and c != "\n") or c in "\u0085\u2028\u2029\ufeff" for c in value
    ):
        lines = value.split("\n")
        if not any(line.endswith((" ", "\t")) for line in lines) and not value[0] in " \t\n":
            style = "|"
    return dumper.represent_scalar("tag:yaml.org,2002:str", str(value), style=style)


CabinetDumper.add_representer(str, _str_rep)


def equal(a: Any, b: Any) -> bool:
    if type(a) is not type(b):
        return False
    if isinstance(a, dict):
        return list(a.keys()) == list(b.keys()) and all(equal(a[k], b[k]) for k in a) \
            or (a.keys() == b.keys() and all(equal(a[k], b[k]) for k in a))
    if isinstance(a, list):
        return len(a) == len(b) and all(equal(x, y) for x, y in zip(a, b))
    if isinstance(a, float) and math.isnan(a) and math.isnan(b):
        return True
    return bool(a == b)


def _events_check(text: str) -> None:
    docs = 0
    for ev in yaml.parse(text, Loader=CabinetLoader):
        if isinstance(ev, yaml.events.DocumentStartEvent):
            docs += 1
        if isinstance(ev, yaml.events.AliasEvent):
            raise UnsafeFile("it uses YAML aliases (*name)")
        if getattr(ev, "anchor", None) is not None:
            raise UnsafeFile("it uses YAML anchors (&name)")
        tag = getattr(ev, "tag", None)
        if tag is not None and tag not in _TAGS:
            raise UnsafeFile(f"it uses a YAML tag {tag}")
        if isinstance(ev, yaml.events.MappingStartEvent):
            pass
    if docs > 1:
        raise UnsafeFile("it holds more than one YAML document")


def _yaml_error(e: Exception) -> str:
    mark = getattr(e, "problem_mark", None)
    problem = getattr(e, "problem", None) or str(e).split("\n")[0]
    return f"line {mark.line + 1}: {problem}" if mark is not None else str(problem)


def parse(text: str) -> dict:
    """Read a whole mapping document, or raise UnsafeFile."""
    if text.startswith("\ufeff"):
        text = text[1:]
    try:
        _events_check(text)
        got = yaml.load(text, Loader=CabinetLoader)
    except UnsafeFile:
        raise
    except yaml.YAMLError as e:
        raise UnsafeFile(_yaml_error(e)) from None
    except (ValueError, RecursionError, TypeError, KeyError) as e:
        raise UnsafeFile(str(e) or type(e).__name__) from None
    if got is None:
        # An explicit null document is not an empty mapping.
        stripped = [ln.strip() for ln in text.splitlines()
                    if ln.strip() and not ln.lstrip().startswith("#") and ln.strip() not in ("---", "...")]
        if stripped:
            raise UnsafeFile("its top level is not a set of named fields")
        return {}
    if not isinstance(got, dict):
        raise UnsafeFile("its top level is not a set of named fields")
    return got


def dump(obj: dict, indent: int = 0) -> str:
    if not obj:
        return ""
    out = yaml.dump(obj, Dumper=CabinetDumper, sort_keys=False, allow_unicode=True,
                    default_flow_style=False, width=4096)
    if indent:
        pad = " " * indent
        out = "".join(pad + ln if ln.strip() else ln for ln in _split(out))
    return out


def dump_list(obj: list, indent: int = 0) -> str:
    out = yaml.dump(obj, Dumper=CabinetDumper, sort_keys=False, allow_unicode=True,
                    default_flow_style=False, width=4096)
    pad = " " * indent
    return "".join(pad + ln if ln.strip() else ln for ln in _split(out))


class _NoPatch(Exception):
    pass


def _compose(text: str):
    return yaml.compose(text, Loader=CabinetLoader)


def _end_line(node) -> int:
    """Last line (exclusive) that belongs to the actual nodes, without following comments."""
    if isinstance(node, yaml.MappingNode):
        end = node.start_mark.line
        for k, v in node.value:
            end = max(end, _end_line(k), _end_line(v))
        if node.flow_style:
            end = max(end, node.end_mark.line + (1 if node.end_mark.column else 0))
        return end
    if isinstance(node, yaml.SequenceNode):
        end = node.start_mark.line
        for v in node.value:
            end = max(end, _end_line(v))
        if node.flow_style:
            end = max(end, node.end_mark.line + (1 if node.end_mark.column else 0))
        return end
    m = node.end_mark
    if m.line == node.start_mark.line:
        return m.line + 1
    return m.line if m.column == 0 else m.line + 1


def _dedent(text: str, col: int) -> str:
    out = []
    for ln in _split(text):
        if not ln.strip():
            out.append(ln)
        elif ln[:col] == " " * col:
            out.append(ln[col:])
        else:
            raise _NoPatch()
    return "".join(out)


def _indent(text: str, col: int) -> str:
    pad = " " * col
    return "".join(pad + ln if ln.strip() else ln for ln in _split(text))


def _separate_tail(lines: list[str], node, key=None) -> tuple[str, str]:
    """Split comments and blank lines after an entry from the entry itself."""
    end = _end_line(node)
    if key is not None:
        end = max(end, _end_line(key))
    # Block scalars may consume trailing blank lines. Keep those with the scalar
    # when they are part of its value; other trailing blank/comment lines can move.
    cut = len(lines)
    while cut > 0:
        ln = lines[cut - 1].strip()
        if ln and not ln.startswith("#"):
            break
        if cut - 1 < end:
            break
        cut -= 1
    return "".join(lines[:cut]), "".join(lines[cut:])


def _entries(text: str, node) -> list[dict]:
    lines = _split(text)
    starts: list[int] = []
    result: list[dict] = []
    if isinstance(node, yaml.MappingNode):
        for kn, vn in node.value:
            if not isinstance(kn, yaml.ScalarNode):
                raise _NoPatch()
            line = kn.start_mark.line
            # Explicit "? key" entries are left to the outer fallback.
            if lines[line][:kn.start_mark.column].strip():
                raise _NoPatch()
            if kn.start_mark.column != node.start_mark.column:
                raise _NoPatch()
            starts.append(line)
            result.append({"key": kn.value, "kn": kn, "node": vn})
    elif isinstance(node, yaml.SequenceNode):
        for vn in node.value:
            line = vn.start_mark.line
            # A value may start on a later line than its dash ("-\n  x").
            if line >= len(lines):
                raise _NoPatch()
            before = lines[line][:vn.start_mark.column]
            if not re.fullmatch(r" *- +", before):
                raise _NoPatch()
            starts.append(line)
            result.append({"key": None, "kn": None, "node": vn})
    else:
        raise _NoPatch()
    if not starts or starts[0] != 0 or starts != sorted(set(starts)):
        raise _NoPatch()
    for i, row in enumerate(result):
        stop = starts[i + 1] if i + 1 < len(starts) else len(lines)
        body, tail = _separate_tail(lines[starts[i]:stop], row["node"], row["kn"])
        if row["kn"] is None and not body:
            raise _NoPatch()
        row["body"] = body if body.endswith("\n") else body + "\n"
        row["tail"] = tail
    return result


def _inline_comment(rest: str) -> str:
    """Return a trailing comment (with its spacing) from text after a value."""
    if not rest.strip():
        return ""
    m = re.fullmatch(r"([ \t]*#.*)", rest.rstrip("\n"))
    if m:
        return m.group(1)
    raise _NoPatch()


def _flow(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, allow_nan=False)


def _mapping_entry(row: dict, new_value: Any, old_value: Any) -> str:
    body = row["body"]
    kn, vn = row["kn"], row["node"]
    lines = _split(body)
    first = lines[0]
    if kn.end_mark.line != kn.start_mark.line:
        raise _NoPatch()
    key_end = kn.end_mark.column
    m = re.match(r"[ ]*:", first[key_end:])
    if not m:
        raise _NoPatch()
    colon_end = key_end + m.end()
    head = first[:colon_end]
    after = first[colon_end:]

    nested = (
        isinstance(vn, (yaml.MappingNode, yaml.SequenceNode))
        and not vn.flow_style
        and vn.start_mark.line > kn.start_mark.line
    )
    empty = isinstance(vn, yaml.ScalarNode) and vn.tag == "tag:yaml.org,2002:null" and vn.value == "" \
        and vn.style is None and not after.strip().startswith(("null", "~")) 
    if empty and after.strip() and not after.lstrip().startswith("#"):
        empty = False

    if nested or empty:
        comment = _inline_comment(after)
        child_col = vn.start_mark.column if nested else 2
        if nested:
            child = body[len(first):]
            old_child = child
            try:
                changed = _patch(_dedent(child, child_col), old_value, new_value)
                return head + comment + "\n" + _indent(changed, child_col)
            except (_NoPatch, yaml.YAMLError, UnsafeFile, IndexError, ValueError, KeyError, TypeError):
                pass
            # Keep comments belonging to this entry if the whole value must change.
            comments = _comments(old_child)
        else:
            comments = _comments(body[len(first):])
        return _render_pair(head, new_value, comment, comments, child_col if nested else 2)

    # Inline or scalar value on the same line as the key.
    comment = ""
    extra_comments: list[str] = []
    if vn.end_mark.line == vn.start_mark.line and not (
        isinstance(vn, yaml.ScalarNode) and vn.style in ("|", ">")
    ):
        rest = first[vn.end_mark.column:]
        comment = _inline_comment(rest) if vn.end_mark.line == 0 else ""
        if len(lines) > 1:
            raise _NoPatch()
    else:
        last = vn.end_mark.line
        if last < len(lines):
            frag = lines[last][vn.end_mark.column:]
            if frag.strip():
                comment = _inline_comment(frag)
        if isinstance(vn, yaml.ScalarNode) and vn.style in ("|", ">"):
            start = first[colon_end:]
            cm = re.search(r"[ \t]+#.*", start.rstrip("\n"))
            comment = cm.group(0) if cm else ""
        elif vn.flow_style if hasattr(vn, "flow_style") else False:
            extra_comments = _comments(body)

    if isinstance(new_value, dict) and new_value or isinstance(new_value, list) and new_value:
        is_flow = bool(getattr(vn, "flow_style", False))
        if is_flow and not extra_comments and _jsonable(new_value):
            return head + " " + _flow(new_value) + comment + "\n"
        return _render_pair(head, new_value, comment, extra_comments, 2)
    rendered = dump({"v": new_value})
    if not rendered.startswith("v:"):
        raise _NoPatch()
    rest = rendered[2:]
    if rest.count("\n") == 1:
        return head + rest.rstrip("\n") + comment + "\n"
    first_rest, remaining = rest.split("\n", 1)
    return head + first_rest + comment + "\n" + remaining + "".join(c + "\n" for c in extra_comments)


def _jsonable(v: Any) -> bool:
    try:
        json.dumps(v, allow_nan=False)
    except (TypeError, ValueError):
        return False
    return _string_keys(v)


def _string_keys(v: Any) -> bool:
    if isinstance(v, dict):
        return all(isinstance(k, str) and _string_keys(x) for k, x in v.items())
    if isinstance(v, list):
        return all(_string_keys(x) for x in v)
    return True


def _render_pair(head: str, value: Any, comment: str, comments: list[str], col: int) -> str:
    saved = "".join(" " * col + c + "\n" for c in comments)
    if isinstance(value, dict) and value:
        return head + comment + "\n" + dump(value, col) + saved
    if isinstance(value, list) and value:
        return head + comment + "\n" + dump_list(value, col) + saved
    rendered = dump({"v": value})[2:]
    if rendered.count("\n") == 1:
        return head + rendered.rstrip("\n") + comment + "\n" + saved
    first, rest = rendered.split("\n", 1)
    return head + first + comment + "\n" + rest + saved


def _comments(text: str) -> list[str]:
    """Find YAML comments, avoiding # inside quoted, plain and block scalars."""
    protected = [False] * (len(text) + 1)
    try:
        for tok in yaml.scan(text, Loader=CabinetLoader):
            if isinstance(tok, yaml.tokens.ScalarToken):
                a, b = tok.start_mark.index, tok.end_mark.index
                for i in range(a, min(b, len(text))):
                    protected[i] = True
    except yaml.YAMLError:
        return []
    out = []
    i = 0
    while i < len(text):
        if text[i] == "#" and not protected[i] and (i == 0 or text[i - 1] in " \t\r\n"):
            j = text.find("\n", i)
            if j < 0:
                j = len(text)
            out.append(text[i:j].rstrip("\r"))
            i = j
        else:
            i += 1
    return out


def _render_item(value: Any) -> str:
    return dump_list([value], 0)


def _list_item(row: dict, old: Any, new: Any) -> str:
    body = row["body"]
    lines = _split(body)
    vn = row["node"]
    m = re.match(r"(- +)", lines[0])
    if not m:
        raise _NoPatch()
    width = len(m.group(1))
    if isinstance(vn, yaml.MappingNode) and not vn.flow_style and isinstance(new, dict) and new:
        inner = " " * width + body[width:]
        try:
            changed = _patch(_dedent(inner, width), old, new)
            if changed.startswith(" ") or not changed:
                raise _NoPatch()
            return body[:width] + _indent(changed, width)[width:]
        except (_NoPatch, yaml.YAMLError, UnsafeFile, IndexError, ValueError, KeyError, TypeError):
            pass
    comments = _comments(body)
    rendered = _render_item(new)
    if comments:
        if rendered.count("\n") == 1 and len(comments) == 1:
            return rendered.rstrip("\n") + "  " + comments[0] + "\n"
        return "".join(c + "\n" for c in comments) + rendered
    return rendered


def _match_lists(old: list, new: list) -> list[tuple[str, int, int, int, int]]:
    """Align old and new list entries, preferring ids and labels."""
    def ident(x):
        if isinstance(x, dict):
            for k in ("id", "note_id", "label"):
                if k in x and x[k] not in (None, ""):
                    return (k, str(x[k]))
        return None

    # Exact common prefix/suffix plus identity matching.
    out: list[tuple[str, int, int, int, int]] = []
    sm = difflib.SequenceMatcher(None, [_sig(x) for x in old], [_sig(x) for x in new], autojunk=False)
    for tag, a, b, c, d in sm.get_opcodes():
        if tag == "equal":
            out.append((tag, a, b, c, d))
            continue
        # Pair entries inside the changed region by identity, then by position
        # when the counts are equal.
        used: set[int] = set()
        pairs: dict[int, int] = {}
        for j in range(c, d):
            ij = ident(new[j])
            if ij is None:
                continue
            for i in range(a, b):
                if i not in used and ident(old[i]) == ij:
                    pairs[j] = i
                    used.add(i)
                    break
        left_old = [i for i in range(a, b) if i not in used]
        left_new = [j for j in range(c, d) if j not in pairs]
        if len(left_old) == len(left_new):
            for i, j in zip(left_old, left_new):
                pairs[j] = i
        # Reordered entries: find them by identity anywhere below would be more
        # complex; fallback rendering still keeps their data and comments.
        order = [pairs[j] for j in range(c, d) if j in pairs]
        if order != sorted(order):
            pairs = {}
        oi = a
        for j in range(c, d):
            if j in pairs:
                i = pairs[j]
                for gone in range(oi, i):
                    out.append(("delete", gone, gone + 1, j, j))
                out.append(("replace", i, i + 1, j, j + 1))
                oi = i + 1
            else:
                out.append(("insert", oi, oi, j, j + 1))
        for gone in range(oi, b):
            out.append(("delete", gone, gone + 1, d, d))
    return out


def _sig(x: Any) -> str:
    return json.dumps(x, ensure_ascii=False, sort_keys=True, default=str) + repr(type(x).__name__)


def _patch(text: str, old: Any, new: Any) -> str:
    if equal(old, new):
        return text
    node = _compose(text)
    if isinstance(old, dict) and isinstance(new, dict) and isinstance(node, yaml.MappingNode) and not node.flow_style:
        rows = _entries(text, node)
        if [r["key"] for r in rows] != list(old.keys()):
            raise _NoPatch()
        common_old = [k for k in old if k in new]
        common_new = [k for k in new if k in old]
        if common_old != common_new:
            raise _NoPatch()
        out: list[str] = []
        for r in rows:
            k = r["key"]
            if k not in new:
                # An explicit removal removes the entry, but keeps its comments.
                out.extend(c + "\n" for c in _comments(r["body"]))
            elif equal(old[k], new[k]):
                out.append(r["body"])
            else:
                try:
                    out.append(_mapping_entry(r, new[k], old[k]))
                except (_NoPatch, yaml.YAMLError, UnsafeFile, IndexError, ValueError, KeyError, TypeError):
                    comments = _comments(r["body"])
                    out.extend(c + "\n" for c in comments)
                    out.append(dump({k: new[k]}))
            out.append(r["tail"])
        added = {k: v for k, v in new.items() if k not in old}
        if added:
            joined = "".join(out)
            # Append after the last real entry, before trailing footer comments.
            last = None
            # Preserve a footer that followed the whole collection.
            footer = rows[-1]["tail"] if rows else ""
            if footer and joined.endswith(footer):
                joined = joined[:len(joined) - len(footer)]
            if joined and not joined.endswith("\n"):
                joined += "\n"
            return joined + dump(added) + footer
        return "".join(out)

    if isinstance(old, list) and isinstance(new, list) and isinstance(node, yaml.SequenceNode) and not node.flow_style:
        if not new:
            raise _NoPatch()  # the parent writes an explicit empty list
        rows = _entries(text, node)
        if len(rows) != len(old):
            raise _NoPatch()
        out = []
        # Deleted entries may leave comments; keep all comments.
        for tag, a, b, c, d in _match_lists(old, new):
            if tag == "equal":
                for i in range(a, b):
                    out.append(rows[i]["body"] + rows[i]["tail"])
            elif tag == "replace":
                r = rows[a]
                out.append(_list_item(r, old[a], new[c]) + r["tail"])
            elif tag == "delete":
                r = rows[a]
                out.extend(cm + "\n" for cm in _comments(r["body"]))
                out.append(r["tail"])
            elif tag == "insert":
                out.append(_render_item(new[c]))
        return "".join(out)
    raise _NoPatch()


def _document_parts(text: str) -> tuple[str, str, str]:
    """Prefix before the root collection, the root collection, document-end suffix."""
    node = _compose(text)
    if node is None:
        return text, "", ""
    lines = _split(text)
    start = node.start_mark.line
    end = len(lines)
    for tok in yaml.scan(text, Loader=CabinetLoader):
        if isinstance(tok, yaml.tokens.DocumentEndToken):
            end = tok.start_mark.line
            break
    return "".join(lines[:start]), "".join(lines[start:end]), "".join(lines[end:])


def _line_endings(text: str) -> str:
    if "\r\n" in text:
        return "\r\n"
    return "\n"


def rewrite(original: bytes | None, new: dict) -> str:
    """Return the new text for a file, changing as little as possible.

    The returned text already has the file's original line endings and BOM.
    """
    if original is None:
        return dump(new)
    try:
        decoded = original.decode("utf-8")
    except UnicodeDecodeError:
        raise UnsafeFile("it is not UTF-8 text") from None
    bom = decoded.startswith("\ufeff")
    text = decoded[1:] if bom else decoded
    old = parse(text)
    if equal(old, new):
        return decoded
    eol = _line_endings(text)
    lf = text.replace("\r\n", "\n")
    if "\r" in lf:
        raise UnsafeFile("it uses old Mac line endings")
    final_nl = lf.endswith("\n") or not lf

    candidate = None
    try:
        prefix, core, suffix = _document_parts(lf)
        node = _compose(core) if core else None
        if isinstance(node, (yaml.MappingNode,)) and not node.flow_style and new:
            col = node.start_mark.column
            inner = _dedent(core if core.endswith("\n") else core + "\n", col)
            changed = _patch(inner, old, new)
            candidate = prefix + _indent(changed, col) + suffix
        elif not core:
            candidate = lf + ("" if not lf or lf.endswith("\n") else "\n") + dump(new)
            if suffix:
                candidate = prefix + dump(new) + suffix
        elif isinstance(node, yaml.MappingNode) and node.flow_style and core.count("\n") <= 1 and _jsonable(new):
            line = core.split("\n")[0]
            # trailing comment after the closing brace
            end = node.end_mark.column
            comment = _inline_comment(line[end:])
            candidate = prefix + _flow(new) + comment + "\n" + suffix
    except (_NoPatch, yaml.YAMLError, UnsafeFile, IndexError, ValueError, KeyError, TypeError):
        candidate = None

    def valid(c):
        if c is None:
            return False
        try:
            return equal(parse(c), new)
        except UnsafeFile:
            return False

    if candidate is not None and valid(candidate):
        before_comments = _comments(lf)
        after_comments = _comments(candidate)
        if not _contains_all(before_comments, after_comments):
            candidate = None
    else:
        candidate = None

    if candidate is None:
        # Unusual layout: rewrite from the complete reading, keeping every comment.
        comments = _comments(lf)
        markers_start = bool(re.match(r"---(?:[ \t]|\n|$)", lf))
        candidate = ("---\n" if markers_start else "")
        candidate += "".join(c + "\n" for c in comments)
        candidate += dump(new) if new else "{}\n"
        if re.search(r"(?m)^\.\.\.(?:[ \t].*)?$", lf):
            candidate += "...\n"
        if not valid(candidate):
            raise UnsafeFile("the changed file could not be written back exactly")

    if not final_nl and candidate.endswith("\n"):
        # Leave one final newline only when needed; both are valid YAML.
        candidate = candidate[:-1]
    if eol == "\r\n":
        candidate = candidate.replace("\n", "\r\n")
        # Mixed endings: restore each unchanged original line's own ending.
        crlf = text.count("\r\n")
        if text.count("\n") != crlf:
            candidate = _restore_mixed(text, candidate)
    return ("\ufeff" if bom else "") + candidate


def _contains_all(before: list[str], after: list[str]) -> bool:
    remaining = list(after)
    for c in before:
        if c not in remaining:
            return False
        remaining.remove(c)
    return True


def _restore_mixed(original: str, new: str) -> str:
    a = original.splitlines(keepends=True)
    b = new.splitlines(keepends=True)
    an = [x.rstrip("\r\n") for x in a]
    bn = [x.rstrip("\r\n") for x in b]
    out = list(b)
    for tag, i, j, k, l in difflib.SequenceMatcher(None, an, bn, autojunk=False).get_opcodes():
        if tag == "equal":
            for off in range(j - i):
                out[k + off] = a[i + off]
    return "".join(out)


def display_safe(v: Any, depth: int = 0) -> Any:
    """Convert values from an unusual file into something the window can show."""
    if depth > 50:
        return ""
    if isinstance(v, dict):
        return {str(k): display_safe(x, depth + 1) for k, x in v.items()}
    if isinstance(v, (list, tuple, set)):
        return [display_safe(x, depth + 1) for x in v]
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    if isinstance(v, bytes):
        return v.decode("utf-8", errors="replace")
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return str(v)


def card_name(folder: Path) -> str:
    folder = Path(folder)
    try:
        marker = (folder / "rosedoc.yaml").read_text(encoding="utf-8-sig")
        m = re.search(r"(?m)^title:[ \t]*(.+)$", marker)
        if m:
            title = m.group(1).strip()
            if len(title) >= 2 and title[0] == title[-1] and title[0] in "\"'":
                if title[0] == '"':
                    try:
                        title = json.loads(title)
                    except ValueError:
                        title = title[1:-1]
                else:
                    title = title[1:-1].replace("''", "'")
            if title and title != folder.stem:
                return f'"{title}" ({folder.name})'
    except (OSError, UnicodeError):
        pass
    return f'"{folder.name}"'


def refusal(folder: Path, name: str, reason: Any) -> UnsafeFile:
    return UnsafeFile(
        f"datBOX can't safely change {name} on {card_name(folder)}: {reason}. "
        "Nothing was saved. Fix that file by hand, then try again."
    )


def read_bytes(path: Path) -> bytes | None:
    try:
        return Path(path).read_bytes()
    except FileNotFoundError:
        return None
    except OSError as e:
        raise refusal(Path(path).parent, Path(path).name, f"it could not be read ({e.strerror or e})") from None


def read_strict(path: Path) -> tuple[bytes | None, dict]:
    path = Path(path)
    raw = read_bytes(path)
    if raw is None:
        return None, {}
    try:
        return raw, parse(raw.decode("utf-8-sig"))
    except UnicodeDecodeError:
        raise refusal(path.parent, path.name, "it is not UTF-8 text") from None
    except UnsafeFile as e:
        raise refusal(path.parent, path.name, str(e).rstrip(".")) from None


def clone(v: Any) -> Any:
    return copy.deepcopy(v)
