VERDICT: PASS

# T10b review: Elements popover follow-ups (RC3-3, RC4-1 to RC4-4)

- **Reviewer:** Antigravity (Claude Opus 5.5), Orca task `task_b5826f99c988`, 2026-12-09, 07:15 to 07:55 UTC.
- **Branch:** `Kav-1n/t10b-elements` at `f350ce4`, base `6091088` (main at CP-19). Port 5948, `E2E_WORKERS=2`.
- **Builder commits:**
  - RC3-3 `73dfe5b`, RC4-1 `6dd6c7f`, RC4-2 `bc78824`, RC4-3 `7ef1bfb`, RC4-4 `ec0da4b`.
  - E2E `5ac2d51`, lint fixes `83fe4b2`, hand-off note `f350ce4`.
- **Spec:** the coordinator's dispatch message and `docs/task-specs/_review-template.md`.
- **Result:** 0 blocker, 0 major, 2 minor, 5 nits.
  - All five items are fixed at head in Chromium and WebKit, and my B3e re-check 4 repros no longer reproduce.
  - Issue 1 is older than T10b (base behaves the same). Issue 2 is a test gap.
  - Neither minor blocks merge train 10.

## Light checks and results

All runs used head `f350ce4` (this worktree or a `/tmp` copy of it), started with `. scripts/env.sh`. Vitest ran
with at most two workers and Playwright with `--workers=2` on port 5948, one spec and one project at a time.
WebKit and the mutation loops ran under `nice -n 10`. There was no full CI run and no queued run.

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 (64 s) |
| Lint | `npm run lint` (`eslint . --max-warnings 0`) | exit 0, 0 warnings (301 s) |
| Unit | `npx vitest run src/app/editor/elements src/ui/overlays --maxWorkers=2` | exit 0, 3 files, 39 tests (8 s) |
| Unit, related | `npx vitest related src/ui/overlays/Popover.tsx src/app/editor/elements/ElementsPopover.tsx --run --maxWorkers=2` | exit 0, 150 of 366 test files related, 1756 tests (165 s) |
| Build | `npm run build:e2e` | exit 0 (13 s) |
| E2E | `e2e/b3e-elements.spec.ts`, chromium-landscape | 7 passed (50.8 s) |
| E2E | `e2e/b3e-elements.spec.ts`, webkit-landscape | 7 passed (1.3 m) |
| E2E | `e2e/b3e-elements.spec.ts`, webkit-portrait | 7 passed (1.4 m) |
| E2E | `e2e/b3-toolbar.spec.ts`, chromium-landscape | 7 passed (49.3 s) |
| E2E | `e2e/u2-presets.spec.ts`, chromium-landscape | 4 passed (25.7 s) |
| Probe | my temporary spec (RN5, M5, O5, W5, P5), chromium-landscape, head and base | 5 passed (2.0 m) at head |
| Probe | my temporary spec (RN5, M5, O5), webkit-landscape | 3 passed (2.1 m) |
| Merge check | `vitest run src/app/editor/elements src/ui/overlays src/app/status` on the merge of head and `Kav-1n/t10a-toasts` (`4dc0d78`) | exit 0, 4 files, 52 tests |

- The probe spec was `e2e/zz-t10b-probe.spec.ts`. It is not committed and is deleted from the worktree. A copy is in
  my scratch folder, `~/.gemini/antigravity-cli/brain/5438e852-40ab-4b9d-a4f1-bb9245a0d1c1/scratch/`.
- Every review screenshot is in `.shots/T10b-review/` (100 files). I opened every one, directly or in a contact
  sheet. I also opened the builder's four shots in `.shots/t10b/`.
- The related-test run is the one the builder's `check-changed.sh` cut off at 300 s (`docs/notes/T10b.md:52`). Here
  it finished: all 1756 tests in the 150 test files related to the two changed files passed.

## Re-check repros on the new head

**RC4-1 (rename field at 320 pt, probe RN5; Chromium and WebKit agree unless noted).**

| Case | Field y | Sheet y | Scroller y | Inside both, all hit points | Focused | Toasts |
|---|---|---|---|---|---|---|
| 320×800, card 1 | 730.8–774.8 | 416–776 | 647–775 (scrollTop 8) | yes | yes | 0 |
| 320×800, card 3, WebKit | 731.1–775.1 | 416–776 | 647–775 (scrollTop 118) | yes | yes | 0 |
| 320×800, card 3, Chromium | 712.1–756.1 | 416–776 | 647–775 (scrollTop 137) | yes | yes | 0 |
| 1024×768, cards 1 and 3 | 352–396 | 54–416 | 263–415 | yes | yes | 0 |

