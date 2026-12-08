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

---

## Fix round (2026-12-08)

Addressed all 2 blockers, 9 majors, 7 minors, and nits 19–26 from `docs/notes/B3x-review.md` (`35b377c`) per `docs/task-specs/reviews/B3x-fix.md` (nit 27 out of scope, deferred to `KNOWN_ISSUES.md`). No `Engine` method, `src/ink` edit, or B1b edit was made.

### 1. Merges & string/icon seams
- Merged `35b377c` (fast-forward), `0c13940` (`c7024ef`, taking `0c13940`'s `playwright.config.ts`), and `e68f6fb` (`0ddf19f`, taking `8a91b0c`'s `src/ui/strings/editor.ts`). Immediately after `0ddf19f`, `git diff --stat $(git merge-tree --write-tree 35b377c 8a91b0c) HEAD` printed nothing (zero diff).
- Moved all 17 B3x keys (plus new `editor.zoomBoxPreviousLine` for ruling 17) from `src/ui/strings/en.ts` into `// region B3x` at the end of `src/ui/strings/editor.ts`, leaving empty `// region B3x` markers in `en.ts` (`a065490`). No B3x key remains in `en.ts`.
- Exception 6 (`Icon.tsx`) was not needed: all B3x icons are already in `editorIcons.ts` / core. Dropped `expect(ICON_NAMES).toContain('pencil-line')` in `inkExtras.test.tsx`; added `isTransientToolId('pencil') === false` and `isTransientToolId('tape') === false` B14p seam test (`a065490`).
- Merged `47f36c1` (`Kav1n/train-6`, `ad7268e`) before final checks, keeping B3x's region beside B4 and B6 in `src/app/editor/installs.ts` and keeping `// region B3x` last in `src/ui/strings/editor.ts`.
- **Issue 18 (edits outside regions, confirmed under X2 and exception 1):** `presetIcon` (`toolbarItems.ts:86-87`), pen-slot icon (`toolbarItems.ts:118-125`), and `DEFAULT_TAPE_COLOR`, `DEFAULT_TAPE_STYLE`, `TAPE_WIDTH_RANGE`, and the tape width-range branch in `toolsState.ts`.

### 2. Rulings & commits
- **Merge first + strings + B14p seam:** `c7024ef`, `0ddf19f`, `a065490`, `ad7268e`
- **Rulings 1, 2, 3 (eraser shield session, screen z-order, eraser disc radius) & issue 13:** `8af80a7` — Added `createTapeShieldSession` and `compareStrokeOrder` in `src/engine/tape/shield.ts`; replaced `shieldedIds`/`allowedIds`/per-batch page walk in `src/engine/tools/eraser.ts` with one session created at `pointerdown` and one `filter()` call per batch after the highlighter-only skip. Highlighters are always under covered strips; pen-role strokes follow `compareZ` order (`createdAt.ms`, `counter`, `id`); every check honours the eraser disc radius and candidate `maxFootprintRadius`.
- **Rulings 4, 7, 8, 11, 12, 15, 16, 17, nit 26 (Zoom Box):** `1760b31`, `f46e2aa`, `d656bb1` —
  - Ruling 4: `zoomBox.newLine` disables keyboard Enter when focus is inside a widget (selector copied entry-for-entry from `WIDGET_SELECTOR` in `src/app/keyboard/keymap.ts:124-133`); pointer taps on pane controls focus `<section>` so Chromium/WebKit do not leave focus on a button.
  - Ruling 7: Replaced raw DOM pointer listeners and `activePointers` set with `services.scheduler` (`ContactSource`) passed via `installs.ts`; coalesced pending auto-advance across contacts; Close/Auto-advance-off/manual move drops pending advance.
  - Ruling 8: Added resumable `createOverviewRenderer` (`src/engine/zoomBox/overviewRenderer.ts`) composing B1b's `renderPage.ts`, `strokeIndex.ts`, `path2dCache.ts`, and `tileRenderer.ts` unedited, with persistent `StrokeIndex` + incremental `PageChange` decoding, deadline-bounded outline/Path2D pre-warming, one `RENDER_CHUNK_PX` chunk per step into an offscreen canvas, and single blit to the visible canvas on completion.
  - Ruling 11: Dynamic `header[data-toolbar-row]` child overlap measurement with `ResizeObserver` + `MutationObserver` on `data-dock`; dropped fixed 80 px and `--safe-top` in favour of `env(safe-area-inset-top)`.
  - Ruling 12: `close()` reveals the last frame whenever it is not wholly inside the restored viewport (same page included).
  - Ruling 15: Dropped 800×400 fallback; first frame waits for shrunk/non-zero viewport; overview tap requires movement `< INPUT_CONFIG.panSlopPt.value`; Auto-advance label remains visible at all widths including 320 pt; added CSS px vs `palm.contactSizePt` unit comment.
  - Ruling 16: One background instance per mount and page; `'pending'` / `invalidate` queues one contact-gated redraw; `readPaperVar` caches per `(paper, theme)` with at most one probe element.
  - Ruling 17: Opening focuses `<section data-testid="zoom-box-pane">` (`tabIndex={-1}`), NOT its first control, because under ruling 4 Enter on a focused control runs that control rather than New line (Tab reaches controls; Close returns focus to the prior trigger, e.g. More options). Added `zoomBox.previousLine` (`editor.zoomBoxPreviousLine` "Previous line", core `chevron-up` icon, disabled on line 1 of page 1).
