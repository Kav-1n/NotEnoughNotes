# D4d — D4 Hand-Off Note (Geometry, Contrast Re-Check, Measured Banner Band, R1-1 & After Set)

- **Branch:** `Kav-1n/d4d-handoff`
- **Base:** `8cb83a9` (`Kav-1n/train-12`, merging D4b `5608e95`, V1 Phase B part 1 `e80a85b`, V1 Phase A `135a15c`, and train 11)
- **Date:** 2026-12-09 (UTC)
- **E2E port:** `5913` (`E2E_PORT=5913`, `E2E_WORKERS=2`)
- **Outcome:** All Deliverables 1–7 and Items 8–10 implemented and verified; Kavin approved all 11 shots in `.shots/D4/after2/` with no change requests (2026-12-09 13:58 UTC).

## 1. Files Changed (All Inside Allowed Paths)

| File | Change |
|---|---|
| `src/app/status/StatusHost.tsx` | Added `ResizeObserver` (with `requestAnimationFrame` coalescing for WebKit) publishing ceiled border-box height as `--nen-status-height` on `document.documentElement`; cleaned up on unmount/dismiss. |
| `src/app/status/StatusHost.module.css` | Updated `--nen-status-band` and `:root` `scroll-padding-block-end` to use `var(--nen-status-height, ...)` with D4b's per-width px floors and rem/em line terms retained strictly as the pre-measurement fallback; updated block comment (Nit 19). |
| `src/app/status/status.test.tsx` | Added `[APP-1]` ResizeObserver unit test (mount, resize update, unmount cleanup); T10a tests untouched. |
| `src/design/cssVars.test.ts` | Emptied `KNOWN_UNDEFINED`, added `--nen-status-height` to `RUNTIME_SET_VARS`, retitled CSS test to `[APP-1] every var() in src CSS is declared or runtime-set`, and added TS/TSX string + `index.html` `var()` scan. |
| `src/ui/toolbar/ToolbarCapsule.tsx` | Added `TOOL_TILE_SLOTS` set and changed line 212 `tile={TOOL_TILE_SLOTS.has(item.slot)}` (R1-1); line 213 `expanded={item.expanded}` untouched. |
| `src/ui/toolbar/toolbar.test.tsx` | Added `[TOOL-1] R1-1` unit case verifying pressed bare-id tool slots get `.toolSelected` while pressed non-tool slots (`record`, `pageNavigator`) do not. |
| `e2e/d4d-geometry.spec.ts` | New: `@layout` sidebar/drawer R10, `@layout` capsule/Focus puck/radial halo R10 + V1 R8 canvas share, untagged 1024–1180 + drawer open/close end states (README §8 main risk), 200% text overflow check, measured banner band case (including `600×900 @ 147.5%`, Nit 20), Settings-over-editor band case, B8 banner + audio player case, and Elements 320 pt rename 3 px focus-ring clearance (Nit 17). |
| `e2e/d4d-contrast.spec.ts` | New: computed WCAG 2.2 AA contrast audit across 16 appearance × driver modes (Rulings 1, 15, 16), axe WCAG 2.2 AA across Library/editor/tool options/sheet/menus/B3e Elements popover + card menu, Inter Variable `FontFace` status guard, and all 3 wordmark variants (`inline`, `compact`, `hero`). |
| `e2e/d4-shots.spec.ts` | Seed: added distinct descending `createdAt` timestamps (`-1h` to `-6h`) to eliminate "Last edited" sort ties; added `waitForSharpInkTiles` (`expect.poll` on `canvas.width / rect.width ≈ devicePixelRatio`) before every editor shot (coordinator-approved). |
| `docs/notes/D4d.md` | This hand-off note. |

- **Named-exception CSS fixes:** None (`0`). No D4b or D4c CSS rule failed D4d's geometry or contrast checks.
- **Ruling 12 assertion changes:** None (`0`). All existing specs (including `e2e/d4b-library.spec.ts` and `e2e/d4c-editor.spec.ts`) passed unchanged.
- **New catalogue keys or copy:** None (`0`).

## 2. Deliverable 1 — Pre-Flight Style & Geometry Assertion Audit (`e2e/`)

`git grep -nE 'rgb\(|#[0-9a-fA-F]{3,8}\b|borderRadius|[0-9]+px' -- e2e/` at base `8cb83a9` returned 243 lines across 22 files. Every non-D4 hit was reviewed and requires no change:

| File(s) | Hit Type | Disposition |
|---|---|---|
| `e2e/shell.spec.ts:46,57,75` | `rgb(249, 250, 251)` / `rgb(16, 16, 17)` | Already updated by D4a to neutral `bg.app` (`#F9FAFB` / `#101011`). Keep. |
| `e2e/pwa-shell.spec.ts:111,132,137` | `rgb(249, 250, 251)`, `rgb(16, 16, 17)`, `#F9FAFB`/`#101011`, `22px` splash radius | Already updated by D4a; `22px` splash radius stays by spec. Keep. |
| `e2e/u1-a11y-and-shell.spec.ts:121,125,139,143,190,205` | `#101011` / `#F9FAFB`, HC `2px` capsule border | Already updated by D4a; HC `2px` stays. Keep. |
| `e2e/b13/settings.spec.ts:141,174` | `#101011`, `rgb(16, 16, 17)` | Already updated by D4a fix round. Keep. |
| `e2e/b10-search.spec.ts:117-120,1110` | Search highlight ink/paper colours; FindBar `rgb(252, 252, 252)` | Ink/paper frozen; FindBar already updated for D4a opaque `#FCFCFC`. Keep. |
| `e2e/b7-pdf.spec.ts:826` | `rgb(16, 16, 17)` dark body background | Already matches D4a `#101011`. Keep. |
| `e2e/u2-presets.spec.ts:278-764` | Ink preset hexes; HC ring `rgb(244, 244, 246)`, `rgb(17, 17, 20)`, `3px`/`2px` | Ink frozen; HC border colours already updated by D4a fix round. Keep. |
| `e2e/b3-ink.spec.ts`, `b3-shapes.spec.ts`, `b3-toolbar.spec.ts`, `b3-tools.spec.ts`, `b3s-selection-fix.spec.ts`, `b3x-ink-extras.spec.ts`, `b6-images.spec.ts`, `u2-sheet.spec.ts` | Frozen ink/paper/image fixture hexes (`#191820FF`, `#7151B8FF`, `#FCE87AFF`, etc.) | Paper/ink/image test fixtures are frozen by D4a Deliverable 3. Keep. |
| `e2e/d4a-tokens.spec.ts`, `d4b-library.spec.ts`, `d4c-editor.spec.ts` | D4a/D4b/D4c chrome assertions | Own D4 suites; all pass unchanged. Keep. |
| `e2e/gestures-keyboard.spec.ts:366-367`, `e2e/library-core.spec.ts:694,747`, `e2e/u1-geometry.spec.ts:136`, `e2e/fixtures/**`, `e2e/support/**` | Test-injected DOM offsets/spacers, comments, and fixture generators | Non-chrome test scaffolding. Keep. |

