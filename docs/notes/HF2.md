# HF2 — Sharp Saved Ink on iPad (Hotfix)

Date: 2026-12-09 (UTC)
Branch: `Kav-1n/ipad-hotfix-2` (based on `8f1a050`)
Worktree: `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/ipad-hotfix2`

## Outcome

Fixed blurry saved ink on iPad (and all HiDPI/non-grid-zoom viewports). At rest, settled paper and ink tiles now map
1:1 to device pixels (`|rect.width * dpr - canvas.width| < 0.01`, `|rect.height * dpr - canvas.height| < 0.01`, and
`rect.left * dpr`, `rect.top * dpr` within `0.01` of an integer across Chromium and WebKit in landscape and portrait),
and a stroke looks the same before and after the Apple Pencil lifts (≥ 95% of ink-union pixels within 8/255 per
channel with a 1-device-px boundary tolerance).

## Approach and Why

Chose **Approach B**:

1. **Exact settled tile scale (`src/engine/core/engine.ts`)**: `updateTiles` passes the exact `camera.zoom()` instead
   of 1/64-quantised zoom. During gestures (`settled === false`), `TileManager.update` keeps the active generation at
   its previous scale (resampling via `.world`'s CSS transform) and only creates a new detached generation once
   `settled === true`. At rest, the settled generation's scale equals `camera.zoom() * dpr`.
2. **Whole-device-pixel page tile origin snapping (`src/engine/render/tiles.ts`)**: Added
   `pageSnapOffsetPx(worldCoord, scale)` (`Math.floor(worldCoord * scale + 0.5) - worldCoord * scale`, in
   `(-0.5, +0.5]` device px). Because `cameraModel.translatePx()` already snaps `.world`'s translation to whole device
   pixels, the snap offset depends only on the page's world origin and `scale` (not camera pan), so scrolling never
   shifts or invalidates tiles. `TilePageView` carries each page's world `origin`, and `TileManager.place` offsets each
   tile's DOM placement by `(snapX / scale, snapY / scale)` while leaving `tile.view.rect` unchanged. If a page's
   origin changes (e.g. page insert/delete above), `cover()` updates the snap offset and repositions placed tiles.
3. **Float-precision CSS transforms for `.page` and `canvas.tile` (`src/engine/core/dom.ts`)**: Real Chromium runs
   showed CSS `left`/`top`/`width`/`height` are quantised to Blink/WebKit's 1/64-px `LayoutUnit` (and pixel-snapped
   near zero) *before* `.world`'s `scale(zoom)` is applied, adding up to ~0.10 device px of drift (e.g. A4 seed page
   `page.rect.x = -297.64` truncated to `-297.625`, giving `0.0551` device px error at fit width). Positioning `.page`
   and `canvas.tile` with CSS `transform` keeps placement in IEEE-754 float math, reducing Chromium/WebKit
   `getBoundingClientRect()` errors to `< 0.0001` device px.
4. **Shared snapped origin for wet ink and overlay (`src/engine/core/engine.ts`)**:
   - `wetLayer` `placement(id)` uses exact `scale = dpr * camera.zoom()` and
     `originX/Y = Math.round(dpr * placement.x/y + pageSnapOffsetPx(page.rect.x/y, scale))`.
   - `overlay` `toOverlay` uses `toSnappedViewport`, adding `pageSnapOffsetPx(page.rect.x/y, scale) / dpr`.
   - `highlighterScratch` (`tileRenderer.ts`) composites 1:1 into base tiles at `tile.scale` and `tile.view.rect`.
   - Camera, layout, hit testing (`camera.toClient` / `pages.pageAt`), zoom labels, stroke geometry, saved formats,
     tile pool cap, and `TILE_PX` are untouched. DOM elements stay within `≤ 0.5` device px of ink.

## Files Changed

- `src/engine/render/tiles.ts` — exported `pageSnapOffsetPx`, added optional `origin` on `TilePageView`, snapped tile
  DOM placement rect per generation scale, updated placement if page origin changes.