- At re-check 4 the field sat at y 749–793 against a Sheet bottom of 776, so the WebKit cut-off is fixed.
- A save toast ("Saved "Element 4" to Elements", with Rename) was showing when I chose Rename…. That was 1.2 s after
  the save in Chromium and 3.8 s in WebKit. No toast showed once the field opened (shots
  `head-*-RN5-toast-before-rename.png` and `head-*-RN5-toast-after-rename.png`).

**RC4-3 (Escape owner and focus, probe RN5, both engines, 320 and 1024).**

- Escape in the field: menu 0, dialog 1, focus on "Options for Element N", name unchanged.
- Enter in the field: the new name is saved and focus moves to "Options for Renamed …". Tab then reaches the next
  card's name button and its "…".
- Escape after a commit and a cancel closes the dialog, so the owner is released after both.
- Closing the Sheet (scrim) or popover (backdrop) mid-rename, then pressing Escape on a freshly opened dialog, closes
  that dialog. So the owner is released on unmount too.

**RC4-2 (card menu after a resize, probe M5, both engines).**

- For 1366×1024→1024×1366, 1180×820→820×1180, 820×1180→1180×820 and 1024×768→700×768, the menu closes (menu 0,
  dialog 1) and focus returns to "Options for Element 3".
- For 1024×768→320×768 and 320×800→1024×768, the Popover and Sheet swap. The menu closes and focus lands on the new
  container's Close button, because the container remounts. I accept that.
- In every case, one tap on "…" reopens the menu next to its trigger, inside the 20 pt band, with every item hit.

**RC4-4 (outside taps, probe O5, both engines, 320, 506 and 1024).**

| Step | Base `6091088` (Chromium) | Head `f350ce4` |
|---|---|---|
| Tap in the dialog outside the menu (Sheet body, Sheet title, popover title) | menu stays open (menu 1) | menu 0, dialog 1, focus "Options for Element N" |
| Menu item "Move later" | works | works: order changes, the menu closes, the dialog stays |
| Tap on the scrim or backdrop | closes everything, focus "More options" | same |
| Tap on another card with the menu open | stamps it and closes the dialog | the same (issue 1) |

**RC3-3 (edge band, probes W5 and P5, Chromium).**

Right gutter of the Elements popover in pt, base → head:

| Viewport width | Opened from More options | Opened from a point at the right edge |
|---|---|---|
| 507 | 65 → 85 | 0 → 20 |
| 600 | 62 → 82 | 0 → 20 |
| 768 | 27 → 47 | 0 → 20 |
| 820, 1024, 1180, 1366 | 27 → 47 | 0 → 20 |

- Resizing with the popover open (1180→320→507, 1366→507, 1180→600) gives a 20 pt gutter (base 0).
- As the builder's note says (`docs/notes/T10b.md:15`), opens anchored on the right move 20 pt left.

Other popovers, base and head boxes (x, y, w, h in pt), identical at all three sizes:

| Popover | 1180×820 | 820×1180 | 320×800 (Sheet) |
|---|---|---|---|
| Pen options | 97, 76, 320, 492 | 20, 76, 320, 690 | 20, 416, 280, 360 |
| Colour picker | 97, 76, 320, 492 | 20, 76, 320, 708 | 20, 416, 280, 360 |
| Highlighter options | 141, 76, 320, 492 | 20, 76, 320, 501.1 | not shot |
| Toolbar dock | 835, 76, 320, 292.2 | 475, 76, 320, 292.2 | 20, 416, 280, 360 |
| More menu (ContextMenu, control) | 911, 87, 242, 1013.4 | 551, 110, 242, 1189.4 | 48, 517, 224, 1497.4 |
| Elements, base → head | x 813 → 793 (w 340) | x 453 → 433 (w 340) | 20, 416, 280, 360 (unchanged) |

- 13 of the 14 non-Elements shot pairs are byte-identical (`cmp`).
- The 14th, 320 toolbar dock, differs only because a coach tip ("Tip: Tap Switch back to previous tool…") is
  showing in the head shot. Its box is identical.

## Issues

### 1. minor: the tap that closes the card menu also does what it lands on (older than T10b)

- **Where:** `src/app/editor/elements/ElementsPopover.tsx:302-325` (the RC4-4 listener), the card's `onClick` at
  `:655-659`, and `handleStamp` at `:380-392`.
