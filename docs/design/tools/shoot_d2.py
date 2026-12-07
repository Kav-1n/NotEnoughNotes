#!/usr/bin/env python3
"""
NotEnoughNotes D2/D2f Screen Mockup Renderer & Honest Automated Layout Gate
===========================================================================
Renders all D2 + D2f HTML mockups into docs/design/shots/ with Playwright Chromium
(plus WebKit cross-checks), blocks all external network requests, and FAILS (exit 1) if:
  1. Any page triggers an external network request (non-file:// / non-data:)
  2. Any page has horizontal overflow (scrollWidth > innerWidth)
  3. Any visible interactive element (button, a[href], input, select, textarea, summary,
     [role=button|menuitem|radio|tab|switch|checkbox|treeitem], [tabindex]:not([tabindex="-1"]))
     is < 44x44 CSS px (excluding off-screen unfocused skip links)
  4. Any visible unclipped interactive element intersects the 20 px outer edge band
  5. Any visible unclipped interactive element intersects top-left 72x44 window controls
  6. Any resting editor writing shot fails its honest canvas % budget:
     >= 90% at regular+ (>= 744pt), >= 95% in Focus Mode, >= 85% at compact/medium,
     measured WITHOUT self-tagging as 1 - (union area of all visible painted fixed/absolute/sticky
     chrome outside canvas/paper/traffic-lights/skip-link / viewport area)
  7. Any PNG is >= 400 KB (strict ceiling 395 KB) or total shots exceed 22 MB.
"""

from __future__ import annotations

import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
MOCKUPS = ROOT / "mockups"
SHOTS = ROOT / "shots"

MAX_PNG_BYTES = 395_000              # strictly < 400 KB
TARGET_PNG_BYTES = 260_000           # crisp Retina <= 260 KB; step down DPR 2 -> 1.5 -> 1.25 -> 1.0
MAX_TOTAL_BYTES = 22 * 1024 * 1024   # < 22 MB total across all D2 + D2f shots (D2f R10)

EDGE_BAND = 20.0
WIN_CTRL_W = 72.0
WIN_CTRL_H = 44.0
MIN_HIT = 44.0

