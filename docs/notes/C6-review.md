# C6 Review — Closed-Shape Fill and Dashed/Dotted Strokes

- **Reviewed range:** `d75cc221..57bff8df` (branch `Kav-1n/c6-review`, worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/c6-review`)
- **Reviewer:** Neon (reviewing Opus build)
- **Date:** 2026-12-10
- **Verdict:** **FIX NEEDED** (`0 blocker, 3 major, 2 minor, 0 nit`)
- **Clean merge check (`git merge-tree --write-tree e0c3ef22 57bff8df`):** clean, tree id `04894c7c43df07fe8991d1dc2ec550763b4ae542`

## Summary

The core implementation of C6 is clean, well-typed, and strictly scoped: `fill.ts` and `dash.ts` match `DASH_CONFIG` (ruling 5) and `SHAPE_FILL_ALPHA = 0.18` (ruling 10), all shared-file edits stay inside `// region C6` blocks (plus the ruled exceptions), `src/ink/codec/**` and C6a paths are untouched, copy matches the 11 approved keys and two `ia.md` §8 anchors exactly, `typecheck` / `lint` / `tokens:check` are green, all 8 required E2E specs pass on Chromium and WebKit, and 4/4 review mutants were caught.

Three major gaps need fixing before merge (missing unit tests for B4/B7/C2/B8 features, `fillDash.ts` extension, preset UI, and item 14 consumers; streaming `peek()` is never asserted directly; and `dotted` P-MOVE p95 measured `1.397×` against ruling 7's `1.25×` cap), alongside two minor items (More menu height/scroll at 1180×820 and the pending `docs/notes/C6.md` hand-off note).

## Findings

1. **[major] Missing unit tests for Features (B4, B7 `writeFills`, C2 SVG, B8 replay), selection extension (`fillDash.ts`), preset UI, and item 14 consumers.**
   - **Locations:**
     - `src/features/templates/thumbnails.ts:725-751`, `src/features/templates/worker.ts:110-115,246-265` (B4 `drawOneStroke` and `drawDecodedStroke` / fill pass)
     - `src/features/export/pdf/strokes.ts:205-225`, `src/features/export/pdf/build.ts:238-240` (B7 `writeFills` before highlighter group, one `ExtGState` per fill via `PageResources.blend` so fills stack)
     - `src/features/export/svg/build.ts:207-218` (C2 SVG fill `<g>` with `opacity` and `mix-blend-mode` before highlighter group; dashes as filled paths with no `stroke-dasharray`)
     - `src/features/audio/replay.ts:357-364` (B8 `getOrBuildPath`)
     - `src/app/editor/selection/fillDash.ts:30-74` (`createFillDashExtension` — spec 48 requires each new file with a test)
     - `src/app/editor/tools/presets.ts:138-154,189-195,205-218`, `src/ui/toolbar/ToolbarCapsule.tsx:209`, `src/app/editor/tools/ui/WidthPicker.tsx:41-51,130-131` (dashed preset aria label, More detail, `presetsEqual`, masked ink bar `data-line-style`, and `WidthPicker` preview strip — spec 61–62, 190–191)
     - `src/engine/selection/fillDash.test.ts:382-410` (spec 151–154 item 14 consumers and spec 186 erasing inside a fill / pixel-erasing a dashed stroke into dashed pieces)
   - **Issue:** Spec 48, 61–62, 151–154, and 185–191 require unit tests for each of the above. At `57bff8df`, only `centreline.test.ts` covers PDF dash sub-paths, and `src/engine/selection/fillDash.test.ts` only tests Duplicate and Option-drag duplicate under item 14.
   - **Fix:** Add unit tests covering:
     1. B4 `drawOneStroke` and `drawDecodedStroke` / offscreen fill pass (filled shapes and dashed/dotted strokes);
     2. B7 `writeFills` (fill pass before highlighter group, per-fill `ExtGState` via `blend` so overlapping fills stack, print vs asShown tone);
     3. C2 `buildSvg` (fill `<g>` with `opacity` and `mix-blend-mode` before highlighter group, dashed/dotted strokes as filled `<path>` with no `stroke-dasharray`);
     4. B8 `replay.ts` `getOrBuildPath` tracing `styledOutline` for dashed/dotted strokes;
     5. `src/app/editor/selection/fillDash.test.ts` for `createFillDashExtension` (enable/disable, checked states, `run`, read-only/busy guards);
     6. `src/app/editor/tools/presets.test.tsx` and `src/ui/toolbar/toolbar.test.tsx` for `buildPresetAriaLabel`, `buildPresetMoreDetail`, `presetsEqual`, and `data-line-style` on `.presetInkBar` (plus `WidthPicker` `lineStyle` preview strip);
     7. `src/engine/selection/fillDash.test.ts` for erasing inside a fill (leaves shape intact) and pixel-erasing a dashed stroke (pieces stay dashed), plus item 14's C6-specific consumers (recolour updating fill colour, re-weight updating dash lengths, `shapeNodes`/`moveNode` keeping style, `tapeShield`, B10 recognition keeping dashed freehand as writing and excluding filled shapes, B11v versions/`.nen`).

2. **[major] Streaming `peek(predicted)` is never asserted directly in `src/ink/dash.test.ts`.**
   - **Location:** `src/ink/dash.test.ts:756`
   - **Issue:** The `[E1]` property test calls `live.peek(predicted)` and discards its return value; no other test in `src/ink/dash.test.ts` exercises `peek`. The brief (line 50) explicitly requires testing `peek` directly so that `peek`, `current`, and `dirtyBounds` match the finished `styledOutline` with no jump at lift.
   - **Fix:** Add direct assertions in `src/ink/dash.test.ts` verifying that `builder.peek(predicted)` for dashed and dotted strokes returns the expected styled contours including the predicted tail (including across the `allInk` boundary), does not settle or corrupt real marks on a subsequent `current()` call, and that `dirtyBounds()` covers the changed tail and its neighbours.

3. **[major] `dotted` P-MOVE p95 ratio exceeded ruling 7's `1.25×` cap (`1.397×`, `pass: false`).**
   - **Location:** `src/ink/dash.ts:736-867`, `src/test/ink/ink.bench.ts:1687-1738`
   - **Issue:** Running `npx vitest bench --run src/test/ink/ink.bench.ts --project "node*"` produced:
     - `dashed` vs `solid`: p50 `0.0242 / 0.0201 ms` (`1.207×`), p95 `0.0433 / 0.0363 ms` (**`1.192×`**, `pass: true`).
     - `dotted` vs `solid`: p50 `0.0240 / 0.0201 ms` (`1.195×`), p95 `0.0507 / 0.0363 ms` (**`1.397×`**, `pass: false`).
     Server load during the run was elevated (`39.26` on 16 vCPUs), which affects p95, but `dotted` also emits ~2× as many contours as `dashed` (`pitch` vs `period`) and `assemble(even, tail, odd)` (`src/ink/dash.ts:849-867`) allocates a fresh `Float64Array` and `Uint32Array` copying every settled contour on every pointermove.
   - **Fix:** Re-measure on a low-load run; if `dotted` p95 still approaches or exceeds `1.25×`, cut per-frame allocation in `createDashStream` / `assemble` (e.g. reuse output typed arrays or avoid copying all settled dots when the tail has not changed) and record both `dashed` and `dotted` p50/p95 ratios `<= 1.25×` in `docs/notes/C6.md`.

4. **[minor] More menu overflows `ContextMenu`'s `60vh` cap on 1180×820 when Fill shape and Line style rows show (`after-03.png`).**
   - **Location:** `src/app/editor/selection/FillDashRows.tsx:71-83` (and `src/ui/overlays/Overlays.module.css:150`, outside C6's allowed paths)
   - **Issue:** In `after-03.png` (1180×820), adding Fill shape and Line style rows increases the More menu from `~385 pt` (`before-03.png`, fits without scroll) to `~540 pt`, exceeding `.menu`'s `max-height: min(60vh, calc(var(--vv-height, 100dvh) - 96px))` (`492 pt`) even though `~124 pt` of viewport space remains below the menu. At initial open (`scrollTop = 0`), the Line style row sits below the fold with no scroll cue; scrolling down hides "Share as image" at the top. C3's Arrowheads row on a selected straight line will hit the same cap.
   - **Fix:** In `src/app/editor/selection/FillDashRows.tsx:71-83`, lay out the Fill shape label and `Switch` inline on one `44 pt` row (like `ToolOptionsPopover`'s switch rows, reclaiming `~30 pt`). As a coordinator/UI follow-up outside C6's allowed paths, update `src/ui/overlays/Overlays.module.css:150` to use available viewport space (like `.popover`'s `--popover-space` on line 117) or display a scroll cue when `.menu` overflows.

5. **[minor] `docs/notes/C6.md` is not yet written at `57bff8df` (expected pending per review brief item 14).**
   - **Location:** `docs/notes/C6.md` (missing)
   - **Issue:** The hand-off note has not been committed yet at `57bff8df`.
   - **Fix:** Write `docs/notes/C6.md` with outcome, files, the name map (including `FillNames` vs `InkNames`, local `CAP_SEGMENTS = 13`, and the ruled test swaps in `src/ink/builder.test.ts`, `src/test/faults/invariants-d.test.ts`, and `src/features/export/pdf/centreline.test.ts`), commands and results with fail-first and mutant evidence, bench numbers and ratios, `bundle-report` output after the `dashKit.ts` split, shot paths, decisions (streaming design, PDF per-fill `ExtGState` via `PageResources.blend`, thumbnail progressive fill order), open issues, spec 237–243 extras (final `DASH_CONFIG`, `SHAPE_FILL_ALPHA`, V1 baseline `onboarding-welcome-light-webkit-landscape.png` and why `tool-options-pen-{light,dark}` stayed unchanged, item 12 left to C3, B7/C2 commits), H1 Session 3 rows, and owner retest steps.

## Notes on Checked Items (No Finding)

- **Owner sheet `after-02.png` trailing stub on black dashed Fineliner stroke:** Verified against `docs/task-specs/C6.md` §6 (lines 112–113) and `src/ink/dash.ts:187-190`. The five lines in `after-02.png` are freehand strokes; spec §6 explicitly states *"Freehand patterns start at the first sample and are never refitted"* (refitting at lift would break E1/E4 streaming parity and make strokes jump on lift). Snapped lines (`SHAPE_KIND.line`) already fit whole periods with full dashes at both open ends (`src/ink/dash.ts:249-282`). Working as specified.
- **V1 baselines:** Only `e2e/v1-visual-baselines.spec.ts-snapshots/onboarding-welcome-light-webkit-landscape.png` is updated (the welcome zone now draws dashed and looks crisp). `tool-options-pen-{light,dark}-webkit-landscape.png` are unchanged because the pen popover scrolls and cuts off right below `WidthPicker`, so `LineStyleRow` sits below the initial fold.
- **Shots & Owner sheet (`.shots/C6/` and `.shots/C6/sheet/`):** All 17 shots in `.shots/C6/` are present, WebKit @2x, and under 200 KB (max 190 KB). `.shots/C6/sheet/` has 3 valid before/after pairs (2360×1640 = 1180×820 @2x, each under 150 KB) and valid `sheet.json` titled `"Fill and line style"`; `make_sheet.mjs` rendered it cleanly (exit 0, 720 KB, inspected and deleted).
- **Scope, C6a paths, Copy, and Rulings:** All 60 changed files match the brief's Edit-only list and build-time rulings (`src/ink/index.test.ts` `RUNTIME_EXPORTS`, `ToolOptionsPopover.tsx` `WidthPicker` `// region C6`, `builder.test.ts` and `invariants-d.test.ts` `styledOutline` swaps with the `dash.test.ts:584-599` property test, `centreline.test.ts` `styled()` helper + helper-free checks). `src/ink/codec/**` and C6a paths are untouched; `toolsState.ts` has no runtime `@/ink` import; `editor.ts` has exactly the 11 approved strings under their `// src:` lines and `ia.md` §8 has the 11 matching rows at the two anchors only.

## Commands Run and Results

| Command | Result |
| --- | --- |
| `git merge-tree --write-tree e0c3ef22 57bff8df` | PASS — clean tree `04894c7c43df07fe8991d1dc2ec550763b4ae542` |
| `nice -n 10 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b d75cc221` | Prettier PASS, ESLint PASS, 4× `tsc` PASS; `vitest related` 419/421 files passed (5,525 passed, 2 expected fail, 3 skipped; only failure is known `noLiterals.test.ts` on `installHint.module.css:42`) |
| `nice -n 10 npx vitest run src/ui/strings/noLiterals.test.ts src/design scripts/tokens.test.ts --maxWorkers=2` | 3/4 files passed (18/19 tests); only failure is known `noLiterals.test.ts` (`installHint.module.css:42`) |
| `nice -n 10 npm run typecheck && npm run lint && npm run tokens:check` | PASS — 4 TS projects clean, ESLint 0 warnings, 320/320 token contrast checks passed |
| `nice -n 10 npx vitest run --maxWorkers=2 src/ink src/engine src/app/editor/tools src/app/editor/selection src/ui src/features/templates src/features/export src/features/audio` | 154/156 files passed (2,423 passed, 3 skipped; only failure is known `noLiterals.test.ts` on `installHint.module.css:42`) |
| `nice -n 10 npx vitest bench --run src/test/ink/ink.bench.ts --project "node*"` | 11/11 tests exited 0; `dashed` P-MOVE p95 `1.192×` (`pass: true`), `dotted` P-MOVE p95 `1.397×` (`pass: false`, p50 `1.195×`, load `39.26/16`) |
| `nice -n 10 npm run build:e2e` | PASS (1.94s) |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/c6-fill-dash.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2` | PASS — 7 passed, 8 skipped (expected `onlyOn` guards) |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/b3-tools.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2` | PASS — 15 passed |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/b3-shapes.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | PASS — 4 passed |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/u2-presets.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | PASS — 8 passed |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/b3s-anatomy.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | PASS — 6 passed |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/b7-pdf.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | PASS — 28 passed, 14 skipped |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/q2-a11y-audit.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | PASS — 14 passed |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/c8-tool-lock.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | PASS — 16 passed |
| Mutation checks in `/tmp/c6-mutants` (deleted after run) | 4/4 killed: (1) `SHAPE_FILL_ALPHA = 0.25` killed by `fill.test.ts:129`; (2) `path2dCache` always tracing solid `o` killed by `src/engine/render/fillDash.test.ts`; (3) `parseStrokeStyle` not clearing `dashed` when `dotted` killed by `src/engine/tools/fillDash.test.ts:615`; (4) `hitAt` skipping `pointInPolygon` killed by `src/engine/selection/fillDash.test.ts:339,360` |
| `node $M/make_sheet.mjs .../c6-fill-dash/.shots/C6/sheet/sheet.json /tmp/C6-sheet.jpg` | PASS — exit 0 (720 KB, 3 pairs, inspected and deleted `/tmp/C6-sheet.jpg`) |
