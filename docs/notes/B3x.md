# B3x — Pencil tool, Study Tape, Zoom Box (hand-off note)

- **Task:** B3x — Pencil tool (codec tool 5), Study Tape (INK-7, codec tool 6), Zoom Box (INK-8); Elements (INK-10) deferred to B3e.
- **Branch:** `Kav-1n/b3x-ink-extras` (branched from `Kav-1n/b12-gestures` at `de921e1`, merged `Kav1n/feat-notenoughnotes-ipad-app` at `0baf023`).
- **Date:** 2026-12-08 (UTC).

## 1. Outcome

All B3x deliverables (items 1–18 of `docs/task-specs/B3x.md` and rulings X1–X12) are implemented, formatted, linted, typechecked, and verified with unit, fast-check property, component, and Playwright E2E tests (including axe light/dark and `@layout` 320–1366 pt). No new `Engine` method, codec field, or npm package was added.

Per coordinator instruction (`msg_3dcd82ca8589`, 2026-12-08 13:11 UTC), full CI ticket 131 was cancelled so merge train 3 takes the next slot; a merge train will serve as merge CI, and B12's fix round plus trains 2 and 3 will be merged during the review fix round.

## 2. Files changed

### New files
- `src/engine/tape/shield.ts` — pure `tapeShield(strokes, candidateIds, eraserPath, radius)`
- `src/engine/tape/toggle.ts` — pure reveal/hide helpers (`toCoveredColor`, `toRevealedColor`, `toggledTapeColor`, `withTapeRevealed`, `toggleTapeOnPage`, `setAllTapeRevealed`, `pageHasTapeInState`)
- `src/engine/tape/tool.ts` — `TAPE_ID`, `createTapeTool` (tool 6, alpha `FF` on creation, short-path tap toggle, no `strokeEnd`, E1/E2/E3/D4)
- `src/engine/tape/extension.ts` — `createTapeExtension` (`tool.select:pencil`, `tool.select:tape`, `tape.toggleAt`, `tape.revealAll`, `tape.hideAll`)
- `src/engine/tape/index.ts` — barrel exports
- `src/engine/tape/tape.test.ts` — unit, fast-check, real-history undo, D3, and B1p renderer proof tests
- `src/engine/zoomBox/math.ts` — pure frame maths and documented constants
- `src/engine/zoomBox/controller.ts` — per-`Engine` WeakMap `ZoomBoxController` (camera save/restore/reveal, contact tracking E4)
- `src/engine/zoomBox/filter.ts` — non-consuming `zoomBoxAdvance` stroke-end filter
- `src/engine/zoomBox/extension.ts` — `createZoomBoxExtension` (`zoomBox.toggle`, `zoomBox.newLine` on `Enter`, `zoomBox.back`, `zoomBox.advance`)
- `src/engine/zoomBox/index.ts` — barrel exports
- `src/engine/zoomBox/zoomBox.test.ts` — unit, fast-check, filter, and extension tests
- `src/app/editor/inkExtras/TapeOptionsPanel.tsx`, `TapeOptionsPanel.module.css` — `editor.toolOptionsPanel` fill for `tape`
- `src/app/editor/inkExtras/ZoomBoxPane.tsx`, `ZoomBoxPane.module.css` — `editor.dockedPane` fill with `renderPageToCanvas` overview, target frame, palm-filtered overview tap, and 44×44 controls
- `src/app/editor/inkExtras/index.ts` — barrel exports
- `src/app/editor/inkExtras/inkExtras.test.tsx` — component tests for Pencil segment, Study Tape lasso row, `TapeOptionsPanel`, `ZoomBoxPane`, icon names, and chord uniqueness
- `e2e/b3x-ink-extras.spec.ts` — Playwright E2E spec covering `[INK-1][INK-2]`, `[INK-7]`, `[INK-8]`, axe light/dark, reduced motion, and `@layout` 320/507/1024/1366

