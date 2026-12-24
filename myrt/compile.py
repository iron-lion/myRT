"""Source dict -> compiled, array-oriented dict (see CLAUDE.md "Data model")."""
from __future__ import annotations

import math
import zlib
from typing import Any

FORMAT_VERSION = 4
LANE_W = 220.0       # horizontal distance between leaf-theme beams
Y_PER_YEAR = 160.0   # vertical distance per year (newer = higher = smaller y)
PAD = 80.0
LOG_PIVOT = 2015     # years >= pivot are linear; older years are placed on a log scale
LOG_K = 1.2          # log-scale strength: older-than-pivot offset = Y_PER_YEAR * LOG_K * ln(1 + years_before_pivot)


def _jitter(key: str, span: float) -> float:
    """Deterministic jitter in [-span/2, span/2) from a string key."""
    return (zlib.crc32(key.encode()) % 10_000 / 10_000 - 0.5) * span


def y_of(year: int, year_max: int) -> float:
    """World y for a year (newer = smaller y). Linear from year_max down to LOG_PIVOT, log-compressed before it."""
    pivot = min(LOG_PIVOT, year_max)
    y = (year_max - max(year, pivot)) * Y_PER_YEAR
    if year < pivot:
        y += Y_PER_YEAR * LOG_K * math.log(1 + pivot - year)
    return y


def y_span(year: int, year_max: int) -> float:
    """Local vertical size of one year at `year` (for sizing jitter)."""
    if year >= LOG_PIVOT:
        return Y_PER_YEAR
    return max(Y_PER_YEAR * 0.15, Y_PER_YEAR * LOG_K / (1 + LOG_PIVOT - year))


def compile_tree(src: dict[str, Any]) -> dict[str, Any]:
    papers = sorted(src["papers"], key=lambda p: (p["year"], p["id"]))
    index = {p["id"]: i for i, p in enumerate(papers)}
    themes = src["themes"]
    tidx = {t["id"]: i for i, t in enumerate(themes)}
    year_min = min(p["year"] for p in papers)
    year_max = max(p["year"] for p in papers)

    # Theme tree: children in source order; leaves get consecutive lanes (DFS) so siblings sit side by side.
    children: dict[str, list[str]] = {t["id"]: [] for t in themes}
    roots: list[str] = []
    for t in themes:
        (children[t["parent"]] if t.get("parent") else roots).append(t["id"])
    lane_x: dict[str, float] = {}
    leaves_of: dict[str, list[str]] = {}
    depth: dict[str, int] = {}
    height: dict[str, int] = {}

    def walk(tid: str, d: int) -> None:
        depth[tid] = d
        if not children[tid]:
            lane_x[tid] = len(lane_x) * LANE_W
            leaves_of[tid], height[tid] = [tid], 0
            return
        leaves_of[tid] = []
        for c in children[tid]:
            walk(c, d + 1)
            leaves_of[tid] += leaves_of[c]
        height[tid] = 1 + max(height[c] for c in children[tid])

    for r in roots:
        walk(r, 0)

    xs, ys = [], []
    for p in papers:
        xs.append(round(lane_x[p["theme"]] + _jitter(p["id"] + "x", LANE_W * 0.35), 1))
        ys.append(round(y_of(p["year"], year_max) + _jitter(p["id"] + "y", y_span(p["year"], year_max) * 0.6), 1))

    # CSR out-edges (citing -> cited), duplicates removed, sorted for determinism.
    out: list[set[int]] = [set() for _ in papers]
    for a, b in src["cites"]:
        out[index[a]].add(index[b])
    off, to = [0], []
    for s in out:
        to.extend(sorted(s))
        off.append(len(to))

    # Beams: one per theme (leaf or group). Straight vertical line at the mean x of its leaf lanes,
    # spanning the years of all descendant papers. Group beams are the merged form of their children.
    beams = []
    for t in themes:
        tid = t["id"]
        lx = [lane_x[l] for l in leaves_of[tid]]
        years = [p["year"] for p in papers if p["theme"] in leaves_of[tid]]
        pts: list[float] = []
        ly = 0.0   # world y of the topic-name box: top-level at the beam's top end, deeper topics one year above their newest paper
        if years:
            cx = sum(lx) / len(lx)
            pts = [cx, round(y_of(max(years), year_max) - PAD, 1),
                   cx, round(y_of(min(years), year_max) + PAD, 1)]
            ly = pts[1] if depth[tid] == 0 else round(y_of(max(years), year_max) - Y_PER_YEAR, 1)
        beams.append({
            "label": t["label"],
            "abstract": t.get("abstract", ""),
            "color": t["color"],
            "pts": pts,
            "ly": ly,
            "parent": tidx[t["parent"]] if t.get("parent") else -1,
            "depth": depth[tid],
            "h": height[tid],
            "span": max(lx) - min(lx),
        })

    return {
        "v": FORMAT_VERSION,
        "n": len(papers),
        "years": [year_min, year_max],
        "ypy": Y_PER_YEAR,
        "ymap": [year_max, LOG_PIVOT, Y_PER_YEAR, LOG_K],
        "id": [p["id"] for p in papers],
        "title": [p["title"] for p in papers],
        "authors": [", ".join(p.get("authors", [])) for p in papers],
        "year": [p["year"] for p in papers],
        "url": [p.get("url", "") for p in papers],
        "theme": [tidx[p["theme"]] for p in papers],
        "mine": [1 if p.get("mine") else 0 for p in papers],
        "x": xs,
        "y": ys,
        "search": [
            " ".join([p["title"], ", ".join(p.get("authors", [])), str(p["year"]), p["id"]]).lower()
            for p in papers
        ],
        "off": off,
        "to": to,
        "beams": beams,
    }
