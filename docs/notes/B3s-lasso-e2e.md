# B3s-lasso-e2e — lasso options from the toolbar: hand-off note

Branch `Kav-1n/b3s-lasso-e2e`, from integration `Kav1n/feat-notenoughnotes-ipad-app` at `1d6470d` (CP-13). Task: the
E2E that B3s-fix2 ruling 6 owes (`docs/task-specs/reviews/B3s-fix2.md`, ruling 6, last bullet; open issue 14 in
`docs/notes/B3s-ui.md`). B3 and B3s merged together in merge train 1 (`1b34f28`), so this task writes it. Builder:
Antigravity worker. Date: 2026-12-08.

## Outcome

`e2e/b3s-lasso-options.spec.ts` opens the lasso options from the toolbar the way a user does and covers the five
points of the task. It passes **12 of 12 runs on chromium-landscape and 12 of 12 on webkit-portrait** (4 tests ×
`--repeat-each=3`, `retries: 0`). It found no product bug in the lasso panel, the engine's lasso filters or B3's
popover host. It records two design deviations in U1's overlays (open issues 1 and 2) and does not assert them. It
also found that an engine unit test checks the filters with the wrong field names (open issue 5, test-only).
Only the two allowed files are new. No `e2e/support` helper was added, and no product code changed. No push, no
merge.

## Files

- `e2e/b3s-lasso-options.spec.ts` (new): four tests and their local helpers.
- `docs/notes/B3s-lasso-e2e.md` (new): this note.

No `e2e/support/*.ts` change. The local helpers (`openLassoOptions`, `expectLassoPanel`, `setFilter`, `loopAround`,
`savedDeviceSetting`) serve only this spec. They can move to `e2e/support` if a second spec needs them.

## What the tests cover