- **What is wrong:** with a card menu open, a tap on another card closes the menu, stamps that element on the page
  and closes the whole popover or Sheet. `ev.preventDefault()` on `pointerdown` (`:312-314`) stops the focus move,
  but not the `click`. The click reaches the card, whose `onClick` calls `handleStamp`, which calls
  `closeElementsPopover()`. Any other control in the dialog (Close, the colour switch, Save selection) also acts on
  the tap that closes the menu.
- **Evidence:**
  - Probe O5 at 320, 506 and 1024, in Chromium and WebKit: "tap on another card (Element 2) with the menu open:
    strokes 1 -> 2, menu 0, dialog 0, focus More options".
  - Shots `head-{chromium,webkit}-O5-{320,506,1024}-after-card-tap.png` show the stamped element selected on the
    page and no Elements dialog.
  - Base does the same (`base-chromium-O5-320-after-card-tap.png` and `base-chromium-O5-506-after-card-tap.png`).
    So T10b did not cause it, but RC4-4 is the change that makes a tap outside the menu the normal way to close it.
  - Cards fill most of the Sheet at 320 and 506 pt, which makes the grid the likeliest place for that tap. The stamp
    can be undone.
- **Suggested fix:**
  - When the `pointerdown` is inside the dialog and closes the menu, ignore the next `click` once. Use a one-shot,
    capture-phase `click` listener on `document` that calls `preventDefault()` and `stopPropagation()`. Clear it
    on `pointercancel` or the next `pointerdown`.
  - That matches how iPadOS context menus close: the closing tap does nothing else (**unverified**, from memory, no
    source found).
  - Add an E2E step: tap another card with the menu open, then expect menu 0, dialog 1 and an unchanged stroke count.
  - This can be its own follow-up and need not hold T10b.

### 2. minor: the RC4-1 E2E does not reproduce the WebKit bug, so it does not guard the scroll fix

- **Where:** `e2e/b3e-elements.spec.ts:917-948`, against `ElementsPopover.tsx:246-248`.
- **What is wrong:** with the `input.scrollIntoView(...)` call removed (mutation M07), the builder's T10b test still
  passes on webkit-landscape (1 passed, 16.0 s). Only the unit test guards the WebKit half of RC4-1
  (`src/app/editor/elements/elements.test.tsx:950`), and that test only checks that a mocked `scrollIntoView` is
  called.
- **Evidence:**
  - Same M07 build, my probe RN5 on webkit-landscape at 320×800:
    - Card 1's field is at y 748.8–792.8 against a Sheet bottom of 776: the re-check 4 cut-off, 17 pt hidden.
    - Card 3's field is at y 809.1–853.1, so it is wholly out of sight, and its centre does not hit-test.
  - Shots `M07-webkit-RN5-320-card0.png` (the field is cut in half) and `M07-webkit-RN5-320-card2.png` (no field
    visible).
  - At head the same probe finds both fields inside the Sheet.
  - I have not found why the builder's flow does not reproduce it. The flows differ: the builder seeds two elements
    (`:873-876`) and enters the Sheet by resizing from 768 pt; my probe seeds three and opens the Sheet at 320 pt.
- **Suggested fix:**
  - Use the probe's flow: seed three elements, open Elements fresh at 320×800 and rename the first card and the last.
  - Hit-test the field's centre and both bottom corners with `elementFromPoint`. Compare the field with the
    scroller's box, not only the dialog's.
  - Check that the test fails on webkit-landscape without the `scrollIntoView` call.

### 3. nit: at 320 pt the rename field ends flush with the scroller, so the bottom of its focus ring is cut off

- **Where:** `ElementsPopover.tsx:246-248` (`block: 'nearest'`), with the ring in
  `src/app/editor/elements/ElementsPopover.module.css:204-206` (2 pt outline plus a 1 pt offset).
- **What is wrong:**
  - `nearest` lines up the field's border box with the scroller's bottom edge: field bottom 774.8 (card 1) and 775.1
    (card 3, WebKit), against a scroller bottom of 775.
  - So the 3 pt ring below the field and its lower rounded corners are cut off in both engines.
  - The builder's note says "focus ring visible" (`docs/notes/T10b.md:48`).
- **Evidence:** crops `crop-wk-320-card2.png` and `crop-cr-320-card0.png` (from the head RN5 shots).
  `crop-builder-wk-320.png` shows the same in the builder's own `webkit-landscape-t10b-rename-320-light.png`.
