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

Round 2 (at the end of this note) applies the coordinator's rulings on open issues 1, 2, 5 and 6:

- a `TODO(D4c)` on the sheet's dismiss matcher;
- the engine test's fake device now uses the real filter keys, with one mutation per filter check to prove it;
- open issue 14 in `docs/notes/B3s-ui.md` is struck.

Still no product code changed.

Round 3 applies the gemini-4-carbon review (`docs/notes/B3s-lasso-e2e-review.md`): P10 asserts the exact filters,
the reload waits for the app, Test 2 checks the toolbar lasso icon, and the regular-width check asserts
`aria-modal="false"`. Test and note changes only.

## Files

- `e2e/b3s-lasso-options.spec.ts` (new): four tests and their local helpers.
- `docs/notes/B3s-lasso-e2e.md` (new): this note.

No `e2e/support/*.ts` change. The local helpers (`openLassoOptions`, `expectLassoPanel`, `setFilter`, `loopAround`,
`savedDeviceSetting`) serve only this spec. They can move to `e2e/support` if a second spec needs them.

Round 2 also changes `src/engine/selection/selection.actions.test.ts` and `docs/notes/B3s-ui.md`. The round 2 dispatch
names both as exceptions; see Round 2. Round 3 changes the spec, the actions test and this note again; see Round 3.

## What the tests cover

| Task point | Test | What it asserts |
|---|---|---|
| 1. Toolbar to options, panel, 44 pt, axe | `tapping the selected Lasso opens its options: …` | Lasso has `aria-haspopup="dialog"`. The first tap only selects the tool (`aria-pressed="true"`, no dialog). The second tap opens the dialog "Tool options", in its regular-width form (the anchored popover, `aria-modal="false"`; round 3). Inside it: the region "Lasso" with its level-3 heading, the description, and the group "Include in selection" with three switches, in order and named exactly Handwriting, Typed text and Images, all `aria-checked="true"`. Each switch box is ≥ 44×44 pt. The axe helper runs on the whole page with the popover open, in light and then dark. |
| 2. The filter decides the lasso | `the Typed text switch decides whether one lasso takes the text box, …` | Seeds one pen stroke and one typed text box. With Typed text off (tap, then a tap outside to close), one lasso around both gives `strokeIds.length === 1` and `itemIds.length === 0`. With Typed text back on, the same lasso gives 1 and 1 (`selectionSnapshot`, as the b3s E2Es read it). The toolbar Lasso icon is `lasso` after the seeding, `lasso-select` with Typed text off and `lasso` again with it on (round 3). |
| 3. The saved state survives a reload | same test | Turns Typed text off again, a non-default value, and polls until the saved `prefs` row for `selection.lassoFilters` is `{ handwriting: true, typedText: false, images: true }`. Then it reloads, waits for `__nen.ready` (`waitForAppReady`), checks that the toolbar icon is still `lasso-select` (round 3) and reopens the options: Typed text is `aria-checked="false"` and the other two are `true`. A lasso after the reload still takes only the stroke (1 and 0), so the engine follows the saved key too. |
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
   - **Ruled (round 2): the spec stands.** D4c (editor chrome and primitives) fixes it, and the coordinator records
     it in `docs/KNOWN_ISSUES.md` at the merge. Until then the test accepts either label, under a `TODO(D4c)`.
2. **The anchored popover does not trap focus.**
   - `docs/design/components.md` line 88 (Popover) says "focus trapped while keyboard-navigating".
   - `Popover.tsx` passes `trapFocus: false` to `useOverlayBehavior` (line 166), so Tab moves past the last switch and
     out of the popover.
   - As the task asks, the test asserts only what B3's popover does today: focus on open, Escape, and focus return.
     This is for the coordinator to record for Q2 or U1.
   - **Ruled (round 2): the spec stands.** Q2 (the accessibility review) fixes it in the shared `Popover`, and the
     coordinator records it in `docs/KNOWN_ISSUES.md`. The test asserts nothing about it now.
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
   - **Fixed in round 2** (named exception). The fake now uses the real keys, and each filter check fails when its
     filter is ignored (Round 2, item 1).