## 3. Deliverable 2 — Strict CSS Variables (`src/design/cssVars.test.ts`)

- `KNOWN_UNDEFINED` is now `{}` (empty) and asserted empty.
- CSS test retitled to `[APP-1] every var() in src CSS is declared or runtime-set` — **0 undefined** across all `src/**/*.css`.
- Added `[APP-1] every var() in src TS/TSX strings and index.html is declared or runtime-set` — scanned all non-test `.ts`/`.tsx` files under `src/` and `index.html` (19 `var(--…)` references in production TS/TSX string literals — plus 3 in comments, ignored by the AST scanner — and 0 in `index.html`): **0 undefined**.
- Added `--nen-status-height` (`src/app/status/StatusHost.tsx`) to `RUNTIME_SET_VARS`.
- **Proposal (per-module check):** A future maintenance task can extend `cssVars.test.ts` so custom properties declared only inside a single `*.module.css` (and not in `tokens.css` or `global.css`) are only considered declared for that same module, preventing cross-module accidental matches (D4a review minor 5a).

## 4. Deliverable 3 — R10 Geometry & Honest Canvas Share

### Queued Geometry Run 1 (`ci-slot.sh`, ticket 40, head `c413333`)

Command: `ci-slot.sh -p 5913 -r "$PWD" -c 'timeout 2700 npx playwright test e2e/d4d-geometry.spec.ts e2e/u1-geometry.spec.ts --workers=2'`  
Result: **45 passed (2.0m), 0 failed, 0 skipped.**

| Playwright Project | Viewport | `d4d-geometry` | `u1-geometry` | Total |
|---|---|---:|---:|---:|
| `webkit-landscape` | 1180×820 | 6/6 | 5/5 | **11/11** |
| `webkit-portrait` | 820×1180 | 6/6 | 5/5 | **11/11** |
| `chromium-landscape` | 1180×820 | 6/6 | 5/5 | **11/11** |
| `webkit-pro13` (`@layout`) | 1366×1024 | 2/2 | 1/1 | **3/3** |
| `webkit-1024` (`@layout`) | 1024×768 | 2/2 | 1/1 | **3/3** |
| `webkit-split` (`@layout`) | 507×1180 | 2/2 | 1/1 | **3/3** |
| `webkit-slim` (`@layout`) | 320×800 | 2/2 | 1/1 | **3/3** |

### Honest Canvas Share vs U1 Baseline (`docs/notes/U1.md`, V1 R8)

Measured with `measureCanvasShare` (`e2e/support/geometry.ts`, Chromium):

| Viewport | Width Class | U1 Resting | D4d Resting | Floor (R8) | U1 Focus | D4d Focus | Floor (R8) | Status |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `320×800` | `compact` | 93.49% | **93.41%** | ≥ 85% | 99.24% | **99.24%** | ≥ 95% | PASS |
| `507×1180` | `medium` | 96.12% | **96.47%** | ≥ 85% | — | **99.68%** | ≥ 95% | PASS |
| `744×1133` | `regular` | 95.51% | **95.75%** | ≥ 90% | 99.77% | **99.77%** | ≥ 95% | PASS |
| `820×1180` | `regular` | 95.85% | **96.30%** | ≥ 90% | — | **99.80%** | ≥ 95% | PASS |
| `1024×768` | `expanded` | 93.25% | **94.37%** | ≥ 90% | — | **99.75%** | ≥ 95% | PASS |
| `1112×834` | `expanded` | 93.99% | **94.94%** | ≥ 90% | — | **99.79%** | ≥ 95% | PASS |
| `1180×820` | `expanded` | 93.88% | **94.68%** | ≥ 90% | 99.80% | **99.80%** | ≥ 95% | PASS |
| `1366×1024` | `wide` | 95.14% | **96.16%** | ≥ 90% | 99.86% | **99.86%** | ≥ 95% | PASS |

- **README §8 Main Risk:** Pinned flush sidebar at `1024×768`, `1112×834`, and `1180×820` (light & dark) and drawer open/close end states at `820×1180` pass R10 with 0 overflow.
- **200% text:** `320×800`, `744×1133`, `1024×768`, and `1180×820` pass R10 (Library + drawer + `.sidebarNav` overflow at all four widths; full editor R10 at `744`/`1024`/`1180` and editor toolbar island overflow at all four widths including `320×800`).

## 5. Deliverable 4 — Contrast Re-Check & Axe

- **`python3 docs/design/tools/contrast.py`:** **320/320 checks PASSED, 0 FAILED**.
- **`e2e/d4d-contrast.spec.ts`:** **3/3 PASSED** on `chromium-landscape` (42.4s) and **3/3 PASSED** on `webkit-landscape` (42.8s).
- **Axe WCAG 2.2 AA:** 0 violations on Library, New menu, New notebook sheet, Editor, Pen options popover, Editor More menu, and B3e Elements popover + card menu at `1180×820` and `820×1180`, light and dark (Chromium and WebKit).
- **Rulings verified:**
  - Ruling 1: Light `--border-control` resolves to `rgb(132, 138, 147)` (`#848A93`, `3.04:1` on `bg.surfaceSubtle`).
  - Ruling 15: High-contrast sidebar divider is `2px` in both `data-contrast="more"` and `prefers-contrast: more` (`18.85:1` light, `17.31:1` explicit dark / `hc-attr`, `14.77:1` `system-dark/hc-media`).
  - Ruling 16: SmartViews `.dateInput` and ToolsUi `.hexInput` compute `--border-control` (`3.39:1` light, `3.68:1` dark on `--glass-bg`).

### Computed Ratios Per Mode & Driver (Chromium; WebKit Identical)