# (filename, html_file, query, width, height, min_canvas_pct_or_None)
TARGETS: list[tuple[str, str, str, int, int, float | None]] = [
    # --- Original 42 D2 Shots (re-shot after D2f fixes) ---
    # Editor: width classes & themes (8)
    ("D2-editor-writing-light-1180x820.png",      "editor.html",       "?theme=light&state=writing",                 1180,  820, 90.0),
    ("D2-editor-writing-dark-1180x820.png",       "editor.html",       "?theme=dark&state=writing",                  1180,  820, 90.0),
    ("D2-editor-writing-light-820x1180.png",      "editor.html",       "?theme=light&state=writing",                  820, 1180, 90.0),
    ("D2-editor-writing-dark-1366x1024.png",      "editor.html",       "?theme=dark&state=writing",                  1366, 1024, 90.0),
    ("D2-editor-writing-light-744x1133.png",      "editor.html",       "?theme=light&state=writing",                  744, 1133, 90.0),
    ("D2-editor-writing-light-590x820.png",       "editor.html",       "?theme=light&state=writing",                  590,  820, 85.0),
    ("D2-editor-overflow-light-375x820.png",      "editor.html",       "?theme=light&state=overflow&sync=reconnect",  375,  820, None),
    ("D2-editor-writing-dark-320x820.png",        "editor.html",       "?theme=dark&state=writing",                   320,  820, 85.0),

    # Editor: docking, handedness, focus, tools, selection, pages, audio, PDF (13)
    ("D2-editor-dock-left-light-1180x820.png",    "editor.html",       "?theme=light&dock=left&state=writing",       1180,  820, 90.0),
    ("D2-editor-dock-bottom-dark-1180x820.png",   "editor.html",       "?theme=dark&dock=bottom&state=writing",      1180,  820, 90.0),
    ("D2-editor-lefthand-light-1180x820.png",     "editor.html",       "?theme=light&hand=left&dock=right&state=writing", 1180, 820, 90.0),
    ("D2-editor-focus-light-1180x820.png",        "editor.html",       "?theme=light&state=focus",                   1180,  820, 95.0),
    ("D2-tooloptions-pen-light-1180x820.png",     "tool-options.html", "?theme=light&state=pen",                     1180,  820, None),
    ("D2-tooloptions-pen-sheet-light-375x820.png","tool-options.html", "?theme=light&state=pen",                      375,  820, None),
    ("D2-editor-lasso-light-1180x820.png",        "editor.html",       "?theme=light&state=lasso",                   1180,  820, None),
    ("D2-editor-textbox-light-1180x820.png",      "editor.html",       "?theme=light&state=textbox",                 1180,  820, None),
    ("D2-editor-radial-dark-1180x820.png",        "editor.html",       "?theme=dark&state=radial",                   1180,  820, None),
    ("D2-pages-navigator-light-1180x820.png",     "pages.html",        "?theme=light&state=navigator",               1180,  820, None),
    ("D2-editor-audio-record-light-1180x820.png", "editor.html",       "?theme=light&state=audio-record",            1180,  820, 90.0),
    ("D2-editor-audio-play-dark-1180x820.png",    "editor.html",       "?theme=dark&state=audio-play",               1180,  820, 90.0),
    ("D2-editor-pdf-light-1180x820.png",          "editor.html",       "?theme=light&state=pdf",                     1180,  820, 90.0),

    # Library & Search (8)
    ("D2-library-grid-light-1180x820.png",        "library.html",      "?theme=light&state=grid",                    1180,  820, None),
    ("D2-library-grid-dark-1180x820.png",         "library.html",      "?theme=dark&state=grid",                     1180,  820, None),
    ("D2-library-grid-light-820x1180.png",        "library.html",      "?theme=light&state=grid",                     820, 1180, None),
    ("D2-library-grid-light-375x820.png",         "library.html",      "?theme=light&state=grid",                     375,  820, None),
    ("D2-library-empty-light-1180x820.png",       "library.html",      "?theme=light&state=empty-folder",            1180,  820, None),
    ("D2-library-search-light-1180x820.png",      "library.html",      "?theme=light&state=search",                  1180,  820, None),
    ("D2-library-trash-light-1180x820.png",       "library.html",      "?theme=light&state=trash",                   1180,  820, None),
    ("D2-library-new-notebook-light-1180x820.png","library.html",      "?theme=light&state=new-notebook",            1180,  820, None),

    # Settings (3)
    ("D2-settings-gestures-light-1180x820.png",   "settings.html",     "?theme=light&state=gestures",                1180,  820, None),
    ("D2-settings-sync-dark-1180x820.png",        "settings.html",     "?theme=dark&state=sync",                     1180,  820, None),
    ("D2-settings-about-light-820x1180.png",      "settings.html",     "?theme=light&state=about",                    820, 1180, None),

    # Sync & States Boards (4)
    ("D2-sync-connect-light-1180x820.png",        "sync.html",         "?theme=light&state=connect",                 1180,  820, None),
    ("D2-sync-popover-reconnect-dark-1180x820.png","sync.html",        "?theme=dark&state=popover-reconnect",        1180,  820, None),
    ("D2-states-board-light-1180x820.png",        "states.html",       "?theme=light",                               1180,  820, None),
    ("D2-states-board-dark-1180x820.png",         "states.html",       "?theme=dark",                                1180,  820, None),

    # Onboarding, Export, Shortcuts, Splash (6)
    ("D2-onboarding-welcome-light-1180x820.png",  "onboarding.html",   "?theme=light&state=welcome",                 1180,  820, None),
    ("D2-onboarding-install-light-820x1180.png",  "onboarding.html",   "?theme=light&state=install",                  820, 1180, None),
    ("D2-export-sheet-light-1180x820.png",        "export.html",       "?theme=light",                               1180,  820, None),
    ("D2-shortcuts-sheet-dark-1180x820.png",      "shortcuts.html",    "?theme=dark",                                1180,  820, None),
    ("D2-splash-light-1180x820.png",              "splash.html",       "?theme=light",                               1180,  820, None),
    ("D2-splash-dark-1180x820.png",               "splash.html",       "?theme=dark",                                1180,  820, None),

    # --- New D2f Shots (30) ---
    # Sync indicators at 590 & 375 + compact 414 + compact library folder (4)
    ("D2f-editor-sync-icon-590x820.png",          "editor.html",       "?theme=light&state=writing&sync=reconnect",   590,  820, 85.0),
    ("D2f-editor-sync-badge-375x820.png",         "editor.html",       "?theme=light&state=writing&sync=reconnect",   375,  820, 85.0),
    ("D2f-editor-compact-414x820.png",            "editor.html",       "?theme=light&state=writing&sync=synced",      414,  820, 85.0),
    ("D2f-library-compact-folder-375x820.png",    "library.html",      "?theme=light&state=folder",                   375,  820, None),

    # Reduced Transparency — Editor & Library, Light & Dark (4)
    ("D2f-editor-rt-light-1180x820.png",          "editor.html",       "?theme=light&state=writing&rt=true",         1180,  820, 90.0),
    ("D2f-editor-rt-dark-1180x820.png",           "editor.html",       "?theme=dark&state=writing&rt=true",          1180,  820, 90.0),
    ("D2f-library-rt-light-1180x820.png",         "library.html",      "?theme=light&state=grid&rt=true",            1180,  820, None),
    ("D2f-library-rt-dark-1180x820.png",          "library.html",      "?theme=dark&state=grid&rt=true",             1180,  820, None),

    # Increased Contrast — Editor & Library, Light & Dark (4)
    ("D2f-editor-hc-light-1180x820.png",          "editor.html",       "?theme=light&state=writing&contrast=more",   1180,  820, 90.0),
    ("D2f-editor-hc-dark-1180x820.png",           "editor.html",       "?theme=dark&state=writing&contrast=more",    1180,  820, 90.0),
    ("D2f-library-hc-light-1180x820.png",         "library.html",      "?theme=light&state=grid&contrast=more",      1180,  820, None),
    ("D2f-library-hc-dark-1180x820.png",          "library.html",      "?theme=dark&state=grid&contrast=more",       1180,  820, None),

    # Library at 200% text size (2)
    ("D2f-library-200pct-1180x820.png",           "library.html",      "?theme=light&state=grid&textScale=200",      1180,  820, None),
    ("D2f-library-200pct-744x1133.png",           "library.html",      "?theme=light&state=grid&textScale=200",       744, 1133, None),

    # Missing Sync, Storage & Lifecycle States (16)
    ("D2f-sync-account-merge-light-1180x820.png", "sync.html",         "?theme=light&state=account-merge",           1180,  820, None),
    ("D2f-sync-drive-full-light-1180x820.png",    "sync.html",         "?theme=light&state=drive-full",              1180,  820, None),
    ("D2f-sync-missing-perm-light-1180x820.png",  "sync.html",         "?theme=light&state=missing-permission",      1180,  820, None),
    ("D2f-sync-storage-full-light-1180x820.png",  "sync.html",         "?theme=light&state=storage-full",            1180,  820, None),
    ("D2f-library-badges-light-1180x820.png",     "library.html",      "?theme=light&state=badges",                  1180,  820, None),
    ("D2f-library-trash-toast-light-1180x820.png","library.html",      "?theme=light&state=trash-toast",             1180,  820, None),
    ("D2f-editor-tab-reload-light-1180x820.png",  "editor.html",       "?theme=light&state=tab-reload",              1180,  820, None),
    ("D2f-editor-resume-rec-light-1180x820.png",  "editor.html",       "?theme=light&state=resume-recording",        1180,  820, None),
    ("D2f-editor-missing-blobs-light-1180x820.png","editor.html",      "?theme=light&state=missing-blobs",           1180,  820, None),
    ("D2f-editor-cant-save-light-1180x820.png",   "editor.html",       "?theme=light&state=cant-save",               1180,  820, None),
    ("D2f-settings-sync-off-light-1180x820.png",  "settings.html",     "?theme=light&state=sync-off",                1180,  820, None),
    ("D2f-settings-signout-light-1180x820.png",   "settings.html",     "?theme=light&state=sign-out-confirm",        1180,  820, None),
    ("D2f-library-first-run-light-1180x820.png",  "library.html",      "?theme=light&state=first-run",               1180,  820, None),
    ("D2f-library-trash-del-confirm-1180x820.png","library.html",      "?theme=light&state=trash-delete-confirm",    1180,  820, None),
    ("D2f-library-small-states-1180x820.png",     "library.html",      "?theme=light&state=small-states",            1180,  820, None),
    ("D2f-editor-pdf-dark-1180x820.png",          "editor.html",       "?theme=dark&state=pdf",                      1180,  820, 90.0),

    # Round 2 F1 & F2 Additions (4)
    ("D2f-editor-writing-light-1024x768.png",     "editor.html",       "?theme=light&state=writing",                 1024,  768, 90.0),
    ("D2f-editor-writing-light-1133x744.png",     "editor.html",       "?theme=light&state=writing",                 1133,  744, 90.0),
    ("D2f-library-search-light-320x820.png",      "library.html",      "?theme=light&state=search",                   320,  820, None),
    ("D2f-library-small-states-light-320x820.png","library.html",      "?theme=light&state=small-states",             320,  820, None),
]

