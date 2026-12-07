#!/usr/bin/env python3
"""
NotEnoughNotes D2f Automated axe-core Accessibility Gate (axe_d2f.py)
=====================================================================
Runs axe-core (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa + best-practice ARIA checks)
against EVERY mockup state in the shot table, in BOTH light and dark themes.

Asserts ZERO critical and ZERO serious violations (exits non-zero if any).
Logs any moderate/minor findings for full transparency.

axe.min.js is loaded read-only from AXE_PATH env var (defaulting to the b0-scaffold
installation). Never modifies b0-scaffold.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlencode
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
MOCKUPS = ROOT / "mockups"
DEFAULT_AXE = r"C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b0-scaffold\node_modules\axe-core\axe.min.js"

# Import TARGETS from shoot_d2.py so axe covers every single shot state
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shoot_d2 import TARGETS  # noqa: E402


def with_theme(query: str, theme: str) -> str:
    q = query.lstrip("?")
    params = parse_qs(q, keep_blank_values=True)
    params["theme"] = [theme]
    flat = [(k, v) for k, vs in params.items() for v in vs]
    return "?" + urlencode(flat)


def build_cases() -> list[tuple[str, str, int, int]]:
    """Deduplicate (html_file, query_with_theme, width, height) for BOTH light and dark."""
    seen: set[tuple[str, str, int, int]] = set()
    cases: list[tuple[str, str, int, int]] = []
    for _fname, html_name, query, width, height, _min_c in TARGETS:
        for theme in ("light", "dark"):
            q2 = with_theme(query, theme)
            key = (html_name, q2, width, height)
            if key not in seen:
                seen.add(key)
                cases.append(key)
    # Also include index.html in light & dark
    for theme in ("light", "dark"):
        key = ("index.html", f"?theme={theme}", 1180, 820)
        if key not in seen:
            seen.add(key)
            cases.append(key)
    return cases


def main() -> int:
    axe_path = Path(os.environ.get("AXE_PATH", DEFAULT_AXE))
    if not axe_path.is_file():
        print(f"ERROR: axe.min.js not found at {axe_path}", file=sys.stderr)
        return 2

    cases = build_cases()
    print(f"axe-core gate: {len(cases)} (page x state x viewport x theme) checks")
    print(f"axe script: {axe_path} (read-only)")
    print("-" * 96)

    crit_total = 0
    serious_total = 0
    mod_total = 0
    minor_total = 0
    failed_cases: list[str] = []
    mod_minor_notes: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            for html_name, query, width, height in cases:
                url = (MOCKUPS / html_name).resolve().as_uri() + query
                ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1.0)
                page = ctx.new_page()
                page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(("file://", "data:")) else route.abort())
                page.goto(url, wait_until="load")
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(40)
                page.add_script_tag(path=str(axe_path))
                res = page.evaluate(
                    """async () => {
                        return await axe.run(document, {
                            runOnly: {
                                type: 'tag',
                                values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
                            }
                        });
                    }"""
                )
                ctx.close()

                violations = res.get("violations", [])
                c_cnt = s_cnt = m_cnt = n_cnt = 0
                case_errs = []
                for v in violations:
                    imp = v.get("impact") or "minor"
                    vid = v.get("id")
                    nodes = v.get("nodes", [])
                    first_target = nodes[0]["target"][0] if nodes and nodes[0].get("target") else ""
                    first_msg = (nodes[0].get("failureSummary") or v.get("help") or "").replace("\n", " ")[:120]
                    if imp == "critical":
                        c_cnt += len(nodes)
                        case_errs.append(f"[CRITICAL] {vid} ({len(nodes)}): {first_target} -> {first_msg}")
                    elif imp == "serious":
                        s_cnt += len(nodes)
                        case_errs.append(f"[SERIOUS]  {vid} ({len(nodes)}): {first_target} -> {first_msg}")
                    elif imp == "moderate":
                        m_cnt += len(nodes)
                        mod_minor_notes.append(f"  [moderate] {html_name}{query} @{width}x{height}: {vid} ({len(nodes)}) {first_target}")
                    else:
                        n_cnt += len(nodes)
                        mod_minor_notes.append(f"  [minor]    {html_name}{query} @{width}x{height}: {vid} ({len(nodes)}) {first_target}")

                crit_total += c_cnt
                serious_total += s_cnt
                mod_total += m_cnt
                minor_total += n_cnt

                status = "OK" if (c_cnt == 0 and s_cnt == 0) else "FAIL"
                label = f"{html_name}{query}"
                if len(label) > 58:
                    label = label[:55] + "..."
                print(f"{status:<5} {label:<60} {f'{width}x{height}':<10} crit={c_cnt} ser={s_cnt} mod={m_cnt} min={n_cnt}")
                if case_errs:
                    failed_cases.append(f"{html_name}{query} @{width}x{height}")
                    for ce in case_errs:
                        print(f"      -> {ce}")
        finally:
            browser.close()

    print("-" * 96)
    print(f"Summary: {len(cases)} checks | critical={crit_total} | serious={serious_total} | moderate={mod_total} | minor={minor_total}")
    if mod_minor_notes:
        print("\nModerate / Minor notes (first 25):")
        for line in mod_minor_notes[:25]:
            print(line)
        if len(mod_minor_notes) > 25:
            print(f"  ... and {len(mod_minor_notes) - 25} more moderate/minor notes")

    if crit_total > 0 or serious_total > 0:
        print(f"\nFAIL: {len(failed_cases)} case(s) had critical or serious violations.")
        return 1
    print("\nPASS: 0 critical, 0 serious axe-core violations across all states and themes!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
