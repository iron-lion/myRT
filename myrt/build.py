"""Assemble the final single-file HTML."""
from __future__ import annotations

import json
from pathlib import Path

from .compile import compile_tree
from .schema import load

PKG = Path(__file__).parent


def load_theme(name_or_path: str) -> dict:
    p = Path(name_or_path)
    if not p.suffix:
        p = PKG / "themes" / f"{name_or_path}.json"
    return json.loads(p.read_text(encoding="utf-8"))


def _js(obj: object) -> str:
    # "</" must not appear inside an inline <script>.
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/")


def build(src_path: str, out_path: str, theme: str = "dark-neon") -> None:
    data = compile_tree(load(src_path))
    html = (PKG / "web" / "template.html").read_text(encoding="utf-8")
    js = (PKG / "web" / "viewer.js").read_text(encoding="utf-8")
    html = (
        html.replace("/*__DATA__*/", _js(data))
        .replace("/*__THEME__*/", _js(load_theme(theme)))
        .replace("/*__JS__*/", js)
    )
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