- `src/engine/core/engine.ts` — passed exact `camera.zoom()` and page `origin` to `tiles.update`, aligned `wetLayer`
  placement and `overlay` `toOverlay` to the same snapped origin and scale.
- `src/engine/core/dom.ts` — positioned `.page` and `canvas.tile` via float CSS `transform` (`translate` + `scale`)
  with integer backing-size `width`/`height` on tiles to bypass Blink/WebKit 1/64-px `LayoutUnit` quantisation.
- `src/engine/camera/constants.ts` — removed dead `ZOOM_QUANTUM` constant (F8).
- `e2e/perf/drivers.ts` — updated `coverage()` to read `getBoundingClientRect()` and check
  `tile.width / (rect.width * dpr)` within 1% of 1 (F2).
- `src/engine/core/tileAlignment.test.ts` — unit test suite (24 tests) covering all 6 viewports × 2 page sizes
  (Letter and A4) × 3 zooms + fractional pan + real-engine tile scale (F3) and placed-tile vs wet origin parity (F4).
- `e2e/hf2-ink-sharpness.spec.ts` — E2E spec verifying 1:1 device-pixel tile alignment (A4 seed pages at fit width,
  non-grid pinch zoom, fractional two-finger scroll) and wet-vs-committed ink-union parity (pen at fit width, pen at
  non-grid zoom with `snap >= 0.3` device px, and highlighter on light paper) on `chromium-landscape`,
  `webkit-landscape`, and `webkit-portrait`.

## Proposed ADR-0002 §6 Wording

Replace the **Tiles.** bullet in `docs/adr/0002-app-architecture-and-ink-engine.md` §6 with:

- **Tiles.** Each layer is split into **512×512 device-px canvases** covering only the visible area plus a margin of
  half a viewport in the scroll direction. Settled tiles are rendered at the exact settled zoom × dpr, and each page's
  tile origin is snapped to a whole device pixel (a shift of at most 0.5 device px), so tiles map 1:1 to device
  pixels. `.page` and `canvas.tile` are placed with CSS `transform` (layout units would round `left`/`top`/`width`);
  `canvas.wet` and `.overlay` use the same scale and snapped origin. During pinch/pan the `.world` transform changes
  on the compositor and existing tiles are scaled; about 120 ms after the gesture settles, visible tiles re-render at
  the new zoom, visible first, then margin, time-sliced (≤ 8 ms per frame). Because settled zoom is exact, a change of
  viewport width at fit-width re-renders the visible tiles once per settle. Translation is rounded to device pixels.

## Initial Run (f939233) and Corrected Fail-First Record (F5)

### Fail-first on `8f1a050` (before fix)

1. **Unit (`src/engine/core/tileAlignment.test.ts` at `f939233`)**: `24 failed / 24` on `8f1a050`:
   - Describe 1 (`exact float64 tile alignment`) failed all 12 tests on fractional `devLeft`/`devTop` (e.g. 1180
     Letter: `expected 0.18181818181824383 to be less than 0.000001`; range `0.087`–`0.47` device px).
   - Describe 2 at `f939233` failed all 12 tests with `TypeError: pageSnapOffsetPx is not a function` (fixed in the
     fix round below so describe 2 fails on real assertions instead).
2. **E2E (`e2e/hf2-ink-sharpness.spec.ts` on `chromium-landscape`, A4 seed pages)**: `2 failed / 2` on `8f1a050`:
   - Tile alignment: all 50 visible/margin tiles failed (`wErr=1.7324`, `hErr=1.7323`, `lErr=0.1038..0.4315`,
     `tErr=0.0220..0.4866` device px; expected `< 0.01`).
   - Wet vs committed pixel parity (initial whole-clip metric): `96.73%` within 8/255 per channel (expected `>= 99%`).

### Initial Queued CI Run (f939233)

