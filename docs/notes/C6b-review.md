# C6b Review — More Menu Room, Narrow Selection Bar, and Solid Arrow Heads

- **Reviewed range:** `1590bcc3..51dc0558` (branch `Kav-1n/c6b-review`, worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/c6-review`)
- **Reviewer:** Neon (reviewing Opus build)
- **Date:** 2026-12-10
- **Verdict:** **PASS** (`0 blocker, 0 major, 1 minor, 2 nit`)
- **Clean merge check (`git merge-tree --write-tree 8c1d5f4b 51dc0558`):** clean (zero conflicts), tree id `3f5b3ae1c34a017cde79eb79952875cc67aa1a4c`

## Summary

C6b cleanly resolves all three train 14 follow-up items (`T14o`, `T14p`, `T14m`) and adds the missing static-import kit guard (`scripts/catalogue-guards.test.ts`):
- **T14o (More menu):** `.menuAnchor > .moreMenu` lifts `.menu`'s `60vh` cap strictly for the More menu without touching `Overlays.module.css` or any other `ContextMenu`. At 1180×820 and 820×1180 the fullest menus (arrow: 551.5 pt; closed shape: 528.7 pt) display every row without scrolling when room allows; on short viewports (320×800) the menu scrolls with sticky edge fade bands (`data-fade`, tokens only, `calc(var(--z-canvas) + 1)`), `scroll-padding-block`, and `revealFocused` on focus. Choosing sticky bands of `var(--glass-bg)` over `mask-image` is sound because a mask on `.menu` would fade its border and clip its shadow.
- **T14p (320 pt bar):** `barOverflow` (`src/app/editor/selection/barModel.ts`) cleanly models compact/full room and border width (`useBorderWidth` for Increase Contrast), moving `Add to Elements` (`saveElement`) and then `Duplicate` (`edit.duplicate`) to a first group at the top of More only while they do not fit, with no control below 44 pt and roving focus updated to match. Nothing moves at 507 or 1180 pt.
- **T14m (solid arrow heads):** `styledOutline` (`src/ink/dash.ts:689`) is the single helper feeding every dashed-outline path (wet layer, builder, `path2dCache` / tiles / C2 PNG, scribble fade, audio replay, thumbnails, thumbnail worker, and export worker PDF/SVG); `vertexArcs`/`fitToSpine` map head spans cleanly onto the spine, and the `arc()` fold fix (`sin === 0 && cos < 0 ? -Math.PI`) gives barb ends clean round caps. Both kits stay independent and lazy (`dashHeads.ts` `needsArrowKit`, late-load redraws in `path2dCache.ts`, `tiles.ts`, `replay.ts`, wait + no-solid-cache in `thumbnails.ts` and `templates/worker.ts`, await in `export/worker.ts`).
- **Verification:** `check-changed`, `tokens:check`, `typecheck`, `lint`, scoped Vitest (2,897 tests), `test:coverage` (5,806 tests, all 10 folder thresholds passed), `ink.bench.ts` (`0.986×` dashed, `0.858×` dotted), `bundle-report` (`+1 B` library, `+657 B` editor), kit guard fail-first (2/2), review mutants, all 9 direct E2E specs, and V1 on all 5 remaining WebKit projects all passed.

## Findings

1. **[minor] Sticky edge fade bands leave a 6 pt unfaded padding strip at the More menu's top and bottom edges.**
   - **Location:** `src/app/editor/selection/SelectionActionBar.module.css:39-51` (interacting with `.menu { padding: var(--space-1-5); }` at `src/ui/overlays/Overlays.module.css:153`)
   - **Issue:** Because `.menu` has `6 pt` (`--space-1-5`) padding, `position: sticky; top: 0` on `::before` (and `bottom: 0` on `::after`) sticks `6 pt` inside the scrollport edge. In `.shots/C6b/webkit-slim-more-scroll-top-fade-320-light.png`, the top of the scrolled-out `"Move here"` row peeks through at full opacity in that `6 pt` strip right above the top fade band while its lower half is faded.
   - **Fix:** Offset the sticky bands flush to the scrollport edges (`top: calc(-1 * var(--space-1-5))` on `::before` and `bottom: calc(-1 * var(--space-1-5))` on `::after`) and adjust their negative block margins to compensate so they cover the padding strip without adding height.

2. **[nit] Thumbnail and export worker entries grow by +3.9 KB and +4.3 KB gz because `@/ink` re-exports `shapes/index.ts`.**
   - **Location:** `src/features/templates/worker.ts:20-30`, `src/features/export/worker.ts:10`, `src/ink/shapes/arrow.ts`
   - **Issue:** Verified `C6b.md §7.6` and `§10 item 3`: importing `loadArrowKit`/`needsArrowKit` from `@/ink` keeps `src/ink/shapes/index.ts` in each worker's static graph and Rollup hoists 7 shared bindings into the worker entries (`+3,877 B gz` thumbnail worker, `+4,292 B gz` export worker). Worker chunks have no budget and the export worker loads the arrow kit for every export anyway, so user impact is minimal (+3.9 KB gz once in the SW precache for thumbnails).
   - **Fix (optional follow-up):** Of the two fixes `C6b.md §10 item 3` proposes, extracting `arrowHeadRanges` (and its minimal parsing) out of `src/ink/shapes/arrow.ts` into a small pure module that does not import `recognizeShape` from `shapes/index.ts` is the smaller and safer choice, avoiding custom `manualChunks` rules in `vite.config.ts`.

3. **[nit] `C6b.md:109` overstates the unit test coverage of `.moreMenu`'s CSS rule.**
   - **Location:** `src/app/editor/selection/SelectionActionBar.test.tsx:1272-1282`, `docs/notes/C6b.md:109`
   - **Issue:** `C6b.md:109` states *"A unit test pins the class and the CSS rule"*, but `SelectionActionBar.test.tsx:1272-1282` only asserts `moreScroller().className` contains `styles.moreMenu`. Our Mutant 2 (changing `max-height: none;` back to `max-height: 60vh;` in `SelectionActionBar.module.css:253`) passed all 54 tests in `SelectionActionBar.test.tsx` (the rendered height is pinned by `e2e/c6b-menu-arrows.spec.ts`).
   - **Fix:** Either assert the `.moreMenu` `max-height: none` rule in `SelectionActionBar.test.tsx` / `boundaries.test.ts`, or reword `C6b.md:109` to say the unit test pins the class and `e2e/c6b-menu-arrows.spec.ts` pins the uncapped height.

## Notes on Checked Items (No Finding)

- **Scope, regions, and copy:** All 27 changed files match the brief's Edit-only list. `src/ui/strings`, `src/ui/icons`, `docs/design/ia.md`, `docs/KNOWN_ISSUES.md`, and `docs/IPAD_CHECKLIST.md` are untouched (zero new/changed UI strings, icons, or aria text). Every `// region` marker is preserved.
- **Shots and owner sheet (`.shots/C6b/` and `.shots/C6b/sheet/`):** All 15 shots in `.shots/C6b/` are present, WebKit @2x, and under 200 KB (max 169 KB). `.shots/C6b/sheet/` has 3 before/after pairs (each under 150 KB < 400 KB) and valid `sheet.json` titled `"More menu, narrow selection bar and arrow heads"`; `make_sheet.mjs` rendered it cleanly (exit 0, 824 KB, inspected and deleted `/tmp/C6b-sheet.jpg`).
- **V1 baselines:** No V1 PNG changed (`git status` clean); all 5 remaining WebKit projects passed (`webkit-portrait`, `webkit-pro13`, `webkit-1024`, `webkit-split`, `webkit-slim`).
- **Coverage totals (`npm run test:coverage` at `51dc0558`):** All files — Statements `90.55%`, Branches `81.14%`, Functions `89.59%`, Lines `92.23%`; all 10 folder thresholds in `vitest.config.ts:114-125` passed (`src/ink/**` >= 85/80, `src/engine/**` and `src/features/**` >= 75/65, `src/ui/**` and `src/app/**` >= 60/50). Key C6b files: `dashHeads.ts` `100% / 100% / 100% / 100%`, `barModel.ts` `100% / 97.05% / 100% / 100%`, `dash.ts` `98.05% / 70.87% / 100% / 98.9%`.

## Commands Run and Results

| Command | Result |
| --- | --- |
| `git merge-tree --write-tree 8c1d5f4b 51dc0558` | PASS — clean, tree `3f5b3ae1c34a017cde79eb79952875cc67aa1a4c` |
| `nice -n 10 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3` | PASS — Prettier, ESLint, 4× `tsc`, `vitest related` 211/212 files passed, 1 skipped (3,022 tests passed, 0 failed) |
| `nice -n 10 npm run tokens:check && npm run typecheck && npm run lint` | PASS — 320/320 token checks, 4 TS projects clean, ESLint 0 warnings |
| `nice -n 10 npm run build && npm run check:bundle && node scripts/bundle-report.ts --base 1590bcc3` | PASS — initial `200,306 -> 200,307 B` (`+1 B`, `195.6 KB`, cap `+0.2 KB`), editor `253,617 -> 254,274 B` (`+657 B` / `+0.64 KB`, `247.7 -> 248.3 KB`, cap `+1.0 KB`), Lucide `61 -> 61`, precache `10.13 MB <= 12.00 MB` |
| `nice -n 10 npx vitest run --maxWorkers=2 src/ink src/engine src/app/editor src/ui src/features/templates src/features/export src/features/audio src/design scripts/catalogue-guards.test.ts` | PASS — 187/188 files passed, 1 skipped (2,897 tests passed, 0 failed) |
| `nice -n 10 npx vitest bench --run src/test/ink/ink.bench.ts --project "node*"` | PASS (11/11) — `dashed` p50 `0.981×` / p95 `0.986×` (`0.0333 / 0.0338 ms`), `dotted` p50 `0.915×` / p95 `0.858×` (`0.0290 / 0.0338 ms`), both `<= 1.25×` (load `17.53/16`) |
| `nice -n 10 npm run build:e2e` | PASS (2.48s) |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/c6b-menu-arrows.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --project=webkit-slim --workers=2` | PASS — 9 passed, 2 skipped (expected `@slim-only` skips on portrait) |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/{c6-fill-dash,c3-arrows,b3s-anatomy,b3s-selection-fix,b3e-elements,c2-selection-export,q2-a11y-audit}.spec.ts` (one spec per run, `webkit-landscape` + `chromium-landscape`, `--workers=2`) | PASS — `c6-fill-dash` 7 passed / 3 skipped, `c3-arrows` 12/12, `b3s-anatomy` 6/6, `b3s-selection-fix` 41 passed / 1 skipped, `b3e-elements` 22/22, `c2-selection-export` 9 passed / 3 skipped, `q2-a11y-audit` 14/14 |
| `E2E_PORT=5934 nice -n 10 npx playwright test e2e/v1-layout.spec.ts --project=webkit-landscape --workers=2` | PASS — 4/4 |
| Queued `ci-slot.sh -p 5934`: `npm run test:coverage; npx playwright test e2e/v1-visual-baselines.spec.ts --project=webkit-portrait --project=webkit-pro13 --project=webkit-1024 --project=webkit-split --project=webkit-slim --workers=2` | PASS (exit 0) — `test:coverage` 432/433 files (5,806 tests passed, all 10 folder thresholds passed, totals 90.55% stmts / 81.14% branches / 89.59% funcs / 92.23% lines); V1 6 passed, 13 skipped, 0 failed |
| Kit guard fail-first & mutants in `/tmp/c6b-mutants` (deleted after run) | Guard fail-first 2/2 caught (`tiles.ts` static import of `@/ink/dash` and `@/ink/shapes/arrow` both failed `catalogue-guards.test.ts:690` with full chain). Mutants: (1) `styledOutline` dropping start head killed by 3 tests in `dash.test.ts`; (2) `.moreMenu` `max-height: 60vh` passed `SelectionActionBar.test.tsx` (Finding 3; caught by E2E); (3) `barModel` moving `edit.duplicate` before `saveElement` killed by 2 tests in `barModel.test.ts:178,190` |
| `node $M/make_sheet.mjs .../c6-fill-dash/.shots/C6b/sheet/sheet.json /tmp/C6b-sheet.jpg` | PASS — exit 0 (824 KB, 3 pairs, inspected and deleted `/tmp/C6b-sheet.jpg`) |

## Re-check 1 (2026-12-22)

- **Range:** `51dc0558..4bc35346` (menu fade CSS, one spec, `C6b.md`), merged into `Kav-1n/c6b-recheck`. No product code changed by this re-check.
- **Verdict:** **PASS** (`0 blocker, 0 major, 1 minor, 2 nit`). Minor 1 is fixed. Nit 2 stands. Nit 3 was a mistake in the first review and is withdrawn; one new nit replaces it. One new minor (band colour in dark Increase Contrast) dates from C6b itself, not from the fix round.

### Minor 1: fixed

Measured in WebKit (`webkit-slim` project) and Chromium (`chromium-landscape`), each with the viewport set to 1180×820, 320×800 and 1180×420, in light, dark, Increase Contrast light and dark (`contrast: 'more'`), and forced colours (30 of 30 probe tests passed).

| Check | Result |
| --- | --- |
| Padding strip | The bands reach the menu's edge. The new test passes on the head and fails with `SelectionActionBar.module.css` put back to `51dc0558`: "outer edge at 769.00, the menu's edge at 774.98" (5.98 px). It checks pixels in light WebKit at 320×800 only. |
| Light, dark, Increase Contrast | The strip is gone in all four. Band colour matches the menu in light, dark and light Increase Contrast, but not in dark Increase Contrast (new minor 2 below). |
| Forced colours | Chromium drops the gradient (`background-image: none`), so there is no fade and no strip. Rows clip at the menu edge as in any scroller. The same was true at `51dc0558`. Playwright WebKit kept the gradient; real Safari is unverified. |
| No added height | `scrollHeight` is the same with `data-fade` set and cleared, in every case. |
| Right padding, classic scrollbar | Chromium with a 15 px scrollbar: rows end 22 px from the edge (7 + 15) and the bands stay in the content box. WebKit ignored the injected scrollbar style, so this is Chromium only. |
| Short and tall menus | A menu that fits (1180×820) draws no pseudo-element. At 320×800 and 1180×420 (264 pt tall menu) the bands show at the edges that hide rows. |
| Keyboard focus | The new test's first and last rings are clear. Arrowing through every row, no ring goes under a band at 320×800. At 1180×420, mid-scroll, a ring's outer 4 to 5 px can sit in the faded tail of a band (at most about 20 % surface colour). Before the fix the band reached 6 pt further, into the row. Not a finding. |
| `data-fade` timing | Six scroll changes, twice, in WebKit: the attribute was correct within 200 ms every time. It can lag one event behind right after a programmatic scroll; no stale state. |

Screenshots are in `.shots/C6b-recheck/` (not committed). I looked at 1180×820 and 320×800 in light and dark, plus Increase Contrast, forced colours, the scrollbar case and 1180×420. The `*-mid.png` WebKit shots were taken before the scroll event had updated `data-fade`, so some lack the top band; the `*-end.png` shots and the timing probe show it.

### New minor 2: the band is the wrong colour in dark Increase Contrast (system settings)

- **Where:** `SelectionActionBar.module.css` band gradients (`var(--glass-bg)`), against `Overlays.module.css:569-581` and `tokens.css:344-346, 644-658`.
- **What:** with the system in dark mode and Increase Contrast, and the app theme left on System, the menu is `#101011` (`rgb(16, 16, 17)`) but the band is `#202025` (`rgb(32, 32, 37)`). Both engines. `.menu` takes `--glass-hc-bg` directly, while `--glass-bg` stays `#202025` because the system-dark block `:root:not([data-theme='light'])` is more specific than the contrast block's `:root`. It shows as a lighter rectangle at the faded edge (`webkit-slim-320x800-contrast-dark-end.png`, top).
- **Impact:** looks wrong for iPad users with both settings on; text and focus are unaffected. Present since C6b added the bands (`0801caf4`). The first review and `C6b.md §4.2` ("the band always matches the surface") missed it.
- **Fix:** have the bands use `--glass-hc-bg` under `prefers-contrast: more` and `[data-contrast='more']`, as `.menu` does, or fix the specificity in `tokens.css` so `--glass-bg` maps in system dark (wider reach). Add a dark Increase Contrast colour check.

### Nits

- **Nit 2 (worker entry size): stands.** Deferred in `C6b.md §13`. Its reason holds: while the workers still load the arrow kit, moving the head parser alone would not take `shapes/index.ts` out of their graphs. No budget is affected.
- **Nit 3 (coverage wording): withdrawn, the finding was wrong.** `src/app/editor/selection/barModel.test.ts:232-249` already pins `max-height: none;`. With the CSS mutated to `60vh` that test fails at line 245. The first review ran only `SelectionActionBar.test.tsx` against the mutant. So the original `C6b.md` sentence, "A unit test pins the class and the CSS rule", was true.
- **New nit (docs): `C6b.md §4.2` and `§13 item 3`** now say the unit test pins only the class and call the old sentence corrected. Fix: restore "A unit test pins the class and the CSS rule" (tests: `SelectionActionBar.test.tsx` and `barModel.test.ts`) and reword §13 item 3.

### Other claims in `C6b.md`

Confirmed: the 5.98 px gap on `51dc0558`; only the note changed after `4f93b9dd`; the ten changed test files pass 204/204. Not re-run here: the format, typecheck, lint, build and bundle results in §13, and Codex's 35 passed / 10 skipped.

### Commands

| Command | Result |
| --- | --- |
| `heavy.sh`: `build:e2e`, probe spec (temporary, deleted), new test on head, then on the reverted CSS | build 0; probe 30/30; head 1/1 passed; reverted 1/1 failed as expected |
| `heavy.sh`: `build:e2e` from the restored CSS, scroll timing probe (temporary, deleted), `--repeat-each=2` | WebKit 2/2 passed; Chromium 2/2 failed on my probe's own precondition (the menu fits at 1180×820, so there is no `bottom` fade) |
| `vitest run --maxWorkers=2 barModel.test.ts -t 'lifts the shared'` with `max-height: 60vh` | failed as expected; CSS restored |
| `vitest run --maxWorkers=2` on the ten test files changed since `1590bcc3` | 10 files, 204/204 |
