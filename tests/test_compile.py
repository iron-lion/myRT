import json
import unittest
from pathlib import Path

from myrt.compile import compile_tree
from myrt.schema import SchemaError, validate

EX = Path(__file__).parent.parent / "examples" / "tree.json"


class T(unittest.TestCase):
    def setUp(self):
        self.src = json.loads(EX.read_text())

    def test_csr_consistent(self):
        d = compile_tree(self.src)
        self.assertEqual(len(d["off"]), d["n"] + 1)
        self.assertEqual(d["off"][-1], len(d["to"]))
        self.assertEqual(len(d["to"]), len({tuple(c) for c in self.src["cites"]}))

    def test_deterministic(self):
        self.assertEqual(compile_tree(self.src), compile_tree(self.src))

    def test_dangling_cite(self):
        self.src["cites"].append(["p1", "nope"])
        with self.assertRaisesRegex(SchemaError, "nope"):
            validate(self.src)


if __name__ == "__main__":
    unittest.main()