- **Ticket**: `112`, log `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/ipad-hotfix2-20261209-164144.log`
- **Specs**: `e2e/hf2-ink-sharpness.spec.ts`, `e2e/editor-ink.spec.ts`, `e2e/editor-camera.spec.ts`,
  `e2e/editor-core.spec.ts`, `e2e/b3-ink.spec.ts`
- **Results**: 33 passed, 3 skipped, 0 failed (`chromium-landscape` + `webkit-landscape`); 2 passed, 0 failed
  (`webkit-portrait`); 35 passed total.

## Fix round (review 43fab64)

No engine or product behaviour changed (`src/engine/core/engine.ts`, `src/engine/core/dom.ts`,
`src/engine/render/tiles.ts` untouched). All findings from `docs/notes/HF2-review.md` were addressed:

- **F1 (major, `e2e/hf2-ink-sharpness.spec.ts`)**: Replaced the 5-sample single-task burst with 14 timed samples spaced
  8 ms apart (`delayMs: 8` real waits + deterministic `timeStamp`, matching `drawPenStroke`). Changed the pixel metric
  to the union of ink pixels in either image (not the whole clip) with a 1-device-px ink-boundary 4-neighbor tolerance
  (`<= 8/255` per channel, threshold `>= 95%`), excluding the start and `pointerup` end caps from the clip. Added
  `expect(dpr).toBe(2)` in test 2 and added a light-paper highlighter wet-vs-committed case.
- **F2 (minor, `e2e/perf/drivers.ts`)**: Updated `coverage()` to read `.page` and `canvas.tile.base` rects from
  `getBoundingClientRect()` and mark a tile current when `tile.width / (rect.width * dpr)` is within 1% of 1. Updated
  the doc comment (no `ZOOM_QUANTUM` or hard-coded 64).
- **F3 (minor, `src/engine/core/tileAlignment.test.ts`)**: In describe 2 (real engine), added assertions on
  `tileRecorder`'s `setTransform` scale (`expectedScale`, 9 digits) and each placed `canvas.tile`'s CSS scale
  (`1 / sx`, `1 / sy` vs `expectedScale`, 4 digits).
- **F4 (minor, `src/engine/core/tileAlignment.test.ts`, `e2e/hf2-ink-sharpness.spec.ts`)**:
  - Unit: removed `pageSnapOffsetPx` import from `tileAlignment.test.ts`; describe 2 now compares wet `setTransform`
    `(e, f)` directly against the minimum `(devLeft, devTop)` parsed from the engine's actual placed `canvas.tile`
    DOM elements.
  - E2E: added a wet-vs-committed ink-union check after test 1's settled non-grid pinch zoom (`startDistance: 200`,
    `endDistance: 286` landscape / `274` portrait) and asserted `max(|snapX|, |snapY|) >= 0.3` device px at runtime
    (on A4 seed pages: landscape `zoom ≈ 2.427`, `|snapX| = 0.453` device px; portrait `zoom ≈ 1.653`, `|snapX| = 0.37`
    device px). Switched post-pen fractional scroll to a two-finger pan so the post-pen single-finger palm shield
    cannot suppress it.
- **F5 (minor, `docs/notes/HF2.md`)**: Corrected the fail-first record above (24/24 unit failures at `f939233`, A4 seed
  pages in E2E).
- **F7 & F9 (nits, `docs/notes/HF2.md`)**: Replaced the proposed ADR-0002 §6 wording with the reviewer's wrapped text
  plus one wrapped sentence noting that fit-width viewport-width changes re-render visible tiles once per settle. Every
  line in `docs/notes/HF2.md` is ≤ 120 characters.
- **F8 (nit, `src/engine/camera/constants.ts`)**: Removed dead `ZOOM_QUANTUM` export and comment. Verified
  `grep -rn ZOOM_QUANTUM src e2e` returns empty.

### Proofs (all run in `/tmp` copies, deleted afterwards)

