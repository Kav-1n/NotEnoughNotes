#!/usr/bin/env python3
"""
NotEnoughNotes D2f Round 2 — Real Clipping, Toolbar Parity & Full State x Width Gate
====================================================================================
Proves F1, F2, m2, and n7 directly in Playwright Chromium against docs/design/toolbar-rows.json:

1. JSON geometry math check:
   Verifies every horizontalRows and verticalRows threshold in toolbar-rows.json matches
   the deterministic fixed-geometry formula.

2. F1 — Real editor clipping & toolbar-rows.json parity sweep:
   Loads editor.html across:
     - 320..1440 pt in 4 pt steps
     - Every toolbar-rows.json threshold -1, at, +1
     - Real iPad widths: 744, 768, 810, 820, 834, 1024, 1080, 1112, 1133, 1180, 1194, 1210, 1366, 1376
   Across states:
     - writing + sync=synced, offline, reconnect, error
     - writing + 40-character notebook title (worst-case title)
   Asserts at EVERY width:
     - document.documentElement.scrollWidth === viewport width
     - Every visible interactive element has 0 <= left and right <= vw
     - No visible unclipped interactive element intersects the 20 pt edge band or 72x44 window controls
     - Rendered toolbar items (left, center, right) and bottom-corner addPage match toolbar-rows.json in exact order

3. F1 — Zero toolbar jitter check:
   At representative 3-island widths (744, 912, 1024, 1133, 1180, 1366), verifies center and right
   tool buttons stay at identical X coordinates across synced, offline, reconnect, error, and 40-char title.

4. F1 — Vertical dock (dock=left and dock=right):
   Checks viewport heights 744, 768, 810, 820, 834, 1024 at width 1180:
     - Zero clipping, zero overflow, zero edge-band / 72x44 intersections
     - Rendered vertical rail items match toolbar-rows.json verticalRows in exact order

5. F2 & n7 — Full mockup page x state x width matrix:
   Checks every mockup page and state across widths 320, 375, 414, 507, 744, 820, 1024, 1180, 1366
   (plus 390 for onboarding.html):
     - document.documentElement.scrollWidth === viewport width
     - Every visible interactive element sits horizontally inside [0, vw]
     - On onboarding.html?state=welcome at 390, also checks decorative toolbar pill and "3 of 5 done" pill
       sit inside [0, vw]
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
MOCKUPS = ROOT / "mockups"
ROWS_JSON = ROOT / "toolbar-rows.json"

EDGE_BAND = 20.0
WIN_CTRL_W = 72.0
WIN_CTRL_H = 44.0
LONG_TITLE = "Organic Chemistry 240 — Reaction Mechanisms"  # 43 chars (>= 40)

DEVICE_WIDTHS = [744, 768, 810, 820, 834, 1024, 1080, 1112, 1133, 1180, 1194, 1210, 1366, 1376]
VERTICAL_HEIGHTS = [744, 768, 810, 820, 834, 1024]
MATRIX_WIDTHS = [320, 375, 414, 507, 744, 820, 1024, 1180, 1366]

MOCKUP_STATES: list[tuple[str, str, list[int]]] = [
    ("editor.html", "?theme=light&state=writing", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=overflow&sync=reconnect", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=focus", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=lasso", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=textbox", MATRIX_WIDTHS),
    ("editor.html", "?theme=dark&state=radial", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=audio-record", MATRIX_WIDTHS),
    ("editor.html", "?theme=dark&state=audio-play", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=pdf", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=tab-reload", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=resume-recording", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=missing-blobs", MATRIX_WIDTHS),
    ("editor.html", "?theme=light&state=cant-save", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=grid", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=folder", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=empty-folder", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=first-run", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=search", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=trash", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=trash-delete-confirm", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=trash-toast", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=new-notebook", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=badges", MATRIX_WIDTHS),
    ("library.html", "?theme=light&state=small-states", MATRIX_WIDTHS),
    ("pages.html", "?theme=light&state=navigator", MATRIX_WIDTHS),
    ("onboarding.html", "?theme=light&state=welcome", sorted(set(MATRIX_WIDTHS + [390]))),
    ("onboarding.html", "?theme=light&state=install", sorted(set(MATRIX_WIDTHS + [390]))),
    ("settings.html", "?theme=light&state=gestures", MATRIX_WIDTHS),
    ("settings.html", "?theme=dark&state=sync", MATRIX_WIDTHS),
    ("settings.html", "?theme=light&state=sync-off", MATRIX_WIDTHS),
    ("settings.html", "?theme=light&state=sign-out-confirm", MATRIX_WIDTHS),
    ("settings.html", "?theme=light&state=about", MATRIX_WIDTHS),
    ("sync.html", "?theme=light&state=connect", MATRIX_WIDTHS),
    ("sync.html", "?theme=dark&state=popover-reconnect", MATRIX_WIDTHS),
    ("sync.html", "?theme=light&state=account-merge", MATRIX_WIDTHS),
    ("sync.html", "?theme=light&state=drive-full", MATRIX_WIDTHS),
    ("sync.html", "?theme=light&state=missing-permission", MATRIX_WIDTHS),
    ("sync.html", "?theme=light&state=storage-full", MATRIX_WIDTHS),
    ("states.html", "?theme=light", MATRIX_WIDTHS),
    ("tool-options.html", "?theme=light&state=pen", MATRIX_WIDTHS),
    ("export.html", "?theme=light", MATRIX_WIDTHS),
    ("shortcuts.html", "?theme=dark", MATRIX_WIDTHS),
    ("splash.html", "?theme=light", MATRIX_WIDTHS),
    ("index.html", "?theme=light", MATRIX_WIDTHS),
]


EDITOR_CHECK_JS = r"""
() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const scrollWidth = document.documentElement.scrollWidth;

  function isDisplayed(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const st = window.getComputedStyle(cur);
      if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
      cur = cur.parentElement;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isClippedByScrollAncestor(el, rect) {
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const st = window.getComputedStyle(p);
      if (st.overflowY === "auto" || st.overflowY === "scroll" || st.overflowY === "hidden" ||
          st.overflow === "auto" || st.overflow === "scroll" || st.overflow === "hidden") {
        const pr = p.getBoundingClientRect();
        if (rect.bottom > pr.bottom + 1 || rect.top < pr.top - 1 ||
            rect.right > pr.right + 1 || rect.left < pr.left - 1) {
          return true;
        }
      }
      p = p.parentElement;
    }
    return false;
  }

  const INTERACTIVE_SEL = [
    "button", "a[href]", "input", "select", "textarea", "summary",
    "[role='button']", "[role='menuitem']", "[role='radio']", "[role='tab']",
    "[role='switch']", "[role='checkbox']", "[role='treeitem']", "[tabindex]:not([tabindex='-1'])"
  ].join(",");

  const hits = [];
  for (const el of document.querySelectorAll(INTERACTIVE_SEL)) {
    if (!isDisplayed(el)) continue;
    if (el.classList.contains("nen-skip-link") && document.activeElement !== el) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= vh) continue;
    const clipped = isClippedByScrollAncestor(el, r);
    const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 44);
    hits.push({
      id: el.getAttribute("data-item-id") || "",
      label,
      left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      width: r.width, height: r.height, clipped
    });
  }

  function collectItems(sel) {
    const out = [];
    const root = document.querySelector(sel);
    if (!root) return out;
    for (const el of root.querySelectorAll("[data-item-id]")) {
      if (isDisplayed(el)) out.push(el.getAttribute("data-item-id"));
    }
    return out;
  }

  const left = collectItems("#editor-top-bar .left-island");
  const center = collectItems("#editor-top-bar .center-capsule");
  const right = collectItems("#editor-top-bar .right-island");

  const cornerAddBtn = document.querySelector(".regular-add-page-btn");
  const hasCornerAdd = cornerAddBtn ? isDisplayed(cornerAddBtn) : false;

  const buttonXs = {};
  for (const el of document.querySelectorAll("#editor-top-bar .center-capsule [data-item-id], #editor-top-bar .right-island [data-item-id]")) {
    if (!isDisplayed(el)) continue;
    const id = el.getAttribute("data-item-id");
    if (id && id !== "separator") {
      buttonXs[id] = Math.round(el.getBoundingClientRect().left * 10) / 10;
    }
  }

  return { vw, vh, scrollWidth, hits, left, center, right, hasCornerAdd, buttonXs };
}
"""

MATRIX_CHECK_JS = r"""
() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const scrollWidth = document.documentElement.scrollWidth;

  function isDisplayed(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const st = window.getComputedStyle(cur);
      if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
      cur = cur.parentElement;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  const INTERACTIVE_SEL = [
    "button", "a[href]", "input", "select", "textarea", "summary",
    "[role='button']", "[role='menuitem']", "[role='radio']", "[role='tab']",
    "[role='switch']", "[role='checkbox']", "[role='treeitem']", "[tabindex]:not([tabindex='-1'])"
  ].join(",");

  const badEls = [];
  for (const el of document.querySelectorAll(INTERACTIVE_SEL)) {
    if (!isDisplayed(el)) continue;
    if (el.classList.contains("nen-skip-link") && document.activeElement !== el) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -0.5 || r.right > vw + 0.5) {
      const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 44);
      badEls.push({ label, left: r.left, right: r.right, vw });
    }
  }

  // Extra check for onboarding welcome pills (n7)
  for (const el of document.querySelectorAll(".welcome-tools-pill, .welcome-progress-pill")) {
    if (!isDisplayed(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -0.5 || r.right > vw + 0.5) {
      badEls.push({ label: el.className, left: r.left, right: r.right, vw });
    }
  }

  return { vw, vh, scrollWidth, badEls };
}
"""


def expected_horizontal_row(rows: list[dict], width: int) -> dict:
    for row in reversed(rows):
        if width >= row["minWidth"]:
            return row
    return rows[0]


def expected_vertical_row(rows: list[dict], height: int) -> dict:
    for row in reversed(rows):
        if height >= row["minHeight"]:
            return row
    return rows[0]


def verify_json_math(spec: dict) -> list[str]:
    g = spec["geometry"]
    errors: list[str] = []

    def seq_w(items: list[str], compact: bool, chip_style: str) -> int:
        if not items:
            return 0
        total = g["compactIslandChrome"] if compact else g["islandChrome"]
        for idx, it in enumerate(items):
            if it == "separator":
                total += g["separator"]
            elif it == "title":
                total += g["titleMin"]
            elif it == "sync" and chip_style == "short":
                total += g["syncChipShortMax"]
            elif it == "sync" and chip_style == "full":
                total += g["syncChipWideMax"]
            else:
                total += g["target"]
            if it == "undo" and idx + 1 < len(items) and items[idx + 1] == "redo":
                total += g["undoRedoGap"]
        return total

    for row in spec["horizontalRows"]:
        compact = row["widthClass"] == "compact"
        chip_style = row["syncLabelStyle"]
        if row["layout"] == "unified":
            inset = 2 * g["compactEdgeInset"] if compact else (g["leftInset"] + g["rightInset"])
            calc = inset + seq_w(row["center"], compact, chip_style)
        else:
            inset = g["leftInset"] + g["rightInset"]
            calc = (
                inset
                + seq_w(row["left"], False, chip_style)
                + seq_w(row["center"], False, "none")
                + seq_w(row["right"], False, "none")
                + 2 * g["islandGap"]
            )
        if calc != row["computedMinWidth"]:
            errors.append(f"JSON math mismatch for {row['id']}: expected computedMinWidth={calc}, got {row['computedMinWidth']}")
        if calc > row["minWidth"]:
            errors.append(f"JSON row {row['id']} does not fit at minWidth={row['minWidth']} (needs {calc})")

    for vrow in spec["verticalRows"]:
        total = g["verticalTop"] + g["verticalBottom"] + g["islandChrome"]
        for idx, it in enumerate(vrow["items"]):
            total += g["verticalSeparator"] if it == "separator" else g["target"]
            if it == "undo" and idx + 1 < len(vrow["items"]) and vrow["items"][idx + 1] == "redo":
                total += g["undoRedoGap"]
        if total != vrow["computedMinHeight"]:
            errors.append(f"JSON vertical math mismatch for {vrow['id']}: expected {total}, got {vrow['computedMinHeight']}")
        if total > vrow["minHeight"]:
            errors.append(f"JSON vertical row {vrow['id']} does not fit at minHeight={vrow['minHeight']} (needs {total})")

    return errors


def check_editor_result(res: dict, row: dict, context: str, is_vertical: bool = False, vrow: dict | None = None) -> list[str]:
    errs: list[str] = []
    vw = float(res["vw"])
    vh = float(res["vh"])
    eps = 0.5

    if res["scrollWidth"] != res["vw"]:
        errs.append(f"{context}: scrollWidth={res['scrollWidth']} != vw={res['vw']}")

    for h in res["hits"]:
        lbl = h["label"]
        l, t, r, b = h["left"], h["top"], h["right"], h["bottom"]
        if l < -eps or r > vw + eps:
            errs.append(f"{context}: clipped '{lbl}' [{l:.1f}..{r:.1f}] outside [0..{vw:.0f}]")
        if not h["clipped"]:
            if l < EDGE_BAND - eps or t < EDGE_BAND - eps or r > vw - EDGE_BAND + eps or b > vh - EDGE_BAND + eps:
                errs.append(f"{context}: edge-band '{lbl}' [{l:.1f},{t:.1f},{r:.1f},{b:.1f}]")
            if l < WIN_CTRL_W - eps and t < WIN_CTRL_H - eps:
                errs.append(f"{context}: win-ctrl '{lbl}' [{l:.1f},{t:.1f}] overlaps 72x44")

    if is_vertical and vrow is not None:
        if res["left"] != row["left"]:
            errs.append(f"{context}: left mismatch got={res['left']} exp={row['left']}")
        if res["center"] != vrow["items"]:
            errs.append(f"{context}: vertical center mismatch got={res['center']} exp={vrow['items']}")
        if res["right"] != row["right"]:
            errs.append(f"{context}: right mismatch got={res['right']} exp={row['right']}")
    else:
        if res["left"] != row["left"]:
            errs.append(f"{context}: left mismatch got={res['left']} exp={row['left']}")
        if res["center"] != row["center"]:
            errs.append(f"{context}: center mismatch got={res['center']} exp={row['center']}")
        if res["right"] != row["right"]:
            errs.append(f"{context}: right mismatch got={res['right']} exp={row['right']}")
        exp_corner_add = "addPage" in row["bottomCorner"]
        if res["hasCornerAdd"] != exp_corner_add:
            errs.append(f"{context}: bottomCorner addPage got={res['hasCornerAdd']} exp={exp_corner_add}")

    return errs


def main() -> int:
    spec = json.loads(ROWS_JSON.read_text(encoding="utf-8"))
    h_rows = spec["horizontalRows"]
    v_rows = spec["verticalRows"]

    math_errs = verify_json_math(spec)
    if math_errs:
        print("FAIL: toolbar-rows.json math check:")
        for e in math_errs:
            print(f"  - {e}")
        return 1
    print(f"[OK] toolbar-rows.json math verified ({len(h_rows)} horizontal rows, {len(v_rows)} vertical rows)")

    # Build sweep width list: 320..1440 step 4 + every threshold (-1, 0, +1) + real iPad device widths
    sweep_set = set(range(320, 1441, 4))
    for r in h_rows:
        mw = r["minWidth"]
        for d in (-1, 0, 1):
            if 320 <= mw + d <= 1440:
                sweep_set.add(mw + d)
    for w in DEVICE_WIDTHS:
        sweep_set.add(w)
    sweep_widths = sorted(sweep_set)

    all_errors: list[str] = []
    jitter_xs: dict[int, dict[str, dict[str, float]]] = {}
    jitter_widths = {744, 912, 1024, 1133, 1180, 1366}

    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1180, "height": 820}, device_scale_factor=1)
        page = context.new_page()

        def block_external(route):
            url = route.request.url
            if url.startswith("file://") or url.startswith("data:"):
                route.continue_()
            else:
                route.abort()

        page.route("**/*", block_external)

        # 1. Editor sweep across synced, offline, reconnect, error, and 40-char title
        variants = [
            ("synced",    "?theme=light&state=writing&sync=synced"),
            ("offline",   "?theme=light&state=writing&sync=offline"),
            ("reconnect", "?theme=light&state=writing&sync=reconnect"),
            ("error",     "?theme=light&state=writing&sync=error"),
            ("longtitle", f"?theme=light&state=writing&sync=reconnect&title={LONG_TITLE.replace(' ', '%20')}"),
        ]

        total_editor_checks = 0
        for vname, query in variants:
            url = (MOCKUPS / "editor.html").resolve().as_uri() + query
            page.set_viewport_size({"width": sweep_widths[0], "height": 820})
            page.goto(url, wait_until="load")
            page.evaluate("() => document.fonts.ready")
            for w in sweep_widths:
                page.set_viewport_size({"width": w, "height": 820})
                page.evaluate("() => { window.dispatchEvent(new Event('resize')); }")
                res = page.evaluate(EDITOR_CHECK_JS)
                row = expected_horizontal_row(h_rows, w)
                errs = check_editor_result(res, row, f"editor[{vname}]@{w}x820")
                all_errors.extend(errs)
                total_editor_checks += 1
                if w in jitter_widths:
                    jitter_xs.setdefault(w, {})[vname] = res["buttonXs"]

        print(f"[INFO] Editor horizontal sweep: {total_editor_checks} checks ({len(sweep_widths)} widths x {len(variants)} states)")

        # 2. Non-jitter check across sync states & 40-char title
        jitter_fails = 0
        for w in sorted(jitter_widths):
            base = jitter_xs[w]["synced"]
            for vname, xs in jitter_xs[w].items():
                if xs != base:
                    all_errors.append(f"jitter@{w}: '{vname}' button Xs {xs} != 'synced' {base}")
                    jitter_fails += 1
        print(f"[INFO] Editor non-jitter check: {len(jitter_widths)} widths x {len(variants)} variants (failures={jitter_fails})")

        # 3. Vertical dock check (dock=left and dock=right across 6 viewport heights)
        v_checks = 0
        for dock in ("left", "right"):
            url = (MOCKUPS / "editor.html").resolve().as_uri() + f"?theme=light&state=writing&dock={dock}"
            page.set_viewport_size({"width": 1180, "height": VERTICAL_HEIGHTS[0]})
            page.goto(url, wait_until="load")
            page.evaluate("() => document.fonts.ready")
            for h in VERTICAL_HEIGHTS:
                page.set_viewport_size({"width": 1180, "height": h})
                page.evaluate("() => { window.dispatchEvent(new Event('resize')); }")
                res = page.evaluate(EDITOR_CHECK_JS)
                row = expected_horizontal_row(h_rows, 1180)
                vrow = expected_vertical_row(v_rows, h)
                errs = check_editor_result(res, row, f"editor[dock={dock}]@1180x{h}", is_vertical=True, vrow=vrow)
                all_errors.extend(errs)
                v_checks += 1
        print(f"[INFO] Vertical dock check: {v_checks} checks (left/right x {len(VERTICAL_HEIGHTS)} heights)")

        # 4. Full mockup page x state x width overflow & containment matrix (F2 + n7)
        matrix_checks = 0
        for html_file, query, widths in MOCKUP_STATES:
            url = (MOCKUPS / html_file).resolve().as_uri() + query
            page.set_viewport_size({"width": widths[0], "height": 820})
            page.goto(url, wait_until="load")
            page.evaluate("() => document.fonts.ready")
            for w in widths:
                page.set_viewport_size({"width": w, "height": 820})
                page.evaluate("() => { window.dispatchEvent(new Event('resize')); }")
                res = page.evaluate(MATRIX_CHECK_JS)
                if res["scrollWidth"] != res["vw"]:
                    all_errors.append(f"matrix {html_file}{query}@{w}: scrollWidth={res['scrollWidth']} != vw={res['vw']}")
                for bad in res["badEls"]:
                    all_errors.append(
                        f"matrix {html_file}{query}@{w}: '{bad['label']}' [{bad['left']:.1f}..{bad['right']:.1f}] outside [0..{bad['vw']}]"
                    )
                matrix_checks += 1

        print(f"[INFO] Full state x width matrix: {matrix_checks} checks ({len(MOCKUP_STATES)} page-states)")

        browser.close()

    if all_errors:
        print(f"\nFAIL: {len(all_errors)} layout/clipping gate violation(s) found:")
        for e in all_errors[:80]:
            print(f"  - {e}")
        if len(all_errors) > 80:
            print(f"  ... and {len(all_errors) - 80} more")
        return 1

    print("\nPASS: Zero clipping, zero overflow, zero jitter, 100% toolbar-rows.json parity across all widths & states!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