6. **Open issue 14 in `docs/notes/B3s-ui.md` is closed by this spec once it merges.** **Struck in round 2** on this
   branch (Round 2, item 2).

## Follow-ups

- D4c: give the compact tool-options sheet its Done 44×44 pt button. Then tighten the spec's dismiss matcher to
  `/^Done$/` (the `TODO(D4c)` in the compact test).
- Q2: trap focus in the shared `Popover` while keyboard-navigating. Once it does, the keyboard test can assert that
  Tab stays inside the popover.
- Coordinator: record both in `docs/KNOWN_ISSUES.md` at the merge, as ruled.
- Merge train 3's full CI runs the spec on all three full-suite projects. That includes `webkit-landscape`, which
  was not run here.

## Round 2: rulings, the fake device and open issue 14

- Dispatch `task_26ff86505761`, 2026-12-08, before the gemini-4-carbon review.
- Same branch; one commit on top of `47f901a`.
- No product code changed.
- No E2E rerun: the only change to the spec is a comment.

### Rulings

| Finding | Ruling | Change here |
|---|---|---|
| Open issue 1: the compact sheet shows Close, not Done | The spec stands. 03-tool-options asks for a Done 44 pt button on the compact sheet, and the Sheet primitive's default is an x labelled Close. D4c (editor chrome and primitives) fixes it, and the coordinator records it in `KNOWN_ISSUES` at the merge. | The test still matches `/^(Done\|Close)$/`. A `TODO(D4c)` comment above the matcher names `03-tool-options.md` line 11 (and line 94). It says to tighten the matcher to `/^Done$/` once D4c ships Done. |
| Open issue 2: the anchored popover does not trap focus | The spec stands. `components.md` line 88 asks the anchored Popover to trap focus while keyboard-navigating (`aria-modal="false"`; Escape returns focus to the trigger). Q2 (the accessibility review) fixes it in the shared Popover, and the coordinator records it in `KNOWN_ISSUES`. Assert nothing now. | None. The keyboard test asserts nothing about a focus trap. |
| Open issue 5: the fake device's field names | Fix the fake in `selection.actions.test.ts` (named exception, that file only) with the real keys. Show that each of its two filter checks fails when its filter is ignored. | Item 1. |
| Open issue 6: open issue 14 in B3s-ui | Strike it, with a pointer to this spec and commit (named exception). | Item 2. |

### Item 1: the fake device uses the real filter keys

In `src/engine/selection/selection.actions.test.ts`:

- **The type.** The fake device's `lassoFilters` and the `setFilters` helper now use the engine's own `LassoFilters`
  type (`./state`). A fake with other field names now fails the typecheck (see the type probe below). A two-line
  comment says why.
- **The icon check** (line 340) now sets `{ handwriting: true, typedText: false, images: true }`. Its title is
  "selects the lasso tool through the active-tool API and reflects filters in its icon".
- **P10** (line 1178) now sets `{ handwriting: false, typedText: true, images: true }`. Its title is "constants come
  from the input config and the device filters reach the engine".

**How the mutation check was run:**

- Each mutation is a one-line change to engine code. It ran first against the old fake (before the fix), then
  against the new one.
- Each run covered the whole file: `npx vitest run src/engine/selection/selection.actions.test.ts --maxWorkers=2`.
- Each mutation was then undone by hand. `git diff --quiet` on `state.ts` and `extension.ts` confirmed it, and
  neither file is in the commit.

