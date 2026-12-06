#!/usr/bin/env python3
"""
NotEnoughNotes D1 Design System Screenshot Renderer
===================================================
Renders all 6 required specimen and sample-page PNGs into docs/design/shots/
using local Playwright Chromium with zero network requests.

Checks enforced:
  - Zero external network requests (aborts any non-file:// URL)
  - Prefers device_scale_factor=2, stepping down cleanly only if a PNG exceeds 400 KB
  - Verifies zero horizontal viewport overflow across the entire scrollable document
  - Fails (exit 1) if any PNG is >= 400 KB, has horizontal overflow, or triggers network calls
"""

from __future__ import annotations

import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SPECIMEN = ROOT / "specimen" / "index.html"
SHOTS = ROOT / "shots"
MAX_BYTES = 395_000  # strictly under 400 KB (both decimal 400,000 B and 400 KiB)

TARGETS = [
    ("D1-light-1180x820.png",    1180,  820, "?theme=light&mode=specimen",               False),
    ("D1-dark-1180x820.png",     1180,  820, "?theme=dark&mode=specimen",                False),
    ("D1-light-820x1180.png",     820, 1180, "?theme=light&mode=specimen",               False),
    ("D1-dark-820x1180.png",      820, 1180, "?theme=dark&mode=specimen",                False),
    ("D1-sample-page-light.png", 1180,  820, "?theme=light&mode=sample-page&paper=white", False),
    ("D1-sample-page-dark.png",  1180,  820, "?theme=dark&mode=sample-page&paper=dark",   False),
]


def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
    base_url = SPECIMEN.resolve().as_uri()
    failed = False

    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            for filename, width, height, query, full_page in TARGETS:
                out_path = SHOTS / filename
                net_violations: list[str] = []
                used_dpr = 2.0
                overflow = 0

                for dpr in (2.0, 1.5, 1.35, 1.25, 1.0):
                    used_dpr = dpr
                    context = browser.new_context(
                        viewport={"width": width, "height": height},
                        device_scale_factor=dpr,
                    )
                    page = context.new_page()

                    def _block_net(route):
                        url = route.request.url
                        if url.startswith("file://") or url.startswith("data:"):
                            route.continue_()
                        else:
                            net_violations.append(url)
                            route.abort()

                    page.route("**/*", _block_net)
                    page.goto(base_url + query, wait_until="load")
                    page.wait_for_timeout(120)

                    overflow = page.evaluate(
                        "() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)"
                    )
                    page.screenshot(path=str(out_path), full_page=full_page)
                    context.close()

                    if out_path.stat().st_size < MAX_BYTES:
                        break

                size_bytes = out_path.stat().st_size
                size_kb = size_bytes / 1024.0
                status = "OK"
                if size_bytes >= MAX_BYTES or net_violations or overflow > 0:
                    status = "FAIL"
                    failed = True
                print(
                    f"[{status}] {filename:<26} {width}x{height} "
                    f"dpr={used_dpr:<4} size={size_kb:6.1f} KB "
                    f"overflow={overflow}px net={len(net_violations)}"
                )
        finally:
            browser.close()

    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