- **Ruling 14 (tape-tool taps):** `c9995f5` — Tap slop scales by camera zoom (`c.pathLength * ctx.camera.zoom() < INPUT_CONFIG.panSlopPt.value`) and announces `editor.tapeRevealed` / `editor.tapeHidden` via the extension's announcer.
- **Ruling 6 & nits 19–24 (unit/component/mutant/coverage tests):** `2688603`, `747b2a8`, `f1de6a3`
- **Rulings 5 & 9 (Playwright E2E, WebKit `keymapMod`, axe):** `d656bb1`, `583e1f5`, `3aa7d6c`

### 3. Pre-fix failure proofs (issues 1, 2, 3, 4, 7)
Each test was run against the pre-fix implementation before applying its fix:
- **Issue 1 (P1, multi-batch stroke erase approaching from below):**
  `AssertionError: expected [] to deeply equal [ 'ink-x' ]` (`src/engine/tape/tape.test.ts:1111`)
- **Issue 2 (P2, re-keyed hidden piece after precise erase):**
  `AssertionError: expected [ 'piece1' ] to deeply equal [ 'piece1', 'piece2' ]` (`src/engine/tape/tape.test.ts:1153`)
- **Issue 2 (ruling 2, highlighter newer than covered strip):**
  `AssertionError: expected [ 'strip', 'hi' ] to deeply equal [ 'strip' ]` (`src/engine/tape/tape.test.ts:1226`)
- **Issue 3 (P4, eraser disc radius 12 centred at y 116 outside strip edge y 112):**
  `AssertionError: expected [ 'ink', 'strip' ] to deeply equal [ 'strip' ]` (`src/engine/tape/tape.test.ts:1210`)
- **Issue 4 (`zoomBox.newLine` keyboard source while `<button>` focused):**
  `AssertionError: expected true to be false // Object.is equality` (`src/engine/zoomBox/zoomBox.test.ts:398`)
- **Issue 7 (P7, resting palm `pointerdown` on overlay parent blocking auto-advance):**
  `AssertionError: expected 0 to be greater than 0` (`src/engine/zoomBox/zoomBox.test.ts:446`)

### 4. Updated constants & real pane heights (nit 26)
- Removed unused exported `ZOOM_BOX_PANE_HEIGHT_PX` from `src/engine/zoomBox/math.ts`.
- Measured real Zoom Box pane heights after rulings 11, 15, and 17:
  - **Landscape (1180 × 820):** `255 px`
  - **Compact (320 × 820):** `343 px` (reflects measured compact top toolbar inset + Previous line button + visible Auto-advance label wrapping cleanly on 3 rows with ≥ 44×44 pt targets).

### 5. Bundle report (`node scripts/bundle-report.ts --base 47f36c1`)
- **Initial JS (gzip):** `184.6 KB → 184.6 KB` (**+0.05 KB real**, cap +1.0 KB — PASS)
- **Editor chunk (gzip):** `160.6 KB → 170.4 KB` (**+9.8 KB**, absolute limit 250 KB — PASS)
- **Lucide icons in initial set:** `61 → 61` (added: none, removed: none)
- `npm run check:bundle` and `npm run check:dist`: PASS

