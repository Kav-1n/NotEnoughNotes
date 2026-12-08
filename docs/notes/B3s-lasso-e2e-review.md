VERDICT: PASS

Independent review of **B3s lasso options E2E** (`Kav-1n/b3s-lasso-e2e`, `1d6470d...c434cea`, commits `47f901a` and `c434cea`) on 2026-12-08 (UTC) by Gemini 4 Carbon.

## Summary

All four tests in `e2e/b3s-lasso-options.spec.ts` prove what their titles claim using real touch (`locator.tap()`, `page.touchscreen.tap()`), synthetic Apple Pencil (`drawPenStroke`), and keyboard input, with zero fixed sleeps (`waitForTimeout`) and zero `force: true` clicks. The two coordinator rulings (`TODO(D4c)` on `/^(Done|Close)$/` for the compact sheet dismiss button, and omitting a focus-trap assertion on the anchored `Popover` pending Q2) are respected cleanly. Typing the fake device in `src/engine/selection/selection.actions.test.ts` with `LassoFilters` (`{ handwriting, typedText, images }`) closes the vacuous `{ ink, text }` key mismatch.

Counts: **0 blockers, 0 major, 2 minor, 3 nits.**

## Commands and mutations run

Every shell sourced `. scripts/env.sh` first. Because `dist-e2e/index.html` (`11:36:48 UTC`) was older than `c434cea` (`11:59:46 UTC`), `npm run build:e2e` ran before the E2E suites and again after restoring the `ops.ts` mutation.

| Step | Command / Mutation | Result |
|---|---|---|
| Build E2E (`c434cea`) | `nice -n 10 npm run build:e2e` | **PASS** (13 s, 245 precache entries) |
| Playwright (`chromium-landscape`) | `E2E_PORT=5902 E2E_WORKERS=2 timeout 900 npx playwright test e2e/b3s-lasso-options.spec.ts --project=chromium-landscape` | **PASS** — 4 passed (22.8 s) |
| Playwright (`webkit-portrait`) | `E2E_PORT=5902 E2E_WORKERS=2 nice -n 10 timeout 900 npx playwright test e2e/b3s-lasso-options.spec.ts --project=webkit-portrait` | **PASS** — 4 passed (1.2 m) |
| Unit tests | `npx vitest run src/engine/selection/selection.actions.test.ts --maxWorkers=2` | **PASS** — 58 passed (952 ms) |
| Changed-file checks | `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` | **PASS** — Prettier, `eslint --cache`, incremental `tsc` (4 projects), `vitest related` (58 passed) |
| Builder Vitest mutation A (confirmed) | `src/engine/selection/state.ts:193`: drop `filters.typedText` from `filtersActive` (`!(filters.handwriting && filters.images)`), run `selection.actions.test.ts`, then `git restore` | **FAIL as expected** (exit 1): 1 failed at `selection.actions.test.ts:341` (`expected 'lasso' to be 'lasso-select'`), 57 passed |
| Reviewer Vitest probe on `P10` | `src/engine/selection/extension.ts:42`: hardcode `ctrl.setFilters({ handwriting: false, typedText: false, images: false })` (ignoring `ctx.device.lassoFilters`), run `selection.actions.test.ts`, then `git restore` | **SURVIVED** (exit 0, 58 passed) — exposed Finding 1 (`not.toEqual` at `selection.actions.test.ts:1179`) |
| Reviewer E2E product mutation | `src/engine/selection/ops.ts:30`: `return kind === 'text' ? true : filters.images;` (`Typed text` filter ignored on lasso close), `npm run build:e2e`, run `chromium-landscape`, then `git restore` + `npm run build:e2e` | **FAIL as expected** (exit 1): 1 failed (`the Typed text switch decides whether one lasso takes the text box…` at `e2e/b3s-lasso-options.spec.ts:271`, expected `{ items: 0, strokes: 1 }`, received `{ items: 1, strokes: 1 }`), 3 passed |

## Findings

### Blocker
None.

### Major
None.

### Minor

1. **`src/engine/selection/selection.actions.test.ts:1179` — negative assertion `.not.toEqual(DEFAULT_LASSO_FILTERS)` in `P10` lets corrupted filter values pass.**
   - **Evidence:** Round 2 updated line 1178 to `t.setFilters({ handwriting: false, typedText: true, images: true })`, which catches `handwriting` forced `true`, while keeping `expect(t.ctrl.filters()).not.toEqual(DEFAULT_LASSO_FILTERS)` on line 1179. Mutating `src/engine/selection/extension.ts:42` to `ctrl.setFilters({ handwriting: false, typedText: false, images: false })` (ignoring `ctx.device.lassoFilters` and clobbering `typedText` and `images` to `false`) still passed all 58 tests (`EXIT=0`), because both `not.toEqual(DEFAULT_LASSO_FILTERS)` and `icon === 'lasso-select'` hold for any non-default triple.
   - **Suggested fix:** Assert exact equality: `expect(t.ctrl.filters()).toEqual({ handwriting: false, typedText: true, images: true });`.