1. **F2 perf driver `coverage()` probe (`chromium-landscape`, A4 seed page)**:
   - Fit width settled (`zoom: 1.83435`): fixed `staleTiles: 0, uncoveredPx: 0`; old
     `staleTiles: 25, uncoveredPx: 483800`.
   - Immediately after pinch, pre-settle (`zoom: 2.42741`, 50 ms after lift): fixed
     `staleTiles: 12, uncoveredPx: 967600` (non-vacuous).
   - Non-grid pinch settled (`zoom: 2.42741`): fixed `staleTiles: 0, uncoveredPx: 0`; old
     `staleTiles: 36, uncoveredPx: 480930`.
2. **Mutant m1 (`engine.ts:777` back to `Math.round(camera.zoom() * 64) / 64`)**:
   - Unit (`tileAlignment.test.ts`): 12 failed / 24 (all 12 real-engine tests in describe 2). First failure at
     `src/engine/core/tileAlignment.test.ts:464`: `expected 3.5624968828152275 to be close to 3.5757575757575757`
     (diff `0.01326`, expected `< 0.00005`).
   - E2E (`hf2-ink-sharpness.spec.ts`, `chromium-landscape`): 2 failed / 2:
     - Test 1 (`e2e/hf2-ink-sharpness.spec.ts:449`): `wErr=1.7432 hErr=1.7433 lErr=0.0389..0.4749 tErr=0.2722..0.4711`.
     - Test 2 (`e2e/hf2-ink-sharpness.spec.ts:549`): `Pen wet-vs-committed ink match: 82.46% over 3621 ink pixels`
       (expected `>= 95%`).
3. **Mutant m3 (`engine.ts:1137-1138` wet origin unsnapped to `dpr * placement.x/y`)**:
   - Unit (`tileAlignment.test.ts`): 12 failed / 24 (all 12 real-engine tests in describe 2). First failure at
     `src/engine/core/tileAlignment.test.ts:526`: `expected 0.18181818181818699 to be less than 0.000001`.
   - E2E (`hf2-ink-sharpness.spec.ts`, `chromium-landscape`): 2 failed / 2:
     - Test 1 (`e2e/hf2-ink-sharpness.spec.ts:504`, non-grid zoom): `Non-grid zoom wet-vs-committed ink match: 76.29%
       over 2712 ink pixels` (expected `>= 95%`).
     - Test 2 (`e2e/hf2-ink-sharpness.spec.ts:549`, fit width): `Pen wet-vs-committed ink match: 92.66% over 3149 ink
       pixels` (expected `>= 95%`).
4. **`8f1a050` engine with new unit + E2E specs**:
   - Unit (`tileAlignment.test.ts`): 24 failed / 24 (no `TypeError`). Describe 1 fails at
     `src/engine/core/tileAlignment.test.ts:223`: `expected 0.18181818181824383 to be less than 0.000001`. Describe 2
     fails at `src/engine/core/tileAlignment.test.ts:464` on quantised tile scale.
   - E2E (`hf2-ink-sharpness.spec.ts`, `chromium-landscape`): 2 failed / 2:
     - Test 1 (`e2e/hf2-ink-sharpness.spec.ts:449`): `wErr=1.7324 hErr=1.7323 lErr=0.1038..0.4315 tErr=0.0220..0.4866`.
     - Test 2 (`e2e/hf2-ink-sharpness.spec.ts:549`): `Pen wet-vs-committed ink match: 82.42% over 3368 ink pixels`
       (expected `>= 95%`).

### Checks and Queued CI Run

- `check-changed.sh -b 8f1a050 -V`: **PASS** (Prettier, ESLint `--cache`, incremental `tsc` across all 4 tsconfigs).
- `nice -n 10 npx vitest run src/engine --maxWorkers=2`: **47 files passed, 857 tests passed** (12.16 s).
- `git merge-tree --write-tree` against `refs/heads/Kav-1n/train-12`, `refs/heads/Kav-1n/release-hf1`,
  `refs/heads/Kav-1n/h2-legal`, and `refs/heads/Kav-1n/ipad-hotfix`: all **CLEAN**.