| Mutation (the filter is ignored) | Old fake (`ink`, `text`) | New fake (real keys) |
|---|---|---|
| None (baseline) | 58 passed | 58 passed |
| A. The icon ignores Typed text. `state.ts` line 193 becomes `const filtersActive = !(filters.handwriting && filters.images);`, dropping `filters.typedText`. | 58 passed: the icon check was vacuous. | **1 failed, 57 passed.** The icon check fails at line 341: `expected 'lasso' to be 'lasso-select'`. |
| B. Handwriting never reaches the engine. `extension.ts` line 42 becomes `ctrl.setFilters({ ...ctx.device.lassoFilters, handwriting: true });`. | 58 passed: P10 was vacuous. | **1 failed, 57 passed.** P10 fails at line 1179: `expected { handwriting: true, …(2) } to not deeply equal { handwriting: true, …(2) }`. |

With the new fake, each mutation fails its own check and nothing else.

**Type probe:**

- The old literal `{ ink: true, text: false, images: true }` went back in at line 340.
- `tsc --noEmit -p tsconfig.app.json` then exited 2 with `selection.actions.test.ts(340,20): error TS2353: Object
  literal may only specify known properties, and 'ink' does not exist in type 'LassoFilters'`.
- The line was restored before the checks below.

### Item 2: open issue 14 in `docs/notes/B3s-ui.md` struck

Issue 14 is now struck through and followed by this text: "Closed: B3's `ToolOptionsPopover` renders the slot, and
`e2e/b3s-lasso-options.spec.ts` (commit `47f901a`, note `docs/notes/B3s-lasso-e2e.md`) opens the lasso options from
the toolbar. The Study Tape row stays deferred."

The last sentence keeps the one part of the issue that is still open. `LassoOptionsPanel.tsx` line 27 says Study Tape
joins when study tape exists.

### Checks run

- Every check ran after `. scripts/env.sh`, on the final files, under `nice -n 10`.
- These were light runs only: no queue, no full CI, no E2E.

| Command | Result |
|---|---|
| `npx vitest run src/engine/selection/selection.actions.test.ts --maxWorkers=2` (final) | 58 passed. The mutation runs are in the item 1 table. |
| `scripts/check-changed.sh -V` (Vitest ran on its own, above) | PASS: Prettier and `eslint --cache` on the two changed code files (Markdown is Prettier-ignored), and incremental `tsc` for ink, worker, app and node. |
| `npm run typecheck` | Exit 0: "All 4 TypeScript projects passed" (ink, worker, app, node; not incremental). |

### Files changed

- `e2e/b3s-lasso-options.spec.ts`: the `TODO(D4c)` comment, three lines in place of one. No test logic changed.
- `src/engine/selection/selection.actions.test.ts` (named exception): the fake device's type, the two `setFilters`
  calls and a two-line comment.
- `docs/notes/B3s-ui.md` (named exception): open issue 14 struck.
- `docs/notes/B3s-lasso-e2e.md`: this section. The outcome, files, open issues and follow-ups now point to it.

## Round 3: the carbon review's minors and nits

- Dispatch `task_f1c9ea1153a5`, 2026-12-08, after the gemini-4-carbon review (`docs/notes/B3s-lasso-e2e-review.md`:
  PASS, 0 blockers, 0 majors, 2 minors, 3 nits).
- Same branch; one commit on top of `b2be194`.
- No product code changed: the spec, the actions test and this note only.

### Review items