| Task point | Test | What it asserts |
|---|---|---|
| 1. Toolbar to options, panel, 44 pt, axe | `tapping the selected Lasso opens its options: …` | Lasso has `aria-haspopup="dialog"`. The first tap only selects the tool (`aria-pressed="true"`, no dialog). The second tap opens the dialog "Tool options", in its regular-width form (not `aria-modal="true"`). Inside it: the region "Lasso" with its level-3 heading, the description, and the group "Include in selection" with three switches, in order and named exactly Handwriting, Typed text and Images, all `aria-checked="true"`. Each switch box is ≥ 44×44 pt. The axe helper runs on the whole page with the popover open, in light and then dark. |
| 2. The filter decides the lasso | `the Typed text switch decides whether one lasso takes the text box, …` | Seeds one pen stroke and one typed text box. With Typed text off (tap, then a tap outside to close), one lasso around both gives `strokeIds.length === 1` and `itemIds.length === 0`. With Typed text back on, the same lasso gives 1 and 1 (`selectionSnapshot`, as the b3s E2Es read it). |
| 3. The saved state survives a reload | same test | Turns Typed text off again, a non-default value, and polls until the saved `prefs` row for `selection.lassoFilters` is `{ handwriting: true, typedText: false, images: true }`. Then it reloads and reopens the options: Typed text is `aria-checked="false"` and the other two are `true`. A lasso after the reload still takes only the stroke (1 and 0), so the engine follows the saved key too. |
| 4. Compact width shows the sheet | `at a compact width (375 pt) the options open as the bottom sheet with the same panel` | At 375×812 the same dialog "Tool options" is `aria-modal="true"`. It is docked at the bottom (its bottom edge within 2 × 24 pt of the viewport bottom), stays in the lower half (medium detent), and spans the width between the 20 pt edge bands. It shows the same panel with 44 pt switches. Axe runs in light and dark. The sheet's dismiss button (Done or Close, see open issue 1) is ≥ 44×44 pt and closes the sheet when tapped. |
| 5. Keyboard | `keyboard: Tab reaches each switch, Space toggles it, Escape closes and returns focus to Lasso` | Focus Lasso, then Enter opens the popover. The popover focuses its first switch (B3's existing behaviour), and Tab moves to Typed text and then Images. Space turns each switch off and back on. Shift+Tab goes back to Typed text and then Handwriting. Escape closes the popover, focus returns to Lasso, and the lasso stays the active tool. No focus trap is asserted (open issue 2). |

## Commands and results

All runs used `. scripts/env.sh` first, E2E port 5902, `nice -n 10` and `--workers=2`. These were light runs (no
queue, no full CI), as the task asks.

| Command | Result |
|---|---|
| `scripts/check-changed.sh -V` (first) | FAIL, Prettier only: ESLint and the four `tsc` projects were clean. Fixed with `npx prettier --write`. |
| `scripts/check-changed.sh -V` (last, on the final file) | PASS: Prettier, `eslint --cache`, `tsc --incremental` for ink, worker, app and node. |
| `npm run build:e2e` | exit 0 (PWA precache: 245 entries). Spec files are not part of the build, so it was not rebuilt. |
| Debug, `--project=chromium-landscape` | 3 passed, 1 failed. The compact test expected the sheet flush with the bottom edge; it floats 24 pt above it (`--size-bottom-safe-min`). This was a wrong test assumption, not a product bug. The check now asserts "docked at the bottom" and passes. |
| Debug, `--project=webkit-portrait` | 4 passed (48.5 s). |
| `E2E_PORT=5902 nice -n 10 npx playwright test e2e/b3s-lasso-options.spec.ts --workers=2 --repeat-each=3 --project=chromium-landscape` | **12 passed (1.2 min)**, exit 0, no retries. |
| the same with `--project=webkit-portrait` | **12 passed (2.0 min)**, exit 0, no retries. |

## Decisions

1. **Real input only.**
   - Buttons and switches get touch taps (`locator.tap()`), and the tap outside the popover is
     `page.touchscreen.tap()`; all full-suite projects have `hasTouch`.
   - The stroke and every lasso path are Apple Pencil input (`drawPenStroke`, synthetic mode, valid in both engines).
   - The text box text and the whole keyboard test use the keyboard.
   - No action is invoked from script. `b3s-selection.spec.ts` picks the lasso with `invokeAction`; this spec taps
     the toolbar button.
2. **Seeding through existing helpers only:** `openEditor`, `drawPenStroke`, then `selectTextTool`, `insertBoxAt` and
   the keyboard for the text box. No new hook.
3. **Waiting for the saved filters before the reload.**
   - `device.set` updates memory at once and writes the IndexedDB `prefs` row afterwards, so a bare reload could race
     the write.
   - The spec polls the row, read-only, through `indexedDB` in `page.evaluate`. This is deterministic and also proves
     what is saved.
   - It hard-codes the database name `notenoughnotes` (`DB_NAME`, `src/storage/types.ts`) and the store name
     `prefs`. It never writes.
4. **Compact width from `page.setViewportSize({ width: 375, height: 812 })`.** This is the same width and call as B3's
   own compact check in `b3-toolbar.spec.ts`. No full-suite project is compact: `webkit-split` is 507 pt, which is not
   compact, and `webkit-slim` (320 pt) runs only `@layout` tests. The test is not tagged `@layout`, so it adds no CI
   runs.
5. **The lasso loop is built from measured geometry:** the union of the stroke's points and the committed text box's
   bounding box, with 48 pt on every side. After the reload it is measured again. A 48 pt margin keeps the loop's
   start clear of the selection box's handles.
6. **The tap outside** lands near the bottom of the viewport, far from the popover anchored at the toolbar. B3's
   transparent popover backdrop takes it, and the canvas never sees it.
7. **Axe:** the existing whole-page helper `expectNoAxeViolations`, run with the popover or sheet open, in light and
   then dark.
8. **The keyboard test opens the popover with Enter on the focused Lasso button.** The button that had focus at open
   time is where Escape returns focus. WebKit, like Safari, does not focus a button on a click or tap, so opening
   with a tap could leave nothing to return to.
9. **The sheet's dismiss button is matched as `/^(Done|Close)$/`.** The spec covers the lasso panel. The sheet's
   trailing action belongs to U1, and the design asks for Done while the UI shows Close (open issue 1). Whichever label
   ships, the test checks that the button is ≥ 44×44 pt and closes the sheet. It does not lock in the deviation.

## Open issues

1. **The compact tool-options sheet shows Close, not Done.**
   - `docs/design/screens/03-tool-options.md` asks for a "`Done` `44×44`" button in the compact sheet (line 11, and
     line 94: "sticky header (`Pen Options` + `Done` `44×44 pt`)").
   - The header comment of `src/app/editor/tools/ui/ToolOptionsPopover.tsx` (line 4) also says "bottom `Sheet` at
     compact < 507 pt with Done".
   - U1's `Popover` renders `<Sheet>` with no `trailingAction` (`src/ui/overlays/Popover.tsx` lines 186–191), so the
     sheet shows its default `IconButton` "Close" (`x` icon).
   - The Close button works, is labelled and is 44×44, so this is a design mismatch, not a broken control. It applies
     to every tool's compact sheet, not only the lasso's.
   - Owner: U1 or B3. The compact branch of `Popover` could pass a Done trailing action, or the design could accept
     Close. It is outside this task's allowed paths and was not changed.
2. **The anchored popover does not trap focus.**
   - `docs/design/components.md` line 88 (Popover) says "focus trapped while keyboard-navigating".
   - `Popover.tsx` passes `trapFocus: false` to `useOverlayBehavior` (line 166), so Tab moves past the last switch and
     out of the popover.
   - As the task asks, the test asserts only what B3's popover does today: focus on open, Escape, and focus return.
     This is for the coordinator to record for Q2 or U1.
3. **Observed and not asserted beyond "docked at the bottom": the compact sheet's shape differs from 03-tool-options.**
   - The sheet floats 24 pt above the bottom edge (`--size-bottom-safe-min`) with 20 pt side bands and all four
     corners rounded.
   - The medium detent caps it at 45vh.
   - 03-tool-options describes top-corner radius (§1, line 11) and a 78vh cap with a sticky header (§4, line 94).
   - This is U1's `Sheet`; the note is for information only.
4. **Behaviour is tested only for Typed text.** The Handwriting and Images switches are checked for rendering, saving
   and the keyboard, not for their effect on a lasso. Images cannot be tested until image items exist (B7).
   - The engine's unit tests cover the Handwriting filter in `lassoHits` (`src/engine/selection/selection.test.ts`,
     line 125).
   - The panel's component test covers reading and saving the key (`LassoOptionsPanel.test.tsx`).
   - No unit test covers the Typed text filter's effect; this E2E is its only coverage.
5. **The engine's fake device uses the wrong filter field names (test-only finding, outside this task's paths).**
   - In `src/engine/selection/selection.actions.test.ts` (lines 205 and 211), the fake device's `lassoFilters` is
     `{ ink, text, images }`. The engine type (`src/engine/types.ts`, line 641) and the device key both use
     `{ handwriting, typedText, images }`.
   - The two tests that set filters (lines 338 and 1176) pass only because the missing fields are `undefined`, which
     reads as "off". They would still pass if the engine ignored the Typed text filter.
   - The real wiring is right: this E2E proves Typed text off removes the text box from a lasso, in both engines.
   - Owner: B3s. Rename the fake's fields so those tests check what they claim.
6. **Open issue 14 in `docs/notes/B3s-ui.md` is closed by this spec once it merges** (for the coordinator to strike).

## Follow-ups

- Coordinator: rule on Done against Close (open issue 1) and on the popover focus trap (open issue 2). If Done ships,
  this spec keeps passing.
- B3s: rename the fake device's filter fields in `selection.actions.test.ts` (open issue 5).
- Merge train 3's full CI runs the spec on all three full-suite projects (it also runs on `webkit-landscape`, which
  was not run here).