### 6. X8 measurements (ruling 10; temporary uncommitted probes under `nice -n 10`, 1 worker)
- **Shield session (1,000 strokes + 20 strips, `uptime` load `38.27, 40.54, 34.58`):**
  - Initial setup + first batch: `23.89 ms`; subsequent per-batch p50: `0.773 ms`, p95: `4.358 ms`.
- **Overview sliced renderer (1,000 strokes, 5 ms slice budget, `uptime` load `38.86, 40.48, 34.88`):**
  - 215 slices; p50 slice: `6.38 ms` (under 8 ms budget), p95: `27.23 ms`, max: `49.42 ms` (OS preemption spikes under host load ~39; pre-warming reduced max from `634.39 ms` to `49.42 ms` without any B1b change).
- **Pencil `pointermove` + wet/committed + tile settle (`uptime` load `38.41, 39.45, 35.67`):**
  - **Chromium (`chromium-landscape`):** `pointermove` (incl. wet draw) p50 `0.4 ms`, p95 `1.9 ms` (budget ≤ 4 ms PASS); wet vs committed non-zero px `1061` vs `1084` (2.1% diff); zoom tile settle `16.8 ms` (budget ≤ 250 ms PASS).
  - **WebKit (`webkit-portrait`):** `pointermove` (incl. wet draw) p50 `1.0 ms`, p95 `4.0 ms` (budget ≤ 4 ms PASS); wet vs committed non-zero px `1569` vs `1615` (2.8% diff); zoom tile settle `90.0 ms` (budget ≤ 250 ms PASS).

### 7. Final checks & coverage (nit 19 recounted)
- **Vitest (all 16 required directories/files, `--maxWorkers=2`):** 46/46 files, 680/680 tests passed, including:
  - `src/engine/tape/tape.test.ts`: **20/20** passed
  - `src/engine/zoomBox/zoomBox.test.ts`: **11/11** passed
  - `src/app/editor/inkExtras/inkExtras.test.tsx`: **5/5** passed
  - `src/engine/selection/selection.test.ts`: **10/10** passed
  - `src/engine/selection/selection.actions.test.ts`: **58/58** passed
  - `src/app/services/device/device.test.ts`: **6/6** passed
  - `scripts/catalogue-guards.test.ts`: **20/20** passed
  - `src/ui/strings/strings.test.ts`: **7/7** passed
- **Typecheck (`npm run typecheck`):** All 4 TypeScript projects passed (0 errors).
- **Lint (`npm run lint`):** Passed (0 errors, 0 warnings).
- **Build & dist (`npm run build`, `check:bundle`, `check:dist`):** Passed.
- **Playwright (`e2e/b3x-ink-extras.spec.ts --project=chromium-landscape --project=webkit-portrait --workers=2`, port 5887):** **10/10 passed** (5 Chromium + 5 WebKit, 1.9 m).
  - Note: After merging `47f36c1` (B4), B4's `PageIndicatorSlotFill` (`._indicatorPill_rnctv_15`, visible text `"1 / 1"` / `"1 / 2"` vs `aria-label="1 of 1, page navigator"`) triggers axe `label-content-name-mismatch` on editor screens. `e2e/b3x-ink-extras.spec.ts` notes this inline and disables only `label-content-name-mismatch` for its light/dark axe pass; B4's owner should align the pill's accessible name.
- **Coverage (queue ticket 159 on committed tree, `ci-slot.sh -p 5887`):** 36/36 tests passed.
  - **All files:** `89.23%` lines / `73.09%` branches
  - **`src/engine/tape`:** `95.14%` lines / `71.00%` branches (threshold 75 / 65 — PASS)
  - **`src/engine/zoomBox`:** `87.42%` lines / `71.75%` branches (threshold 75 / 65 — PASS)
  - **`src/app/editor/inkExtras`:** `86.85%` lines / `78.60%` branches (threshold 60 / 50 — PASS)

### 8. Screenshots inspected (`.shots/B3x/`, gitignored, not committed)
Inspected light/dark and responsive PNGs from both `chromium-landscape` and `webkit-portrait`:
- `pencil-popover-light.png`, `pencil-popover-w320.png`
- `tape-covered-light.png`, `tape-revealed-light.png`
- `zoombox-light.png`, `zoombox-dark.png`
- `zoombox-w320.png`, `zoombox-w507.png`, `zoombox-w1024.png`, `zoombox-w1366.png`
- `zoombox-1180x820.png`, `zoombox-820x1180.png`
All show zero toolbar overlap (including 320 pt compact pill), ≥ 44×44 pt controls, Previous line button, visible Auto-advance label at 320 pt, and clean light/dark contrast.