WEBKIT_CROSSCHECK = [
    ("editor.html",   "?theme=light&state=writing",                 1180,  820, 90.0),
    ("editor.html",   "?theme=dark&state=writing",                   320,  820, 85.0),
    ("editor.html",   "?theme=light&state=writing&rt=true",         1180,  820, 90.0),
    ("editor.html",   "?theme=dark&state=writing&contrast=more",    1180,  820, 90.0),
    ("library.html",  "?theme=light&state=grid",                     820, 1180, None),
    ("library.html",  "?theme=light&state=grid&textScale=200",       744, 1133, None),
    ("settings.html", "?theme=light&state=gestures",                1180,  820, None),
]

AUDIT_JS = r"""
() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const overflow = Math.max(0, document.documentElement.scrollWidth - vw);

  function isDisplayed(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const st = window.getComputedStyle(cur);
      if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) {
        return false;
      }
      cur = cur.parentElement;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isClippedByScrollAncestor(el, rect) {
    let isOverlay = false;
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const st = window.getComputedStyle(p);
      if (st.position === "fixed" || st.position === "sticky") isOverlay = true;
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
    // Normal document-flow items straddling the bottom fold of a scrollable page are viewport-clipped vertically
    if (!isOverlay && rect.bottom > vh + 1 && rect.left >= 0 && rect.right <= vw) {
      return true;
    }
    return false;
  }

  function hasVisiblePaint(el) {
    const st = window.getComputedStyle(el);
    const bg = st.backgroundColor;
    if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return true;
    if (st.backdropFilter && st.backdropFilter !== "none") return true;
    if (st.webkitBackdropFilter && st.webkitBackdropFilter !== "none") return true;
    if (st.boxShadow && st.boxShadow !== "none") return true;
    const bw = parseFloat(st.borderTopWidth) + parseFloat(st.borderRightWidth) +
               parseFloat(st.borderBottomWidth) + parseFloat(st.borderLeftWidth);
    if (bw > 0 && st.borderColor !== "rgba(0, 0, 0, 0)" && st.borderColor !== "transparent") return true;
    return false;
  }

  // Honest interactive-element selector (D2f R10 — covers every visible interactive control)
  const INTERACTIVE_SEL = [
    "button",
    "a[href]",
    "input",
    "select",
    "textarea",
    "summary",
    "[role='button']",
    "[role='menuitem']",
    "[role='radio']",
    "[role='tab']",
    "[role='switch']",
    "[role='checkbox']",
    "[role='treeitem']",
    "[tabindex]:not([tabindex='-1'])"
  ].join(",");

  const hits = [];
  for (const el of document.querySelectorAll(INTERACTIVE_SEL)) {
    if (!isDisplayed(el)) continue;
    // Skip off-screen unfocused skip links
    if (el.classList.contains("nen-skip-link") && document.activeElement !== el) continue;
    const r = el.getBoundingClientRect();
    // Skip controls completely scrolled outside viewport vertically (never skip horizontal clipping!)
    if (r.bottom <= 0 || r.top >= vh) continue;
    const clipped = isClippedByScrollAncestor(el, r);
    let isOverlay = false;
    let cur = el;
    while (cur && cur !== document.body) {
      const pos = window.getComputedStyle(cur).position;
      if (pos === "fixed" || pos === "sticky") { isOverlay = true; break; }
      cur = cur.parentElement;
    }
    const bottomFold = !isOverlay && document.documentElement.scrollHeight > vh + 1 && r.bottom > vh - 20;
    const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 44);
    hits.push({
      label,
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
      clipped,
      bottomFold
    });
  }

  // Honest chrome measurement (D2f R10 — NO [data-chrome] self-tagging!)
  // Collect union of every visible painted element inside any fixed/absolute/sticky layer
  // that is NOT inside canvas/paper/traffic-lights/skip-link.
  const chromes = [];
  const allEls = document.querySelectorAll("body *");
  for (const el of allEls) {
    if (!isDisplayed(el)) continue;
    if (el.closest(".editor-viewport, .paper-sheet, .pdf-expanded-page, .ipad-traffic-lights, .nen-skip-link, #nen-svg-sprite")) {
      continue;
    }
    // Check if el or an ancestor is fixed/absolute/sticky
    let isOverlay = false;
    let cur = el;
    while (cur && cur !== document.body) {
      const pos = window.getComputedStyle(cur).position;
      if (pos === "fixed" || pos === "absolute" || pos === "sticky") {
        isOverlay = true;
        break;
      }
      cur = cur.parentElement;
    }
    if (!isOverlay) continue;
    if (!hasVisiblePaint(el)) continue;
    const r = el.getBoundingClientRect();
    const x1 = Math.max(0, Math.min(vw, r.left));
    const y1 = Math.max(0, Math.min(vh, r.top));
    const x2 = Math.max(0, Math.min(vw, r.right));
    const y2 = Math.max(0, Math.min(vh, r.bottom));
    if (x2 > x1 && y2 > y1) {
      chromes.push([x1, y1, x2, y2]);
    }
  }

  return { vw, vh, overflow, hits, chromes };
}
"""