| Appearance / Driver | Min Text (≥ 4.5) | Min UI (≥ 3.0) | `--glass-bg` | `--border-subtle` | `--border-control` | Sidebar Divider | Notes |
|---|---:|---:|---|---|---|---|---|
| `system-light/base` | **4.76:1** | **3.04:1** | `rgb(252,252,252)` | `rgb(229,231,235)` | `rgb(132,138,147)` | `1px` (1.21:1, decorative) | PASS |
| `system-light/hc-attr` | **4.76:1** | **5.88:1** | `rgb(255,255,255)` | `rgb(17,17,20)` | `rgb(17,17,20)` | `2px` (**18.85:1**) | PASS |
| `system-light/hc-media` | **4.76:1** | **5.88:1** | `rgb(255,255,255)` | `rgb(17,17,20)` | `rgb(17,17,20)` | `2px` (**18.85:1**) | PASS |
| `system-light/rt-attr` | **4.76:1** | **3.04:1** | `rgb(252,252,252)` | `rgb(229,231,235)` | `rgb(132,138,147)` | `1px` (1.21:1) | PASS |
| `system-dark/base` | **5.62:1** | **3.23:1** | `rgb(32,32,37)` | `rgb(46,46,54)` | `rgb(116,120,133)` | `1px` (1.21:1, decorative) | PASS |
| `system-dark/hc-attr` | **6.29:1** | **8.88:1** | `rgb(16,16,17)` | `rgb(244,244,246)` | `rgb(244,244,246)` | `2px` (**17.31:1**) | PASS |
| `system-dark/hc-media` | **5.62:1** | **3.23:1** | `rgb(32,32,37)`* | `rgb(46,46,54)`* | `rgb(116,120,133)`* | `2px` (**14.77:1**) | PASS AA; *HC token override lost to `(0,2,0)` system-dark selector (`tokens.css` KNOWN_ISSUES) |
| `system-dark/rt-attr` | **5.62:1** | **3.23:1** | `rgb(32,32,37)` | `rgb(46,46,54)` | `rgb(116,120,133)` | `1px` (1.21:1) | PASS |
| `explicit-light/base` | **4.76:1** | **3.04:1** | `rgb(252,252,252)` | `rgb(229,231,235)` | `rgb(132,138,147)` | `1px` (1.21:1) | PASS |
| `explicit-light/hc-attr` | **4.76:1** | **5.88:1** | `rgb(255,255,255)` | `rgb(17,17,20)` | `rgb(17,17,20)` | `2px` (**18.85:1**) | PASS |
| `explicit-light/hc-media` | **4.76:1** | **5.88:1** | `rgb(255,255,255)` | `rgb(17,17,20)` | `rgb(17,17,20)` | `2px` (**18.85:1**) | PASS |
| `explicit-light/rt-attr` | **4.76:1** | **3.04:1** | `rgb(252,252,252)` | `rgb(229,231,235)` | `rgb(132,138,147)` | `1px` (1.21:1) | PASS |
| `explicit-dark/base` | **5.62:1** | **3.23:1** | `rgb(32,32,37)` | `rgb(46,46,54)` | `rgb(116,120,133)` | `1px` (1.21:1) | PASS |
| `explicit-dark/hc-attr` | **6.29:1** | **8.88:1** | `rgb(16,16,17)` | `rgb(244,244,246)` | `rgb(244,244,246)` | `2px` (**17.31:1**) | PASS |
| `explicit-dark/hc-media` | **6.29:1** | **8.88:1** | `rgb(16,16,17)` | `rgb(244,244,246)` | `rgb(244,244,246)` | `2px` (**17.31:1**) | PASS |
| `explicit-dark/rt-attr` | **5.62:1** | **3.23:1** | `rgb(32,32,37)` | `rgb(46,46,54)` | `rgb(116,120,133)` | `1px` (1.21:1) | PASS |

## 6. Item 8 — Measured Banner Band (`StatusHost.tsx` & `StatusHost.module.css`)

- `StatusHost.tsx` attaches a `ResizeObserver` to `data-testid="nen-status-host"` and publishes `Math.ceil(borderBoxHeight) + 'px'` as `--nen-status-height` on `document.documentElement` (coalesced through `requestAnimationFrame` on resize callbacks so WebKit never emits `ResizeObserver loop completed with undelivered notifications`), removing the property on unmount/dismiss.
- `StatusHost.module.css` computes `--nen-status-band` and `:root` `scroll-padding-block-end` from `var(--nen-status-height, <D4b fallback>)`, so `#main-content`, `.toast`, and `.detailBody` work unchanged while removing the 30–33 pt surplus at 100% text.

### Before (D4b Estimate) vs After (D4d Measured) (`cantSave` banner, Chromium)

| Viewport | Text % | Measured Host Height | D4b Estimated Band | D4d Measured Band | Delta | Root `scroll-padding-block-end` |
|---|---:|---:|---:|---:|---:|---:|
| `320×800` | 100% | 167 px | 240 px | **207 px** | **−33 px** | 207 px |
| `320×800` | 150% | 264 px | 364 px | **304 px** | **−60 px** | 304 px |
| `320×800` | 200% | 417 px | 472 px | **457 px** | **−15 px** | 457 px |
| `600×900` | 147.5% | 180 px | 234 px | **220 px** | **−14 px** | 220 px |
| `820×1180` | 100% | 74 px | 144 px | **114 px** | **−30 px** | 114 px |
| `820×1180` | 150% | 156 px | 280 px | **196 px** | **−84 px** | 196 px |
| `820×1180` | 200% | 274 px | 360 px | **314 px** | **−46 px** | 314 px |
| `1180×820` | 100% | 74 px | 144 px | **114 px** | **−30 px** | 114 px |
| `1180×820` | 150% | 156 px | 280 px | **196 px** | **−84 px** | 196 px |
| `1180×820` | 200% | 274 px | 360 px | **314 px** | **−46 px** | 314 px |

## 7. Item 9 — R1-1 (`ToolbarCapsule.tsx` & `#/__gallery/toolbar`)

- Replaced `tile={item.id.startsWith('tool.select:')}` at `src/ui/toolbar/ToolbarCapsule.tsx:212` with `tile={TOOL_TILE_SLOTS.has(item.slot)}` for the six tool slots (`pen`, `highlighter`, `eraser`, `lasso`, `shapes`, `text`).
- Verified against `SLOTS` in `src/app/editor/toolbarItems.ts`: all six map 1:1 to `tool.select:*` and no other slot (including `preset1`–`preset4`, `record`, `pageNavigator`, `focus`) is in the set.
- Visually inspected `#/__gallery/toolbar` in light and dark: the pressed Pen renders the solid lavender tile with on-accent icon and ringed ink bar.

## 8. Item 10 — Routed Items & Already-in-Base Checks