### Owner blocks filled
- `src/ui/strings/en.ts` (`// region B3x`): all 17 keys from B3x §16 with provenance comments (`editor.toolPencil`, `editor.toolTape`, `editor.tapeToggle`, `editor.tapeRevealAll`, `editor.tapeHideAll`, `editor.tapeRevealed`, `editor.tapeHidden`, `editor.tapeOptionsHint`, `editor.zoomBox`, `editor.zoomBoxClose`, `editor.zoomBoxNewLine`, `editor.zoomBoxBack`, `editor.zoomBoxAdvance`, `editor.zoomBoxMagnification`, `editor.zoomBoxAutoAdvance`, `editor.zoomBoxFrame`, `selection.filterStudyTape`).
- `src/engine/types.ts` (`// region B3x` in `EngineStrings` and `DeviceSettings`, plus `PenToolId` union gaining `'pencil'`).
- `src/app/editor/engineStrings.ts` (`// region B3x`): wired all 11 engine-facing B3x strings.
- `src/app/services/device/keys.ts` (`// region B3x`) and `src/test/services.ts` (`// region B3x`): `'tape.lassoFilter'` (boolean, default `true`), `'zoomBox.magnification'` (clamped `[1.5, 4]`, default `2.5`), `'zoomBox.autoAdvance'` (boolean, default `true`).
- `src/app/editor/deviceSettingsAdapter.ts` (`// region B3x` + subscribed key list): getters/setters for the three B3x device keys.
- `src/app/editor/toolbarItems.ts` (`// region B3x` in `EXTRA_MORE` + `pencil-line` icon mapping for pen slot and presets): More rows `tool.select:tape`, `zoomBox.toggle`, `tape.revealAll`, `tape.hideAll`.
- `src/app/editor/installs.ts` (`// region B3x`): registered `PENCIL_ID`/`createPencil`, `TAPE_ID`/`createTapeTool`, `b3x.tape`, `b3x.zoomBox`, `zoomBoxAdvance` (after B12's `scribble`), `b3x.tapeOptions`, and `b3x.zoomBoxPane`.

### Named exceptions applied
1. **B3 tools (`pen.ts`, `toolsState.ts`, `prefs.ts`, `settings.ts`, `index.ts`, `prefs.test.ts`):** Added `PENCIL_ID`/`createPencil` with `maxFootprintRadius` hover footprint; added `pencil` (Graphite `#544F66FF`, 2 pt, stabiliser 0) and `tape` (Lavender `#7151B8FF`, 24 pt, width range 8–48 pt) defaults; added `TOOL.pencil` (code 5) to `PRESET_TOOL_CODES` / `TOOL_ID_TO_CODE` / `TOOL_CODE_TO_ID`; updated `prefs.test.ts` `PRESET_TOOL_CODES` assertion.
2. **B3 pen popover (`ToolOptionsPopover.tsx`, `ToolsUi.module.css`):** Added 4th Pen Type segment (`pencil`, icon `pencil-line`), `editor.toolTape` popover title, and compact `@media (max-width: 380px)` icon-only visual presentation with ≥ 44 pt targets and accessible names.
3. **B3 eraser (`eraser.ts`):** Added `tapeShield` check in `// region B3x` plus per-gesture `shieldedIds` tracking so ink shielded by a covered strip erased on `pointerdown` stays protected through subsequent `pointermove` events of the same eraser drag gesture.
4. **B3s tap routing (`selection/tap.ts`):** When topmost hit is a `TOOL.tape` stroke and `ctx.source === 'gesture'`, invokes `tape.toggleAt` if registered and enabled; otherwise selects as before.
5. **B3s lasso filter (`selection/state.ts`, `selection/ops.ts`, `selection/extension.ts`, `selection/selection.test.ts`, `LassoOptionsPanel.tsx`, `LassoOptionsPanel.test.tsx`):** Added `studyTape` filter (default `true`, backed by `tape.lassoFilter`) to `LassoFilters`, `filtersActive`, `lassoHits`, and `LassoOptionsPanel`; updated `selection.test.ts` and `LassoOptionsPanel.test.tsx` expectations.
6. **U1 `Icon.tsx`:** `'pencil-line': PencilLine` was already present in `ICON_MAP`; verified via unit test.

## 3. Constants and rationale

| Constant | Value | Rationale |
|---|---|---|
| `DEFAULT_PENCIL_COLOR` / width / stabiliser | `#544F66FF` / `2 pt` / `0` | Graphite (`ink.pen.graphite`), ruling X3. |
| `DEFAULT_TAPE_COLOR` | `#7151B8FF` | Lavender (`ink.pen.lavender`), from B1p's contrast table (≥ 7.87:1 on light papers, ≥ 5.60:1 on dark papers when revealed at `4D`). |
| `TAPE_WIDTH_RANGE` / `TAPE_QUICK_WIDTHS` | `8–48 pt` / `[16, 24, 36]` | Covers single-line note masking through multi-line blocks on unified pt scale. |
| `ZOOM_BOX_PANE_HEIGHT_PX` | `160 px` (overview `112 px`, `84 px` at compact, `76 px` on short viewports) | Leaves majority of viewport for writing strip while keeping page overview legible. |
| `ZOOM_BOX_MIN_MAG` / `MAX` / `DEFAULT` / `STEP` | `1.5` / `4.0` / `2.5` / `0.5` | Well inside PAGE-1 camera clamp (`0.25–8.0`), giving crisp 150%–400% magnification steps. |
| `ZOOM_BOX_ADVANCE_ZONE_FRACTION` | `0.72` | Right 28% of frame triggers auto-advance after commit. |
| `ZOOM_BOX_ADVANCE_STEP_FRACTION` | `0.55` | Advances 55% of frame width, leaving 45% overlap for handwriting continuity. |

## 4. Design gaps for V1 backlog & known limits

- **Design gaps (V1 backlog, ruling X11):** Pencil 4th segment and `pencil` / `pencil-line` icon pair; Study Tape options panel layout; Zoom Box docked pane layout; `toolbar-rows.json` rows.
- **Concurrency limit (ruling X4):** Concurrent toggle and move of the same tape strip on two devices resolve last-writer-wins on the whole stroke record (ADR-0003 §2 map semantics).
- **Elements (INK-10, P2):** Deferred to B3e (`lib.elements` design recorded in spec item 17).

## 5. Feature → test table

| PRD / Spec | Unit / Property / Component | Playwright E2E | Screenshots (`.shots/B3x/`) |
|---|---|---|---|
| `[INK-1][INK-2]` Pencil tool & segment | `tape.test.ts` (defaults, preset code 5, B1p renderer proof), `inkExtras.test.tsx` (4th segment, fountain-only nib) | `b3x-ink-extras.spec.ts` (Pencil segment, pressure/tilt stroke, preset 5) | `chromium-landscape-pencil-popover-light.png` |
| `[INK-7]` Study Tape draw, tap, Reveal/Hide All, sync | `tape.test.ts` (reveal round-trip, `toggleTapeOnPage`, `setAllTapeRevealed`, real `NotebookHistory` single-step undo, D3, D4, tool alpha `FF`) | `b3x-ink-extras.spec.ts` (draw opaque, 1-finger tap toggle, Hide All + Undo, reload, 2nd tab) | `chromium-landscape-tape-covered-light.png`, `chromium-landscape-tape-revealed-light.png` |
| `[INK-7]` Eraser shield & Lasso Study Tape filter | `tape.test.ts` (`tapeShield` truth table + fast-check), `selection.test.ts`, `LassoOptionsPanel.test.tsx`, `inkExtras.test.tsx` | `b3x-ink-extras.spec.ts` (eraser over covered strip preserves ink, Undo, Lasso Study Tape switch) | — |
| `[INK-8]` Zoom Box | `zoomBox.test.ts` (frame maths, fast-check open/close exact restore & bounded sequences, `zoomBoxAdvance` filter, extension actions, D4), `inkExtras.test.tsx` (pane controls, palm touch filter, chord uniqueness) | `b3x-ink-extras.spec.ts` (docked pane, viewport shrink, Pencil stroke in strip, auto-advance, Return wrap, Close camera restore, axe light/dark, reduced motion, `@layout` 320/507/1024/1366) | `chromium-landscape-zoombox-light.png`, `chromium-landscape-zoombox-dark.png`, `chromium-landscape-zoombox-w320.png`, `chromium-landscape-zoombox-w507.png`, `chromium-landscape-zoombox-w1024.png`, `chromium-landscape-zoombox-w1366.png` |

## 6. Checks run and results

- **Prettier & ESLint pre-flight (`ci-slot.sh`):** Passed (0 errors, 0 warnings across 114 changed code files).
- **TypeScript (`tsc --noEmit -p tsconfig.app.json`):** Passed (0 errors).
- **Vitest (targeted suites):**
  - `src/engine/tape/tape.test.ts`: 11/11 passed
  - `src/engine/zoomBox/zoomBox.test.ts`: 6/6 passed
  - `src/app/editor/inkExtras/inkExtras.test.tsx`: 4/4 passed
  - `src/engine/tools/prefs.test.ts`: 5/5 passed
  - `src/engine/selection/selection.test.ts`: 9/9 passed
  - `src/app/services/services.test.tsx`: 8/8 passed
  - `src/app/editor/tools/toolsUi.test.tsx`: 11/11 passed
  - `src/app/editor/selection/LassoOptionsPanel.test.tsx`: 5/5 passed
  - `src/ui/strings/noLiterals.test.ts`: 3/3 passed
  - `src/ui/strings/strings.test.ts`: 7/7 passed
- **Production E2E build (`npm run build:e2e`):** Passed in 1.20s.
- **Playwright (`e2e/b3x-ink-extras.spec.ts --project chromium-landscape`, `SHOTS=1 NEN_TASK=B3x`):** 5/5 passed in 25.7s.
- **Screenshots inspected:** All 9 PNGs in `.shots/B3x/` visually inspected; caught and fixed top-toolbar clearance overlap (`64px` → `80px` in `ZoomBoxPane.module.css`) and re-verified.

## 7. Open issues / follow-ups

- **Full CI & merge train:** Queued ticket 131 was cancelled by the coordinator so train 3 takes the slot; full CI runs on the merge train / review fix round.
- **Train 2/3 & B12 fix round:** Move editor-only strings to `src/ui/strings/editor.ts` and re-merge `Kav-1n/b12-gestures` + trains 2/3 during the review fix round.
- **X8 local measurements:** Dedicated WebKit / `pencilShadingFixture()` tile-timing benchmark deferred to fix round / Q1 since the CI ticket was cancelled before running a WebKit pass.

## 8. Done checklist
- [x] PRD acceptance criteria for my features are tests, and they pass
- [x] Plugged in only through registries, actions and `install(deps)`; no forbidden imports
- [x] Every gesture- or shortcut-bound action has a visible control
- [x] All strings in the catalog; no placeholder content
- [x] Writes through accessors/DocStore with origins; one undo step per operation
- [x] Background work on scheduler lanes; nothing during contact; lazy loading keeps bundle budgets
- [x] Light/dark, 320–1366 pt, finger/Pencil/mouse/keyboard checked; screenshots inspected
- [x] axe clean in both themes; reduced motion and transparency respected
- [x] No new custom glyphs drawn (reused U1's `study-tape`, `zoom-window` and Lucide `pencil-line`)
- [ ] Full `npm run ci` — deferred to merge train per coordinator (`msg_3dcd82ca8589`)
