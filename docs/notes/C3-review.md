# C3 — Ink-native arrows (Review)

- **Verdict:** **PASS** (0 blocker, 0 major, 0 minor, 1 nit)
- **Reviewed range:** `d75cc221..11c235e7` (code head `d08828bd`, build note `11c235e7`)
- **Review branch:** `Kav-1n/c3-review`
- **Date:** 2026-12-10 (UTC)
- **Reviewer:** Gemini Neon
- **Merge-tree check:** `git merge-tree --write-tree Kav-1n/train-13 11c235e7` is clean:
  - `Kav-1n/train-13` SHA: `cd9e898a4a36cd061069351d76905e560f55379b`
  - Resulting tree ID: `8894799f13c07995782dfaa5fc68e3267e53a57e`

## Findings

1. **[nit] `docs/notes/C3.md:477` — Owner sheet pair 02 "Before" description does not match `before-02.png`.**
   - `docs/notes/C3.md:477` describes pair 02 as `Before: the same stroke snaps to a bare line.`, whereas `.shots/C3/sheet/before-02.png` shows the Shapes tool leaving the drawn arrow as raw ink (wavy shaft and hand-drawn barbs).
   - Verified against `d75cc221`'s unchanged `recognizeShape`: for a 280 px shaft with 36 px barbs (the drawn arrow in `e2e/c3-arrows.spec.ts:55` and pair 02), `recognizeShape` returns `null` because the barbs exceed `SHAPE_CONFIG.hookFraction` (shorter 18–24 px barbs snap to a bare line). Both `before-02.png` and `sheet.json`'s caption (`"The Shapes tool turns a drawn arrow into a clean one"`) are accurate for `d75cc221`; only the table note in `docs/notes/C3.md` is inaccurate.
   - **Concrete fix:** In `docs/notes/C3.md:477`, change `Before: the same stroke snaps to a bare line.` to `Before: the same stroke stays as written.` (can be included in the builder's docs-only gate-result commit).

## Checklist Verification

1. **No false arrows (ruling 4 & 6):** `recognizeWithArrows` matches `recognizeShape` on every `shapeCorpus` item across all categories at both `DEFAULT_NOISE` and noisy. Near-miss rate is 0/400 (0 %, bar ≤ 2 %) at both noise levels; recall is 578/600 (96.3 %, bar ≥ 90 %) at `DEFAULT_NOISE` and 484/600 (80.7 %, bar ≥ 80 %) noisy. Direct probe of `k`, `v`, `x`, `y`, check mark, hooked word end, short flick, and closed triangle all return `detectArrow = null`; a half-size arrow (50 px shaft, 9 px barbs) is rejected by the HF3 hold gate and stays as written (`src/engine/tools/arrows.test.ts:324-331`). One-stroke arrows only.
2. **HF3 gate:** `git diff d75cc221...11c235e7 -- src/engine/tools/holdGate.ts` is empty. Inside `drawHold.ts:536-544`, only fits recorded in `arrowWidths` parse their shaft for `holdSnapAllowed(parts.shaft, ...)`; every non-arrow stroke passes through `holdSnapAllowed` unchanged. `getRawStroke()` runs only after the gate passes (`rawCalls === 0` on rejected strokes). Regression tests confirm 4-segment and short-segment non-arrow polylines and the HF3 handwriting corpus are still rejected.
3. **Heads (ruling 2):** `ARROW_CONFIG` matches ruling 2 (`clamp(6 + 4 × width, 10, 48)` pt, capped at 40 % of adjacent segment, 30° open barbs, `minShaftPt: 20`, `minBarbPt: 6`, no pressure). Verified within 0.01 pt at widths 0.5, 2, 8, and 20 across hold, Shape tool, re-weight, and toggles, and wet morph (`onSnap` / last `onAdjust`) matches committed ink.
4. **Undo and edits:** First Undo after a hold snap restores raw ink; second removes it. Each toggle (`setArrowhead`) and `reweightSelection` runs in one `pages.edit` (one Undo step), with Redo restoring it. Toggles refuse writes on read-only pages while still reporting heads. Stroke eraser, lasso 60 % rule, move/scale/rotate/shear, `shapeEdit.ts` `moveNode` (shaft vertices only), and C8 `commitDuplicateAtDelta` all preserve arrows. Direct `preciseErase` probe across an arrow's end head yields 3 valid decodable pieces with `shape: undefined`, and `parseArrow` on any recognized shape neither throws nor invents a head.
5. **File round trip (ruling 8):** `src/ink/codec/**`, `src/ink/types.ts`, and `src/model/**` are untouched. Encoded bytes round-trip bit-for-bit, `COMMITTED_ARROW_HEX` decodes cleanly as a codec v1 polyline, and `outlineStroke` covers tips and barb ends for PNG/SVG/PDF/thumbnails.
6. **More menu (ruling 9):** One keyed `<ArrowheadsRow key="c3.arrowheads" ... />` in `SelectionMoreMenu.tsx:204-208` shown only when `showArrowheads(actions, snap)`. Two 44 × 44 pt `IconButton` toggles (`pressed`, `aria-pressed`, accessible names `'Start arrowhead'` and `'End arrowhead'`). Bottom group reads `'Size'` without the row (`SelectionActionBar.test.tsx:720-735` passes unchanged) and `'Size and style'` with it (`e2e/c3-arrows.spec.ts:268`). Verified clean in 1180 pt landscape and 320 pt Split View, light, dark, and high contrast.
7. **Brief facts:** Items 1–10 and 12 implemented and tested; item 11 left for the second merger. `parseArrow` and `arrowHeadRanges` reached via `arrowKit()`. `CORNER_CAP_SEGMENTS` (= 13, already exported in `src/ink/freehand/outline.ts:83`) noted in `docs/notes/C3.md:265-270` without an unused local copy. B10 test follows `isWritingStroke`. All signature differences are in `C3.md`'s name map.
8. **Tests and mutants:** Spec 147–181 and brief extras are present; property tests read `NEN_FC_RUNS` and `INK_SEED`. Three independent reviewer mutants in `/tmp` copies (R1: drop `headMinPt`/`headMaxPt` clamp in `arrow.ts`; R2: skip `holdSnapAllowed` in `drawHold.ts`; R3b: split `setArrowhead` into two `pages.edit` Undo steps in `ops.ts`) were all caught.
9. **Scope:** 24 files changed, all matching the brief's Edit-only list plus the two coordinator-approved additions (`src/ink/shapes/arrowKit.ts` and the 2-name `// region C3` block at the end of `RUNTIME_EXPORTS` in `src/ink/index.test.ts:182-186`). Shared files change only inside `// region C3` blocks; wraps keep both markers; C4/C6 blocks, `holdGate.ts`, and `src/app/editor/tools/**` are untouched. No other existing test changed.
10. **Copy:** Exactly `'Arrowheads'`, `'Start arrowhead'`, and `'End arrowhead'` in `src/ui/strings/editor.ts:847-854` under `// src: docs/task-specs/C3.md §9`, with 3 matching rows in `docs/design/ia.md:767-769` right after `selection.nodeLabel`. No other UI strings added or modified.
11. **V1 baselines:** Zero V1 PNGs changed.
12. **Shots & Owner sheet:** `.shots/C3/` contains all 13 required WebKit dpr-2 shots (57–140 KB, each < 200 KB). `.shots/C3/sheet/` has 4 before/after pairs (1180×820, dpr 2, 53–131 KB, each < 400 KB) and valid `sheet.json` (title `"Arrowheads"`). Rendered with `make_sheet.mjs` to `/tmp/C3-sheet.jpg` (exit 0, 661 KB), visually inspected (along with individual shots), and deleted. See Finding 1 (nit) regarding `C3.md:477`.
13. **Lazy arrow kit (06:02 ruling):** `src/ink/shapes/arrowKit.ts` owns `loadArrowKit()` and `arrowKit()`; `src/ink/index.ts:263-268` re-exports only those two and the arrow types. Grep confirms zero static runtime imports of `shapes/arrow`. Build emits `dist/assets/arrow-CLSALQgc.js` (9.4 KB raw / 3,888 B gz), present in `dist/sw.js` precache. `installs.ts` starts `void loadArrowKit()` on editor open. Pre-load fallback, rejecting-import recovery + retry (`arrow.test.ts:92-111`, `tools/arrows.test.ts:256-294`, `ArrowheadsRow.test.tsx:121-142`), and deterministic E2E wait (`waitForArrowKit`, no fixed wait) are all verified.
14. **Bundle and merge:** `npm run build` and `npm run check:bundle` PASS. Against `d75cc221`: initial JS 195.6 → 195.6 KB gz (+0.01 KB, cap +1.0 KB), editor chunk 238.8 → 240.6 KB gz (+1.8 KB, cap +3.0 KB). `git merge-tree --write-tree Kav-1n/train-13 11c235e7` is clean (`8894799f13c07995782dfaa5fc68e3267e53a57e`).
15. **Build note and builder's queued gate:** `docs/notes/C3.md` includes all required sections. Builder's queued gate (`~/.local/state/NotEnoughNotes/ci-logs/c3-arrows-20261210-063135.log`, started 06:40:50 UTC) is still **PENDING** in stage 7 (Playwright) as of 07:16 UTC. Completed stages so far:
    - `format:check`: exit 0 (06:41:25)
    - `lint`: exit 0 (06:44:29)
    - `typecheck`: exit 0 (06:45:23)
    - `tokens:check`: exit 0 (06:45:24)
    - `vitest-coverage`: exit 1 (07:05:49) — 416 passed, 1 skipped, 1 failed (only the known `d75cc221` `noLiterals.test.ts` failure on `installHint.module.css:42`). Coverage from `coverage/coverage-summary.json`:
      - `src/ink/shapes/arrow.ts`: **98.10 % lines** (414/422, bar ≥ 95 %), 100 % functions, 81.19 % branches
      - `src/ink`: **98.69 % lines / 82.23 % branches** (bar 85/80)
      - `src/engine`: **94.07 % lines / 80.94 % branches** (bar 75/65)
    - `[6/9] build`: passed in 7.82s (`check:dist` and `check:bundle` PASS)
    - `[7/9] e2e`: in progress (~117+ tests passed so far).

## Commands Run & Results

| Command | Result |
| --- | --- |
| `git diff --stat d75cc221...11c235e7 -- src/engine/tools/holdGate.ts src/ink/codec src/app/editor/tools src/ink/types.ts src/model` | Empty (exit 0) |
| `git merge-tree --write-tree Kav-1n/train-13 11c235e7` | Clean, tree `8894799f13c07995782dfaa5fc68e3267e53a57e` (`train-13` `cd9e898a4a36cd061069351d76905e560f55379b`) |
| `check-changed.sh -b d75cc221` | `prettier --check`, `eslint --cache`, and incremental `tsc` (all 4 tsconfigs) passed; `vitest related` reached 82/418 (1077 passed, 1 known `noLiterals` fail) before cancellation in favour of the focused suite + builder's full 418-file coverage run |
| `npm run tokens:check` | 320/320 checks PASSED, exit 0 |
| `npm run typecheck` | All 4 TypeScript projects passed, exit 0 |
| `npm run lint` | Exit 0 (0 warnings) |
| `npx vitest run src/ui/strings/noLiterals.test.ts src/design scripts/tokens.test.ts --maxWorkers=2` | 3 passed, 1 failed (18/19 tests; only known `noLiterals.test.ts` on `installHint.module.css:42`) |
| `npx vitest run --maxWorkers=2 src/ink src/engine/tools src/engine/selection src/app/editor/selection src/ui/strings src/ui/icons` | 45 passed, 1 skipped, 1 failed (929/931 tests; only known `noLiterals.test.ts`) |
| `npm run build && npm run check:bundle && node scripts/bundle-report.ts --base d75cc221` | PASS; initial 195.6 KB (+0.01 KB), editor 240.6 KB (+1.8 KB), `assets/arrow-CLSALQgc.js` (9.4 KB raw / 3,888 B gz) in `dist/sw.js` precache |
| `npm run build:e2e` | Exit 0 |
| `E2E_PORT=5933 npx playwright test e2e/c3-arrows.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2` | 18 passed (1.2m) |
| `E2E_PORT=5933 npx playwright test e2e/b3-shapes.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | 4 passed (19.8s) |
| `E2E_PORT=5933 npx playwright test e2e/hf3-hold-snap.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | 6 passed |
| `E2E_PORT=5933 npx playwright test e2e/b3s-selection.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | 12 passed (33.7s) |
| `E2E_PORT=5933 npx playwright test e2e/b3s-anatomy.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | 6 passed (1.2m) |
| `E2E_PORT=5933 npx playwright test e2e/c8-tool-lock.spec.ts --project=chromium-landscape --project=webkit-landscape --workers=2` | 16 passed (58.6s) |
| Reviewer probe (`npx tsx`): near-misses (`k`, `v`, `x`, `y`, check, hook, flick, closed triangle, half-size arrow) + `preciseErase` across end head | All 8 non-arrows `detectArrow = null`; head erase yields 3 valid pieces (`shape: undefined`, `parseArrow` safe) |
| Reviewer mutants in `/tmp` copies (R1: drop head clamp; R2: skip HF3 gate; R3b: 2 Undo steps in `setArrowhead`) | All 3 caught (R1: 6 failed; R2: 29 failed; R3b: 1 failed on `arrows.test.ts:325`); `/tmp` copies deleted |
| `node $M/make_sheet.mjs .../c3-arrows/.shots/C3/sheet/sheet.json /tmp/C3-sheet.jpg` | Exit 0 (661 KB, 4 pairs), visually inspected, `/tmp/C3-sheet.jpg` deleted |