- **Queued CI ticket**: `130` (port 5956, commit `86d7271`), log
  `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/ipad-hotfix2-20261209-174737.log`:
  - `chromium-landscape` + `webkit-landscape` (`--repeat-each=3`): **12 passed, 0 failed** (23.8 s).
  - `webkit-portrait` (`--repeat-each=10`): **20 passed, 0 failed** (39.5 s) — **10 of 10 runs passed**.
  - **Total**: **32 passed, 0 failed**.

## Shots (`.shots/HF2/`)

All 8 device-pixel crops (252×88 device px upscaled 4× nearest-neighbour to 1008×352 px) captured in WebKit at
`deviceScaleFactor: 2` and fit width on A4 seed pages, then visually inspected:

- `before-light-landscape.png` vs `after-light-landscape.png`: Before shows a visible 1–2 device-px gray resampling
  halo along the diagonal and curved edges of the black stroke on white paper. After shows crisp 1:1 native
  anti-aliased edges with a solid dark core and no blur halo.
- `before-light-portrait.png` vs `after-light-portrait.png`: Before shows the same resampling blur on both the stroke
  contour and the horizontal ruled line at the top of the crop. After shows crisp stroke edges and a sharper ruled line.
- `before-dark-landscape.png` vs `after-dark-landscape.png`: On `#222129` dark paper with light adaptive ink, before
  shows a pronounced fuzzy gray fringe around the white stroke. After shows clean, high-contrast 1:1 native
  anti-aliased pixels with a solid white core.
- `before-dark-portrait.png` vs `after-dark-portrait.png`: Before shows blurred stroke edges and a visibly smeared
  horizontal ruled line across 3–4 device pixels; after shows sharp stroke contours and a clean, crisp ruled line.

## O1 test race fix (commit `28bfa3d`)

Investigation (`o1.md`, at
`/home/kav1nraavii/.gemini/antigravity-cli/brain/d4b39bf1-080e-441f-a295-8f5722781a55/scratch/dotted/o1.md`) showed that
the review F1 / O1 polyline commits were caused by the 450 ms wall-clock **draw-and-hold shape snap**
firing while `page.screenshot({ clip })` ran between the last `pointermove` and `pointerup`, not by timestamps or
`MIN_DT_MS`. Changes (test and note only; no `src/` edit):

- `e2e/hf2-ink-sharpness.spec.ts`:
  - Call `services.prefs.accessor.setGesture('snap.enabled', false)` (`disablePenSnap`) before every pen stroke.
  - Turn off the highlighter's `"Hold to snap straight line"` switch (`disableHighlighterStraight`) before the
    highlighter stroke (the highlighter ignores `snap.enabled`).
  - Guard every `measureWetVsCommitted` stroke by comparing `__nen.editor.snapshot('gesture').seq` before `pointerdown`
    and after `pointerup`; any change fails with `draw-and-hold snap fired (<kind>, gap=<ms>)`.
  - Record the `performance.now()` gap between the last `pointermove` and `pointerup` via `testInfo.annotations` and
    failure messages.

### Fail-first proofs (`/tmp/hf2-o1-proofs`, `chromium-landscape`, `--workers=1`, deleted afterwards)

- **(a) `a4ee9c6` spec + forced 600 ms wait before `pointerup`**: 2 failed / 2:
  - Test 1 (`e2e/hf2-ink-sharpness.spec.ts:499`): `Non-grid zoom wet-vs-committed ink match: 31.82%` over 3677 ink
    pixels (expected `>= 95%`).
  - Test 2 (`e2e/hf2-ink-sharpness.spec.ts:547`): `Pen wet-vs-committed ink match: 43.53% over 4273 ink pixels`
    (expected `>= 95%`).
- **(b) Updated spec + forced 600 ms wait**: 2 passed / 2 (9.8 s; snap disabled for both pen and highlighter).
- **(c) Updated spec + forced 600 ms wait + steps 1–2 removed**: 2 failed / 2 at the new guard
  (`e2e/hf2-ink-sharpness.spec.ts:479`):
  - Test 1: `Error: draw-and-hold snap fired (holdShape, gap=741.6 ms)` (expected `0`, received `1`).
  - Test 2: `Error: draw-and-hold snap fired (holdShape, gap=775.0 ms)` (expected `0`, received `1`).