2. **`e2e/b3s-lasso-options.spec.ts:283-284` — post-reload `.toBeVisible()` uses the 5 s default `expect` timeout before awaiting app readiness.**
   - **Evidence:** `playwright.config.ts` sets `timeout: 120_000` without raising `expect.timeout` (5,000 ms default). Per `docs/KNOWN_ISSUES.md:130-132`, WebKit under full-CI load (load 36–51) takes ~5 s to reopen the editor after `page.reload()`, causing 5 s post-reload checks (`editor-core.spec.ts:27`, `:58`) to time out. Line 284 runs `await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible()` before `page.waitForFunction(...)` (`:285`).
   - **Suggested fix:** Call `await waitForAppReady(page);` right after `await page.reload();` (as in `e2e/b2w-boot.spec.ts:138`) and/or pass `{ timeout: 15_000 }` on line 284 before full-CI merge runs.

### Nit

3. **`e2e/b3s-lasso-options.spec.ts:269-289` — does not check the toolbar active-filter state (`03-tool-options.md §2.4`) while toggling `Typed text`.**
   - **Evidence:** `docs/design/screens/03-tool-options.md:50` specifies switching the toolbar Lasso icon to `lasso-select` when any filter is Off (`SelectionSnapshot.filtersActive` -> `EditorScreen.tsx:186` -> `toolbarItems.ts:113-115`). Test 2 already toggles `Typed text` off, back on, and off across a reload, where asserting `filtersActive` (or the changed `<svg>` inside `lassoButton(page)`) would cover that cross-module seam end-to-end at zero extra cost.
   - **Suggested fix:** Assert `(await selectionSnapshot(page)).filtersActive` (or `lassoButton(page).locator('svg')` change) alongside `setFilter` in Test 2.

4. **`docs/notes/B3s-ui.md:331-334` — striking open issue 14 dropped `"the lasso toolbar dot is B3's"` without noting the dot vs. icon-swap distinction.**
   - **Evidence:** Open issue 14 originally noted both `"The Study Tape row is deferred"` and `"the lasso toolbar dot is B3's"`. The replacement text keeps `"The Study Tape row stays deferred"` while dropping the toolbar dot clause, even though `src/app/editor/toolbarItems.ts:113-115` swaps the icon to `lasso-select` without rendering a separate dot on `ToolButton` (`03-tool-options.md:50` mentions `"lasso-select with a tiny active dot"`). *(Out-of-scope observation for D4c/Q2: `toolbarItems.ts` also never sets `expanded` / `aria-expanded` on tool buttons while `ToolOptionsPopover` is open, vs. `docs/design/components.md:49`.)*
   - **Suggested fix:** Record for D4c/V1 whether `lasso-select` alone satisfies `03-tool-options.md:50` or a separate dot is still wanted.

5. **`e2e/b3s-lasso-options.spec.ts:244` — `not.toHaveAttribute('aria-modal', 'true')` instead of `toHaveAttribute('aria-modal', 'false')`.**
   - **Evidence:** `docs/design/components.md:88` and `src/ui/overlays/Popover.tsx:211` explicitly render `aria-modal="false"` on the anchored `Popover`; the negative matcher would also pass if `aria-modal` were omitted.
   - **Suggested fix:** Replace with `await expect(dialog).toHaveAttribute('aria-modal', 'false');`.

## Round 3 confirmation

CONFIRMED (`b2be194..ebb43ae`, 2026-12-08 UTC, Gemini 4 Carbon).

- **Minor 1 (`src/engine/selection/selection.actions.test.ts:1179`):** `P10` now asserts `expect(t.ctrl.filters()).toEqual({ handwriting: false, typedText: true, images: true })`; `DEFAULT_LASSO_FILTERS` remains imported for the other four tests that use it.
- **Minor 2 (`e2e/b3s-lasso-options.spec.ts:300`):** `await waitForAppReady(page);` runs immediately after `await page.reload();` before the canvas visibility and `__nen.editor` checks.
- **Nit 3 (`e2e/b3s-lasso-options.spec.ts:89-93`, `:279`, `:283`, `:289`, `:295`, `:305`):** `expectLassoIcon` checks both `svg.lucide-<icon>` (`1`) and `svg.lucide-<other>` (`0`) on the toolbar Lasso button across seeding (`lasso`), off (`lasso-select`), back on (`lasso`), off again (`lasso-select`), and post-reload (`lasso-select`).
- **Nit 4:** Deferred to `docs/KNOWN_ISSUES.md` by the coordinator.
- **Nit 5 (`e2e/b3s-lasso-options.spec.ts:256`):** Tightened to `await expect(dialog).toHaveAttribute('aria-modal', 'false')`.
- **Nothing weakened:** No existing assertion, wait, or helper was removed or loosened; none of the changes depends on Safari-specific behaviour.

### Round 3 checks run

| Step | Command / Probe | Result |
|---|---|---|
| `P10` all-false probe | `src/engine/selection/extension.ts:42` hardcoded to `ctrl.setFilters({ handwriting: false, typedText: false, images: false })`, run `selection.actions.test.ts`, then `git restore` | **FAIL as expected** (exit 1): 1 failed (`P10` at `selection.actions.test.ts:1179:30`), 57 passed |
| Unit tests (restored) | `npx vitest run src/engine/selection/selection.actions.test.ts --maxWorkers=2` | **PASS** — 58 passed (471 ms) |
| Changed-file checks | `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -V` | **PASS** — Prettier, `eslint --cache`, incremental `tsc` (4 projects) |
| Build + Playwright (`chromium-landscape`) | `nice -n 10 npm run build:e2e && E2E_PORT=5902 E2E_WORKERS=2 timeout 900 npx playwright test e2e/b3s-lasso-options.spec.ts --project=chromium-landscape` | **PASS** — 4 passed (19.3 s) |
