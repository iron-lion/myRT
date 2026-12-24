"""Load and validate the human-edited source JSON."""
from __future__ import annotations

import json
from typing import Any


class SchemaError(ValueError):
    pass


def load(path: str) -> dict[str, Any]:
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    validate(data)
    return data


def validate(d: dict[str, Any]) -> None:
    for key in ("themes", "papers", "cites"):
        if not isinstance(d.get(key), list):
            raise SchemaError(f"top-level '{key}' must be a list")

    themes: set[str] = set()
    for t in d["themes"]:
        for f in ("id", "label", "color"):
            if f not in t:
                raise SchemaError(f"theme {t!r} is missing '{f}'")
        if t["id"] in themes:
            raise SchemaError(f"duplicate theme id '{t['id']}'")
        themes.add(t["id"])

    parent: dict[str, str] = {}
    for t in d["themes"]:
        if t.get("parent") is not None:
            if t["parent"] not in themes:
                raise SchemaError(f"theme '{t['id']}' has unknown parent '{t['parent']}'")
            parent[t["id"]] = t["parent"]
    for tid in parent:  # cycle check
        cur, steps = tid, 0
        while cur in parent:
            cur = parent[cur]
            steps += 1
            if steps > len(themes):
                raise SchemaError(f"theme parent cycle through '{tid}'")
    group_ids = set(parent.values())

    ids: set[str] = set()
    for p in d["papers"]:
        for f in ("id", "title", "year", "theme"):
            if f not in p:
                raise SchemaError(f"paper {p.get('id', p)!r} is missing '{f}'")
        if p["id"] in ids:
            raise SchemaError(f"duplicate paper id '{p['id']}'")
        if p["theme"] not in themes:
            raise SchemaError(f"paper '{p['id']}' has unknown theme '{p['theme']}'")
        if not isinstance(p["year"], int):
            raise SchemaError(f"paper '{p['id']}': year must be an integer")
        if p["theme"] in group_ids:
            raise SchemaError(f"paper '{p['id']}' is in group theme '{p['theme']}'; use one of its sub-themes")
        ids.add(p["id"])

    for c in d["cites"]:
        if not (isinstance(c, list) and len(c) == 2):
            raise SchemaError(f"cite {c!r} must be [citing_id, cited_id]")
        for pid in c:
            if pid not in ids:
                raise SchemaError(f"cite {c!r} references unknown paper '{pid}'")
