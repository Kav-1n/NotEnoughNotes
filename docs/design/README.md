# NotEnoughNotes Design System

*Version 1.1.0 · 2026-12-08 · Target: iPadOS 27.2 first (continuous 320 pt–1366+ pt) · Brand: **NotEnoughNotes** ("Made by Kav1n")*

This directory holds the single source of truth for NotEnoughNotes' visual language, tokens, contrast proofs, iconography, brand assets, component specifications, and interactive specimen. Every later screen design (D2) and engineering implementation (B0–B15) builds directly on these files.

---

## Design Principles

Each principle pairs a clear design intent with a concrete one-line test any designer or engineer can run during review.

1. **Paper First, Chrome Second**  
   *The page is the workspace; UI is an invited guest.* Dedicate **≥ 90%** of pixels to the note at `regular` and wider (`≥ 85%` target at `compact`/`medium`) and **≥ 95%** in Focus Mode, with generous overscroll margins so writing never hits the bezel.  
   **Reviewer test:** *Hide the note content in a screenshot—does the remaining fixed/floating chrome occupy less than 10% of the viewport at `regular+` and collapse to a single 44×44 pt puck in Focus Mode?*

2. **Calm Chrome, Zero Clutter**  
   *Never stack dual bars, never show upsells, never compete with ink.* Collapse writing tools and Favorites presets into single-row floating opaque chrome islands (`10px` radius, hairline border, formerly Lavender Glass) dockable to any edge, and reveal tuning sliders only on second tap.  
   **Reviewer test:** *Count the horizontal bars above the canvas on an 11" iPad in portrait—is there at most one compact chrome row with zero promotional or secondary ribbon bars?*

3. **Lavender, Sparingly**  
   *Signature personality comes from restraint.* Anchor chrome on crisp neutral greys (`#F9FAFB` app / `#FCFCFC` surfaces in light; `#101011` app / `#202025` surfaces in dark) with `1px` hairline borders and Inter UI typography, and reserve `#7151B8`/`#9373D1`/`#BCA5F2` for active states, primary CTAs, brand moments, and focus rings.  
   **Reviewer test:** *Squint at the screen—is less than 10% of visible UI surface area chromatic lavender, and does every lavender text/button pair pass `contrast.py`?*

4. **Ink Never Waits**  
   *Direct manipulation is sacred.* Spring micro-interactions animate toolbars, popovers, and drawers, never the active ink tip, hover preview, eraser hit, or touch-down pan/zoom.  
   **Reviewer test:** *Trace every pointer-down and pointer-move path on the canvas—is there zero CSS transition, easing, or artificial frame delay between Pencil contact and rendered ink?*

5. **Adaptive Ink, Never Lost**  
   *Paper color is a viewing choice, never a destructive edit.* Persist strokes canonically in light-paper hex and transform both curated and custom user colors deterministically via OKLCH so black ink never vanishes on dark or OLED paper and highlighters stay vivid beneath ink.  
   **Reviewer test:** *Switch a densely annotated page between Crisp White, Warm Ivory, Night Slate, and True Black OLED—does every pen stroke and highlighted line stay ≥ 4.5:1 legible without mutating stored stroke data?*

6. **Every Gesture Has a Button**  
   *Power gestures accelerate experts without excluding single-pointer or new users.* Pair 2-finger Undo, 3-finger Redo, 4-finger Focus Mode, pinch zoom, and Pencil Pro squeeze with accessible 1-tap controls and ≥ 44×44 pt hit targets.  
   **Reviewer test:** *Complete a full write-highlight-undo-zoom-focus-export flow using only single taps or keyboard navigation—can every step be reached without a multi-finger gesture or Apple Pencil Pro?*