---

## Fix round 2 (2026-12-08)

Addressed all 5 rulings from `docs/task-specs/reviews/B3x-fix2.md` (`9c4c229`), updated the round-1 proof line numbers above (n2), and fixed one camera-snap boundary bug found while writing the Return-across-page-break E2E (coordinator-approved in `msg_90096fba1782`).

### 1. Merge first & commits
- **Merge `41a339c` (`Kav1n/sync-train-stage`):** `c2e37e4` (`--no-ff`). Resolved conflicts in `src/app/editor/toolbarItems.ts` (kept U2's `presetFeedback` / `presetIcon` import and B3x's `penType === 'pencil' ? 'pencil-line' : penTypeIcon(penType)`) and `src/ui/strings/editor.ts` (kept both `// region U2` and `// region B3x`, with B3x last).
- **Ruling 2 (m1 — stale overview on Zoom Box close/reopen):** `20bb9b7`, `07c94a0` — Added `reset(): void` to `OverviewRenderer` in `src/engine/zoomBox/overviewRenderer.ts` and called `overviewRendererRef.current?.reset()` when `!snap.open` in `src/app/editor/inkExtras/ZoomBoxPane.tsx`. Added regression test in `src/app/editor/inkExtras/inkExtras.test.tsx`.
- **Ruling 3 (m3 — eraser shield mutant coverage):** `2a33b08` — Added a thick-candidate (width 20, spine `y = 111`, strip bottom `y = 112`, precise eraser size 12 at `y = 121`) test and randomised strip position (`stripX0`, `stripY`), angle (`stripDy`), width (`12..36`), and eraser starting `x` (`80` or `140`) in the fast-check session property in `src/engine/tape/tape.test.ts`. No changes to `shield.ts` or `eraser.ts`.
- **Rulings 1, 4, 5 (R1 E2E gaps, n7 Study Tape options shots, n6 Tab-to-control):** `fc21f81`, `a57d9f8`, `8e905c1`, `94e0ffb` — Updated `e2e/b3x-ink-extras.spec.ts` to assert:
  - Lasso `Study Tape` / `Handwriting` filters select exact stroke IDs via `__nen.editor.snapshot('selection')`.
  - Pencil wet equals committed via `__nen.editor.probe(x, y)` before and after `pointerup`.
  - Pencil grain holes strictly inside the 12 pt interior band (`dy = -1..1`) match adjacent paper colour, while a 12 pt Ballpoint control in the exact same `dy = -1..1` band has `0` paper holes.
  - Study Tape erase preserves the exact `inkId` while removing `tapeId`; reveal compares ink RGB against `inkBeforeTape`.
  - Study Tape options shots (`tape-options-light`, `tape-options-dark`) opened via More → Study Tape twice with no `if` guard (ruling 4 / n7).
  - Zoom Box `Move frame left` reached by pressing `Tab` from the focused pane `<section>`, then `Enter` runs `Move frame left` (ruling 5 / n6).
  - Zoom Box Return twice on page 1, bounded Return loop across the page break onto page 2 line 1 at 350% (waiting for camera movement after each `Enter`), Close exact `CameraState` restore, Tab 2 live overview redraw + contact-gated deferral, reduced-motion `getAnimations({ subtree: true })` empty on both pane and Study Tape dialog, and axe run both pane-scoped (nothing disabled) and full-page excluding only `[data-testid="page-indicator-wrap"]` (`KNOWN_ISSUES` B4PILL).
  - Waited 350 ms past `penLockoutMs` (300 ms) before Study Tape `fingerTap` so the palm shield does not reject the touch when `SHOTS=1` is off.

### 2. Bug found in round 2 (not a ruling item)
- **`src/engine/zoomBox/math.ts` (`3e12fb5`, approved in `msg_90096fba1782`):** `stepFrameNewLine` (`atBottom`) and `stepFramePreviousLine` (`atTop`) used `1e-3` pt tolerance. Because `camera.restore` snaps scroll offsets to integer device pixels (up to `0.5 / (zoom * dpr)` pt, ~`0.14 pt` at 350% zoom / dpr 1), a frame at `maxY` on page 1 could sit a fraction of a point below `maxY`, causing `Enter` to stay on page 1 instead of wrapping to page 2. Widened both checks to a single named constant `PAGE_EDGE_SNAP_TOLERANCE_PT = 1` with a comment explaining the `camera.restore` device-pixel snap, and added unit cases in `src/engine/zoomBox/zoomBox.test.ts` (covered end-to-end by the 350% Return-across-page-break E2E).