### Checks and Queued CI Run

- `check-changed.sh -b a4ee9c6`: **PASS** (Prettier, ESLint `--cache`, all 4 `tsc` projects, `vitest related`).
- **Queued CI ticket**: `140` (port 5956, commit `28bfa3d`), log
  `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/ipad-hotfix2-20261209-181840.log`:
  - `chromium-landscape` + `webkit-landscape` (`--repeat-each=3`): **12 passed, 0 failed** (28.1 s).
  - `webkit-portrait` (`--repeat-each=10`): **20 passed, 0 failed** (49.8 s) — **10 of 10 runs passed**.
  - **Total**: **32 passed, 0 failed**.
- `git merge-tree --write-tree` against `refs/heads/Kav-1n/train-12` and `refs/heads/Kav-1n/release-hf2`: both
  **CLEAN**.

### Audit of other E2E specs (read-only, list only)

Checked all other `e2e/*.spec.ts` files for held pen contacts across a screenshot or `>= 100 ms` await that compare
wet vs committed ink or check stroke shape:

1. `e2e/b3x-ink-extras.spec.ts:315-368` (Pencil `wet=committed`): holds Pencil down across 2 rAFs + `probe()` loop
   inside one `page.evaluate` (~32 ms, no screenshot), then compares wet vs committed pixels. **Snap can fire** if the
   main thread stalls `>= 450 ms` (`snap.enabled` is not disabled), though low risk in normal runs.
2. `e2e/editor-lifecycle.spec.ts:210-237` (`penDownAndMove` → `purgeFromSibling` → `penUp`): holds pen down across a
   sibling-tab purge (`>= 100 ms`). **Snap can fire** if purge takes `>= 450 ms`, but harmless because the test checks
   op IDs after unmount, not wet-vs-committed ink or shape.
3. `e2e/q3-faults.spec.ts:241-250` (`holdPen` / `liftPen`): holds pen down across fault-injection awaits. **Snap can
   fire** if held `>= 450 ms` before reload, but the test checks stroke persistence, not wet-vs-committed ink or shape.
4. `e2e/b3x-ink-extras.spec.ts:883-940` (ZoomBox deferred overview redraw): `pointerdown` with no moves, 300 ms wait,
   `pointerup`. **Snap cannot fire** (no `pointermove` > 4 pt, and checks overview deferral only).
5. `e2e/b13/onboarding.spec.ts:437-473`: `pointerdown` on `documentElement` with no moves, `>= 1000 ms` wait. **Snap
   cannot fire** (no moves, not on `.viewport`, checks toast suppression only).

## Open Issues and Follow-ups

- **F6 (audio replay snap)**: `src/features/audio/replay.ts:551,576-618` still uses unsnapped page origin; follow-up to
  apply `pageSnapOffsetPx` so audio replay strokes align 1:1 with snapped tiles.
- **O1 (draw-and-hold snap firing on hold/pause)**: Root cause identified as the 450 ms wall-clock draw-and-hold shape
  snap (`src/engine/tools/drawHold.ts:436-531`, `src/engine/tools/pen.ts:222-251`), not timestamps or `MIN_DT_MS` (see
  `/home/kav1nraavii/.gemini/antigravity-cli/brain/d4b39bf1-080e-441f-a295-8f5722781a55/scratch/dotted/o1.md`). Fixed
  in the HF2 spec above; product options (gating/delay/cue) wait on Kavin.
- **O2 (highlighter on dark paper colour shift on lift)**: Pre-existing wet-layer `screen` compositing without a paper
  backdrop (`src/engine/wet/wetLayer.ts:137-142`); out of scope for HF2.
- The "dotted" stroke issue at light pressure remains out of scope awaiting Kavin's ink trace.