def rect_union_area(rects: list[list[float]]) -> float:
    """Exact sweep-line union area of axis-aligned rectangles [x1, y1, x2, y2]."""
    if not rects:
        return 0.0
    xs = sorted({r[0] for r in rects} | {r[2] for r in rects})
    total = 0.0
    for i in range(len(xs) - 1):
        x_a, x_b = xs[i], xs[i + 1]
        dx = x_b - x_a
        if dx <= 0:
            continue
        ys = sorted((r[1], r[3]) for r in rects if r[0] <= x_a and r[2] >= x_b)
        if not ys:
            continue
        cur_s, cur_e = ys[0]
        covered = 0.0
        for s, e in ys[1:]:
            if s > cur_e:
                covered += cur_e - cur_s
                cur_s, cur_e = s, e
            else:
                if e > cur_e:
                    cur_e = e
        covered += cur_e - cur_s
        total += dx * covered
    return total


def audit_geometry(audit: dict, min_canvas_pct: float | None) -> tuple[list[str], float | None]:
    errors: list[str] = []
    vw = float(audit["vw"])
    vh = float(audit["vh"])
    if audit["overflow"] > 0:
        errors.append(f"horizontal overflow={audit['overflow']}px")

    eps = 0.25  # subpixel float rounding margin only
    for h in audit["hits"]:
        lbl = h["label"]
        w, ht = h["width"], h["height"]
        l, t, r, b = h["left"], h["top"], h["right"], h["bottom"]
        clipped = h.get("clipped", False)
        bottom_fold = h.get("bottomFold", False)
        if w < MIN_HIT - eps or ht < MIN_HIT - eps:
            errors.append(f"hit<44 '{lbl}' ({w:.1f}x{ht:.1f})")
        if not clipped:
            bottom_bad = (not bottom_fold) and (b > vh - EDGE_BAND + eps)
            if l < EDGE_BAND - eps or t < EDGE_BAND - eps or r > vw - EDGE_BAND + eps or bottom_bad:
                errors.append(
                    f"edge-band '{lbl}' [{l:.1f},{t:.1f},{r:.1f},{b:.1f}] vs [{EDGE_BAND:.0f},{EDGE_BAND:.0f},{vw-EDGE_BAND:.0f},{vh-EDGE_BAND:.0f}]"
                )
            if l < WIN_CTRL_W - eps and t < WIN_CTRL_H - eps:
                errors.append(f"win-ctrl '{lbl}' [{l:.1f},{t:.1f}] overlaps 72x44")

    canvas_pct: float | None = None
    if min_canvas_pct is not None:
        chrome_area = rect_union_area(audit["chromes"])
        canvas_pct = (1.0 - chrome_area / (vw * vh)) * 100.0
        if canvas_pct < min_canvas_pct:
            errors.append(f"canvas={canvas_pct:.2f}% < {min_canvas_pct:.0f}%")

    return errors, canvas_pct