- **Inter & Wordmark guards (`e2e/d4d-contrast.spec.ts`):** Asserts `FontFace.status === 'loaded'` for `Inter Variable` on Library and Editor, and verifies all three `#/__gallery/wordmark` variants (`inline` 12px, `compact` 8px, `hero` 20px + shadow + accent fill) in light and dark.
- **`e2e/d4-shots.spec.ts` seed:** Added distinct descending `createdAt` timestamps (`-1h` to `-6h`), so card order is deterministic across runs (and differs from the pre-D4 `before` set where cards tied on "Last edited").
- **B8 `editor.banner` vs bottom-start page pill (finding for coordinator):** Measured at `1180×820`, `820×1180`, and `320×800`: the page indicator pill sits at `[20, vh−68, 109, vh−24]` (`1180×820`: `[20, 752, 109, 796]`; `820×1180`: `[20, 1112, 109, 1156]`; `320×800`: `[20, 732, 109, 776]`), while `.banners` in `src/app/editor/EditorScreen.module.css:31–36` uses `position: absolute; inset-inline: 20px; inset-block-end: 20px`, producing **100% overlap** of the page pill at all three viewports when a banner shows. Because `EditorScreen.module.css` is outside D4b/D4c's owned files, this is reported as a finding: propose updating `.banners` to `inset-block-end: calc(var(--size-bottom-safe-min) + var(--size-touch-min) + var(--space-2))` (76 px).
- **Nit 17 Elements rename 3 px ring clearance:** Committed in `e2e/d4d-geometry.spec.ts` (`[INK-10] 320 pt Elements rename field keeps 3 px focus-ring clearance inside the Sheet scroller`); passes on Chromium and WebKit.
- **Already in base `8cb83a9` (checked and confirmed):**
  - `dafdd55`: R2.10 RT attribute present in `e2e/b3e-elements.spec.ts`.
  - `0e692c6`: D4a review nit 8 doc ratio fixes present in `tokens.json` and `components.md`.
  - `72478c7`: `.accentSubtle` ordered above `.toolSelected` in `src/ui/primitives/Button.module.css`.
  - D4b's `.detailBody` band (`Settings.module.css:148`), pressed `.menuShortcut` (`Overlays.module.css:324`), install-hint shadow test, and Trash-restore toast stacking above the docked banner (`e2e/d4b-library.spec.ts`).

## 9. Deliverable 5 — After Set Shot Table (`.shots/D4/after2/`)

Re-captured on `chromium-landscape` after adding `waitForSharpInkTiles` to `e2e/d4-shots.spec.ts` (never reusing label `after`). All 11 PNGs were visually inspected: `after2/editor-dark-1180x820.png` now has razor-sharp ink matching `after2/editor-light-1180x820.png` exactly (**3,083** vs **3,083** dark pixels at the first stroke, up from 2,060 in `after`), and all 10 other PNGs are md5-identical to `after/`.
- **Before path:** `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4a-tokens/.shots/D4/before/`
- **Approved path (6 shots):** `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/ui-directions/.shots/D4/tldraw-ink-lavender/`
- **After path:** `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/d4d-handoff/.shots/D4/after2/`
- **Deliberate differences from approved shots:**
  1. **Ruling 3 (Pinned brand mark):** The brand mark keeps its pre-D4 radii (`12px` / `8px` / `20px`) and colours (`bg.brandMarkSheet`, `bg.brandMarkFold`, `border.brandMark`, `border.brandMarkContainer`); brand identity does not follow a chrome restyle without a real-size sheet for Kavin.
  2. **Ruling 13 (Sidebar lockup offset):** The pinned sidebar nav shares the drawer's `52px` top padding so the lockup clears the 72×44 window controls (R10), sitting about 35 pt lower than in the approved shot.
  3. **Deterministic card order (`e2e/d4-shots.spec.ts`):** Distinct seeded timestamps eliminate "Last edited" ties, so card order in the Library shots differs from the `before` set.
- **Kavin's answer:** **Approved** (2026-12-09 13:58 UTC) — Kavin approved the D4 restyle as shown across all 11 shots in `.shots/D4/after2/` with no change requests (he also noted `"1 notebooks"` on the Fall 2026 folder card, which is tracked separately under T12b).

| Shot | Before (`d4a-tokens`) | Approved (`ui-directions`) | After (`d4d-handoff`) | Visual Verification |
|---|---|---|---|---|
| `library-light-1180x820.png` | `before/library-light-1180x820.png` | `tldraw-ink-lavender/library-light-1180x820.png` | `after2/library-light-1180x820.png` | Flush full-height `#FCFCFC` sidebar, 1px hairline, `#F9FAFB` app bg, crisp Inter type, deterministic order; Rulings 3 & 13 apply. |
| `library-dark-1180x820.png` | `before/library-dark-1180x820.png` | — | `after2/library-dark-1180x820.png` | Flush `#202025` sidebar, `#101011` app bg, crisp contrast, pinned dark brand mark. |
| `library-light-1024x768.png` | `before/library-light-1024x768.png` | — | `after2/library-light-1024x768.png` | Flush 268 pt sidebar, clean 3-column grid, zero clipping. |
| `library-light-820x1180.png` | `before/library-light-820x1180.png` | `tldraw-ink-lavender/library-light-820x1180.png` | `after2/library-light-820x1180.png` | Neutral portrait layout, 3-column grid, deterministic card order. |
| `library-drawer-light-820x1180.png` | `before/library-drawer-light-820x1180.png` | — | `after2/library-drawer-light-820x1180.png` | Opaque drawer over neutral `#11111433` scrim, footer visible. |
| `sheet-light-1180x820.png` | `before/sheet-light-1180x820.png` | `tldraw-ink-lavender/sheet-light-1180x820.png` | `after2/sheet-light-1180x820.png` | Opaque 10px dialog, clear field borders, lavender focus ring and primary button. |
| `sheet-dark-1180x820.png` | `before/sheet-dark-1180x820.png` | — | `after2/sheet-dark-1180x820.png` | Opaque `#202025` dialog over `#00000085` scrim, legible controls. |
| `editor-light-1180x820.png` | `before/editor-light-1180x820.png` | `tldraw-ink-lavender/editor-light-1180x820.png` | `after2/editor-light-1180x820.png` | 10px opaque islands, 8px buttons, solid `#7151B8` Pen tile with white icon & ringed ink bar, frozen ruled paper & sharp ink (3,083 dark px on stroke 1). |
| `editor-dark-1180x820.png` | `before/editor-dark-1180x820.png` | `tldraw-ink-lavender/editor-dark-1180x820.png` | `after2/editor-dark-1180x820.png` | Dark `#202025` islands over `#2A2A32` desk, solid `#BCA5F2` Pen tile with dark icon, unchanged light paper, sharp ink (3,083 dark px on stroke 1, matching light). |
| `editor-light-320x800.png` | `before/editor-light-320x800.png` | — | `after2/editor-light-320x800.png` | 10px compact island, solid Pen tile, end card & round page pill clean. |
| `tool-options-light-1180x820.png` | `before/tool-options-light-1180x820.png` | `tldraw-ink-lavender/tool-options-light-1180x820.png` | `after2/tool-options-light-1180x820.png` | Opaque 10px Pen options popover, hairline border, 8px option tiles (pen-type label cramping is V1 Phase B part 2 item 11). |