7. **Respect the Hand, Respect the Window**  
   *Design continuously for iPadOS 26/27 freeform windows (320 pt to 1366+ pt) and both dominant hands.* Reserve top-left `72×44 pt` for window controls, bottom `≥ 24 pt` for the Home indicator, place corner overlays (page pill, Focus exit puck, audio controls) on the **non-writing side** (bottom-left for right-handed default; bottom-right for left-handed), and open popovers away from the writing wrist while keeping toolbar dock edge the user's choice.  
   **Reviewer test:** *Run `python -B docs/design/tools/gate_d2f_layout.py` (sweeps `320–1440 pt` step 4, every `toolbar-rows.json` threshold ±1, all real iPad widths & vertical dock heights, and every mockup state across `320–1366 pt`) and toggle Left-Handed mode—do zero controls clip, overflow, overlap window traffic lights, or sit under the writing palm?*

---

## Mockup-Only Artefacts (U1 Must NOT Ship)
The HTML mockups in `docs/design/mockups/` include visual staging helpers that exist **only** to verify safe-area clearance in screenshots. Engineering (`U1` and later tasks) must **never** ship:
1. Faux iPadOS window traffic lights (`.ipad-traffic-lights`, `aria-hidden="true"` in mockups — real iPadOS draws window controls; only keep the `72×44 pt` clearance inset).
2. Fixed `px` font sizes or self-tagged `[data-hit]`/`[data-chrome]` test shortcuts (U1 tests every interactive element and every fixed/sticky/absolute chrome surface).
3. Reflowing page text or app-like headers drawn inside paper (the page is a fixed LTR coordinate space that scales uniformly).
4. Multiple `<h1>` elements across hidden board views: multi-state mockup boards (`library.html`, `sync.html`, `states.html`) hold several view sections in one HTML file, each with its own `<h1>` (only one view is displayed at a time); every shipped screen renders **one `<h1>`**.

---

## File Map of `docs/design/`