def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
    failed = False
    total_bytes = 0

    header = (
        f"{'Status':<6} {'Screenshot':<48} {'Viewport':<10} {'DPR':<4} "
        f"{'Size':>8} {'Hits':>4} {'Canvas':>8} {'Ovfl':>5} {'Net':>3}"
    )
    print(header)
    print("-" * len(header))

    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            for filename, html_name, query, width, height, min_canvas in TARGETS:
                html_path = MOCKUPS / html_name
                url = html_path.resolve().as_uri() + query
                out_path = SHOTS / filename
                net_violations: list[str] = []
                used_dpr = 2.0
                audit_result: dict = {}

                for dpr in (2.0, 1.5, 1.25, 1.0):
                    used_dpr = dpr
                    context = browser.new_context(
                        viewport={"width": width, "height": height},
                        device_scale_factor=dpr,
                    )
                    page = context.new_page()

                    def _block_net(route):
                        req_url = route.request.url
                        if req_url.startswith("file://") or req_url.startswith("data:"):
                            route.continue_()
                        else:
                            net_violations.append(req_url)
                            route.abort()

                    page.route("**/*", _block_net)
                    page.goto(url, wait_until="load")
                    page.evaluate("() => document.fonts.ready")
                    page.wait_for_timeout(80)

                    audit_result = page.evaluate(AUDIT_JS)
                    page.screenshot(path=str(out_path), full_page=False)
                    context.close()

                    if out_path.stat().st_size <= TARGET_PNG_BYTES or dpr == 1.0:
                        break

                size_bytes = out_path.stat().st_size
                total_bytes += size_bytes
                errors, canvas_pct = audit_geometry(audit_result, min_canvas)
                if net_violations:
                    errors.append(f"network={len(net_violations)}")
                if size_bytes >= MAX_PNG_BYTES:
                    errors.append(f"size={size_bytes/1024:.1f}KB >= {MAX_PNG_BYTES/1024:.0f}KB")

                status = "OK" if not errors else "FAIL"
                if errors:
                    failed = True

                canvas_str = f"{canvas_pct:6.2f}%" if canvas_pct is not None else "    n/a"
                row = (
                    f"{status:<6} {filename:<48} {f'{width}x{height}':<10} {used_dpr:<4.2g} "
                    f"{size_bytes/1024:6.1f}KB {len(audit_result.get('hits', [])):>4} "
                    f"{canvas_str:>8} {audit_result.get('overflow', 0):>4}px {len(net_violations):>3}"
                )
                print(row)
                if errors:
                    for err in errors[:8]:
                        print(f"       -> {err}")
                    if len(errors) > 8:
                        print(f"       -> ... and {len(errors) - 8} more issues")
        finally:
            browser.close()

        # WebKit cross-check on core screens + RT / HC / 200% text
        print("\nWebKit Cross-Check:")
        wk = p.webkit.launch()
        try:
            for html_name, query, width, height, min_c in WEBKIT_CROSSCHECK:
                url = (MOCKUPS / html_name).resolve().as_uri() + query
                net_wk: list[str] = []
                ctx = wk.new_context(viewport={"width": width, "height": height}, device_scale_factor=1.5)
                pg = ctx.new_page()
                pg.route("**/*", lambda route: route.continue_() if route.request.url.startswith(("file://", "data:")) else (net_wk.append(route.request.url), route.abort()))
                pg.goto(url, wait_until="load")
                pg.evaluate("() => document.fonts.ready")
                pg.wait_for_timeout(80)
                aud = pg.evaluate(AUDIT_JS)
                ctx.close()
                errs, cpct = audit_geometry(aud, min_c)
                if net_wk:
                    errs.append(f"net={len(net_wk)}")
                st = "OK" if not errs else "FAIL"
                if errs:
                    failed = True
                c_str = f"{cpct:.2f}%" if cpct is not None else "n/a"
                print(f"  [{st}] WebKit {html_name}{query} @ {width}x{height} -> ovfl={aud['overflow']}px hits={len(aud['hits'])} canvas={c_str} net={len(net_wk)}")
                for err in errs[:5]:
                    print(f"         -> {err}")
        finally:
            wk.close()

    total_mb = total_bytes / (1024 * 1024)
    print(f"\nTotal D2/D2f shots: {len(TARGETS)} files, {total_mb:.2f} MB (limit 22.00 MB)")
    if total_bytes >= MAX_TOTAL_BYTES:
        print(f"FAIL: total size {total_mb:.2f} MB >= 22.00 MB")
        failed = True

    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