## 10. Failure Proofs (All Run Against Mutants, Restored, and Verified Green)

| Guard | Mutant | Test Run | Quoted Failure |
|---|---|---|---|
| TS/TSX `var()` scan | Appended `const _MUTANT = "var(--nen-mutant-undef)";` to `StatusHost.tsx` | `src/design/cssVars.test.ts` | `AssertionError: expected [ Array(1) ] to deeply equal []` (`"src/app/status/StatusHost.tsx: --nen-mutant-undef"`) |
| R1-1 slot tile | Reverted `ToolbarCapsule.tsx:212` to `item.id.startsWith("tool.select:")` | `src/ui/toolbar/toolbar.test.tsx -t "R1-1"` | `AssertionError: expected '_iconBtn_4c215f _selected_4c215f' to contain 'toolSelected'` |
| Band ResizeObserver (unit) | Commented out `root.setProperty(STATUS_HEIGHT_VAR, ...)` in `StatusHost.tsx` | `src/app/status/status.test.tsx -t "publishes ceiled"` | `AssertionError: expected '' to be '62px'` |
| Band measured (E2E) | Same mutant, rebuilt in `/tmp/nen-d4d-fp` | `e2e/d4d-geometry.spec.ts --grep "docked banner band"` | `Expected: <= 1 / Received: 33.578125` (`d4d-geometry.spec.ts:594`) |
| Wordmark hero guard | Changed `.hero .mark` `20px` → `10px` in `Wordmark.module.css` (`/tmp/nen-d4d-fp`) | `e2e/d4d-contrast.spec.ts --grep "Inter Variable FontFace"` | `Error: light hero radius / Expected: "20px" / Received: "10px"` (`:583`) |
| Inter FontFace guard | Renamed `Inter Variable` → `Inter Variable Broken` in `fonts.css` (`/tmp/nen-d4d-fp6`) | `e2e/d4d-contrast.spec.ts --grep "Inter Variable FontFace"` | `Error: Library: Inter Variable FontFace status === 'loaded' / Expected: true / Received: false` (`:504`) |
| Elements rename 3 px ring | Removed `scroll-margin-block: 4px;` from `ElementsPopover.module.css` (`/tmp/nen-d4d-fp`) | `e2e/d4d-geometry.spec.ts --grep "Elements rename field"` | `Error: expect(received).toMatchObject(expected)` (`d4d-geometry.spec.ts:774`) |

## 11. Q2 & V1 Seam Checks

- **`git log --oneline HEAD..Kav-1n/q2-a11y -- src/ui/toolbar/ToolbarCapsule.tsx src/app/status/StatusHost.tsx src/app/status/StatusHost.module.css`:**
  - `6cb2a79` edits `ToolbarCapsule.tsx` lines 24–50 (hex luminance helpers) and 212–224 (`.presetFace` `data-low-contrast-*`), disjoint from D4d's `TOOL_TILE_SLOTS` and line 212 `tile={...}` (line 213 `expanded={item.expanded}` kept intact). No Q2 commits touch `StatusHost.tsx` or `StatusHost.module.css`.
- **`git log --oneline HEAD..Kav-1n/v1-visual -- docs/design`:**
  - `5bf7cc2` (`docs(brand): V1 pen-type glyph sheet`). D4d edits zero files under `docs/design/`.

## 12. Deliverable 6 — `docs/KNOWN_ISSUES.md` Proposals (Not Edited Directly)

Refreshed against `Kav-1n/train-12` (`58055a3`, matching `docs/notes/D4d-review.md:807–952`; train 11 already resolved SegmentedControl `:1074`, `.hexInput` `:1078`, and the B3e rename-field flush entry `:1085`):

- **Propose Resolved (9 entries):**
  - `"(U1, D4) Text under an open menu shows faintly through the glass material"` → Resolved by task D4 (opaque `--glass-bg` + `backdrop-filter: none`; Deliverable 4, `d4b-library`, and `d4c-editor` pass).
  - `"(B3, B5, B9b; D4a–D4d) Merged CSS uses 19 custom property names that no token defines"` → Closed by D4d (`KNOWN_UNDEFINED` emptied, 0 undefined in `src/**/*.css`, plus AST-based TS/TSX string and `index.html` scan).
  - `"(D4b) src/app/pwa/installHint.module.css:18…"` → Fixed by D4b (`box-shadow: var(--shadow-lg)`).
  - `"(B8, D4) While shown, every B8 banner in editor.banner… covers the bottom-start page pill"` → Resolved in Fix round A (`src/app/editor/EditorScreen.module.css:34` `.banners` lifted to `calc(var(--size-bottom-safe-min) + var(--size-touch-min) + var(--space-2))`, verified by E2E including the audio player gap in Fix round B and 6 shots in `.shots/D4d-fix/`).
  - `"(D4a, D4d) e2e/d4a-tokens.spec.ts:221–263 checks only the computed font-family…"` → Closed by `e2e/d4d-contrast.spec.ts` `FontFace.status === 'loaded'` guard.
  - `"(D4a, D4d) e2e/d4a-tokens.spec.ts:265–329 reads only the first wordmark lockup…"` → Closed by `e2e/d4d-contrast.spec.ts` checking all three `#/__gallery/wordmark` variants.
  - `"(D4a, D4c or Q2) Dark text.tertiary on bg.pressed is 4.13:1 on .menuShortcut…"` → Fixed by D4b (`src/ui/overlays/Overlays.module.css:323–326`).
  - `"(D4a, D4d) e2e/d4-shots.spec.ts:105–107 seeds cards that tie on \"Last edited\"…"` → Closed by D4d's distinct `createdAt` timestamps.
  - `"(B3e, D4c, tests) No committed test checked the Elements rename field's focus ring at 320 pt"` (`KNOWN_ISSUES:927–930`) → Closed by D4d's committed `[INK-10]` 3 px ring clearance E2E (`e2e/d4d-geometry.spec.ts`).
