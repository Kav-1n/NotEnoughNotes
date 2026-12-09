# HF2 — Sharp Saved Ink on iPad (Hotfix)

Date: 2026-12-09 (UTC)
Branch: `Kav-1n/ipad-hotfix-2` (based on `8f1a050`)
Worktree: `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/ipad-hotfix2`

## Outcome

Fixed blurry saved ink on iPad (and all HiDPI/non-grid-zoom viewports). At rest, settled paper and ink tiles now map 1:1 to device pixels (`|rect.width * dpr - canvas.width| < 0.01`, `|rect.height * dpr - canvas.height| < 0.01`, and `rect.left * dpr`, `rect.top * dpr` within `0.01` of an integer across Chromium and WebKit in landscape and portrait), and a stroke looks identical before and after the Apple Pencil lifts (≥ 99% of pixels within 8/255 per channel between wet ink and committed tile).

## Approach and Why

Chose **Approach B**:

1. **Exact settled tile scale (`src/engine/core/engine.ts`)**: `updateTiles` passes the exact `camera.zoom()` instead of `Math.round(camera.zoom() * ZOOM_QUANTUM) / ZOOM_QUANTUM`. During gestures (`settled === false`), `TileManager.update` already keeps the active generation at its previous scale (resampling smoothly via `.world`'s CSS transform) and only creates a new detached generation once `settled === true`. At rest, the settled generation's scale equals `camera.zoom() * dpr`, eliminating the ~0.4% tile stretch at fit width and arbitrary pinch/wheel zooms.
2. **Whole-device-pixel page tile origin snapping (`src/engine/render/tiles.ts`)**: Added `pageSnapOffsetPx(worldCoord, scale)` (`Math.floor(worldCoord * scale + 0.5) - worldCoord * scale`, in `(-0.5, +0.5]` device px). Because `cameraModel.translatePx()` already snaps `.world`'s translation to whole device pixels, the snap offset depends only on the page's world origin and `scale` (not camera pan), so scrolling never shifts or invalidates tiles. `TilePageView` carries each page's world `origin`, and `TileManager.place` offsets each tile's DOM placement by `(snapX / scale, snapY / scale)` while leaving `tile.view.rect` (used by `tileRenderer` and `highlighterScratch`) unchanged. If a page's origin changes (e.g., page insert/delete above), `cover()` updates the snap offset and repositions placed tiles.
3. **Float-precision CSS transforms for `.page` and `canvas.tile` (`src/engine/core/dom.ts`)**: Testing in real Chromium revealed that CSS `left`/`top`/`width`/`height` are quantized to Blink/WebKit's 1/64-px fixed-point `LayoutUnit` (and pixel-snapped near zero) *before* `.world`'s `scale(zoom)` is applied, re-introducing up to ~0.10 device px of position/size error (e.g. A4 `page.rect.x = -297.64` truncated to `-297.625`, giving `0.0551` device px error at fit width). Positioning `.page` with `left: 0; top: 0; transform: translate(x, y)` and each `canvas.tile` with `left: 0; top: 0; width: canvas.width px; height: canvas.height px; transform-origin: 0 0; transform: translate(rect.x, rect.y) scale(rect.w / canvas.width, rect.h / canvas.height)` keeps all tile and page placement in IEEE-754 float transform math, reducing Chromium/WebKit `getBoundingClientRect()` errors to `< 0.0001` device px.
4. **Shared snapped origin for wet ink and overlay (`src/engine/core/engine.ts`)**:
   - `wetLayer`'s `placement(id)` computes `originX = Math.round(dpr * placement.x + pageSnapOffsetPx(page.rect.x, scale))` and `originY = Math.round(dpr * placement.y + pageSnapOffsetPx(page.rect.y, scale))` with exact `scale = dpr * camera.zoom()`.
   - `overlay`'s `toOverlay` uses `toSnappedViewport`, adding `pageSnapOffsetPx(page.rect.x, scale) / dpr` and `pageSnapOffsetPx(page.rect.y, scale) / dpr` so lasso, hover, shape draft, tape, and laser align with snapped tiles.
   - `highlighterScratch` (`tileRenderer.ts`) composites 1:1 into base tiles at `tile.scale` and `tile.view.rect` with zero resampling.
   - Camera, layout, hit testing (`camera.toClient` / `pages.pageAt`), zoom labels, stroke geometry, saved formats, tile pool cap, and `TILE_PX` are untouched. DOM elements (`.text-layer`, images) stay within `≤ 0.5` device px of ink.

## Files Changed

- `src/engine/render/tiles.ts` — exported `pageSnapOffsetPx`, added optional `origin` on `TilePageView`, snapped tile DOM placement rect per generation scale, updated placement if page origin changes.
- `src/engine/core/engine.ts` — passed exact `camera.zoom()` and page `origin` to `tiles.update`, aligned `wetLayer` placement and `overlay` `toOverlay` to the same snapped origin and scale.
- `src/engine/core/dom.ts` — positioned `.page` and `canvas.tile` via float `transform` (`translate` + `scale`) with integer backing-size `width`/`height` on tiles to bypass Blink/WebKit 1/64-px `LayoutUnit` quantization.
- `src/engine/camera/constants.ts` — updated doc comment on `ZOOM_QUANTUM`.
- `src/engine/core/tileAlignment.test.ts` — new unit test suite (24 tests) covering all 6 viewports × 2 page sizes × 3 zooms + fractional pan + wet-layer placement parity.
- `e2e/hf2-ink-sharpness.spec.ts` — new E2E spec verifying 1:1 device-pixel tile alignment (fit width, non-grid pinch zoom, fractional scroll) and wet-vs-committed pixel parity (≥ 99% within 8/255 per channel) on `chromium-landscape`, `webkit-landscape`, and `webkit-portrait`.

## Proposed ADR-0002 §6 Wording

Replace the **Tiles.** bullet in `docs/adr/0002-app-architecture-and-ink-engine.md` §6 with:

> - **Tiles.** Each layer is split into **512×512 device-px canvases** covering only the visible area plus a margin of half a viewport in the scroll direction. Settled tile generations are rendered at the exact settled `camera.zoom() × dpr`, and each page's tile origin is snapped to the nearest whole device pixel (`≤ 0.5` device px from the unsnapped page origin); `.page` and `canvas.tile` use CSS `transform` (`translate` + `scale` from integer backing dimensions) so layout-unit quantisation does not introduce sub-pixel drift, and `canvas.wet` and `.overlay` share the same snapped page origin and scale. During pinch/pan the `.world` transform changes on the compositor and existing tiles are scaled; about 120 ms after the gesture settles, visible tiles re-render at the new exact zoom, visible first, then margin, time-sliced (≤ 8 ms per frame). Translation is rounded to device pixels.

## Tests and Fail-First Proofs

### Fail-first on `8f1a050` (before fix)

1. **Unit (`src/engine/core/tileAlignment.test.ts`)**: `12 failed / 12` on `8f1a050`:
   - `1180x820@2x` Letter fit width: `|devWidth - tile.width| = 1.9043` device px (expected `< 1e-6`).
   - `820x1180@2x` Letter fit width: `|devWidth - tile.width| = 3.1030` device px.
   - `1180x820@2x` A4 fit width: `|devWidth - tile.width| = 1.9662` device px.
2. **E2E (`e2e/hf2-ink-sharpness.spec.ts` on `chromium-landscape`)**: `2 failed / 2` on `8f1a050`:
   - Tile alignment: all 50 visible/margin tiles failed (`wErr=1.7324`, `hErr=1.7323`, `lErr=0.1038..0.4315`, `tErr=0.0220..0.4866` device px; expected `< 0.01`).
   - Wet vs committed pixel parity: `96.73%` of pixels within 8/255 per channel (expected `>= 99%`).

### After fix

1. **Unit (`npx vitest run src/engine/core/tileAlignment.test.ts --maxWorkers=2`)**: `24 passed / 24` (all 6 viewports `1180`, `820`, `1366`, `1024`, `744` at dpr 2 and `1180` at dpr 1 × Letter & A4 × fit, `1.37`, `2.4142`, plus fractional pan and wet placement parity).
2. **All engine unit tests (`npx vitest run src/engine --maxWorkers=2`)**: `47 files passed, 857 tests passed` in 13.79 s.
3. **Formatting, lint, typecheck**: Prettier, ESLint `--cache`, `tsc --incremental -p tsconfig.app.json --noEmit`, `tsc --incremental -p tsconfig.node.json --noEmit` — all 0 errors.
4. **Related E2E specs**:
   - `e2e/hf2-ink-sharpness.spec.ts` (tile alignment + wet-vs-committed pixels)
   - `e2e/editor-ink.spec.ts` (ink rendering & probe)
   - `e2e/editor-camera.spec.ts` (pinch zoom, pan, fling)
   - `e2e/editor-core.spec.ts` (ink commit, undo/redo, pinch zoom persistence, layout)
   - `e2e/b3-ink.spec.ts` (pen widths, stabiliser, highlighter blend, dark paper contrast, eraser)

### Queued CI Run

- **Ticket**: `112` via `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5955 -r /home/kav1nraavii/orca/workspaces/NotEnoughNotes/ipad-hotfix2`
- **Log**: `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/ipad-hotfix2-20261209-164144.log`
- **Results**:
  - `chromium-landscape` + `webkit-landscape` (all 5 specs above): **33 passed, 3 skipped (chromium-only tests on webkit), 0 failed** (53.6 s).
  - `webkit-portrait` (`e2e/hf2-ink-sharpness.spec.ts`): **2 passed, 0 failed** (4.0 s).
  - **Total**: **35 passed, 3 skipped, 0 failed**.

## Shots (`.shots/HF2/`)

All 8 device-pixel crops (252×88 device px upscaled 4× nearest-neighbour to 1008×352 px) captured in WebKit at `deviceScaleFactor: 2` and fit width, then visually inspected:

- `before-light-landscape.png` vs `after-light-landscape.png`: Before shows a visible 1–2 device-px gray resampling halo along the diagonal and curved edges of the black stroke on white paper. After shows crisp 1:1 native anti-aliased edges with a solid dark core and no blur halo.
- `before-light-portrait.png` vs `after-light-portrait.png`: Before shows the same resampling blur on both the stroke contour and the horizontal ruled line at the top of the crop. After shows crisp stroke edges and a sharper ruled line.
- `before-dark-landscape.png` vs `after-dark-landscape.png`: On `#222129` dark paper with light adaptive ink, before shows a pronounced fuzzy gray fringe around the white stroke. After shows clean, high-contrast 1:1 native anti-aliased pixels with a solid white core.
- `before-dark-portrait.png` vs `after-dark-portrait.png`: Before shows blurred stroke edges and a visibly smeared horizontal ruled line across 3–4 device pixels; after shows sharp stroke contours and a clean, crisp ruled line.

## Open Issues

- None for HF2. The "dotted" stroke issue at light pressure remains out of scope awaiting Kavin's ink trace.
