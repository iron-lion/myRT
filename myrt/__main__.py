import argparse

from .build import build


def main() -> None:
    ap = argparse.ArgumentParser(prog="myrt")
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="build an interactive HTML page")
    b.add_argument("input")
    b.add_argument("-o", "--out", default="out/tree.html")
    b.add_argument("--theme", default="dark-neon", help="theme name or path to JSON")
    a = ap.parse_args()
    build(a.input, a.out, a.theme)
    print(f"wrote {a.out}")


main()