- **Propose Amended (3 entries):**
  - `"(D4a, D4d) src/design/cssVars.test.ts…"` (`KNOWN_ISSUES:798–800`) → Amend to note the AST TS/TSX and `index.html` scan is live; dynamic template-constructed names (e.g. `barModel.ts:57`) and an optional per-module check remain open.
  - `"(D4) src/design/tokens.css (generated from docs/design/tokens.json): the prefers-reduced-transparency block…"` (`KNOWN_ISSUES:697–702`) → Amend with D4d's measured `system-dark/hc-media` and `explicit-dark-dark-scheme` rows (`--glass-bg` stays `rgb(32,32,37)`, `--border-subtle` stays `rgb(46,46,54)`, `--border-control` stays `rgb(116,120,133)`; all still pass WCAG 2.2 AA; sidebar 2px HC divider still applies via `--glass-hc-border`). **Proposal for `scripts/tokens.ts`:** raise `@media (prefers-contrast: more)` and `@media (prefers-reduced-transparency: reduce)` dark selectors to `:root:not([data-theme='light']), [data-theme='dark']` (specificity `0,2,0`) so they override the system-dark block.
  - `"(B13, B14) The install coach mark covers Settings → Sync & storage"` (`KNOWN_ISSUES:648–653`) → Amend with `D4d-review.md` probe P2 (at 320 pt with the docked Can't-save banner, the banner covers "Remind later" / "Don't show again" at 100–200% text, and at 200% Close sits above the viewport at y −421).
- **Note on `D4d-review.md` R1 & R2 entries:** Both are now guarded by Fix round B (`e2e/d4d-geometry.spec.ts`), so no new `KNOWN_ISSUES` entries are needed for R1 or R2.
- **Other Proposals:**
  - `e2e/d4c-editor.spec.ts:33–56` hard-codes the approved D4 colours (D4c review nit 14): propose resolving them from `THEME_COLORS` or CSS custom properties in a follow-up test tidy so future token updates don't require duplicating hexes.

## 13. Deliverable 7 — Hand-Off Paragraphs

- **V1 (Phase B part 2):** D4d created zero `toHaveScreenshot` baselines (Ruling 11); V1 Deliverable 4 captures all baselines after Q2 merges (V1 R1, R4, R9). Per Ruling 10, `docs/design/reference/visual-direction.png` remains the brand and accent reference, and D4d's `.shots/D4/after2/` becomes V1's chrome reference only after Kavin approves it (any `AGENTS.md` and `docs/PRD.md` edits follow through the coordinator after his answer). All R8 canvas-share floors pass comfortably (93.41%–96.47% resting, 99.24%–99.86% Focus Mode, measured via `measureCanvasShare`); `playwright.config.ts` (V1 R6) is untouched.
- **Q2 (Accessibility):** `python3 docs/design/tools/contrast.py` passes **320/320** checks (up from 294 before D4a). Every D4 colour pair tested in `e2e/d4d-contrast.spec.ts` passes WCAG 2.2 AA across all 16 appearance × driver combinations on Chromium and WebKit (lowest text ratio `4.76:1` light / `5.62:1` dark; lowest UI ratio `3.04:1` light / `3.23:1` dark), and axe passes with 0 violations on Library, editor, tool options, sheet, menus, and B3e's Elements popover + card menu. Q2 R3 still holds (any hex changes are proposals), the README §8 main risk (flush pinned sidebar at 1024–1180 pt, drawer open/close end states, and solid tile under HC/RT) passes R10 and contrast for Q2 sign-off, and the measured `system-dark/hc-media` specificity loss in `tokens.css` is tabled in §5 for a token round.
- **H1 (Real-iPad Verification):** Pre-JS splash and `theme-color` metas are `#F9FAFB` / `#101011` (`index.html`; `docs/task-specs/H1.md:122` already updated by `871fe0b`, Ruling 17). On a real iPad, verify **(all unverified on this server)**: the `Inter Variable` cold-boot font swap, live `prefers-contrast: more` and `prefers-reduced-transparency: reduce` behaviour in iPadOS Safari and the installed Home Screen PWA, and the measured `--nen-status-band` under iPad Dynamic Type text sizes and the real home-indicator `env(safe-area-inset-bottom)`.

## 14. Verification Commands & Results (Head `c413333`)

All local checks ran sequentially in the foreground under `nice -n 10` and `timeout`:
- `check-changed.sh -b 8cb83a9 -V`: **PASS** (Prettier, ESLint `--cache`, 4/4 incremental `tsc`).
- Vitest (`--maxWorkers=2`) `src/design/cssVars.test.ts`, `src/app/status/status.test.tsx`, `src/ui/toolbar/toolbar.test.tsx`, `src/app/editor/tools/presets.test.tsx`: **4 files, 47/47 passed**.
- `npm run tokens:check`: **PASS** (`Token files match docs/design/tokens.json.`).
- `python3 docs/design/tools/contrast.py`: **320/320 checks PASSED, 0 FAILED**.
- `npm run build:e2e`: **PASS** (`precache 410 entries (10203.20 KiB)`).
- `chromium-landscape`: `d4d-contrast` **3/3** (42.4s), `d4d-geometry` **6/6** (37.4s), `d4b-library` **10/10** (50.2s), `d4c-editor` **12/12** (43.7s), `b3-toolbar` **7/7** (17.8s), `t10a-notifications` **3/3** (18.1s), `u1-a11y-and-shell` **13/13** (34.2s).
- `chromium-desktop`: `d4c-editor --grep "a hovered selected segment"` **1/1** (3.2s).
- `webkit-landscape`: `d4d-contrast` **3/3** (42.8s), `d4b-library` **10/10** (54.8s), `d4d-geometry --grep "docked banner band"` **1/1** (25.2s).
- Queued geometry run 1 (`ci-slot.sh`, ticket 40): `e2e/d4d-geometry.spec.ts e2e/u1-geometry.spec.ts --workers=2` → **45/45 passed (2.0m)** across all 7 Playwright projects.
- After set (`D4_SHOTS=after2`): `e2e/d4-shots.spec.ts --project=chromium-landscape` → **1/1 passed (6.5s)**, 11 PNGs in `.shots/D4/after2/` (`editor-dark-1180x820` sharp ink: 3,083 vs 3,083 dark px on stroke 1; 10 other PNGs md5-identical to `after/`).

## 15. Fix round A

Addresses every finding in `docs/notes/D4d-review.md` (`5f0b88e`, VERDICT FIX NEEDED: 0 blockers, 2 majors, 3 minors, 6 nits), Item 7 `(B8, D4)`, and optional entry (b) after merging `Kav-1n/train-12` (`8cbdda0`, merge commit `857020a`).

### Changes by Finding

| Item | Files | Fix |
|---|---|---|
| **Major 1** (Band Tab walk flake / silent cap) | `e2e/d4d-geometry.spec.ts` | Replaced synchronous `page.evaluate` after Tab with `expect.poll` (`timeout: 800`) so WebKit's late focus scroll settles; fail explicitly if step cap (`200`) is hit; assert `reachedLastRow` is `true` before leaving `#main-content`. |
| **Major 2** (Compact Settings band reserve) | `src/app/App.module.css`, `src/app/settings/Settings.module.css`, `e2e/d4d-geometry.spec.ts` | Added `scroll-padding-block-end: var(--nen-status-band, 0px)` to `.settingsOverlayStack` (`App.module.css`) and `padding-block-end: max(var(--size-bottom-safe-min), var(--nen-status-band, 0px))` to `.stackShell` (`Settings.module.css`, untouched below line 165). Extended `[APP-1]` band E2E to compact Settings (`320×800` at 100%, 150%, 200% text: `.stackShell` padding, max-scroll last control clear, settled Tab walk after dismissing `position: fixed` B14 `InstallCoachMark`, and banner-kind switch). |
| **Minor 3** (`320×800 @ 200%` `.sidebarNav` overflow) | `src/app/library/Library.module.css`, `e2e/d4d-geometry.spec.ts` | Root cause: `.sidebarBrand` held the unbreakable `"NotEnoughNotes"` wordmark at 34 px (200% text), pushing `.sidebarNav` `scrollWidth` to `292 > 279` clientWidth (+13 px). Added `.sidebarBrand { overflow-wrap: anywhere; }` in `Library.module.css`. Asserted `nav.scrollWidth <= nav.clientWidth + 1` in both pinned and 200% drawer cases, and added `320×800` to the 200% matrix (full Library+drawer R10 + `.sidebarNav` overflow + editor toolbar island overflow; full editor R10 stays at 744/1024/1180 because B4's end-card button is out of D4d scope). |
| **Minor 4** (Contrast mode-activation guards) | `e2e/d4d-contrast.spec.ts` | Asserted per row that each appearance/driver took effect (`data-theme`, `--bg-app`, `matchMedia('(prefers-contrast: more)').matches` for `hc-media`, opaque `--bg-scrim` under `rt-attr`). Added explicit-Dark under dark scheme row asserting AA and referencing the `tokens.css` `KNOWN_ISSUES` entry in a comment. |
| **Minor 5** (AST `var()` scanner) | `src/design/cssVars.test.ts` | Replaced the hand-written tokenizer with TypeScript's AST (`ts.createSourceFile` walking `StringLiteral`, `NoSubstitutionTemplateLiteral`, and `TemplateHead`/`TemplateMiddle`/`TemplateTail`, with a test-only `nen/import-boundaries` override matching `frozenPalette.test.ts`). |
| **Nits 6–11** | `e2e/d4d-geometry.spec.ts`, `src/app/status/status.test.tsx`, `e2e/d4d-contrast.spec.ts`, `docs/notes/D4d.md` | **Nit 6:** Renamed drawer test to `"drawer open/close end states"` and removed the misleading `waitForTimeout(60)` mid-transition samples (keeping open/closed end-state checks). **Nit 7:** Read `--space-4` from computed root styles instead of hard-coding `16`. **Nit 8:** Replaced synchronous rAF stub in `status.test.tsx` with a queued `pendingRafs` map so missing cleanup `cancelAnimationFrame` fails. **Nit 9:** Asserted `--nen-status-height` and `--nen-status-band`'s two consumers (`#main-content` padding and `:root` `scroll-padding-block-end`) reset after banner dismissal. **Nit 10:** Documented `contrastRatio` (opaque sRGB) and `resolveColorVars` (1-level `var()` without fallback) limits in comments. **Nit 11:** Corrected TS/TSX count (19 string-literal names + 3 in comments), drawer wording, §12 `KNOWN_ISSUES` alignment, and head hashes in this note. |
| **Item 7** (`(B8, D4)` editor.banner) | `src/app/editor/EditorScreen.module.css`, `e2e/d4d-geometry.spec.ts` | Updated `.banners` (that rule only) to `inset-block-end: calc(var(--size-bottom-safe-min) + var(--size-touch-min) + var(--space-2))`. Added E2E at `320×800`, `820×1180`, and `1180×820` (light & dark) triggering `b8.micError` and asserting zero overlap with the page pill and bottom Add page button (extended in Fix round B to open the audio player from `More → Recordings` and assert ≥ 8 px gap; Zoom Box check dropped as top bar). |
| **Optional entry (b)** (Settings over editor) | `src/app/status/StatusHost.module.css` | Extended dock and `--nen-status-band` selectors with `:is([data-base-outlet] :global(#main-content), [data-settings-presentation])` so the banner docks cleanly when Settings opens over the editor. |
| **Banner-switch lag** (caught by 3× repeat run) | `src/app/status/StatusHost.tsx` | The first 3× repeat run caught a 1-frame overlap in `e2e/d4b-library.spec.ts:913` (`820 @ 150%` switching `updateReady` → `cantSave`) because `ResizeObserver` deferred the new height to `requestAnimationFrame`. Added a 4-line `useLayoutEffect` on `variantKind` (`variant?.kind ?? null`) to re-measure synchronously on banner-variant switch while keeping `ResizeObserver` + rAF coalescing intact. |

### Fix Round A Failure Proofs (All Run in `/tmp`, Deleted After)

| Guard | Mutant | Command | Quoted Failure |
|---|---|---|---|
| **FP-A1** (Minor 5 M5b) | Appended `export const _M5B = "var(--nen-zz-undefined)";` below regex in `src/app/services/exportNotebook.ts` | `vitest run src/design/cssVars.test.ts` | `+ "src/app/services/exportNotebook.ts: --nen-zz-undefined"` |
| **FP-A2** (Nit 8 M2) | Removed cleanup `window.cancelAnimationFrame(rafId)` in `src/app/status/StatusHost.tsx` | `vitest run src/app/status/status.test.tsx -t "publishes ceiled"` | `AssertionError: expected "bound " to be called 1 times, but got 0 times` (`status.test.tsx:648:22`) |
| **FP-A3** (Major 2) | Removed `.settingsOverlayStack` `scroll-padding-block-end` (`App.module.css`) and `.stackShell` `padding-block-end` (`Settings.module.css`) | `playwright test e2e/d4d-geometry.spec.ts --project=chromium-landscape --grep "docked banner band"` | `Expected: <= 1 / Received: 206.421875` (`d4d-geometry.spec.ts:782`) |
| **FP-A4** (Item 7) | Reverted `.banners` `inset-block-end` to `var(--space-5)` in `EditorScreen.module.css` | `playwright test e2e/d4d-geometry.spec.ts --project=chromium-landscape --grep "B8 editor.banner"` | `Error: B8 banner overlaps page pill @ 320 (light) / Expected: false / Received: true` (`d4d-geometry.spec.ts:1013`) |
| **FP-A5** (Minor 3) | Removed `.sidebarBrand { overflow-wrap: anywhere; }` in `Library.module.css` | `playwright test e2e/d4d-geometry.spec.ts --project=chromium-landscape --grep "200% text keeps"` | `Error: drawer .sidebarNav overflow @ 320 / Expected: <= 280 / Received: 292` (`d4d-geometry.spec.ts:516`) |

### Item 7 Screenshots (`.shots/D4d-fix/`, All 6 Visually Inspected)

- `.shots/D4d-fix/b8-banner-320-light.png` & `b8-banner-320-dark.png`: B8 `"Microphone access is blocked"` banner sits cleanly above the `"1 of 2"` page pill with an 8 pt gap, zero overlap, legible light and dark contrast.
- `.shots/D4d-fix/b8-banner-820-light.png` & `b8-banner-820-dark.png`: Banner clears both `"1 of 2"` pill and bottom Add page `+` button cleanly.
- `.shots/D4d-fix/b8-banner-1180-light.png` & `b8-banner-1180-dark.png`: Banner clears `"1 of 2"` pill cleanly with crisp borders and shadows.

### Fix Round A Verification (Head `a1c7157`)

- `check-changed.sh -b 8cbdda0`: **PASS** after lint commit `19fe94b` (Prettier `--check`, ESLint `--cache`, 4/4 incremental `tsc`, `vitest related`: **65/65 files, 600/600 tests**); `src/app/status/StatusHost.tsx` verified with Prettier, ESLint, `status.test.tsx` (**13/13**), and `npm run build:e2e`.
- **Required queued 3× repeat run (`ci-slot.sh`, ticket 77, log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/d4d-handoff-20261209-155221.log`):**
  Command: `ci-slot.sh -p 5913 -r "$PWD" -c 'timeout 2400 npx playwright test e2e/d4d-geometry.spec.ts e2e/d4d-contrast.spec.ts e2e/d4b-library.spec.ts --project=webkit-landscape --project=webkit-portrait --project=chromium-landscape --repeat-each=3 --retries=0 --workers=2'`  
  Result: **180 passed (14.6m), 0 failed, 0 skipped.**
  - `webkit-landscape`: **60/60** (`d4d-geometry` 21/21, `d4d-contrast` 9/9, `d4b-library` 30/30)
  - `webkit-portrait`: **60/60** (`d4d-geometry` 21/21, `d4d-contrast` 9/9, `d4b-library` 30/30)
  - `chromium-landscape`: **60/60** (`d4d-geometry` 21/21, `d4d-contrast` 9/9, `d4b-library` 30/30)

## 16. Fix round B (Re-Check A Follow-Up — Tests & Note Only)

Fast-forwarded `Kav-1n/d4d-handoff` to `Kav-1n/train-12` (`58055a3`) and closed all 5 findings from `docs/notes/D4d-review.md` ("Re-check, fix round A", `:633–659`) with zero product changes:

- **R1 (minor — entry b guard):** Added `[APP-1] Settings over the editor docks the safety banner and reserves its band at 1180x820 and 320x800` in `e2e/d4d-geometry.spec.ts:946–1144` (100% and 200% text, asserting docked host at `innerHeight - 24`, non-empty `--nen-status-band`, container band padding, last control clear at max scroll, and a settled Tab walk; no sideways-fit assertions).
- **R2 (minor — B8 audio player gap):** Updated `[APP-1] B8 editor.banner clears the bottom-start page pill and audio player at 320, 820 and 1180 pt` in `e2e/d4d-geometry.spec.ts:1148–1257` to seed one recording, open the audio player from `More → Recordings` while `b8.micError` shows, assert zero overlap and `bannerTop - playerBottom >= 7.5` (≥ 8 px gap), and drop the Zoom Box check (top bar).
- **R4 (nit — synchronous variant re-measure guard):** Added `[APP-1] re-measures --nen-status-height synchronously when the banner variant switches with rAF held` in `src/app/status/status.test.tsx:660–724`.
- **R5 (nit, optional — strict Tab poll):** Tightened the band Tab-walk poll in `e2e/d4d-geometry.spec.ts:685–716` to require `r.top >= 0 && r.bottom <= g.innerHeight` alongside banner clearance; stays green on both Chromium and WebKit.
- **R3 (nit — note leftovers):** Fixed lines `:19`, `:86`, `§12`, `:224`, `:249`, `:254`, and `:255` in `docs/notes/D4d.md`.

### Fix Round B Fail-First Proofs (All Run in `/tmp/nen-d4d-fpb`, Deleted After)

| Guard | Mutant | Quoted Failure |
|---|---|---|
| **FP-B1 (R4 / M6)** | Removed `variantKind` `useLayoutEffect` in `StatusHost.tsx` | `AssertionError: expected '62px' to be '149px'` (`src/app/status/status.test.tsx:714:86`) |
| **FP-B2 (R1)** | Restored `src/app/status/StatusHost.module.css` from `857020a` | `Timeout 15000ms exceeded while waiting on the predicate` (`e2e/d4d-geometry.spec.ts:1013:10`, banner not docked / `--nen-status-band` empty) |
| **FP-B3 (R2)** | Replaced `var(--nen-audio-banner-top, 0px)` with `0px` in `src/features/audio/ui/Audio.module.css` | `Error: B8 banner overlaps audio player @ 320 (light) / Expected: false / Received: true` (`e2e/d4d-geometry.spec.ts:1248:9`) |

### Fix Round B Verification & Merge-Tree Checks

- `check-changed.sh -b 58055a3`: **PASS** (Prettier, ESLint `--cache`, 4/4 incremental `tsc`, `vitest related` **1/1 file, 14/14 tests**).
- **Required queued run (`ci-slot.sh`, ticket 121, port `5946`, log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/d4d-handoff-20261209-172530.log`):**
  `npx playwright test e2e/d4d-geometry.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` → **16 passed (1.0m), 0 failed, 0 skipped** (`webkit-landscape` **8/8**, `chromium-landscape` **8/8**).
- **`git merge-tree --write-tree`:**
  - `refs/heads/Kav-1n/q2b-audit` (`1b64a66`): **CLEAN**
  - `refs/heads/Kav-1n/v1-visual` (`c96bb70`): **CLEAN**
  - `refs/heads/Kav-1n/ipad-hotfix-2` (`f939233`): **CLEAN**