- **Suggested fix:**
  - Add `scroll-margin-block: 4px` to `.renameInput` so `scrollIntoView` leaves room for the ring.
  - That is a CSS change in a file D4c owns, so do it in D4c or with D4c's OK.
  - Scrolling the card into view instead does not work: the card is about as tall as the 128 pt scroller.

### 4. nit: no test can see `trigger.focus()` in the RC4-4 listener, and only E2E guards `preventDefault`

- **Where:** `ElementsPopover.tsx:317-319` and `:312-314`.
- **What is wrong:**
  - Removing `trigger.focus()` (M16) passes the unit tests, the builder's E2E and my O5 probe on Chromium. Focus
    still returns to "…", through ContextMenu's overlay-stack restore.
  - Removing `ev.preventDefault()` (M17) passes all 17 Elements unit tests. Only the E2E catches it
    (`e2e/b3e-elements.spec.ts:904`, `toBeFocused`). Without it, my probe finds focus on the dialog container (the
    focused element's text starts "ElementsOriginal colorAc…"), not on "…".
- **Suggested fix:**
  - Either drop `trigger.focus()` or comment why it stays (for example, for touch on iPadOS, **unverified**).
  - Add a unit assertion that the outside `pointerdown` is `defaultPrevented`.

### 5. nit: the measured-width path in `Popover` duplicates `width={340}`, is untested and reads layout on every render

- **Where:** `src/ui/overlays/Popover.tsx:178-190` and `:206`, with `ElementsPopover.tsx:589`.
- **What is wrong:**
  - Elements is the only caller wider than 320 pt, and either mechanism alone gives it 340.
    - With `width={340}` removed (M02), all 37 tests pass, because the measured path covers it.
    - With the measured width ignored (M04), all 37 pass, because the prop covers it and jsdom measures 0 anyway.
  - Non-compact popovers start at 507 pt. There `.popover`'s width,
    `min(320px, calc(100vw - (2 * var(--size-edge-band))))`, is always 320 (`src/ui/overlays/Overlays.module.css:116`).
    So no current caller needs the measurement.
  - The layout effect now calls `getBoundingClientRect()` on every render of every open non-compact popover,
    because `children` is in its deps. Base only read layout for popovers with a named side.
  - An example would be each slider change in `src/app/editor/tools/ui/ToolOptionsPopover.tsx:195-208`. How
    often that re-renders the popover is **unverified**.
- **Suggested fix:** keep one mechanism. Either drop the measurement and pin `width={340}` with a test that renders
  `ElementsPopover` at 507 pt, or measure only on open and on resize and test it with a stubbed
  `getBoundingClientRect`.

### 6. nit: gaps in the T10b E2E (`e2e/b3e-elements.spec.ts:859-973`)

- **Widths:** RC4-4's outside tap runs at 1024 pt only (`:896-904`). RC4-4 names 320 and 506, where the open menu
  covered Close. My O5 probe covers 320 and 506.
- **Toast check:** `toHaveCount(0)` on the toast (`:926`) can pass without proving anything, because the test does
  not show that a toast was up just before Rename…. The builder's 507 pt shot still shows the save toast earlier in
  the test. The unit test (M05 and M06 are caught) and my probe (1 toast before, 0 after) do prove the dismissal.
- **One test for five items:** the order is RC3-3, RC4-4, RC4-2, then RC4-1 with RC4-3. A failure early on hides
  the later sections.
- **Unmount:** no test covers the Escape owner's release on unmount (closing the Sheet mid-rename). My probe does.
- **RC4-2 switch close:** the close on a Popover/Sheet switch (`ElementsPopover.tsx:282-288`) is caught by the unit
  test only. In a browser the resize listener closes the menu first (M10 passes the E2E). That is fine as a backup.

### 7. nit: the builder's revert proof is cumulative and unit-only

- **Where:** `docs/notes/T10b.md:37-43`.
- **What is wrong:**
  - RC4-1 was reverted to `73dfe5b`, RC4-2 to `6dd6c7f` and RC4-3 to `bc78824`. So each revert also removed every
    later fix and the lint commit.
  - That proves each test fails without its fix and every later one, not without its own fix alone.
  - There is no E2E revert proof.
- **Evidence:** my reverts and mutations, one fix at a time (M01 to M17 below), confirm that each unit test catches
  its own fix.
- **Suggested fix:** none needed now. Next time, revert one fix at a time and run the E2E once against each revert.

## Mutation table

- **Unit runs:** Vitest `--maxWorkers=1` in a `/tmp` copy of head. M00 to M04 ran `elements.test.tsx` and
  `overlays.test.tsx` (37 tests). M05 to M17 ran `elements.test.tsx` (17 tests).
- **E2E runs:** each rebuilt `dist-e2e` in the copy, then ran the builder's T10b test (`--grep T10b`) and, where
  listed, my probe.
- **Line numbers** refer to head.

| ID | Mutation (head file:line) | Unit tests | E2E and probe | Result |
|---|---|---|---|---|
| M00 | none (control) | 37/37 pass | all passed (light checks) | control |
| M01 | RC3-3: `Popover.tsx` reverted to base | fails: RC3-3 test (`overlays.test.tsx:819`) | not run | caught |
| M02 | RC3-3: `width={340}` removed (`ElementsPopover.tsx:589`) | 37/37 pass | not run | survives (issue 5) |
| M03 | RC3-3: clamp width forced to 320 (`Popover.tsx:212`) | fails: RC3-3 test | not run | caught |
| M04 | RC3-3: measured width ignored (`Popover.tsx:206`) | 37/37 pass | not run | survives (issue 5) |
| M05 | RC4-1 reverted (`ElementsPopover.tsx:236-249`) | fails: RC4-1 test (`elements.test.tsx:950`) | not run | caught |
| M06 | RC4-1: `dismissSaveToast` calls removed (`:237-240`) | fails: RC4-1 test | not run | caught |
| M07 | RC4-1: `scrollIntoView` removed (`:246-248`) | fails: RC4-1 test | T10b test passes, webkit-landscape (16.0 s); probe RN5 WebKit: field cut off or hidden | unit caught, E2E survives (issue 2) |
| M08 | RC4-2 reverted (`:280-298`) | fails: RC4-2 test (`:1014`) | not run | caught |
| M09 | RC4-2: resize listener removed (`:289-298`) | fails: RC4-2 test | not run | caught |
| M10 | RC4-2: close on Popover/Sheet switch removed (`:285-287`) | fails: RC4-2 test | T10b test passes, chromium-landscape (9.0 s) | unit caught; E2E survives because the resize listener closes the menu (fine) |
| M11 | RC4-3 reverted (`:255-260` and the Enter/Escape focus return) | fails: RC4-3 test (`:1057`) | not run | caught |
| M12 | RC4-3: Escape owner never released (`:259`) | fails: RC4-3 test | not run | caught |
| M13 | RC4-3: Escape owner never registered (`:257-260`) | fails: RC4-3 test | not run | caught |
| M14 | RC4-3: `focusCardOptions` made a no-op (`:394-399`) | fails: RC4-3 test | not run | caught |
| M15 | RC4-4 reverted: listener never added (`:302-325`) | fails: RC4-4 test (`:1122`) | not run | caught |
| M16 | RC4-4: `trigger.focus()` removed (`:317-319`) | 17/17 pass | T10b test passes (10.9 s); probe O5: focus still on "…" at 320, 506, 1024 | survives (issue 4) |
| M17 | RC4-4: `ev.preventDefault()` removed (`:312-314`) | 17/17 pass | T10b test fails at `e2e/b3e-elements.spec.ts:904`; probe O5: focus on the dialog container | E2E caught, unit survives (issue 4) |

The builder's per-item mutation proofs are reviewed under issue 7.

## Checked and fine

- **Scope:** `git diff --name-only 6091088...HEAD` lists exactly the six allowed files: `docs/notes/T10b.md`,
  `e2e/b3e-elements.spec.ts`, `ElementsPopover.tsx`, `elements.test.tsx`, `Popover.tsx` and `overlays.test.tsx`.
  Every commit has a clear conventional message.
- **CSS:** no CSS changed. `ElementsPopover.module.css`, `Overlays.module.css`, `ContextMenu.tsx`, `ToastPill.tsx`
  and the toast store are unchanged.
- **RC4-1 toasts:** dismissed only through the existing `dismissSaveToast` (`src/app/editor/elements/store.ts:39-51`,
  registered for each save toast at `src/app/editor/elements/extension.ts:289`). It runs for every element and for the
  one being renamed (`ElementsPopover.tsx:237-240`). The rAF is cancelled on cleanup (`:250-252`).
- **RC4-3:**
  - The Escape owner is registered only while the field is open and released by the effect cleanup (`:257-260`), so
    it is released on commit, cancel and unmount.
  - Focus returns to "…" through `focusCardOptions` (`:394-399`). The `renameHandledRef` guard stops the blur that
    follows from committing twice or saving a cancelled draft.
- **RC4-2:**
  - The `prevCompact` state-during-render pattern (`:282-288`) is the React-documented way to reset state on a prop
    change (https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes).
  - The resize listener exists only while a menu is open (`:289-298`).
- **RC4-4:**
  - The listener runs in the capture phase and only while a menu is open. It ignores taps inside the menu and on the
    menu's own "…" (`:307-309`), so "…" still toggles in one tap.
  - The scrim and backdrop still close the dialog.
  - At 320 and 506 the open menu still covers the Sheet's Close, but a tap anywhere outside it, or Escape, now closes
    it first. I count RC4-4's second half as resolved that way.
- **RC3-3:** Elements keeps the 20 pt band at every width I tried, and the other popovers are unchanged (tables
  above). The builder's audit of the 12 `Popover` callers matches `grep -rn "<Popover\b" src`.
- **Merge-tree** (`git merge-tree --write-tree HEAD Kav-1n/<branch>`, run at 07:43 UTC):

| Branch | Head | Result |
|---|---|---|
| `q3-faults` | `e6bee1e` | conflict in `docs/KNOWN_ISSUES.md`; it was there before T10b (same conflict against `6091088`); T10b does not touch that file |
| `d4a-tokens` | `dafdd55` | clean |
| `t9a-anothertab` | `dde945b` | clean |
| `t10a-toasts` | `4dc0d78` | clean; both edit `src/ui/overlays/overlays.test.tsx`, in separate hunks; merged tree's unit tests pass (above) |
| `t10c-tests` | `6365784` | clean |
| `d4b-library` | `d897c0b` | clean |
| `d4c-editor` | `dc1239b` | clean; no shared files |

## Unverified

- **Touch on a real iPad:**
  - Whether `preventDefault()` on a touch `pointerdown` in iPadOS Safari keeps focus on "…".
  - Whether the closing tap reaches the card under it, as it does for Playwright's mouse.
- **Resizes on a device:** rotation, Split View and Stage Manager. The probes only call `setViewportSize`.
- **Safari toolbar:** whether iPadOS Safari fires `resize` when its toolbar collapses, which would close an open card
  menu unexpectedly. An installed PWA has no toolbar.
- **Keyboard:** whether the on-screen keyboard covers the rename field at 320 pt, since the Sheet sits at the bottom.
- **VoiceOver:** what it announces, and the focus order after the menu closes.
- **Other toasts:** RC4-1 dismisses only save toasts.
  - Coach tips and import summaries stay. In my 320 pt runs a coach tip sat at about y 540–595, above the field.
  - No test puts one of those over the field.
- **iPadOS behaviour:** that the tap closing a context menu does nothing else (issue 1) is from memory.
- **M16:** run on Chromium only.

## The builder's note: deviations and deliverables

- **RC4-2, close instead of re-anchor** (`docs/notes/T10b.md:19`): I agree. It is simpler and cannot leave the menu
  behind a new scrim. After a resize, the next tap on "…" opens the menu next to its trigger (M5).
- **"11 callers unchanged … byte-identical"** (`:14`): confirmed by the boxes and shots above.
- **The 20 pt left shift** when the clamp engages and for opens anchored on the right (`:15`): confirmed by W5.
- **Mutation proof** (`:37-43`): cumulative, not per fix (issue 7).
- **"focus ring visible"** (`:48`): not quite; the bottom of the ring is cut off (issue 3).
- **"Open issues: None"** (`:64-66`): should list the closing tap that goes through (issue 1, older than T10b) and
  the cut-off ring.
- **Checks** (`:52`): `check-changed.sh` timed out in `vitest related` after 300 s. The builder then ran the targeted
  tests instead. My related run finished, and all 1756 tests in its 150 files passed (light checks).
- **Deliverables:** none missing. The fixes, unit tests, E2E, shots and note are all there. The E2E gaps are listed
  under issues 2 and 6.
- **KNOWN_ISSUES:** the five lines the note proposes to close (`:68-81`) match `docs/KNOWN_ISSUES.md:671-680`.
  RC3-3 and RC4-1 to RC4-4 can close. I suggest adding issue 1 (and issue 2, if it is not fixed in this train) as
  new lines.