| Item | Change here |
|---|---|
| Minor 1: P10 only asserted "not the defaults" | `selection.actions.test.ts` line 1179 now asserts the exact value: `expect(t.ctrl.filters()).toEqual({ handwriting: false, typedText: true, images: true });`. The import of `DEFAULT_LASSO_FILTERS` stays, because lines 1096, 1119, 1237, 1262 and 1263 still use it. |
| Minor 2: no app-ready wait after the reload | Spec line 300: `await waitForAppReady(page);` right after `page.reload()`, as `e2e/b2w-boot.spec.ts` line 138 does. It comes from the existing import of `./support/test.ts`. The canvas check and the `__nen.editor` wait follow it, in the order `openNotebook` uses (`e2e/support/editor.ts`). No timeout changed. |
| Nit 3: Test 2 did not check the toolbar lasso state | A new local helper, `expectLassoIcon(page, icon)` (spec line 89), reads the Lasso button's icon. That is an existing read: lucide-react 1.88.0 gives each svg the class `lucide-<name>` (`shared/src/build/buildLucideIconNode.mjs`; neither icon has aliases). The helper asserts one `svg.lucide-<icon>` and no svg of the other icon inside the button. Test 2 calls it five times: `lasso` after the seeding (line 279), `lasso-select` with Typed text off (283), `lasso` with it back on (289), `lasso-select` when it is off again (295), and `lasso-select` after the reload, before the options reopen (305). The other existing read, `filtersActive` in `__nen.editor.snapshot('selection')`, is not used. The icon is what the user sees, and it already follows that flag (`src/app/editor/toolbarItems.ts` lines 113 to 115). |
| Nit 4 | The coordinator records it in `KNOWN_ISSUES`. Nothing here. |
| Nit 5: the negative `aria-modal` check | Spec line 256 is now `await expect(dialog).toHaveAttribute('aria-modal', 'false');`. The anchored popover renders `aria-modal="false"` (`src/ui/overlays/Popover.tsx` line 211). |

Both icon states showed up in the same passing runs, so the check tells them apart. If the icon stopped following the
filter, one of the five calls would fail. No product mutation was run for the icon; the dispatch did not ask for one.

### The reviewer's probe, repeated

- `src/engine/selection/extension.ts` line 42 was hardcoded to
  `ctrl.setFilters({ handwriting: false, typedText: false, images: false });`.
- The whole actions file then gave **1 failed, 57 passed**. P10 fails at line 1179 with `expected { handwriting:
  false, …(2) } to deeply equal { handwriting: false, …(2) }`; it received `typedText: false` and `images: false`.
  In the review, the same probe survived (58 passed).
- The icon check (line 341) still passes under this probe, as it should, because all filters off also shows
  `lasso-select`. Round 2's mutation A covers that check.
- The line was restored by hand. `git diff --quiet -- src/engine/selection/extension.ts` exited 0, and the file is
  not in the commit. The rerun gave 58 passed.

### Checks run

Every command ran after `. scripts/env.sh`, on the final files. These were light runs only: no queue, no full CI.

| Command | Result |
|---|---|
| `npx vitest run src/engine/selection/selection.actions.test.ts --maxWorkers=2` (after the edit) | 58 passed. |
| the same, with the probe in place | 1 failed (P10, line 1179), 57 passed. |
| the same, after the restore | 58 passed. |
| `scripts/check-changed.sh` (full, with Vitest) | PASS. Prettier and `eslint --cache` on the two changed code files; incremental `tsc` for ink, worker, app and node (node includes `e2e/`); `vitest related`: 1 file, 58 passed. |
| `nice -n 10 npm run build:e2e` | Exit 0 (PWA precache: 245 entries). |
| `E2E_PORT=5902 E2E_WORKERS=2 timeout 900 npx playwright test e2e/b3s-lasso-options.spec.ts --project=chromium-landscape` | **4 passed (17.7 s)**, exit 0. |
| `E2E_PORT=5902 E2E_WORKERS=2 nice -n 10 timeout 900 npx playwright test e2e/b3s-lasso-options.spec.ts --project=webkit-portrait` | **4 passed (1.1 min)**, exit 0. |

### Files changed

- `e2e/b3s-lasso-options.spec.ts`: the `waitForAppReady` import and call, `expectLassoIcon` and its five calls, the
  `aria-modal` assertion, and the header and Test 2 comments.
- `src/engine/selection/selection.actions.test.ts`: line 1179.
- `docs/notes/B3s-lasso-e2e.md`: this section, plus Round 3 pointers in the outcome, the files list and the coverage
  table.