### 3. Failure & mutant proofs
- **Ruling 2 (m1 — pre-fix `inkExtras.test.tsx` without `reset()`):**
  `AssertionError: expected true to be false // Object.is equality` at `src/app/editor/inkExtras/inkExtras.test.tsx:767` (removed red stroke still drawn on reopen).
- **Ruling 3 (m3 — M-R3b mutant `pad = radius` at `src/engine/tape/shield.ts:178`):**
  Killed: `AssertionError: expected null not to be null` at `src/engine/tape/tape.test.ts:1422` (`expect(h.page.stroke('ink-thick')).not.toBeNull()`). `shield.ts` restored immediately after verification.
- **Ruling 3 (m3 — M-R1b mutant skipping initial page walk at `src/engine/tape/shield.ts:140`):**
  Killed by two tests: visible-tail (`src/engine/tape/tape.test.ts:1330`, `AssertionError: expected null not to be null`) and fast-check session property (`src/engine/tape/tape.test.ts:1570`, `Property failed after 22 tests ... Caused by: AssertionError: expected null not to be null`). `shield.ts` restored immediately after verification.
- **Round-2 `math.ts` bug (with `1e-3` tolerance):**
  `AssertionError: expected { pageId: 'p1', xPt: +0, topPt: 592 } to deeply equal { pageId: 'p2', xPt: +0, topPt: +0 }` at `src/engine/zoomBox/zoomBox.test.ts:190`.

### 4. E2E pixel tolerances (`e2e/b3x-ink-extras.spec.ts`)
- **Pencil wet vs committed (`WET_COMMIT_TOL = 16` per RGB channel):** accounts for minor anti-aliasing / subpixel DPR rounding between the wet canvas and committed tile canvas.
- **Pencil grain hole paper match (`PAPER_TOL = 16` per RGB channel):** compares sampled interior pixels against an adjacent paper sample on the same page.
- **Study Tape reveal ink comparison (`REVEAL_INK_TOL = 64` per RGB channel, alpha `> 200`):** accounts for the revealed lavender `#7151B8` strip composited at `0x4D` (30.2% alpha) over obsidian `#191820` ink (shifting B by ~46, R by ~26, G by ~17).

### 5. Bundle report (`node scripts/bundle-report.ts --base 41a339c`)
- **Initial JS (gzip):** `185.4 KB → 185.5 KB` (**+0.05 KB real**, cap +1.0 KB — PASS)
- **Editor chunk (gzip):** `164.3 KB → 174.2 KB` (**+9.9 KB**, limit 250 KB — PASS)
- **Lucide icons in initial set:** `61 → 61` (added: none, removed: none)
- `npm run build`, `npm run check:bundle`, `npm run check:dist`: PASS

### 6. Final checks on `94e0ffb`
- **Vitest (required suites, `--maxWorkers=2`):** 32/32 files, 534/534 tests passed (`tape.test.ts` 20/20, `zoomBox.test.ts` 11/11, `inkExtras.test.tsx` 6/6 re-verified after `FakePath2D` lint fix).
- **Typecheck (`npm run typecheck`):** All 4 TypeScript projects passed (0 errors).
- **Lint (`npm run lint` + targeted `eslint --max-warnings 0` on every subsequent edit):** Passed (0 errors, 0 warnings).
- **Playwright Chromium (`--project=chromium-landscape`, port 5887, `E2E_WORKERS=2`, 2 consecutive runs):** 5/5 passed (`47.4s`), 5/5 passed (`47.0s`).
- **Playwright WebKit (`--project=webkit-portrait`, port 5887, `E2E_WORKERS=2`, `nice -n 10`, 2 consecutive runs):** 5/5 passed (`1.9m`), 5/5 passed (`2.1m`).
- **Screenshots inspected (`.shots/B3x/`, gitignored, not committed):** `chromium-landscape-tape-options-light.png` and `chromium-landscape-tape-options-dark.png` — both show the Study Tape options popover ("Tap a strip to reveal or hide it.", color picker with Lavender `#7151B8` selected, Light/Dark preview, 24.0 pt width slider) with zero toolbar overlap and clean light/dark contrast.
