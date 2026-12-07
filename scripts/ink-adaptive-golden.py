#!/usr/bin/env python3
"""
Writes src/test/ink/adaptiveGolden.ts: the reference output of `adapt_custom_ink`
(docs/design/tools/contrast.py) for all 4,096 #RGB inputs on the two dark papers.

Usage (from the repo root):
  python scripts/ink-adaptive-golden.py           # regenerate
  python scripts/ink-adaptive-golden.py --check   # exit 1 when the committed file is stale

Python 3.12 standard library only. The output is Prettier-clean as written.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTRAST_PATH = ROOT / "docs" / "design" / "tools" / "contrast.py"
TOKENS_PATH = ROOT / "docs" / "design" / "tokens.json"
OUT_PATH = ROOT / "src" / "test" / "ink" / "adaptiveGolden.ts"
PER_LINE = 8


def load_contrast():
    spec = importlib.util.spec_from_file_location("nen_contrast", CONTRAST_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {CONTRAST_PATH}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def rgb_inputs() -> list[str]:
    out = []
    for i in range(4096):
        r, g, b = (i >> 8) & 15, (i >> 4) & 15, i & 15
        out.append("#{0:X}{0:X}{1:X}{1:X}{2:X}{2:X}".format(r, g, b))
    return out


def render() -> str:
    contrast = load_contrast()
    tokens = json.loads(TOKENS_PATH.read_text(encoding="utf-8"))
    rule = tokens["ink"]["adaptiveRule"]
    papers = [
        tokens["paper"]["dark"]["surface"]["$value"].upper(),
        tokens["paper"]["oled"]["surface"]["$value"].upper(),
    ]
    inputs = rgb_inputs()
    lines = [
        "/*",
        " * GENERATED FILE — DO NOT EDIT BY HAND.",
        " * Source: adapt_custom_ink in docs/design/tools/contrast.py with ink.adaptiveRule from",
        " * docs/design/tokens.json. Regenerate with: python scripts/ink-adaptive-golden.py",
        " */",
        "",
        "/** The dark papers the golden outputs were computed on, in order. */",
        "export const ADAPTIVE_GOLDEN_PAPERS = [{}] as const;".format(
            ", ".join("'{}'".format(p) for p in papers)
        ),
        "",
        "/**",
        " * Per paper: input i (0–4095) is #RGB with R = i >> 8, G = (i >> 4) & 15, B = i & 15, each",
        " * digit doubled. Each string holds 8 consecutive outputs as RRGGBB (no '#').",
        " */",
        "export const ADAPTIVE_GOLDEN: readonly (readonly string[])[] = [",
    ]
    for paper in papers:
        outs = [contrast.adapt_custom_ink(h, paper, rule).upper().lstrip("#") for h in inputs]
        lines.append("  [")
        for k in range(0, len(outs), PER_LINE):
            lines.append("    '{}',".format("".join(outs[k : k + PER_LINE])))
        lines.append("  ],")
    lines.append("];")
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    parser.add_argument("--check", action="store_true", help="exit 1 when the file is stale")
    args = parser.parse_args()
    text = render()
    if args.check:
        current = OUT_PATH.read_text(encoding="utf-8") if OUT_PATH.exists() else ""
        if current != text:
            print(f"{OUT_PATH.relative_to(ROOT)} is stale; run python scripts/ink-adaptive-golden.py")
            return 1
        print(f"{OUT_PATH.relative_to(ROOT)} is up to date")
        return 0
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(text, encoding="utf-8", newline="\n")
    print(f"wrote {OUT_PATH.relative_to(ROOT)} ({len(text.encode('utf-8'))} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