| Path | Role |
|---|---|
| [`README.md`](./README.md) | This file: design principles, reviewer tests, and directory map. |
| [`tokens.json`](./tokens.json) | **Single source of truth** in W3C DTCG format (colors, themes, papers, adaptive ink, typography, spacing, radii, shadows, glass materials, springs, z-index, sizes, breakpoints). |
| [`tokens.md`](./tokens.md) | Human-readable token specification, usage dos/don'ts, OKLCH adaptive-ink pseudocode + worked examples, and verbatim `contrast.py` output. |
| [`iconography.md`](./iconography.md) | Verified **Lucide v1.88.0** (ISC) icon mapping, optical rules, custom glyph catalog, and brand asset specs. |
| [`components.md`](./components.md) | Complete component inventory (29 D1 components across 6 groups + 6 D2 additions): anatomy, sizes, states, tokens, and accessibility rules. |
| [`ia.md`](./ia.md) | Information architecture (Mermaid sitemap), hash routes & presentation rules, width-class layout rules, screen inventory, 13-state system catalogue, accessibility, motion, voice/tone, and complete English string table (`src/ui/strings/en.ts`). |
| [`toolbar-rows.json`](./toolbar-rows.json) | Single source of truth for editor toolbar rows across `320–1366+ pt` widths and `dock=left\|right` vertical heights (`F1`). |
| [`screens/*.md`](./screens/) | 12 engineering-ready screen & surface specs (`01-library.md` through `12-help-splash.md`) with pt measurements, PRD IDs, states, 1-tap gesture parity, keyboard/VoiceOver behavior, and edge cases. |
| [`mockups/`](./mockups/) | Self-contained, zero-network D2 HTML/CSS mockups (`index.html`, `kit.css`, `kit.js` with inline Lucide v1.88.0 + custom glyph sprite, vendored OFL 1.1 `latin` WOFF2 `fonts/`, and 11 interactive screen pages). |
| [`brand/app-icon.svg`](./brand/app-icon.svg) | Original `1024×1024` opaque iOS/iPadOS app icon master (stacked notebook + lavender ink flourish + Apple Pencil). |
| [`brand/app-icon-maskable.svg`](./brand/app-icon-maskable.svg) | Original `1024×1024` PWA maskable icon master (artwork inside W3C 80% safe circle). |
| [`brand/app-icon-mono.svg`](./brand/app-icon-mono.svg) | Original `1024×1024` monochrome/tinted icon master for iPadOS 18+/26/27 tinted home screens. |
| [`brand/wordmark-light.svg`](./brand/wordmark-light.svg) | Light-chrome brand lockup (icon + *"NotEnoughNotes"* + *"Made by Kav1n"*). |
| [`brand/wordmark-dark.svg`](./brand/wordmark-dark.svg) | Dark-chrome brand lockup. |
| [`brand/glyphs/*.svg`](./brand/glyphs/) | 8 Lucide-compatible custom 24×24 glyphs (`fountain-pen`, `calligraphy-nib`, `study-tape`, `zoom-window`, `pencil-only`, `stroke-eraser`, `partial-eraser`, `focus-mode`). |
| [`specimen/tokens.css`](./specimen/tokens.css) | CSS custom properties mirror derived from `tokens.json` (light + dark themes, reduced-transparency, high-contrast, reduced-motion). |
| [`specimen/index.html`](./specimen/index.html) | Self-contained, zero-network HTML/CSS design system specimen showcasing both themes, palettes, typography, materials, all components, brand assets, and a realistic Calculus lecture note page. |
| [`tools/contrast.py`](./tools/contrast.py) | Python 3.12 (stdlib-only) WCAG 2.2 AA & adaptive-ink verifier reading `tokens.json` (including status tint pairs, solid danger CTAs, high-contrast tokens, and decoupled paper slide badges). Exits non-zero on any failure. |
| [`tools/shoot.py`](./tools/shoot.py) | Python Playwright script rendering the D1 specimen into `docs/design/shots/` (each PNG < 400 KB). |
| [`tools/shoot_d2.py`](./tools/shoot_d2.py) | Python Playwright Chromium + WebKit script rendering all D2/D2f screenshots into `docs/design/shots/` while enforcing zero network, zero overflow, ≥ 44×44 hit targets across all visible interactive elements, 20 pt edge-band & 72×44 window-controls clearance, and honest fixed-chrome canvas %. |
| [`tools/axe_d2f.py`](./tools/axe_d2f.py) | Python Playwright + `axe-core` runner checking WCAG 2.0/2.1/2.2 A & AA on every mockup state in Light & Dark themes (zero critical, zero serious violations). |
| [`tools/gate_d2f_layout.py`](./tools/gate_d2f_layout.py) | Real clipping, `toolbar-rows.json` parity, non-jitter, vertical dock, and full state × width matrix overflow gate (`320–1440 pt`). |
| [`shots/*.png`](./shots/) | Verified visual snapshots: 6 D1 specimen shots + D2/D2f screen/state shots (`D2-*.png`, `D2f-*.png`). |
| [`reference/visual-direction.png`](./reference/visual-direction.png) | Brand and accent visual direction reference (the app chrome reference is `reference/d4-chrome/`). |
| [`reference/d4-chrome/*.png`](./reference/d4-chrome/) | Chrome reference: D4d's after set (11 shots, light and dark, 320–1180 pt), approved by Kavin on 2026-12-09 13:58 UTC (D4a ruling 10, V1 R10). |

---

## Verification Commands

Run from the repository root (PowerShell 5.1):

```powershell
# 1. Verify all WCAG 2.2 & adaptive-ink contrast rules against tokens.json
python docs/design/tools/contrast.py

# 2. Regenerate all D2/D2f screenshots & run honest geometry gate (Chromium + WebKit)
python docs/design/tools/shoot_d2.py

# 3. Run axe-core WCAG 2.2 AA audit on every mockup state (light & dark)
python -B docs/design/tools/axe_d2f.py

# 4. Run real clipping, toolbar-rows.json parity & state x width overflow gate
python -B docs/design/tools/gate_d2f_layout.py
```
