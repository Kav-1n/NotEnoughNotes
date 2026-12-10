VERDICT: PASS (Q2b fix round re-check)

# Q2-review — Independent review of Q2 (WCAG 2.2 AA audit and remediation)

- **Q2b fix round re-check** (head `f9d78b7`): PASS, with 0 blockers, 0 majors, 1 minor and 3 nits. See "Q2b fix
  round re-check" at the end of this file.
- **Q2b review** (head `1b64a66`): FIX NEEDED, with 1 blocker, 0 majors, 4 minors and 6 nits. See "Q2b review" near
  the end of this file.
- **Round A re-review** (head `3246f74`): FIX NEEDED, with 0 blockers, 1 major, 2 minors and 6 nits. See
  "Round A re-review" after the first review.
- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). The builder was gemini-4-neon. Date: 2026-12-09 (UTC).
- **Change:** branch `Kav-1n/q2-a11y`, head `d9ee692`, reviewed as `git diff 8cb83a9...HEAD`: 43 files, +2,189/−104.
  First-parent history, 16 commits:
  - Stage 1, on `e2bfce9`: `a0ea34f` skips, `f0e6d6d` overlays, `3776c1f` TagChip, pill, PageNavigator and
    CropOverlay, `8ebaae7` audit, helper and Elements popover, `1049c90` note;
  - Stage 2 part 1, before the merge (allowed by `reply-Q2-stage1.md`): `79de1ec`, `cc96f14`, `ede438f`, `4f76672`,
    `6cb2a79`, `5e42c9c`, `5acb3e8`;
  - `6b0e6a3`, the merge of `Kav-1n/train-12` at `8cb83a9`;
  - Stage 2 part 2: `149953d` Settings padding, `a1495bf` WebKit settle, `d9ee692` note.
- **Contract:**
  - `docs/task-specs/Q2.md` with rulings R1–R4;
  - the brief, `/tmp/coordmsg/train12/brief-build-Q2.md`, as amended by `reply-Q2-stage1.md`, `reply-Q2-part1.md`
    and `handoff-Q2-merge.md`;
  - the coordinator's review message and `docs/task-specs/_review-template.md`;
  - the builder's note, `docs/notes/Q2.md`.
- **`npm run ci`:** not run. The brief drops pre-review CI because train 12's full CI is the gate.
  - My one queued run (ticket 41) covered ten existing specs that exercise the changed overlays, toolbar and
    navigator, on `chromium-landscape`: **103 tests, 98 passed, 5 failed** (6.1 min).
  - Everything else ran directly, one spec per command, under `nice -n 10` and `timeout`, on port 5896.
  - Mutations and reverts ran in `/tmp` copies (`git archive` plus `cp -al` of `node_modules`). I deleted them at the
    end.
- **Evidence kept**, in the gitignored `.shots/Q2-review/`:
  - screenshots: `pen-types-light.png`, `pen-types-dark.png`, `settings-320-dark-general-head.png` and
    `settings-320-dark-general-base-css.png`;
  - `pnfix-experiment.diff`, the diff of issue 1's validated experiment (fixes 1–3 only).

## Summary

**FIX NEEDED: 1 blocker, 5 majors, 4 minors and 8 nits.**

- **Train 12's CI would go red.** Q2 breaks seven existing E2E cases in four specs: five in my queued run and two
  more in `b3s-anatomy`. The five failed again on a direct rerun, and the two `b3s-anatomy` cases failed on their
  direct run. Each case passes once one Q2 change is reverted.
  - The PageNavigator change (KNOWN_ISSUES :221 and :226) breaks `b4-pages` R1 and R12. This is a real behaviour
    regression, and neither fix has a regression test (issue 1).
  - Removing ContextMenu's outer region breaks `d4c-editor` SEL-1, both `b3s-anatomy` :401 cases and `u1` F4. Once
    the locators are fixed, `b3s-anatomy` still fails on a shipped axe `region` violation in the canvas context menu
    (issue 2).
  - The pill's new accessible name breaks a stale locator in `b4-pages` :126 (issue 3).
- **The audit can fail, but it has three holes.**
  - Of eight valid mutations, five turn it red and one more turns red once the walk's cap is raised.
  - A removed focus ring stays green, because the audit has no `:focus-visible` check (issue 4).
  - A fixed bar stays green when it has `pointer-events: none`. A bar over Settings stays green because the Settings
    walk checks one stop, the skip link. A bar over the Library cards stays green because the cards come after the
    walk's cap (issue 5).
- **Deliverable 2 is about a third done.**
  - The audit sweeps the Library routes, the editor's resting chrome with five overlays, and Settings.
  - Most of the list is not swept: cold boot, SafetyBanner, list view, empty state, Trash dialogs, the canvas menu,
    the selection bar, PDF, audio, search, sync and ONB-1. The note does not say so (issue 6).
- **The fixes themselves are good and mostly proven.**
  - I reverted each fix alone in a copy: 12 of the 14 product fixes have a test that fails without them. The two
    without are the PageNavigator fixes and the empty Elements scroller.
  - The skip edits change no assertion and lose no test.
  - No token value changed, and the bundle grew by +0.33 KB gz.
  - Merges with train-12 and its open branches are clean.

## Checks run

| Check | Where | Result |
|---|---|---|
| `check-changed.sh -b 8cb83a9 -V` | worktree | pass |
| Vitest, `--maxWorkers=2`: the nine Q2 `*.a11y.test.*` files plus strings, noLiterals and catalogue-guards | worktree | 12 files, 52 tests pass. One stderr line: CropOverlay `NaN` (nit 16) |
| `python3 docs/design/tools/contrast.py` | worktree | 320/320 |
| `npm run build`, `npm run check:bundle`, `node scripts/bundle-report.ts --base 8cb83a9` | worktree | pass. Initial 193.9/200 KB, editor 226.2/250 KB, precache 9.93/12 MB. Library entry +0.33 KB gz |
| `e2e/q2-a11y-audit.spec.ts`, `chromium-landscape` | worktree | 6 passed (39.6 s) |
| Queued run, 10 specs, `chromium-landscape` | worktree | 103 tests: 98 passed, 5 failed |
| `e2e/b3s-anatomy.spec.ts`, direct | worktree | 2 failed (:401, both cases), 1 passed |
| Direct reruns of the five queued failures, and a direct run of `b3s-anatomy` | worktree | all seven fail; none is a flake |
| Causation reverts: PageNavigator; ContextMenu's region; the pill's name | `/tmp` copies | every failing case passes |
| My proposed PageNavigator fix, as an experiment | `/tmp` copy | R1 and R12 pass. Full `b4-pages`: 10 of 11; only :126 (issue 3) fails |
| Audit mutations: 12 tried, 8 valid, plus one rerun with a raised cap | `/tmp` copies | table below |
| R3 reverts, unit and E2E, for every fix commit's `src/` change | `/tmp` copies | table below |
| `playwright test --list` per project at `8cb83a9` and head, default and opt-in env | both | no test lost; table below |
| `git merge-tree --write-tree` against train-12 `b1c688b`, `d4d-handoff` `b78ffbd`, `v1-visual` `5bf7cc2`, `b7g-pdf-refit` `5dc42c6`; again at 14:31 against `8cbdda0`, `66edd49`, `5bf7cc2` and `36a8c52` | worktree | all clean |
| Settings at 320 and 375 pt in both themes. Pen-type labels at 1180×820, 1366×1024 and 820×1180 | `/tmp` probes | see the concerns section |
| Tokens, copy and contrast ratios | worktree | see the concerns section |

## Issues

### 1. blocker: the PageNavigator change breaks `b4-pages` R1 and R12, and neither KNOWN_ISSUES fix has a test

- **File:line:** `src/features/templates/ui/PageNavigator.tsx`, commit `3776c1f`:
  - `:369–378`: the tracking effect records the focused card in `focusedPageIdRef` and
    `lastViewRef.current.focusedPageId`. Nothing ever clears the second.
  - `:985–997`: the list's `onFocus` and `onBlur`. `onBlur` clears the ref only when `relatedTarget` is outside the
    list.
  - `:405–416`: the mode switch prefers `focusedPageIdRef ?? lastViewRef.focusedPageId` to the scroll anchor, then
    carries the id into the next mode.
  - `:500–508`: `stopDragAutoScroll` now also nulls `draggedPageId` (`:502`).
  - `:517–524`: the tick calls it after 150 ms without a `dragover` (`:521`).
  - `:555–560`: document capture listeners for `dragend` and `drop` call it as well.
  - `:957–964`: the body's `onDragOver` acts only while `draggedPageId !== null`.
  - `:1048–1058` and `:1079–1083`: both drop handlers call `stopDragAutoScroll` before they read `draggedPageId`.
- **What is wrong:**
  - **R1, focus restore (KNOWN_ISSUES :226).** Scrolling a focused card out of the virtual window unmounts it, and
    focus falls to `body`. Any `blur` then has a null `relatedTarget`; `onBlur` clears `focusedPageIdRef` only for a
    related target outside the list, and nothing clears `lastViewRef.current.focusedPageId`. So both keep the old id.
    At the next drawer/grid swap the navigator jumps back to that stale card instead of the page the user scrolled to.
    The id is carried into the next mode (`:416`), so it stays stuck across later swaps too.
  - **R12, drag auto-scroll (KNOWN_ISSUES :221).**
    - After 150 ms without a `dragover`, the tick calls `stopDragAutoScroll`, which nulls `draggedPageId`.
    - From then on the body ignores every `dragover` (`:958`). Auto-scroll is over for the rest of the gesture, even
      with the pointer still at the edge, and the body stops calling `preventDefault`.
    - A pointer held still at the edge is exactly when auto-scroll is needed. WHATWG's processing model repeats
      `dragover` every 350 ms ±200 ms
      (https://html.spec.whatwg.org/multipage/dnd.html#drag-and-drop-processing-model). Where a browser keeps to that
      while the pointer is still, the stall stop fires between two events. iPadOS Safari's actual timing is
      **unverified**.
  - **The in-memory fallback is now dead.**
    - The document's capture `drop` listener runs before the card's `onDrop` and nulls the id. Both drop handlers
      also call `stopDragAutoScroll` before reading it.
    - So `draggedPageId.current ?? transferred` always falls through: reorder now depends only on `dataTransfer`.
    - The end card's `getData` (`:1082`) is not inside the `try/catch` that the card handler has (`:1052–1056`),
      although the comment at `:1043–1044` warns that WebKit can hand a synthetic event a null `dataTransfer`.
  - **No tests (R3).** KNOWN_ISSUES :221 asks for "an E2E for a cancelled drag", and :226 asks for focus to go back to
    the card that had it. There is no unit or E2E test for either.
  - The builder followed :221's prescription to the letter: "after about 150 ms without `dragover`; clear
    `draggedPageId` in each". That prescription is what breaks R12.
- **Evidence:**
  - Queued run, confirmed by direct reruns:
    - `b4-pages.spec.ts:195` (R1) fails at `:324`. `visibleInBody(drawerScrollBody)` does not contain the anchor
      page; it holds the first four pages.
    - `:695` (R12) fails at `:747`: page 60 is still not visible after 30 s.
  - Copy `rpn`, with `PageNavigator.tsx` reverted to `8cb83a9`: both pass.
  - Copy `pnfix`, with fixes 1–3 below as an experiment: R1 and R12 pass. The full `b4-pages` on
    `chromium-landscape` gives 10 passed and 1 failed, `:126`, which is issue 3. Its diff is
    `.shots/Q2-review/pnfix-experiment.diff`.
- **Suggested fix** (all in `src/features/*/ui/**`, which the brief allows):
  1. In the tracking effect, clear both refs when focus is not in the list:
     `else if (!inList) { focusedPageIdRef.current = null; lastViewRef.current.focusedPageId = null; }`.
     Validated in `pnfix`.
  2. Do not let a stall end the gesture. Remove the 150 ms stop: `dragleave` out of the body, `dragend` and `drop`
     already end it, and the spec fires `dragleave` at the current target when a drag is cancelled. If a stall guard
     stays, it should pause the loop without clearing `draggedPageId`, so the next `dragover` restarts it. Validated
     in `pnfix`, which removes the stop.
  3. Read the id before clearing it. `stopDragAutoScroll` should only stop the loop. Clear `draggedPageId` in the
     card's `onDragEnd`, and in the document listener through `setTimeout(0)`, after the drop handlers have read it.
     Prefer the `dataTransfer` id when there is one. Validated in `pnfix`.
  4. Keep the dragged card mounted while it is dragged, by pinning its index into the virtual window. Then its own
     `dragend` always fires inside the document.
     - Without this, fixes 2 and 3 bring back the stale id that :221 describes. A cancelled drag whose source card was
       virtualised away loses its `dragend`. Its id then stays set, and a later foreign drag dropped on a card, such as
       an image, would reorder that page.
     - Also accept a `dragover` only when `ev.dataTransfer.types` includes `text/plain`, or a page-specific type.
     - `pnfix` did not include this, so it is not a drop-in patch.
  5. Wrap the end card's `getData` in `try/catch`.
  6. Add a test for each case:
     - focus returns to the right card after the focused card has been virtualised away;
     - a cancelled drag, where `dragleave` leaves the body and `dragend` fires outside it;
     - auto-scroll with the pointer held still, firing several `dragover` events more than 150 ms apart.

     If any stall stop stays, R12 itself must fire repeated `dragover` events. That is a `b4-pages` change, so it
     needs the coordinator's OK.
  7. Coordinator: amend the prescription in KNOWN_ISSUES :221.

### 2. major: removing ContextMenu's outer region breaks four cases and leaves the canvas menu outside any landmark

- **File:line:**
  - `src/ui/overlays/ContextMenu.tsx:136–142`, commit `f0e6d6d`: the outer `div` lost `role="region"` and its
    `aria-label`. Only the inner `role="menu"` keeps the name.
  - `src/app/editor/EditorScreen.tsx:373–383` is `<main>`. `<Slot name="editor.overlay">` at `:389–391` sits outside
    `<main>` and every other landmark. The canvas menu (`src/app/editor/selection/CanvasContextMenu.tsx:116–123`)
    renders in that slot, through `SelectionOverlay` (`src/app/editor/installs.ts:76–79`).
  - Stale locators: `e2e/d4c-editor.spec.ts:835`, `:879` and `:904`; `e2e/b3s-anatomy.spec.ts:64` and `:386`.
  - `src/app/gallery/GalleryScreen.tsx:641` (`ToolbarFixture`): the gallery's More menu is also outside every
    landmark.
- **What is wrong:**
  - The intent is right. Under U1 P4 the region and the menu had the same name, and the audit now checks that no
    region is called "More options" (`q2-a11y-audit.spec.ts:213`).
  - But that region was also the landmark that kept floating menus within axe's best-practice `region` rule. A menu
    rendered outside a landmark now breaks that rule.
  - The audit never opens the canvas menu, so it cannot see this.
- **Evidence:**
  - Queued run:
    - `d4c-editor.spec.ts:821` (SEL-1) fails at `:836`: `getByRole('region', { name: 'More options' })` is not
      found.
    - `u1-a11y-and-shell.spec.ts:462` (F4) fails with
      `[moderate] region: All page content should be contained by landmarks (targets: ._morePopoverAnchor_1wa3k_610)`.
  - Direct run: both `b3s-anatomy.spec.ts:401` cases time out after 240 s waiting for
    `getByRole('region', { name: 'More selection actions' })`.
  - Copy `rctxe`, with the outer `role` and `aria-label` restored: all four cases pass.
  - Copy `locfix`, with the locators changed to `getByRole('menu', …).locator('xpath=..')`:
    - SEL-1 passes.
    - `b3s-anatomy:401` then fails in the axe check at `:228`, called from `:394` via `:416`, with
      `[moderate] region: All page content should be contained by landmarks (targets: ._menuList_irhs4_184)`. That
      element is the shipped canvas menu.
- **Suggested fix:**
  - Render the editor's floating overlays inside a landmark, in `src/app/**` (allowed). Either move
    `<Slot name="editor.overlay">` inside `<main>` (check stacking), or give the overlay layer one landmark whose name
    repeats no menu's name. Do the same for the gallery fixture.
  - Change the five locators to `getByRole('menu', …)`. `d4c-editor` is fenced for D4c and `b3s-anatomy` is outside
    Q2's paths, so this needs the coordinator's OK.
  - Add the canvas context menu and the selection More menu to the audit's editor group.
- **Severity:** major, not blocker. The product change is right, and the shipped harm is a best-practice rule, not a
  WCAG failure. It still turns four CI cases red, so it must land before train 12 merges.

### 3. major: the pill's new accessible name breaks a stale locator in `b4-pages`

- **File:line:** `src/features/templates/ui/PageIndicatorPill.tsx` (commit `3776c1f`) and `src/ui/strings/en.ts:1106–1109`
  (`editor.pageIndicatorZoomA11y`) change the name; the stale locator is at `e2e/b4-pages.spec.ts:165`.
- **What is wrong:** when zoomed, the pill is now named "2 of 3 · 229%, page navigator". `b4-pages:165` still looks
  for `/of 3, page navigator/i`.
- **Evidence:**
  - The queued run and a direct rerun both fail at `:165`: a 240 s timeout waiting for the button.
  - The `pnfix` full run fails only here.
  - Copy `rpill`, with the pill reverted to `8cb83a9`: `:126` passes (6.8 s).
- **Suggested fix:** change the locator at `b4-pages.spec.ts:165` to `/of 3\b.*page navigator/i`. The file is outside
  Q2's paths, so this needs the coordinator's OK.
- **Note:** the product change is right (WCAG 2.5.3), and the audit's step 5 (`:233–239`) catches a revert. Copy
  `rpill` fails with `[serious] label-content-name-mismatch`.

### 4. major: nothing checks that focus is visible (2.4.7)

- **File:line:**
  - `e2e/q2-a11y-audit.spec.ts`: the whole file.
  - `docs/task-specs/Q2.md:111–113`: Deliverable 3 item 2, first bullet.
  - The brief's item 7: "item 2's focus ring".
- **What is wrong:**
  - The spec asks that every interactive element show the D1 `:focus-visible` ring: 2.5 px `--focus-ring`, or 3 px
    under `data-contrast="more"`.
  - The audit never reads a focus style, and axe does not test 2.4.7. The Tab walks in `expectFocusNotObscured` test
    only what is under the focused element's centre.
- **Evidence:**
  - Mutation `mb`, `.indicatorPill:focus-visible { outline: none }` in `Pages.module.css`: all six audit cases pass.
  - Only three ring checks exist outside Q2, and none covers the pill: the skip link (`e2e/shell.spec.ts:304–313`), the
    Pen button (`e2e/d4c-editor.spec.ts:414–424`) and a search hit (`e2e/b10-search.spec.ts`, near `:1066`).
- **Suggested fix:**
  - The Tab walk already visits every stop. At each stop, read `getComputedStyle` for the focused element and assert a
    visible indicator:
    - `outline-style` is not `none` and `outline-width` is at least 2 px, or there is a non-zero `box-shadow` ring for
      controls that draw one;
    - the indicator is at least 3:1 against its background (1.4.11).
  - Allow a short list of documented exceptions, each with a reason, such as a ring drawn by a wrapper.
  - Walk in light, dark and high contrast.

### 5. major: `expectFocusNotObscured` passes without checking much of what it walks

- **File:line:**
  - `e2e/support/geometry.ts:21–137`, inside `// region Q2`:
    - `:25`: default `maxSteps` of 30;
    - `:29–41`: press Tab, then wait one rAF;
    - `:72–78`: stops on `body` and on zero-size elements are skipped;
    - `:84–85`: only the centre point is tested;
    - `:86–96`: an element entirely off-screen counts as obscured;
    - `:97`: the test is `elementFromPoint`;
    - `:120–121`: the walk ends at the first repeated key.
  - The calls in `e2e/q2-a11y-audit.spec.ts`: `:135` (Library, `maxSteps: 18`), `:150` (sheet, 12), `:174` (editor,
    16) and `:286` (Settings, 16).
  - `e2e/support/test.ts:41–50`: `waitForAppReady` waits only for `__nen.ready`.
  - `src/app/settings/SettingsScreen.tsx:16–23`: each Settings section is `lazy()`.
- **What is wrong:**
  - **The Settings walk is vacuous.** It starts right after `waitForAppReady`, before the lazy Settings chunks have
    rendered. It sees body, skip link, body, skip link, then stops at the repeat: one stop checked. The axe sweeps that
    follow, after a scheme switch and `settleTransitions`, do see content: mutation `me` failed on the General
    section's controls.
  - **The Library walk ends at its cap.** All notebooks has 22 Tab stops. `maxSteps: 18` ends before the notebook
    cards, which are stops 19–22, and reaching the cap fails nothing.
  - **It cannot see overlays that ignore pointer events.** `elementFromPoint` skips `pointer-events: none`, so a fixed
    bar, banner or toast styled that way can cover a control and still pass. The spec names the sticky bars to watch
    (ToolbarCapsule, SafetyBanner, SelectionActionBar, Sheet), but the helper never compares their rects with the
    focused element.
  - **Nothing checks that a walk is complete.** A walk can end at the first repeat or at the cap without having gone
    round a full cycle or visited a minimum number of stops.
  - **The walks cover little.** They run in light only and once per screen: the Library at `#/`, the editor at rest,
    the new-notebook sheet and Settings General. No walk runs inside the More menu, the Elements popover, the
    navigator or the Find bar.
- **What it does check, and why that part is sound:**
  - An element counts as obscured when the topmost element at its centre, clamped to the viewport, is not the element
    itself, a descendant or its `<label>`. It also counts as obscured when it is entirely off-screen.
  - WCAG 2.4.11 fails only when the focused component is **entirely** hidden. A visible centre therefore proves a
    pass, and a covered centre on a partly visible control is a cautious false failure.
  - So testing only the centre departs from the spec's "center/corners" wording without missing a 2.4.11 failure. I
    accept it.
  - The one-rAF settle (`a1495bf`) cannot hide a covering that is already there. It can miss chrome that takes more
    than one frame to animate in after focus moves, such as a bar that slides in; a `settleTransitions` call would
    catch that.
- **Evidence:**
  - Mutation `mc2t`: Settings passes although "Gestures" (139, 255, 243×48) is under the bar.
  - Mutation `mc1t`: the Library walk passes, because the cards come after the cap.
  - Mutation `mc1tcap`, the same with `maxSteps: 40`: red, with steps 19–22 obscured.
  - Mutation `mc3t`: all six cases pass.
  - My instrumented walk at head checked 7 stops in the editor (full cycle), 18 in the Library (cap), 8 in the sheet
    (full cycle) and 1 in Settings.
- **Suggested fix:**
  - Before walking, wait for a sign that the screen is ready: for Settings the section heading, and in general the
    route's `h1`.
  - Fail when the cap is reached before a repeat, and assert a minimum number of stops per screen. Raise the Library
    cap to at least 30.
  - Also compare the focused rect with every `position: fixed` or `sticky` element, `pointer-events: none` ones
    included, and fail when one covers it entirely.
  - Walk in dark too, and inside each overlay the audit opens. Call `settleTransitions` after each Tab.

### 6. major: Deliverable 2's sweep covers about a third of its list, and the note does not say so

- **File:line:**
  - `docs/task-specs/Q2.md:62–98`: Deliverable 2.
  - The brief's item 1: "covering Deliverable 2's five screen groups in light and dark, portrait and landscape, and at
    320×800".
  - `e2e/q2-a11y-audit.spec.ts:110–296`.
  - The note, `docs/notes/Q2.md:44–53`.
- **What is wrong:**
  - **Swept:**
    - the six Library routes, the `+ New` menu and the new-notebook sheet;
    - the editor at rest, Pen options, the More menu, the Elements popover, the zoomed pill, the navigator and the Find
      bar;
    - all eight Settings sections at each project's width;
    - the ⌘/ overlay and the Notifications region.
  - **Not swept, though Deliverable 2 names each:**
    - group 1: Splash, every SafetyBanner variant, StorageFullSheet and InstallCoachMark;
    - group 2: list view, the first-run empty state, the batch bar, Smart View routes and SmartViewSheet, Trash's
      "Delete now" and "Empty Trash" dialogs, the card and folder Options menus, and OperationSheet;
    - group 3: the vertical rail and handedness, FocusPuck (toggled at `:348–360` but never swept), the ColorPicker
      tabs, the dock popover, RadialQuickMenu, the canvas ContextMenu, SelectionActionBar, ZoomBox and the Clear-page
      dialog;
    - group 4: PageGridManager, PaperTemplateSheet, TextFormatBar, CropOverlay, the PDF and export sheets, the audio
      surfaces, the global search overlay, the sync surfaces and VersionHistorySheet;
    - group 5: ONB-1 and the licences viewer.
  - The `+ New` menu (`:141`), the zoomed pill (`:239`) and the ⌘/ overlay (`:336`) are swept in light only.
  - The title at `:270` claims `[ONB-1]`, but nothing in that test opens the welcome notebook.
  - The real gap is smaller than this list, because 30 other spec files call `expectNoAxeViolations`. But the note has
    no coverage map saying which surfaces they sweep, in which theme and at which size. The audit's `describe` calls
    itself a "full-application accessibility audit".
- **Suggested fix:**
  - Add a coverage map to the note: each Deliverable 2 surface, with the spec and case that sweeps it, the themes and
    the sizes.
  - Add audit cases for the surfaces no spec sweeps: at least the canvas menu and the selection bar (issue 2), the
    SafetyBanner variants, the Trash dialogs, ONB-1 and the sync surfaces.
  - Add the ONB-1 check, or drop the `[ONB-1]` tag.

### 7. minor: the empty Elements scroller fix has no test, and repeats the duplicate name Q2 removed elsewhere

- **File:line:** `src/app/editor/elements/ElementsPopover.tsx:684–690`, commit `8ebaae7`. When the list is empty, the
  body gets `tabIndex=0`, `role="region"` and `aria-label` "Elements", which is also the popover's own title (`:641`).
- **What is wrong:**
  - R3 asks for a test that fails without the fix. With the fix reverted, the audit still passes on
    `chromium-landscape` (copy `rel`), and no unit test covers it.
  - The new region repeats the dialog's name: the same pattern U1 P4 asked Q2 to remove from ContextMenu.
- **Suggested fix:** when the list is empty, render no scroll container, so there is nothing to make focusable. If
  axe flags it only at some size (320 pt is **unverified**), keep the fix, add a test at that size, and name the
  region from the empty state's heading with `aria-labelledby`.

### 8. minor: the contrast maths in ToolbarCapsule duplicates `src/ink/color.ts`

- **File:line:** `src/ui/toolbar/ToolbarCapsule.tsx:27–50` (`parseHexLuminance`, `contrastRatioHex`,
  `isLowContrastOnSurface`), used at `:215–222`.
- **What is wrong:** `src/ui` may import only `design` and `lib`, so the builder copied the WCAG formula. Two copies
  can drift apart, for example in rounding or in how alpha is handled.
- **Suggested fix:** pick one.
  - Compute `lowContrastLight` and `lowContrastDark` in `src/app/editor/toolbarItems.ts`, which may import `@/ink`
    (`ColorPicker.tsx:20` already does), and pass them on the item.
  - Or move a `contrastRatio(hexA, hexB)` helper into `src/lib` and use it from both places.

  The first is the smaller change. The concerns section below covers the background it measures against.

### 9. minor: the unit tests for the CSS fixes read the CSS as text

- **File:line:** `src/ui/primitives/Button.a11y.test.tsx` and `src/app/settings/Settings.a11y.test.tsx`. They match
  regexes against the stylesheet's source, for example `/\.segBtn\s*\{[^}]*flex:\s*1 1 auto;/`.
- **What is wrong:** these tests pass when the rule is overridden by a later selector or never applies. They fail on
  harmless reformatting. The real proof for Findings 1, 2, 6 and 7 is the E2E cases (Reflow, and Settings on
  `webkit-slim`), which do fail on a revert.
- **Suggested fix:** name the E2E cases as the R3 proof. Then either drop the regexes or keep them as plain markers;
  jsdom cannot compute CSS-module styles anyway.

### 10. minor: in Settings' compact header the back label runs into the title, and `149953d` makes it worse

- **File:line:** `src/app/settings/Settings.module.css:177` and `:185`. `.stackHeader` inline padding goes from
  `--space-3` to `--size-edge-band` (12 to 20 px). `.stackBody` goes from `--space-4` to `--size-edge-band` (16 to
  20 px).
- **What is wrong:**
  - At 320 and 375 pt the label of the "Settings" back button overflows its box and is drawn over the section title.
    This already happens at the base; the extra padding makes it worse by 5–6 px.
  - The audit's geometry checks cannot see text drawn over text.
- **Evidence:** `findTruncatedControls` measured the back button's overflow at head and with the base CSS (copy `rf7`):

  | Width, theme, section | Head | Base CSS |
  |---|---|---|
  | 320 light, Pencil | 9 px | 3 px |
  | 320 dark, General | 27 px | 22 px |
  | 320 dark, Pencil | 9 px | 3 px |
  | 375, General | 11 px | 6 px |

  - At 320 dark, the "Scroll (recommended)" label also overflows: 14 px at head against 11 px.
  - `overflowX` is 0 everywhere, and nothing else in Settings moved.
  - Screenshots: `.shots/Q2-review/settings-320-dark-general-head.png` and `settings-320-dark-general-base-css.png`.
- **Suggested fix:**
  - At compact widths, make the back button icon-only, with "Settings" as its accessible name. Or give it
    `flex-shrink: 0` and truncate the title with an ellipsis.
  - Add an overlap check on the stack header to the audit.
  - The edge-band fix itself is right: without it, Settings on `webkit-slim` fails.

### 11. nit: `returnFocusTo` on Sheet and Dialog is unused and untested

- **File:line:** `src/ui/overlays/Sheet.tsx`, `src/ui/overlays/Dialog.tsx` and `src/ui/overlays/Popover.tsx`, all in
  commit `f0e6d6d`.
- **What is wrong:** only `Popover` passes the prop on, to `Sheet` at `Popover.tsx:201`. No product code sets it. With
  the Sheet or Dialog change reverted, every test still passes (copies `rsheet` and `rdialog`).
- **Suggested fix:** add a unit test for each, or drop the prop until something uses it.

### 12. nit: no case needs the WebKit settle

- **File:line:** `e2e/support/geometry.ts:29–41`, commit `a1495bf`.
- **What is wrong:** with it reverted (copy `rsettle`), these all still pass:
  - the Library case on `webkit-slim`, `webkit-portrait` and `webkit-landscape`;
  - the full audit on `webkit-slim`, 4 of 4.

  The note's reason ("so WebKit completes scrolling…") is not shown by any failure.
- **Suggested fix:** keep it, since it is harmless, but say in the note that it is a precaution. Issue 5's
  `settleTransitions` would replace it.

### 13. nit: OverlayHost keeps one module-wide return target and never removes its listeners

- **File:line:** `src/ui/overlays/OverlayHost.tsx`: module state at `:45–46`, `recordExternalTrigger` and the capture
  listeners at `:48–74`, and the fallback at `:88–90`.
- **What is wrong:** when an overlay opens while focus is on `body`, it falls back to the last trigger that was pressed
  or focused, however long ago. Overlays opened by a shortcut or by the app itself can then send focus back to a
  control far away.
- **Suggested fix:** keep the fallback only if the trigger was recorded within about a second. Record it per overlay
  as it opens.

### 14. nit: the contrast regex accepts `#RRGGBBAA` but ignores the alpha

- **File:line:** `src/ui/toolbar/ToolbarCapsule.tsx:29`.
- **What is wrong:** nothing goes wrong today, because `inkColor` is always cut to seven characters
  (`src/app/editor/toolbarItems.ts:143–144` and `:200`). The face also draws the opaque colour, so judging it as opaque
  matches what the user sees.
- **Suggested fix:** accept only `#RRGGBB`, or composite the alpha over the background before measuring.

### 15. nit: a white ink's 12×3 px bar is invisible on its preset face

- **What is wrong:** Finding 2's ring makes a white preset easy to find, but its colour bar still cannot be seen on the
  light face.
- **Suggested fix:** for V1, give low-contrast faces a hairline border around the bar.

### 16. nit: CropOverlay's unit test logs a `NaN` style warning

- **File:line:** `src/features/images/ui/CropOverlay.a11y.test.tsx`. The test logs "`NaN` is an invalid value for the
  `left` css style property", because jsdom reports zero-size rects.
- **Suggested fix:** guard zero-size rects in `CropOverlay.tsx`, or give the test a rect mock.

### 17. nit: the note's header and its first audit table are out of date

- **File:line:** `docs/notes/Q2.md:8` still reads "Stage 1 complete (awaiting `merge train 11`…)". The table at
  `:44–53` still says "Provisional until Stage 2", with "— (Stage 2 queued run)" cells.
- **What is wrong:** the binding results appear only at the end of the note (`:270–333`).
- **Suggested fix:** update the header, and put the final outcome first.

### 18. nit: some of the token proposal's ratios are slightly off

- **File:line:** `docs/notes/Q2.md:118–124`.
- **What is wrong:** the concerns section lists my values next to the note's. Every value still passes.

## The audit as a gate: mutation table

Each mutation was applied alone, in its own `/tmp` copy, and the whole audit spec was run on `chromium-landscape`.

| Id | Mutation | File | Result | Case and message |
|---|---|---|---|---|
| ma | Eraser tool button's accessible name removed (`label: ''`) | `src/app/editor/toolbarItems.ts` | **red** (3 of 6) | Editor at rest `:171` `[critical] button-name`; also Keyboard `:336` and Reflow `:463` |
| mb | `.indicatorPill:focus-visible { outline: none }` | `src/features/templates/ui/Pages.module.css` | **green** (6 of 6) | no gate catches it (issue 4) |
| mc1t | Fixed bar, `z-index: 40`, over the right of the Library card column (y 150–580) | `index.html` | **green** (6 of 6) | the Library walk stops at `maxSteps: 18`, before the cards. The VoiceOver case went red only because the bar intercepted a click (`:406`) |
| mc1tcap | mc1t, plus Library `maxSteps: 40` | `index.html`, audit spec | **red** | Library `:135`: steps 19–22 ("Physics 101…", "Options for Physics 101", "Lecture Notes, 2 pages", "Options for Lecture Notes") obscured by `DIV` |
| mc2t | Fixed bar, `z-index: 40`, x 0–288 and y 250–300 | `index.html` | **partly green** | Library red: `step 5 <A> "Recent" obscured by DIV`. Settings green, although "Gestures" (139, 255, 243×48) is under the bar |
| mc3t | mc2t, plus `pointer-events: none` | `index.html` | **green** (6 of 6) | `elementFromPoint` sees through the bar (issue 5) |
| md | Pill `min-height: 36px` | `Pages.module.css` | **red** | Editor at rest `:172`: `hit<44 "1 of 2, page navigator" (89.0x36.0)` |
| me | Light `--text-secondary` `#4e545c` → `#a0a6ae` (2.3:1 on `#F8F7FC`) | `src/design/tokens.css` | **red** (4 of 6) | `[serious] color-contrast`: Library `:127`, editor `:188`, Settings `:292`, Keyboard `:336` |
| mf2 | The Elements popover's `onClose` no longer closes it, breaking the Escape chain there | `src/app/editor/elements/ElementsPopover.tsx` | **red** (1 of 6) | Editor at rest `:231`: `toHaveCount(0)`, received 1 |
| mc1, mc2, mc3 | The same bars at `z-index: 1` | `index.html` | invalid | they sat under the sidebar (`z-index: 30`); redone at 40 |
| mf | Escape swallowed by a document capture listener | `ElementsPopover.tsx` | invalid | the keymap's window capture listener handles Escape first (`src/app/keyboard/lazyKeymap.ts:187–233`) |

The green and partly green rows are issues 4 and 5. None is caught by another gate.

## Regression proofs (R3)

I reverted each fix's `src/` change alone in a `/tmp` copy, then ran its tests: unit tests with Vitest and E2E cases on
`chromium-landscape` unless a project is named. A **fail** is the wanted result.

| Fix (commit) | Reverted | Unit test without the fix | E2E without the fix | Builder claimed |
|---|---|---|---|---|
| Finding 1: forced-colours selected tool tile (`79de1ec`) | `Button.module.css` | `Button.a11y` **fails** | Reflow **fails** (`:513`) | yes, confirmed |
| Finding 2: 3:1 ring for low-contrast presets (`79de1ec`, `ede438f`, `6cb2a79`) | `ToolbarCapsule.tsx`, `Toolbar.module.css` | `Button.a11y` **fails** | Reflow **fails** (ratio 1.2068 < 3) | yes, confirmed |
| Finding 5: tool `aria-expanded` (`79de1ec`) | `toolbarItems.ts`, `EditorScreen.tsx` | `toolbarItems.a11y` **fails** | Editor at rest **fails** (`:182`, `aria-expanded` "") | yes, confirmed |
| Finding 6: `.segBtn` `flex: 1 1 auto` (`79de1ec`) | `Forms.module.css` | `Button.a11y` **fails** | Reflow **fails** | yes, confirmed |
| Finding 7: Settings compact padding (`149953d`) | `Settings.module.css` | `Settings.a11y` **fails** | `webkit-slim` Settings **fails** (`edge-band "Done" [238.5,56.0,308.0,100.0] vs [20,20,300,780]`) | yes, confirmed (`chromium-landscape` does not test it) |
| KNOWN_ISSUES :217: More toggles as `menuitemcheckbox` (`f0e6d6d`, `cc96f14`) | the `MoreMenu.tsx` change in `cc96f14` | `MoreMenu.a11y` **fails** | VoiceOver case **fails** (`:404–405`) | yes, confirmed |
| U1 P4: ContextMenu duplicate name (`f0e6d6d`) | `ContextMenu.tsx` | `overlays.a11y` **fails** (2 tests) | not run alone. The audit asserts it at `:213`, and the revert fixes issue 2's four cases | yes |
| KNOWN_ISSUES :193: Popover Tab trap (`f0e6d6d`) | `Popover.tsx` | `overlays.a11y` **fails** (Tab trap) | — | yes |
| KNOWN_ISSUES :307 and :117: focus return (`f0e6d6d`) | `OverlayHost.tsx` | `overlays.a11y` **fails** (2 tests: Sheet return, pointer return) | not run alone | yes |
| `returnFocusTo` plumbing (`f0e6d6d`) | `Sheet.tsx`; `Dialog.tsx` | passes (untested) | — | — (nit 11) |
| KNOWN_ISSUES :821: TagChip count contrast (`3776c1f`) | `Indicators.module.css` | `TagChip.a11y` **fails** | — | yes |
| Pill, WCAG 2.5.3 (`3776c1f`) | `PageIndicatorPill.tsx` | `PageIndicatorPill.a11y` **fails** | Editor at rest **fails** (`:239`, `label-content-name-mismatch`) | yes, confirmed |
| CropOverlay exit (`3776c1f`) | `CropOverlay.tsx` | `CropOverlay.a11y` **fails** (2 tests) | — | yes |
| KNOWN_ISSUES :221 and :226: PageNavigator (`3776c1f`) | `PageNavigator.tsx` | no test | no test. The revert makes `b4-pages` R1 and R12 pass | — (issue 1) |
| Empty Elements scroller (`8ebaae7`) | `ElementsPopover.tsx` | no test | audit passes | — (issue 7) |
| WebKit settle (`a1495bf`) | the `geometry.ts` change | — | passes on all three WebKit projects | yes (nit 12) |
| `dom.ts` ARIA pin (`3776c1f`) | none (test only) | `dom.a11y` passes and pins the existing attributes | — | fine |

I checked every claim the builder makes: Findings 1, 2, 5, 6 and 7, the :217 change, and the settle. All but the
settle hold.

## Queued run and failures

- **Command:**
  ```
  /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5896 -r "$PWD" \
    -c 'timeout 2400 npx playwright test <10 specs> --project=chromium-landscape --workers=2'
  ```
  - The ten specs: `b4-pages`, `d4c-editor`, `b3-toolbar`, `u2-presets`, `b3e-elements`, `u1-a11y-and-shell`,
    `b6-images`, `b14p-present`, `b3-tools` and `b8-audio`.
  - I picked them with `grep -l` over `e2e/` for the changed overlays, toolbar, navigator and pill.
  - Log: `~/.local/state/NotEnoughNotes/ci-logs/q2-a11y-20261209-132420.log`.
- **Totals:** 103 tests, 98 passed, 5 failed, 6.1 min. `npm run build:e2e` ran once before it.
- **Every failure, rerun directly once, then traced to its cause:**

| Case | First run | Direct rerun | Cause (proof) |
|---|---|---|---|
| `b4-pages:195` R1 | fail, `:324` | fail | PageNavigator focus refs (`rpn` passes; `pnfix` passes) |
| `b4-pages:695` R12 | fail, `:747` | fail | PageNavigator stall stop (`rpn` passes; `pnfix` passes) |
| `b4-pages:126` PAGE-3/5/6 | fail, `:165` | fail | stale pill locator, issue 3 (`rpill` passes) |
| `d4c-editor:821` SEL-1 | fail, `:836` | fail | ContextMenu region removed (`rctxe` passes; `locfix` passes) |
| `u1-a11y-and-shell:462` F4 | fail, axe `region` | fail | ContextMenu region removed (`rctxe` passes) |
| `b3s-anatomy:401`, two cases (not in the queued run) | — | fail, 240 s timeout (direct run) | ContextMenu region removed (`rctxe` passes). Under `locfix` it fails on the canvas menu's `region` violation |

No failure is a flake.

## Skip edits

- **Counts from `npx playwright test --list`.** "Opt-in env" means `D4_SHOTS=1 NEN_SHEETS=1`. The base gives the same
  counts in both envs.

| Project | `8cb83a9` | Head, default env | Head, opt-in env | Removed at head (opt-in env) | Added at head |
|---|---|---|---|---|---|
| chromium-landscape | 377 | 373 | 375 | 8 | 6 (the audit) |
| webkit-landscape | 377 | 373 | 375 | 8 | 6 |
| webkit-portrait | 377 | 373 | 375 | 8 | 6 |
| webkit-slim | 35 | 37 | 37 | 2 | 4 (`@layout` audit cases) |
| webkit-split | 35 | 37 | 37 | 2 | 4 |
| webkit-1024 | 35 | 37 | 37 | 2 | 4 |
| webkit-pro13 | 35 | 36 | 36 | 3 | 4 |
| chromium-desktop | 7 | 7 | 7 | 0 | 0 |

- **Every test is still listed in some project.** Each test removed from a project was skipped there at run time at
  the base, and is now pinned by tag to the project where it ran:
  - `b11v` SYNC-4 at 320 → `webkit-slim` (`@slim-only`);
  - the `b7-pdf` PDF-2 Split View case → `webkit-split` (`@split-only`, `cc96f14`);
  - `editor-layout` at 200 % text → `webkit-1024` (`@1024-only`);
  - `b5-text` TXT-1 and TXT-2, `gestures-hud` INK-9, `gestures-keyboard` GEST-4 and `gestures-touch` GEST-1 →
    `@layout-only`.
- **Default env.** The opt-in `d4-shots` and `u2-sheet` specs are now left out by `testIgnore` unless their env is
  set. At the base they were listed but skipped at run time (`d4-shots:80`, `u2-sheet:137`).
- **No assertion was changed, loosened or deleted.** The spec diffs change only titles and tags and remove skip calls.
  Separately, they switch `menuitem` to `menuitemcheckbox` to follow the :217 product change: eight places in `b14p`,
  plus `b3-tools`, `b8-audio` and `e2e/support/audio.ts:413`.
- **Remaining Chromium skips:** only `b10-search`'s `test.skip(!HAS_MODELS)` (`:1322`), six tests, which skip when the
  model files are absent. The note groups the WebKit skips by kind (`:94–97`).
- **`playwright.config.ts`:**
  - `DEFAULT_TEST_IGNORE` is Q1's `PERF_SPECS` plus the two opt-in specs.
  - `grepInvert` gains `@layout-only`, `@slim-only`, `@1024-only` and `@split-only`, as each project needs.
  - Q1's `@perf` exclusions are kept, and V1's snapshot settings are untouched.

## Seams

- `git merge-tree --write-tree` against train-12 (`b1c688b`, its head when I started), `d4d-handoff` (`b78ffbd`),
  `v1-visual` (`5bf7cc2`) and `b7g-pdf-refit` (`5dc42c6`): all four are clean.
- At 14:31 the heads had moved: train-12 to `8cbdda0` (T12a, audio and KNOWN_ISSUES), `d4d-handoff` to `66edd49`
  (one line in `docs/notes/D4d.md`) and `b7g-pdf-refit` to `36a8c52` (`src/features/export/pdf/` only). All four merges
  are still clean, and none of the new commits touches a file Q2 changed.
- **D4d.**
  - It shares one file with Q2, `src/ui/toolbar/ToolbarCapsule.tsx`, in different hunks.
  - D4d's `9f461fd` changes which items get the tool tile (`TOOL_TILE_SLOTS.has(item.slot)`), while Q2's Finding 1
    styles `.toolSelected` in forced colours. The two combine. Run Reflow again once both have landed.
  - D4d's new specs use `getByRole('menu', { name: 'More options' })` and `menuitem`, which still work after Q2.
- `geometry.ts` and `en.ts` merged without conflict, because each branch kept to its own region.

## Specific concerns

- **ToolbarCapsule's contrast flag.**
  - **Duplication:** minor (issue 8). Compute the flag in `toolbarItems.ts` through `@/ink`, or move the helper to
    `src/lib`.
  - **8-digit hex:** nit (14). No path passes a translucent colour today.
  - **Background:** measuring against `bg.surface` (light `#FCFCFC`, dark `#202025`) is right today:
    - **Normal and reduced transparency:** `--glass-bg` and `--glass-rt-bg` both equal `--bg-surface`
      (`tokens.css:46`, `:105` and `:109` light; `:348`, `:400` and `:404` dark), so the measurement is exact.
    - **High contrast:** `--glass-bg` is `#FFFFFF` light and `#101011` dark (`tokens.css:112`, `:407`, `:641–664`).
      Against the surface colour that is 1.026 light and 1.173 dark. Of the 59 palette inks, none that reaches 3:1 on
      the surface falls below 3:1 on the high-contrast background, so no needed ring is lost.
    - **The reduced-transparency proposal** (`#F4F5F7`, `#18181D`; 1.063 and 1.091 against the surface):
      - 9 inks would get a ring they no longer need, for example `#7151B8` in dark, which is 2.76:1 on the surface and
        3.01:1 on `#18181D`.
      - Custom inks at 3.00–3.19:1 on `#FCFCFC` would get no ring, although they fall below 3:1 on `#F4F5F7`.

      If V1 adopts the proposal, measure against each mode's real capsule background.
- **The reduced-transparency token proposal.**
  - No token value changed: `git diff 8cb83a9...HEAD -- src/design docs/design` is empty, and so is `tokens.css`.
  - My ratios, with the note's in brackets:

    | Pair | Light, on `#F4F5F7` | Dark, on `#18181D` |
    |---|---|---|
    | `text.primary` | 17.28 (17.31) | 16.10 (16.05) |
    | `text.secondary` | 7.01 (6.96) | 9.22 (9.45) |
    | `text.tertiary` | 5.01 | 6.13 |
    | accent and focus | 5.39 (`#7151B8`) | 8.26 (`#BCA5F2`) |
    | `border.control` | 3.19 (3.20) | 4.02 |

  - Everything passes AA. The differences are nit 18. V1 owns the decision.
- **`Settings.module.css` (`149953d`).**
  - The edge-band fix is right and proven (Finding 7).
  - At 320 and 375 pt, in both themes, `overflowX` is 0 and nothing else moved. D4b's `--nen-status-band` on
    `.detailBody` is untouched.
  - The back-label collision in the header is issue 10.
- **The new copy, `editor.pageIndicatorZoomA11y` = `'{current} of {total} · {zoom}%, page navigator'`.**
  - The visible text is `<bdi>{current} of {total}</bdi>`, then ` · {zoom}%` when zoomed. It is a prefix of the name in
    every state I probed:
    - at fit: "1 of 3", named "1 of 3, page navigator";
    - zoomed: "1 of 3 · 287%", named "1 of 3 · 287%, page navigator".
  - axe-core 4.14.1 enables `label-content-name-mismatch` (tags `wcag21a` and `wcag253`, not experimental). It drops
    "·" and "%" before comparing, and passes.
  - The old name fails when zoomed (copy `rpill`).
  - No other user-visible string changed: the `en.ts` diff is this one key, inside region Q2.
  - How VoiceOver reads "·" is **unverified**; H1 should listen for it. Keep the visible text as the leading part of
    the name, so do not insert words such as "zoom" before the percentage.
- **The pen-type labels.**
  - The note's figures are confirmed at 1180×820, and match at 1366×1024 and 820×1180 (`scrollWidth` −
    `clientWidth`): Ballpoint 77/72 (5 px), Fountain 73/69 (4), Fineliner 74/69 (5), Pencil 62/60 (2).
  - This is not clipping, though. The content (icon, gap and label) spills out of both sides of each button, which
    has visible overflow, by 5.7, 4.6, 4.8 and 1.4 px.
  - Neighbouring contents overlap: by 8.2 px between Ballpoint and Fountain, and by 7.5 and 4.2 px at the next two
    joins.
  - In both themes, "Ballpoint" runs into Fountain's icon: `.shots/Q2-review/pen-types-light.png` and
    `pen-types-dark.png`.
  - Q2 improved Ballpoint by 2 px. The rest stays with V1 Phase B part 2 item 11, as the brief says, but V1 should
    treat it as a visible collision, not as truncation.
- **Bundle:** confirmed. The library entry grows by +0.33 KB gz (the note says +0.32; rounding), of which OverlayHost
  is +0.25 KB. All caps hold.

## Scope and process

- **Paths.** Every changed file is within the brief's allowed paths (`:88–108`), including
  `src/engine/core/dom.a11y.test.ts`; `dom.ts` itself is unchanged.
  - The fenced files were edited only when they were allowed. `Button.module.css`, `Forms.module.css`,
    `Toolbar.module.css`, `ToolbarCapsule.tsx` and `b7-pdf.spec.ts` changed only in Stage 2 part 1, which
    `reply-Q2-stage1.md` allowed before the merge. `Settings.module.css` (D4b) changed only after the merge.
  - `geometry.ts` changed only inside `// region Q2`, and `en.ts` only inside its region Q2 (`:1106–1109`).
  - No coordinator-owned doc, `KNOWN_ISSUES.md`, token or design doc was touched.
- **Run plan.** The builder kept to the brief's plan: the audit spec, the cases whose skips changed, and one queued
  4-project audit run, with no pre-review CI.
  - That plan is why seven failures in four existing specs went unseen. A direct run of `b4-pages` or `d4c-editor`,
    one spec each, would have shown them.
  - For changes to shared overlays or the navigator, future briefs should add the existing specs that `grep -l`
    selects.
- **Commits.** The messages follow the house style, and each fix commit carries its tests.
- **Note.** It has the hand-off extras, the dispositions, the token proposals and the VoiceOver protocol. The header
  is out of date (nit 17).

## Deviations and proposals in the builder's note

1. **Testing only the centre point,** where the spec says "center/corners": accepted (see issue 5).
2. **KNOWN_ISSUES :221's prescription,** followed to the letter: the prescription is wrong. Amend it, and fix the code
   as issue 1 says.
3. **The `--glass-rt-bg` proposal** (`#F4F5F7`, `#18181D`): every ratio passes, with small misquotes (nit 18). V1
   decides. If it is adopted, the ToolbarCapsule check must measure against it.
4. **`.segBtn` `flex: 1 1 auto` for every segmented control** (note `:256`): accepted.
   - The Reflow case proves it.
   - The builder's shots show equal-label controls unchanged.
   - It fixes the 8 px overflow on the "Color-blind safe" tab.
5. **Finding 4, closed by D4b without a Q2 edit:** accepted. The builder's `d4b-library` run passed; I did not rerun
   it.
6. **The KNOWN_ISSUES dispositions** (`:126–138`): accepted, with two exceptions. :221 and :226 are not resolved until
   issue 1 lands. I agree that :286 was resolved by T10a: `e2e/` has no `disableRules` left.
7. **The WebKit settle:** harmless, but unproven (nit 12).
8. **Leaving the pen-type labels to V1 item 11:** accepted. It should be logged as a collision (see the concerns
   section).
9. **Stage 2 part 1 before the merge:** allowed by `reply-Q2-stage1.md`.
10. **The copy key, for the owner's veto window:** accepted. How VoiceOver reads it is unverified.
11. **The VoiceOver protocol for H1** (`:146–196`): copy-ready, with the link instructions at `:148`.

## Checked and fine

- **The axe set-up.** It uses the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` and `best-practice`
  (`e2e/support/axe.ts:8–15`). There is no `disableRules` and no `exclude`, in the helper or in the audit.
- **The swept screens render before axe runs.**
  - The Library world is seeded: a folder, a tag, a starred notebook, recent notebooks and a trashed notebook.
  - Each overlay is opened with a hard `expect(...).toBeVisible()`; `6cb2a79` removed the `if (isVisible)` guards.
  - Themes switch through `setColorScheme`, then `settleTransitions`.
  - The projects supply 1180×820, 820×1180 and 320×800.
  - The exception is the Settings walk (issue 5).
- **The gate fails where it should.** As the mutation table shows, it goes red for:
  - a missing name (`button-name`);
  - a target under 44 pt;
  - a text token below 4.5:1 (`color-contrast`);
  - an overlay that does not close on Escape;
  - a reverted 2.5.3 fix (`label-content-name-mismatch`);
  - a covered Library row.
- **Popover.**
  - It is `role="dialog"` with `aria-modal="false"`, and traps Tab, as `docs/design/components.md:107` and
    KNOWN_ISSUES :193 ask (the entry still cites the old line 88).
  - The trap handles the keyboard only and sets no `inert`, so pointer and Pencil input reach the canvas as before.
  - The Pen popover cycles through 19 stops and none escapes.
- **Focus return.** The unit tests for the Sheet return (:307) and the iPad pointer return (:117) pass, and fail on a
  revert. In the audit, focus goes back to a control, not `body`, after the new-notebook sheet closes.
- **ContextMenu and MoreMenu.**
  - ContextMenu supports `menuitemcheckbox` with `aria-checked`, and `aria-keyshortcuts`. Its roving query includes
    the new roles.
  - MoreMenu's Presentation, Focus and Record audio toggles are `menuitemcheckbox`.
- **Shared code reviewed for regressions:**
  - the `src/ui/overlays/` diffs (focus handling, Escape and the pointer paths);
  - the `src/ui/toolbar/` diffs (`aria-expanded`, the ring flags and forced colours);
  - `CropOverlay.tsx` (an exit by keyboard);
  - `ElementsPopover.tsx`;
  - `EditorScreen.tsx` (`aria-expanded` wiring only);
  - the primitives' CSS: the forced-colours block, the `.segBtn` flex and the TagChip colour.

  Apart from issues 1, 2 and 7, I found no change to pointer, Pencil or Escape behaviour.
- **Layout from 320 to 1366 pt.** These cases passed in the queued run:
  - `b3-toolbar:484` (320, 507, 744, 834, 1024 and 1366 pt, both orientations) and `:514`;
  - `b4-pages:780` (320–1366 pt) and `:839`;
  - `b3e-elements:730` and `:894` (320 to 1024 pt);
  - `b6-images:213`, crop mode at 320 pt in both themes;
  - `d4c-editor` apart from SEL-1 (every dock position, 1180×820 and 820×1180), and `u2-presets` (375 pt, 820×1180
    and 1180×820).
- **Strings.** There is one key, inside region Q2, under a `// src:` line. `strings.test.ts`, `noLiterals` and the
  catalogue guards pass.
- **Tokens.** No token value changed, and `contrast.py` reports 320/320.
- **Unit tests.** All 52 pass, and 12 of the 14 product fixes are proven by a revert.
- **Skip edits and seams:** both fine, as shown above.

## Unverified

- **On a real iPad:**
  - how VoiceOver reads the pill's "·" and "%";
  - VoiceOver focus return after Sheets and Popovers;
  - Full Keyboard Access;
  - how Safari draws the preset rings and the forced-colours tile in high contrast and with reduced transparency.
- **Navigator drag-reorder with Pencil and finger:**
  - how often iPadOS fires `dragover` while the pointer is still;
  - whether WebKit sets `relatedTarget` on `dragleave`. If it does not, the body's `onDragLeave`
    (`PageNavigator.tsx:965–970`) stops auto-scroll at every move from one card to the next. Drops would still work,
    because each card calls `preventDefault` itself.
- **Settings sweeps:** whether each of the eight section sweeps scans loaded content. The first one does; nothing
  asserts it for the others.
- **The empty Elements scroller:** whether it trips axe at 320 pt. `rel` ran on `chromium-landscape` only.
- **Not rerun:** the builder's `b7-pdf` Split View run on `webkit-split` and the `d4b-library` pressed-shortcut run. I
  checked only that both tests are listed in the right projects.
- **507 pt:** how the changed overlays behave at 507 pt (`webkit-split`), beyond the builder's 4-project audit run.

---

# Round A re-review

**VERDICT for round A (head `3246f74`): FIX NEEDED.**

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). The builder was gemini-4-neon. Date: 2026-12-09 (UTC).
- **Change:** `git diff ee1e20b..3246f74`, 22 files, +1,200/−252. Four commits on `Kav-1n/q2-a11y`:
  - `0bdb3dd` (15:14): PageNavigator fixes 1–6 and `toolOptions.clearPage`;
  - `1f7d355` (15:14): the editor overlay landmark, the gallery landmark and the locator edits;
  - `893cdd8` (15:14): the empty Elements scroller, Settings' compact back button, and nits 11, 13 and 16;
  - `3246f74` (15:23): the note.
- **Contract:**
  - the round-A brief, `/tmp/coordmsg/train12/handoff-Q2-roundA.md`;
  - the coordinator's re-review message;
  - the builder's "Fix round A" section, `docs/notes/Q2.md:12–113`.
- **Scope:**
  - Reviewed: issues 1, 2, 3, 7 and 10; nits 11, 13, 16 and 17; and the `'Clear page'` literal moved from V1.
  - Not re-raised: the round-B items (issues 4–6, minors 8 and 9, nits 12, 14 and 18) and nit 15.
- **`npm run ci`:** not run, as in the first review.
  - My one queued run was ticket 62.
  - Everything else ran directly, one spec and one project per command, under `nice -n 10` and `timeout`, on port
    5896.
  - Mutations and probes ran in `/tmp` copies, which I deleted at the end.
- **Evidence kept**, in the gitignored `.shots/Q2-review/round-a/`: eight screenshots of the final code, listed under
  "Screenshots".

## Summary (round A)

**FIX NEEDED: 0 blockers, 1 major, 2 minors and 6 nits.**

- **The seven broken cases now pass.** They pass in my queued run (ticket 62) and in the builder's (ticket 52, 190 of
  190).
- **The product fixes are right.**
  - Every round-A item is done as briefed.
  - Beyond the brief, I found no change to pointer, Pencil, Escape or stacking behaviour. A5 is a side effect of fix 4
    as briefed.
- **The new navigator test (c) is flaky on WebKit (A1, major).**
  - It failed in ticket 62 on `webkit-landscape` and passed on a direct rerun.
  - It uses fixed 250 ms waits with hard floors against a rAF loop.
  - It runs with `retries: 0` on two WebKit projects, so it can turn train 12's CI red at random.
- **Two proofs are weaker than the note says (A2, A3).**
  - Nothing guards fix 3, and test (b)'s order check never runs.
  - CropOverlay's new `typeof engine.subscribe` guard is product code that exists only for a stale test mock.
- **Guards:** 11 of the 13 product changes have a test that fails without them. The two without are fix 3 and nit 16's
  zero-size guard.
- **No new strings.**
  - `en.ts` and `ia.md` are unchanged.
  - Kavin's veto window for `editor.pageIndicatorZoomA11y` closed at 16:00. I know of no veto.
- **Seams are clean** against train-12 and six open branches.
  - V1 (`f070be6`) now shares `CropOverlay.tsx`.
  - On the merged tree, CropOverlay's two unit test files pass, 17 of 17.
- **One residual from issue 10, outside the round-A brief:** at 320 pt the "Scroll (recommended)" label still overflows
  by 13 px (see "Residual").
- **Outside Q2:** `tokens.guard.test.ts` fails on train 12, at base `8cb83a9` too, since D4b's `df819c3`. Train 12's unit
  stage will be red until someone fixes it (see "Outside Q2").

## Checks run (round A)

| Check | Where | Result |
|---|---|---|
| Read the 22 changed files, the brief and the note's "Fix round A" | worktree | findings below |
| Vitest, `--maxWorkers=1`, 30 files around the changed sources: overlays, PageNavigator and Pages UI, CropOverlay, the pill, Elements, EditorScreen and selection, Settings and its guards | `/tmp` copy of the head | 248 tests: 247 pass, 1 fails (`tokens.guard.test.ts`, which fails the same way at `8cb83a9`) |
| Queued run, ticket 62: `b4-pages` and `q2-navigator` on `webkit-landscape`; `d4c-editor`, `b3s-anatomy`, `u1-a11y-and-shell` and the audit on `chromium-landscape` | worktree | 48 tests: 47 passed, 1 failed (`q2-navigator` (c), A1) |
| Direct rerun of `q2-navigator` on `webkit-landscape` | worktree | 3 passed (9.7 s) |
| rAF cadence probe: a bottom-edge `dragover` in the grid, headless WebKit | `/tmp` copy | 1–2 frames per 260 ms; first frame 72–153 ms after the `dragover`; load about 17 on 16 cores |
| The builder's ticket 52 log, on the final code | log | 190 passed, 0 failed |
| Mutations: 8 unit plus a baseline, 9 E2E | `/tmp` copies | table below |
| Probes on the final code: Settings header and body at 320 and 375 pt in both themes; the gallery More menu at 1180×820 and 320×800 | `/tmp` copy, `webkit-slim` | see "Screenshots" and "Residual" |
| `git merge-tree --write-tree` at 16:00 against train-12 and six branches | worktree | all clean |
| CropOverlay's two unit test files on the merged Q2 + V1 tree | `/tmp` copy | 17 passed |
| `tokens.guard.test.ts` at base `8cb83a9` | `/tmp` copy | fails the same way |

## Issues (round A)

### A1. major: the new test (c) is timing-flaky on WebKit

- **File:line:**
  - `e2e/q2-navigator.spec.ts:239–290`, test (c). It fires a bottom-edge `dragover`, then waits a fixed 250 ms (`:277`,
    `:282`, `:287`).
  - After each wait it asserts a hard floor: `scrollTop > 50` (`:279`), then a further +50 (`:284`) and +50 again
    (`:289`).
  - The scroll comes from the rAF loop at `src/features/templates/ui/PageNavigator.tsx:581–618`.
- **What is wrong:**
  - The test asserts how far a rAF loop gets in a fixed wall-clock time. On a loaded host, headless WebKit runs few
    frames, so the floors can miss.
  - `playwright.config.ts:89` sets `retries: 0`. The test has no `@layout` tag, so it runs on `chromium-landscape`,
    `webkit-landscape` and `webkit-portrait`: two WebKit chances to fail in every CI run.
  - The builder's queued run (ticket 52) ran it on `chromium-landscape` only, which is the run shape the brief asked
    for. Nobody had run it on WebKit before ticket 62.
  - It also misses one form of the stall stop it guards. With a loop-only 150 ms stop (m6c1), it stays green; `b4-pages`
    R12 catches that one.
- **Evidence:**
  - Ticket 62, `webkit-landscape`: it failed at `:279` with "Expected: > 50, Received: 0".
  - A direct rerun on the same build passed 3 of 3.
  - The trace was lost when a later run cleared `test-results`.
  - My probe on the same project: headless WebKit ran 1–2 frames per 260 ms, the first one 72–153 ms after the
    `dragover`, at a load of about 17 on 16 cores.
  - A received value of 0 means that no frame moved the list within 250 ms. The exact cause is **unverified**: a starved
    rAF loop, a grid still laying out after it opened, or a `dragover` that did not register.
- **Suggested fix:**
  - Wait until the grid can scroll (`scrollHeight − clientHeight > 1000`).
  - Then fire one bottom-edge `dragover` and `expect.poll(() => scrollTop).toBeGreaterThan(800)`, as test (b) already
    does at `:167–169`. Use no fixed waits.
  - The poll still catches both stall stops. At `bottom − 16` the loop moves 1,160 px/s (`:597–605`). Any 150 ms stall
    stop caps one burst at about 174 px, or at most 290 px with the 0.25 s `dt` cap. So the poll fails on m6c1 and on
    m6c2.
  - Optionally, fire a second `dragover` after the poll and poll for a further rise.
  - Run it on `webkit-landscape` and `webkit-portrait` as well as `chromium-landscape`.

### A2. minor: nothing guards fix 3, and test (b)'s order check never runs

- **File:line:**
  - Fix 3:
    - `PageNavigator.tsx:1133–1136`: the card's `onDragEnd` clears `draggedPageId`;
    - `:620–644`: the document's `dragend` and `drop` listener clears it through `setTimeout(0)`.
  - Test (b): `e2e/q2-navigator.spec.ts:132–237`. Its foreign drop uses `types: ['Files']` (`:197–216`). Its order
    check is at `:218–229`.
  - The note's proof rows: `docs/notes/Q2.md:68–70`.
- **What is wrong:**
  - **Nothing fails without fix 3.** With both `clearDraggedPage()` calls removed (m6b3), test (b) and unit test 3 stay
    green. The type gate at `:1139` rejects (b)'s `['Files']` drop before the stale id matters, so (b) cannot see
    whether the id was cleared.
  - **A stale id still has effects that the gate does not stop:**
    - The body's `onDragOver` (`:1035–1041`) auto-scrolls during any later `text/plain` drag, because
      `hasPageDragType(ev, true)` accepts it.
    - A drop with empty `types` or no `dataTransfer` falls back to the stale id (`:1143–1144`) and reorders that page.
    - The pinned card stays mounted off-screen until the navigator closes.
  - **(b)'s order check is dead.** `__nen.editor` has no `pages` (`src/app/editor/e2e.ts:5–10`). So `currentOrder` is
    always `[]`, and the `if` at `:227` skips its only assertion (`:228`). Only `:234–236` checks the order.
  - **The note's proof table overstates.**
    - The rows at `Q2.md:68–70` were run with the whole file at `ee1e20b`. There, (b) fails at `:169`, before its
      foreign drop.
    - Reverting one fix at a time gives a different picture:
      - fix 1 is guarded by `b4-pages` R1, not by (a) (m6a; see A4);
      - fix 2 is guarded by R12 (m6c1) and by (c) (m6c2);
      - fix 3 is guarded by nothing.
- **Suggested fix:**
  - After the cancel in (b), add a check that sees the stale id, and show that it fails on m6b3. Either:
    - dispatch a `drop` with no `dataTransfer` (or empty `types`) on a visible card, and assert that the order does not
      change; or
    - fire a bottom-edge `dragover` with no `dataTransfer`, and assert that `scrollTop` does not move.
  - Remove the dead check at `:218–229`, or read the order from the DOM as `:234–236` does.
  - Correct the rows at `Q2.md:68–70`.

### A3. minor: CropOverlay's `typeof engine.subscribe` guard exists only for a stale test mock

- **File:line:** `src/features/images/ui/CropOverlay.tsx:568–575`. The note discloses it at `docs/notes/Q2.md:47`.
- **What is wrong:**
  - A real `Engine` always has `subscribe`, so the guard never fires in production.
  - It was added so that `CropOverlay.test.tsx` passes. That file's mock engine has no `subscribe`.
  - That test has failed 13 of 14 since Stage 1's `3776c1f` added the effect (u16x).
  - So the guard hides a stale mock in product code. All 14 cases now run with the exit-on-selection effect
    (KNOWN_ISSUES :261) switched off.
  - Side note: nit 16's zero-size guard (`:307–315`) is harmless, but no test fails without it (u16a). The `NaN`
    warning went away because of the `toClient` mock fix in `CropOverlay.a11y.test.tsx`.
- **Suggested fix:**
  - Give the mock in `CropOverlay.test.tsx` a `subscribe`, and a `getSnapshot` that returns the selection and the page.
  - Drop the guard.
  - Add one case that exits crop mode when the selection becomes non-empty.
  - V1's new case in the same file uses the same `setup()`, so it is covered too.

### A4. nit: the second half of test (a) does not test fix 1

- **File:line:** `e2e/q2-navigator.spec.ts:117–129`; `PageNavigator.tsx:494`.
- **What is wrong:**
  - The test scrolls the grid to the very bottom, so `anchorAtBottom` decides where the drawer lands (`:494`), whatever
    the focus refs hold.
  - With fix 1 removed (m6a), (a) stays green. `b4-pages` R1 is the real guard.
- **Suggested fix:** scroll the grid to a middle offset, then assert that the drawer lands at the anchor page and not at
  the old focused card. Show that it fails on m6a.

### A5. nit: cards no longer cancel a foreign `dragover`, so a file dropped on a card may open in the tab

- **File:line:** `PageNavigator.tsx:188–192`. The card cancels a `dragover` only when `canAcceptDragOver` holds; at
  `8cb83a9:150–152` it always cancelled.
- **What is wrong:**
  - Fix 4, which I prescribed, makes cards accept only page drags. A foreign `dragover` is no longer cancelled, so its
    `drop` falls to the browser's default action.
  - There is no document-level drop guard. Only the canvas cancels drops (`src/features/images/extension.ts:481–482`,
    `src/app/editor/elements/extension.ts:355–356`).
  - On desktop browsers, a file dropped on a card can open in the tab and leave the app. iPadOS is **unverified**.
- **Suggested fix:**
  - For foreign types, cancel `dragover` and `drop` and do nothing else: no reorder and no auto-scroll.
  - Or add an app-level drop guard, with a KNOWN_ISSUES entry.

### A6. nit: the pinned card is `aria-hidden`, but its buttons stay focusable

- **File:line:**
  - `PageNavigator.tsx:161`: the card is `aria-hidden` while `pinnedOffscreen`;
  - `:162–175`: the style moves it to `position: fixed` at −9999 px with `opacity: 0`;
  - `:200` and `:246`: its two buttons have no `tabIndex`.
- **What is wrong:**
  - During a drag, Tab can reach two buttons inside an `aria-hidden` subtree that is off-screen and transparent.
  - That is axe's `aria-hidden-focus` pattern, and the focus would not be visible (2.4.7, 2.4.11).
  - It lasts only while a drag is in progress, hence a nit.
- **Suggested fix:** set `inert` on the pinned card, or `tabIndex={-1}` on both buttons, while `pinnedOffscreen`.

### A7. nit: the overlay region's name repeats the selection menu's group name, and the region renders empty

- **File:line:**
  - `src/app/editor/EditorScreen.tsx:389–393`: the region, named by `t('a11y.menuControls')`, "Additional options";
  - `src/ui/overlays/ContextMenu.tsx:246–253`: the bottom group's default name is the same key;
  - `src/app/editor/selection/SelectionMoreMenu.tsx:218`: it passes `bottomSlot` with no `bottomSlotLabel`.
- **What is wrong:**
  - With the selection More menu open, VoiceOver hears an "Additional options" region. Inside it is a menu with an
    "Additional options" group.
  - The coordinator's rule (the landmark's name repeats no menu's name) holds, and axe passes. But the two names are
    the same string.
  - The region is rendered whenever `slotProps` exists, so at rest it is an empty named landmark in the rotor.
- **Suggested fix:**
  - Give the selection menu's steppers their own `bottomSlotLabel`, from an existing key if one fits, or give the region
    its own name.
  - Render the region only when the slot has content.

### A8. nit: the shots miss the gallery More menu, and the "after" shots predate the final commits

- **File:line:** brief `:38–39` asks for shots of the gallery's ToolbarFixture More menu; `.shots/Q2/` has none.
- **What is wrong:**
  - The "after" shots were taken at 15:03, before the three source commits at 15:14.
  - So the shots do not prove the final state.
  - I took the missing shots on the final code (see "Screenshots"). They show the expected result, so nothing more is
    needed.
- **Suggested fix:** none for round A. Next time, take the shots after the last source commit.

### A9. nit: the KNOWN_ISSUES text overstates its tests, and :226 has no line

- **File:line:** `docs/notes/Q2.md:75–88`, the replacement text for :221.
- **What is wrong:**
  - The replacement describes the fixes accurately.
  - Its "Covered by" line names `PageNavigator.a11y.test.tsx` and `q2-navigator.spec.ts`. But fix 3 has no guard (A2),
    and fix 2's main guard is `b4-pages` R12.
  - KNOWN_ISSUES :226 (focus restore) gets no text, although Stage 1 plus fix 1 resolve it. R1 and the first half of
    (a) guard it.
- **Suggested fix:**
  - Add `b4-pages` R1 and R12 to "Covered by", and drop the claim for fix 3 until A2 lands.
  - Write a resolved line for :226.
  - Coordinator: move both to Resolved (`docs/KNOWN_ISSUES.md:4`, `:872`).

## The seven cases

| Case | Test | Ticket 62 | Ticket 52 |
|---|---|---|---|
| R1 | `b4-pages.spec.ts:195` | passed (`webkit-landscape`) | passed (`chromium-landscape`) |
| R12 | `b4-pages.spec.ts:695` | passed (`webkit-landscape`) | passed |
| The pill's name | `b4-pages.spec.ts:126` (locator `:165`) | passed (`webkit-landscape`) | passed |
| SEL-1 | `d4c-editor.spec.ts:821` | passed (`chromium-landscape`) | passed |
| F4 | `u1-a11y-and-shell.spec.ts:462` | passed (`chromium-landscape`) | passed |
| Canvas menu, landscape | `b3s-anatomy.spec.ts:403` (was `:401`) | passed (`chromium-landscape`) | passed |
| Canvas menu, portrait | `b3s-anatomy.spec.ts:403` | passed (`chromium-landscape`) | passed |

## Fix guards: mutation table

Each row is one change in a `/tmp` copy of the head.

| Copy | Mutation | Result |
|---|---|---|
| base | none; four unit files: `overlays.a11y`, `PageNavigator.a11y`, `CropOverlay` and `CropOverlay.a11y` | 25 of 25 pass, no `NaN` |
| u13 | nit 13: OverlayHost's 1 s age check removed | `overlays.a11y.test.tsx` test 6 fails |
| ucp | the `'Clear page'` literal back | `PageNavigator.a11y.test.tsx` test 1 fails |
| uf5 | fix 5: the `try/catch` removed | test 2 fails: `page.reorder` not invoked |
| upin | fix 4: the pin disabled | test 3 fails: "expected null to be <div…>" |
| ugate | fix 4: the type gate always true | test 3 fails at `:270` (`defaultPrevented`) |
| u16a | nit 16: the zero-size guard removed | 16 of 16 pass, no `NaN`: **unguarded** |
| u16b | the `typeof subscribe` guard removed | `CropOverlay.test.tsx`: 13 of 14 fail, "engine.subscribe is not a function" (A3) |
| u16x | `CropOverlay.tsx` and its a11y test at `ee1e20b` | 13 of 14 fail, plus a `NaN` line |
| m6a | fix 1: `else if (!inList)` removed | (a) passes; `b4-pages` R1 fails at `:324` |
| m6c1 | fix 2: a loop-only 150 ms stall stop | (c) passes; R12 fails at `:747` |
| m6c2 | fix 2: the `ee1e20b` stall stop, which also nulls the id | (c) fails at `:284` (174, not > 224) |
| m6b1 | fix 4: the pin disabled | (b) fails at `:172` |
| m6b3 | fix 3: both `clearDraggedPage()` calls removed | (b) passes, and unit test 3 passes: **unguarded** (A2) |
| m6b2 | fix 4: the gate always true | (b) passes; unit test 3 catches it |
| m2 | issue 2: the `EditorScreen` region removed | the audit's "Editor resting" fails at `:296`: axe `[moderate] region` on `._menuList_…` |
| m7 | issue 7: `ElementsPopover` and its CSS at `ee1e20b` | the audit fails at `:232` |
| m10 | issue 10: `SettingsScreen` and `Settings.module.css` at `ee1e20b`, on `webkit-slim` | the audit fails at `:384` (`backOverflow` 27) |

The E2E rows ran on `chromium-landscape` unless noted. Of the 13 product changes, 11 are guarded. Fix 3 and the
zero-size guard are not. The `subscribe` guard counts as guarded only because the mock is stale (A3).

## Screenshots

- **The builder's 20 shots in `.shots/Q2/`.** The "before" shots are from 14:53 and the "after" shots from 15:03, both
  before the 15:14 commits (A8).
  - **12 overlay shots** (the canvas context menu, the selection bar with its More menu, and crop mode, at 1180×820 and
    320×800):
    - stacking is unchanged;
    - the 320 canvas-menu pair is byte-identical;
    - the crop shots were caught mid-fade, before and after alike, which is not caused by round A.
  - **8 Settings header shots:** before, "Settings" runs into the title; after, an icon-only chevron, and the title is
    ellipsised.
  - **No gallery More-menu shots** (A8).
- **My eight shots of the final code** (`webkit-slim`), in `.shots/Q2-review/round-a/`:
  - `settings-head-{320,375}-{light,dark}-webkit-slim.png`:
    - the back button sits at x=20 and is 44 wide;
    - the title starts at x=72 and is 150.5 wide at 320 pt and 205.5 wide at 375 pt;
    - the back button's overflow is 0, and its accessible name is "Settings";
    - it reads: chevron, "General & ap…" (320) or "General & appeara…" (375), "Done".
  - `gallery-more-1180x820-webkit-slim.png`: the popover sits below the toolbar, unclipped, with one menu.
  - `gallery-more-320x800-webkit-slim.png`: a bottom sheet over a scrim, with one menu. The gallery is E2E-only.
  - `settings-body-320-dark-{general,pencil}.png`: the residual below.
- **The ellipsised title is acceptable.** The original issue 10 allowed an ellipsis. The brief's "without truncating the
  title" (`:50–51`) applies to the other layout it offers, not to the icon-only button.

## Queued runs

- **Ticket 62 (mine)**, slot 2, 15:29:35. Log:
  `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/q2-a11y-20261209-152934.log`.
  - `webkit-landscape` (`b4-pages` and `q2-navigator`): 13 passed and 1 failed, 54.2 s. The failure is (c) at `:279`
    (A1).
  - `chromium-landscape` (`d4c-editor`, `b3s-anatomy`, `u1-a11y-and-shell` and `q2-a11y-audit`): 34 passed, 1.9 min.
  - Total: 47 of 48.
- **Ticket 52 (the builder's)**, 15:14:38, on the final code. Log: `…/ci-logs/q2-a11y-20261209-151437.log`.
  - `chromium-landscape`, 19 specs: 184 passed, 6.9 min. The note's count of 19 is right; my earlier count of 20 was
    wrong.
  - `webkit-slim`: 6 passed, 58 s.
  - Total: 190 of 190.
  - It never ran `q2-navigator` or `b4-pages` on WebKit.

## Seams

Checked with `git merge-tree --write-tree` at 16:00. Every merge is clean (rc 0).

| Branch | Head | Files shared with Q2 |
|---|---|---|
| train-12 | `dab7741` (B7g merged; D4d not yet) | none |
| `d4d-handoff` | `a1c7157` | `Settings.module.css`, different rules; `ToolbarCapsule.tsx`, Stage 2 part 1 lines only |
| `t12b-ui` | `bca34b9` | `Forms.module.css` and `en.ts`; round A touched neither |
| `v1-visual` | `f070be6` | **new:** `CropOverlay.tsx`. V1 only swaps two icons: `zoom-out` for `minus` and `zoom-in` for `plus` |
| `b7g-pdf-refit` | `a02c1bc` (merged into train-12) | none |
| `h1-deploy` | `033eb9c` | none |
| `t12a-audio-segment` | `0b36130` | none |

- **D4d and `Settings.module.css`:** D4d changes `.stack`'s `padding-block-end` (`b7d66f6`). Q2 changes
  `.stackHeader`, `.stackBody`, `.backButton` and `.backLabel`, and adds the 599 px query.
- **D4d and Settings geometry:** D4d's compact-Settings `d4d-geometry` test does not target the back button. Run it
  again once both branches have landed.
- **V1 and `CropOverlay.test.tsx`:** V1 adds a case that uses the same mock `setup()`. On the merged Q2 + V1 tree,
  `CropOverlay.test.tsx` and `CropOverlay.a11y.test.tsx` pass 17 of 17.

## Fences and scope

- Round A did not touch the fenced files:
  - `ToolbarCapsule.tsx`;
  - T12b's files;
  - V1's files;
  - `en.ts` or `ia.md`.
- **The locator edits match the brief and change locators only:**
  - `region` became `getByRole('menu', { name }).locator('xpath=..')` at `d4c-editor` :835, :879 and :904, and at
    `b3s-anatomy` :64 and :386;
  - `b4-pages:165` became `/of 3\b.*page navigator/i`;
  - `b3s-anatomy:401` is now `:403`.
- **One extra file:** `src/app/editor/selection/CanvasContextMenu.test.tsx:49–51,138`.
  - It is within the Stage 1 paths, and the change is locator-only.
  - The file was broken since Stage 1.
  - The note discloses it (`Q2.md:35`).

## Round A items: status

| Item | Status | Guard |
|---|---|---|
| Issue 1, fixes 1–5 | done and correct | fix 1: R1; fix 2: R12 and (c); fix 3: none (A2); fix 4: (b) and unit test 3; fix 5: unit test 2 |
| Issue 1, fix 6 (tests) | done, with gaps | A1, A2, A4 |
| Issue 1, the :221 text | done | A9 |
| Issue 2 | done | the audit (m2) and its step 8 (`q2-a11y-audit.spec.ts:280–339`), light and dark |
| Issue 3 | done | `b4-pages:126` |
| Issue 7 | done | the audit, `:232–234` (m7) |
| Issue 10 | done; the title ellipsis is acceptable | the audit, `:361–388`, on `webkit-slim` in light (m10). One residual, outside the brief (below) |
| Nit 11 | done: the prop is dropped from Sheet, Dialog and Popover; OverlayHost keeps its own | typecheck |
| Nit 13 | done | `overlays.a11y.test.tsx` test 6 (`:186`) |
| Nit 16 | done; the `NaN` warning is gone | see A3 |
| Nit 17 | done | none needed |
| `'Clear page'` became `t('toolOptions.clearPage')` (`PageNavigator.tsx:926`) | done | `PageNavigator.a11y.test.tsx` test 1 (`:136`) |

## Residual from issue 10, outside the round-A brief

- **The overflow.** At 320 pt, in both themes, a segment label in Settings → Pencil & touch still overflows its segment
  by 13 px and runs into "Draw".
  - The label is "Scroll (recommended)", `settings.oneFingerScroll`, at `src/app/keyboard/SettingsRows.tsx:187`.
  - Shot: `.shots/Q2-review/round-a/settings-body-320-dark-pencil.png`.
  - At 375 pt, nothing in General or Pencil & touch is truncated (`findTruncatedControls`, both themes).
- **Why it is not a round-A finding.**
  - My first review listed it only as evidence under issue 10: 14 px at `ee1e20b`, 11 px with the base CSS.
  - The round-A brief did not ask for it.
  - Q2's edge band still adds about 2 px to it.
- **Suggested route:** Q2b, or a KNOWN_ISSUES line. The fix is to let the segmented control wrap its labels, or stack
  its segments, at compact widths.

## Outside Q2: the token guard fails on train 12

- **The failure.** `src/app/settings/tokens.guard.test.ts` fails on "every var(--x) in src/app/settings/\*\* and
  src/app/onboarding/\*\* is defined in tokens.css or locally".
  - `Settings.module.css:148` and `:150` use `--nen-status-band`.
  - The variable is defined in `src/app/status/StatusHost.module.css:42`, which the guard does not read.
- **Where it fails.** It fails the same way at base `8cb83a9` and on train-12 `dab7741`.
  - The cause is D4b's `df819c3` (09:48, "reserve docked banner band for Library, toast, and Settings").
  - D4d's `a1c7157` adds a third use (`:164`).
- **Why no CI log shows it yet.** No full CI has run on train 12 since D4b merged. The train-11 run at 11:59 ran on a
  tree without `df819c3`.
- **Fix,** for D4b's owner or the coordinator: either let the guard accept the custom properties that `StatusHost`
  sets, or move a default for `--nen-status-band` into `tokens.css`.

## Checked and fine (round A)

- **Issue 2.**
  - The `editor.overlay` slot sits inside one region. ContextMenu's outer `div` has no role or name, so the U1 P4 fix
    stays.
  - The gallery's ToolbarFixture More menu is inside a landmark.
- **Issue 7:** there is no scroll container when the list is empty, and no `Elements` region (`:232–234`).
- **Issue 10's check** asserts that the back button ends before the title starts, and that the back button has no
  overflow (`q2-a11y-audit.spec.ts:370–384`).
- **The `onBlur` handler** (`PageNavigator.tsx:1073–1078`) still clears the ref only for a related target outside the
  list. Fix 1, in the tracking effect, covers the unmount case, so I do not raise it.
- **The note's ticket 52 totals** match the log.
- **Fix 4's pin** keeps the dragged card's own `dragend` firing after it scrolls out of the window. m6b1 and upin
  prove it.

## Unverified (round A)

- On a real iPad:
  - how often iPadOS fires `dragover` while the pointer is still, and whether test (c)'s premise matches it;
  - what a file dropped on a navigator card does in iPadOS Safari (A5);
  - how VoiceOver reads the "Additional options" region and group (A7).
- The cause of the 0 that (c) received in ticket 62, because the trace was lost (A1).
- D4d's compact-Settings geometry once both branches have landed.

---

# Q2b review

**VERDICT for Q2b (head `1b64a66`): FIX NEEDED.**

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). The builder was the neon builder (gemini-4-neon in the earlier
  rounds; the note does not name it). Date: 2026-12-09 (UTC).
- **Change:** branch `Kav-1n/q2b-audit`, reviewed as `git diff 58055a3..1b64a66`: 16 files, +981/−166. Seven commits:
  - `1a3a52f` (16:56): issues 4–6, A7 and the 320 pt segment wrap;
  - `bf74623` (17:01): nit 18;
  - `25449e1` (17:01): merge of train-12 `7e0c10b` (H1, T12b);
  - `83199dc` (17:03): the GalleryScreen search label and the gallery status and sync sweeps;
  - `203850f` (17:07): merge of train-12 `58055a3` (D4d);
  - `a918b77` (17:13): minor 8, nit 14 and KI (d);
  - `1b64a66` (17:21): the note.
- **Contract:**
  - the build briefs, `/tmp/coordmsg/train12/handoff-Q2b.md` and `handoff-Q2b-merge.md`;
  - my review brief, `handoff-Q2b-review.md`, and its ten checks;
  - the "Suggested fix" of each item in this file, A7 (`:950–966`) and the issue 10 residual (`:1125–1137`);
  - KI (d), `docs/notes/D4d-review.md:920–929`;
  - the builder's "Q2b" section, `docs/notes/Q2.md:496–581`.
- **Scope:** issues 4, 5 and 6; minors 8 and 9; nits 12, 14 and 18; A7; the issue 10 residual; KI (d); and the
  GalleryScreen label. Items closed in round A are not re-raised.
- **`npm run ci`:** not run.
  - My one queued run was ticket 123.
  - Everything else ran directly, one spec and one project per command, under `nice -n 10` and `timeout`, on port
    5896.
  - Mutants and probes ran in `/tmp` copies, which I deleted at the end.
- **Evidence kept**, in the gitignored `.shots/Q2b-review/`: 90 screenshots in 45 head/base pairs, listed under
  "Screenshots (Q2b)".

## Summary (Q2b)

**FIX NEEDED: 1 blocker, 0 majors, 4 minors and 6 nits.**

- **The audit now fails on `webkit-split` (B1, blocker).**
  - At head, three of its four tests fail at 507 × 1180. At base `58055a3`, all four pass.
  - The new focus-walk floors and the Settings readiness wait key off the project name `webkit-slim`. So 507 pt gets
    the regular floors, and waits for a 'General' heading that its stack layout never shows.
  - Full CI runs every project with `retries: 0`, so train 12's full CI would be red.
  - Neither build brief's run shape included the `@layout` projects, so the builder's runs could not show it.
- **The product fixes are right.**
  - KI (d): with the coach dismissed, the three Settings → Sync controls stay inside their card at 320 pt, at 100, 150
    and 200 %, in both themes. With the base CSS, they run past the card at 200 %.
  - A7, the issue 10 residual at 100 %, minor 8 (one copy of the maths), nit 14 and the GalleryScreen label are done.
- **The audit's new checks catch what they claim, with gaps.**
  - The five builder mutants I reran are all caught, and so is my `mb0`.
  - Trash's "Delete now" dialog is never swept (B2), and no focus walk runs inside an overlay (B3).
  - The pe:none scan misses a painted child of a transparent fixed wrapper (B7), and the ring check has gaps (B8).
- **At 320 pt the install coach mark covers the KI (d) controls, and runs off the top at 150 and 200 % (B4).** The
  coach predates Q2b; Q2b makes it 61 px taller at 200 %.
- **One-word segment labels still spill out at 320 pt (B6).** Head is better than base, or within 1 px, in every
  segment.
- **No new strings.** `src/ui/strings` (with `en.ts`) and `ia.md` are unchanged.
- **Seams are clean** against train-12 and four open branches. V1 shares only `Button.a11y.test.tsx`, and merges
  cleanly.

## Findings (Q2b)

### B1. blocker: the audit fails three of its four tests on `webkit-split`, so train 12's full CI would be red

- **File:line:**
  - `e2e/q2-a11y-audit.spec.ts:137`, `:237` and `:421` set `isCompactProject` to
    `testInfo.project.name === 'webkit-slim'`.
  - That flag picks the focus-walk floors at `:191` (4 or 10 stops), `:248` (3 or 6) and `:442` (6 or 10), and the
    Settings readiness branch at `:436–441`.
  - It also gates `:447` and `:475`, and the `!isCompactProject` branches at `:263`, `:309`, `:370` and `:409`. No run
    has reached those branches at 507 pt, because the Editor test fails first, at `:248`.
  - The floor is asserted at `e2e/support/geometry.ts:412–415`.
  - `playwright.config.ts:166–176` defines `webkit-split` (507 × 1180, `grep: /@layout/`), `:89` sets `retries: 0`,
    and `scripts/ci.ts:59–61` runs all eight projects.
- **What is wrong:**
  - 507 pt is the `medium` width class (`src/design/tokens.ts:480–486`, `src/app/layout/widthClass.ts:10–16`), but
    the audit treats every project except `webkit-slim` as regular.
  - Below 744 pt, Settings uses the single-column stack (`SettingsScreen.tsx:92`, `:202`), so the 'General' heading
    that the readiness wait expects never appears.
  - At 507 pt, the Library walk reaches 9 stops and the Editor walk 5, under the regular floors of 10 and 6.
  - The base audit has neither floors nor the 'General' wait, which is why base passes.
  - Neither build brief's run shape included `webkit-split`, `webkit-1024` or `webkit-pro13`, so the builder's runs
    could not show it.
- **Evidence:**
  - Direct runs on `webkit-split` at head: 3 failed and 1 passed, twice (23.4 s and 22.6 s):
    - Library (`:134`): "Focus walk visited only 9 stops (expected >= 10)";
    - Editor (`:233`): "Focus walk visited only 5 stops (expected >= 6)";
    - Settings (`:418`): `toBeVisible` on the 'General' heading at `:439` found no element;
    - Reflow (`:824`) passed.
  - The same spec at base `58055a3` on `webkit-split`: 4 passed (29.4 s).
  - At head, `webkit-1024` passed 4 of 4 (52.1 s) and `webkit-pro13` 4 of 4 (59.3 s).
- **Suggested fix:**
  - Key the branches on the viewport width (`page.viewportSize()?.width`), not the project name. Expect the stack
    below 744 pt, and pick the floors by width class.
  - Set the medium floors from the counts at 507 pt (Library 9, Editor 5). Measure the Settings count at 507 pt after
    the readiness fix.
  - Rerun the audit on `webkit-split`, `webkit-1024` and `webkit-pro13` as well as the brief's four projects.
  - For the coordinator: when a brief changes an `@layout` test, put the `@layout` projects in its run shape.

### B2. minor: Trash's "Delete now" dialog is never swept

- **File:line:** `e2e/q2-a11y-audit.spec.ts:158–174`: the locator `/Options for Old Scratchpad/i` (`:159–161`) and
  the guard `if (await trashedOptions.isVisible())` (`:162`). The claim is at `docs/notes/Q2.md:520`, and coverage
  row 2 at `:545`.
- **What is wrong:**
  - The trashed seed is 'Old Draft' (`:89`), not 'Old Scratchpad'. So the guard is always false, and the block is
    skipped without a failure.
  - The Trash row has a direct "Delete now, Old Draft" button (`src/app/library/index.tsx:1384`,
    `library.deleteNowA11y` at `en.ts:747`). It opens the `deleteNow` dialog (`index.tsx:1016–1031`), an
    `alertdialog` (`Dialog.tsx:32`).
  - Empty Trash (`:175–185`) is swept, but behind the same kind of guard (`:176`).
- **Evidence:** an instrumented copy logged `trashedOptions=false` on `chromium-landscape` and `webkit-slim`.
- **Suggested fix:**
  - Use `getByRole('button', { name: 'Delete now, Old Draft' })` with hard expects. Sweep the dialog in both schemes,
    press Escape, and assert that it closed.
  - Make the Empty Trash sweep unconditional too.
  - Correct `Q2.md:520` and row 2.

### B3. minor: no focus walk runs inside an overlay, and the sheet walk is light only

- **File:line:**
  - Walks run only at `:191`, `:248` and `:442`, on the resting screens.
  - The new-notebook sheet gets one light-only `expectFocusNotObscured` at `:208` (`maxSteps: 20`, `minStops: 4`).
  - In the Pen popover, six Tabs check only that focus stays inside (`:267–277`).
- **What is wrong:** issue 5's suggested fix (`:297` of this file) asked for walks "in dark too, and inside each
  overlay the audit opens". The note's issue 5 entry (`Q2.md:514–518`) does not mention overlays.
- **Suggested fix:** walk, in at least light and dark, inside the Pen popover, the More menu, Elements, the page
  navigator, the Find bar, the canvas menu, the selection More menu and the new-notebook sheet, with caps and floors
  sized to each. Or say in the note why not.

### B4. minor: at 320 pt the coach mark covers the KI (d) controls and runs off the top at 150 and 200 %

- **File:line:**
  - `src/app/settings/sections/Sync.tsx:178–182` mounts `InstallCoachMark` in the Sync pane, and
    `src/app/pwa/installHint.module.css:2` fixes its card to the viewport.
  - Q2b's `.actions` changes (`installHint.module.css:75–84`) wrap the coach's buttons, which makes the coach 61 px
    taller at 200 %.
  - The KI (d) test is `e2e/q2-a11y-audit.spec.ts:553–693`. Its edge checks are at `:595–603`.
- **What is wrong:**
  - While the coach is up, a pointer cannot reach the covered controls, and keyboard focus on them can be hidden
    (2.4.11).
  - At 150 % the coach's top is above the viewport. At 200 % its heading, intro and Close are off-screen, and nothing
    scrolls them into view (1.4.4, 1.4.10). It does not close on Escape.
  - The KI (d) test measures the Settings controls themselves, which is right. But it checks only their left and right
    edges, so it passes with the coach over them.
  - The coach predates Q2b, and the KI (d) entry did not name it.
- **Evidence:**
  - Probe with the coach up: at 100 %, the hit-test on "Request protection" lands on a coach list item, and on "Check
    for updates" on the coach's actions row. At 150 %, "Check for updates" hits "Remind later".
  - The coach card is fixed with its bottom at y 784. Its top is at y 307.7 at 100 %. At 150 % it is at −25.5 (base
    −20.8), with Close at y 2.6. At 200 % it is at −543.5 (base −482.1).
  - The builder's `settings-sync-320-200-{light,dark}.png` are byte-identical to its
    `install-coach-320-200-{light,dark}.png` (md5 `f8183fd5…` and `062e3200…`). They show the lower part of the
    coach, with the Settings controls behind it.
  - My shots: `coach-320-*` and the with-coach `settings-sync-320-*` set.
- **Suggested fix:**
  - At compact widths, cap the card at `max-block-size: calc(100dvh - 2 * var(--size-edge-band))` with
    `overflow-y: auto`. Consider closing it on Escape.
  - In the test, assert that the coach's top is ≥ 0 (or that it scrolls). Measure the controls after "Remind later",
    or assert that nothing covers them.
  - Or record it as a KNOWN_ISSUES line.

### B5. nit: coverage rows 1, 4 and 5 claim more than the audit sweeps

- **File:line:** the coverage map, `docs/notes/Q2.md:544–548`; the Settings loop, `e2e/q2-a11y-audit.spec.ts:444–520`.
- **What is wrong:**
  - **Row 5 (`:548`).** `stackView` is set only on mount (`SettingsScreen.tsx:93–95`), so the hash `goto` at `:445`
    does not open a section in the stack. The loop then returns to the list (`:471–473`, `:513–514`). So on
    `webkit-slim` all eight sweeps scan the section list, and Sync at 320 pt gets only KI (d)'s edge checks. The loop
    predates Q2b; the row's claim is new.
  - **Row 1 (`:544`).** Its `u1-a11y-and-shell` cases and `t10a-notifications` never open `InstallCoachMark`. Axe
    reaches the coach only through [SET-1]'s Sync pass at 820 and 1180 pt, which the row does not name. At 320 pt the
    coach gets no axe pass: the KI (d) test (`:553–693`) has no `expectNoAxeViolations`, `expectGeometryPass` or
    `sweepSchemes`.
  - **Row 4 (`:547`)** claims 507 × 800, but no spec runs at 507 × 800. Other specs run at 507 × 820, 507 × 900 and
    507 × 1180.
- **Evidence:** an instrumented copy showed no back button and the section list on all eight passes at 320 pt. Rows 1
  and 4 are from reading the named specs.
- **Suggested fix:** in the loop, tap `settings-nav-<id>`, wait for `settings-pane-<id>`, sweep, then go back. Add an
  axe and geometry sweep to the KI (d) case. Or correct the rows.

### B6. minor: one-word segment labels still spill out of their segments at 320 pt

- **File:line:** `src/ui/primitives/Forms.module.css:55–62`, the new `max-width: 400px` rule.
- **What is wrong:**
  - The rule lets a label wrap between words, but a single word wider than its segment still overflows.
  - At 100 %, "Automatic" (Focus puck corner, in Toolbar & presets) overflows by 13 px: the text spans x 29.5–99.0 in
    a segment at x 42.0–86.4. "Bottom left" and "Bottom right" run from edge to edge.
  - At 200 %, five groups still overflow (table).
- **Evidence:** overflow per segment in px, from a probe of every SegmentedControl a 320 pt user can reach, on
  `webkit-slim`:

  | Group, text size | Head | Base |
  |---|---|---|
  | One-finger drag, 100 % | fits | 13 |
  | Focus puck corner, 100 % | 13 ("Automatic") | 12/3/8/14/17 |
  | Appearance, 200 % | 2 ("System") | the group's right edge at x 354 |
  | One-finger drag, 200 % | 44/13/24 | 88/12/24 |
  | Writing hand, 200 % | fits | 31/26 |
  | Default dock, 200 % | 1/10/2/5 | 0/12/1/5 |
  | Focus puck corner, 200 % | 48/3/9/25/23 | 47/28/38/50/58 |
  | Width, 200 % | fits | 19/20 |
  | Gestures, 100 and 200 % | fits | fits |

  - Head is better than base, or within 1 px, in every segment.
  - Segments stay at least 44 pt tall and equal in height, with centred text.
  - Shots: `seg-320-*`.
- **Suggested fix:** at compact widths, stack the segments or let the group wrap (`flex-wrap: wrap`). Optionally add
  a 320 pt × 200 % overflow check to the audit.

### B7. nit: the pe:none scan misses a painted child of a transparent fixed wrapper

- **File:line:** `e2e/support/geometry.ts:279–289`.
- **What is wrong:** `pointer-events: none` is inherited, but the scan looks only at nodes that are fixed or sticky
  themselves (`:282`) and painted themselves (`:287–289`). A painted static child of a transparent fixed wrapper is
  skipped.
- **Evidence:** `mc4t` (the `mc3t` bar as a transparent fixed wrapper with a painted child) passes. `mc3t` is caught.
- **Suggested fix:** also scan the painted descendants of fixed and sticky nodes, or set `pointer-events: auto` on
  them for the hit-test and restore it after.

### B8. nit: gaps in the focus-ring check

- **File:line:** `e2e/support/geometry.ts`: `parseColor` at `:141–151`, the shadow ring at `:339–341`, the border
  fallback at `:355–362` and the ratio gate at `:364`.
- **What is wrong:**
  - An outline colour that `parseColor` cannot read (`oklch()`, `color()`) leaves `bestRatio` at 0, and `:364`
    passes it.
  - Only the first colour in `box-shadow` is judged (`:339`).
  - With a shadow ring and no outline, a resting border of at least 1 px at 3:1 or more also counts (`:355–362`). So a
    control can pass with no visible change on focus.
  - Nothing compares the focused style with the unfocused one.
- **Evidence:** reading, and `mb0`. It is caught only because the alpha of the first shadow colour, 0.08, is under
  the 0.1 cut-off at `:341`.
- **Suggested fix:** fail on a colour it cannot read, parse every shadow colour, and require a change from the style
  after `blur()`.

### B9. nit: minor 8's unit test pins neither the 3:1 boundary nor the 8-digit path

- **File:line:** `src/app/editor/toolbarItems.a11y.test.ts:58–108` (the presets at `:87–89`);
  `src/app/editor/toolbarItems.ts:195–200`.
- **What is wrong:** the test colours sit at 1.03–1.21:1 or 13.1–17.1:1 against the surfaces, and all are 6-digit.
  The real presets are `#RRGGBBFF`.
- **Evidence:** `u8-thr2`, `u8-thr12` and `u14-noslice` survive. The Reflow test's seeded `#RRGGBBFF` presets
  (`e2e/q2-a11y-audit.spec.ts:955–1030`) probably catch `u14-noslice` (**unverified**).
- **Suggested fix:** add presets at about 2.9:1 and 3.1:1 against each surface, and one `#RRGGBBFF` preset.

### B10. nit: the A7 check does not assert that the region goes away

- **File:line:** `e2e/q2-a11y-audit.spec.ts:240` (no region at rest), `:367` (one region with the canvas menu open)
  and `:375` (after Escape, only the menu's count is checked).
- **What is wrong:** nothing asserts that the "Additional options" region is removed after the menu closes or the
  selection clears.
- **Evidence:** my A7 probe shows the product is right: no region at rest, one while a menu is open, none after
  Escape.
- **Suggested fix:** assert `toHaveCount(0)` on the region after `:375` and after the selection is cleared.

### B11. nit: details in the KI (d) test

- **File:line:** `e2e/q2-a11y-audit.spec.ts:559`, `:585–592`, `:620`, `:639` and `:651–678`.
- **What is wrong:**
  - `closest('[class*="card"], section')` (`:585`) falls back to 0 and 320 when nothing matches. "Not clipped by the
    card" then silently becomes "inside the viewport".
  - The non-waiting `isVisible()` guards (`:559`, `:620`, `:639`) can skip checks without failing.
  - The `else` branch (`:651–678`) is dead: in an instrumented copy, the embedded "Don't show again" button was
    visible in all six runs (100, 150 and 200 %, light and dark).
- **Suggested fix:** assert that the card exists, use `await expect(…).toBeVisible()`, and drop the `else` branch or
  make it its own case.

## Q2b items: status

| Item | Status | Guard and notes |
|---|---|---|
| Issue 4 (2.4.7 focus visible) | done | `mb` and `mb0` caught; B8 |
| Issue 5 (full 2.4.11 walks) | mostly done: readiness waits, a settle after each Tab, the centre and four inset corners, the pe:none scan, `requireCycle`, floors, caps of 45/30/20 steps, and light, dark and HC walks | not done: walks inside overlays and the dark sheet walk (B3); the floors at 507 pt (B1); B7. `mc3t` caught; `mc1t` and `mc2t` not rerun |
| Issue 6 (coverage) | done except B2 and B5 | the 5-row coverage map; [ONB-1] opens Welcome through Settings → Help; the SafetyBanner and the gallery status and sync sweeps |
| Minor 8 | done | one copy of the maths (`toolbarItems.ts:195–200`), with the same surfaces (`#FCFCFC`, `#202025`) and threshold; the DOM attributes are unchanged; `u8-swap` and `u8-nolight` caught; B9 |
| Minor 9 | done | plain stylesheet markers; the audit is named as R3's proof (`Settings.a11y.test.tsx:5–8`) |
| Nit 12 | done | `geometry.ts:83` |
| Nit 14 | done; a colour that fails the strict check is never flagged and does not throw | `u14-noguard` caught; B9 |
| Nit 18 | done | the ratios match |
| A7 | done: `OverlayRegion` (`EditorScreen.tsx:34–57`) renders the region only while a `MutationObserver` on `childList` sees a child; the stepper group is now "Size" | `mA7` caught; B10 |
| Issue 10 residual | done at 100 % for "Scroll (recommended)" | `mRes10` caught; B6 |
| KI (d) | done for the three controls at 100, 150 and 200 %, in both themes; my no-coach shots confirm it | `mKId` caught; B4, B11 |
| GalleryScreen label (`83199dc`) | done | `u1-a11y-and-shell.spec.ts:93–97`; `mGal` not rerun |

## Fail-first proofs: mutation table (Q2b)

| Copy | Mutation | Result |
|---|---|---|
| `mb` | the builder's: `.indicatorPill:focus-visible { outline: none !important; box-shadow: none !important; }` | caught: "step 5 `<BUTTON>` "1 of 2, page navigator": no visible focus ring (outline: none 3px, box-shadow: none)" |
| `mb0` (mine) | `Pages.module.css:48–51`: the pill's `outline: 2px solid var(--focus-ring)` became `outline: none`, keeping its resting `--shadow-glass` | caught: "…box-shadow: rgba(0, 0, 0, 0.08) 0px 1px 3px 0px, rgb…", only because that first alpha is under 0.1 (B8) |
| `mc3t` | the builder's: a fixed 288 × 50 bar at top 250, `#c00`, z-index 70, `pointer-events: none`, added to `index.html` | caught: "step 2 `<BUTTON>` "Gestures" obscured by fixed/sticky(pointer-events:none) DIV" |
| `mc4t` (mine) | the same bar as a transparent fixed wrapper with a painted child | **passes** (B7) |
| `mA7` | the builder's: `OverlayRegion` always renders the region | caught at `:240`: `toHaveCount(0)`, received 1 |
| `mRes10` | the builder's: the 400 px `.segBtn` rule back to `white-space: nowrap`, on `webkit-slim` | caught: `segOverflow` received 10 |
| `mKId` | the builder's: `Settings.module.css` and `installHint.module.css` at `58055a3`, on `webkit-slim` | caught: "Request protection (200% light) right <= 300 pt", received 312.03125 |
| `u8-thr2` (mine) | `toolbarItems.ts`: the threshold `< 3` became `< 2` | passes (B9) |
| `u8-thr12` (mine) | the threshold became `< 12` | passes (B9) |
| `u8-swap` (mine) | the light and dark surfaces swapped | fails: "expected undefined to be true" |
| `u8-nolight` (mine) | the `lowContrastLight` spread removed | fails |
| `u14-noguard` (mine) | the `validRgbHex &&` guard removed | fails: "expected #RRGGBB or #RRGGBBAA, got not-hex" |
| `u14-noslice` (mine) | `slice(0, 7)` removed | passes (B9) |
| `u14-loosere` (mine) | a looser hex regex | passes; an equivalent mutant |

The E2E rows ran on `chromium-landscape` unless noted. The unit rows ran `toolbarItems.a11y.test.ts`, which passes 2 of
2 unmutated. My first `mc3t` and `mc4t` runs were invalid: a `sed` delimiter bug left them unmutated, so the table
shows the reruns. I did not rerun the builder's `mc1t`, `mc2t` or `mGal`.

## Screenshots (Q2b)

- **The builder's six shots in `.shots/Q2b/`** (the Pencil pair at 16:54, the others at 17:12):
  - `settings-sync-320-200-{light,dark}.png` are byte-identical to `install-coach-320-200-{light,dark}.png`, and
    both pairs match my `settings-sync-320-200-{light,dark}-dontshowagain-head.png`.
  - They show only the lower part of the coach. Its heading, intro and Close are cut off at the top, and the Settings
    controls are behind it, so these shots do not show the KI (d) fix (B4).
- **My 90 shots** (45 head/base pairs) in `.shots/Q2b-review/`, at 320 × 800 on `webkit-slim` unless the name gives
  another width (those ran on `webkit-landscape` and `webkit-portrait`):
  - `settings-sync-320-{100,150,200}-{light,dark}-{requestprotection,checkforupdates}-nocoach-*` (12 pairs), with
    the coach dismissed through "Remind later":
    - at head, each control sits inside the card (x 20–300), all five hit points land on it, and it is at least 44 pt
      tall: 44, 46.3 and 93.6 pt at 100, 150 and 200 %;
    - the buttons wrap below their labels and sit at the left at 100 and 150 %; at 200 % they are full-width
      (x 37–283), two-line and centred;
    - at base, at 200 %, both run past the card's right edge (to x 312 and 319.8), their right corners are clipped,
      and "Check for update" is cut off.
  - `settings-sync-320-*-{requestprotection,checkforupdates,dontshowagain}-*` with the coach up (12 pairs): the
    coach covers the controls (B4).
  - `coach-320-{100,150,200}-{light,dark}-*` (6 pairs): the coach runs off the top at 150 and 200 % (B4).
  - `coach-{820,1180}-*` and `settings-sync-{820,1180}-*` (8 pairs, 820 × 1180 and 1180 × 820): head equals base.
  - `settings-sync-{600,744}-200-light-*` (2 pairs): everything fits.
  - `seg-320-*` (5 pairs): the segment overflow (B6).

## Runs (Q2b)

- **Ticket 123 (mine)**, slot 2, 17:29:45. Log:
  `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/q2-a11y-20261209-172944.log`.
  - The audit: 26 passed (3.6 min), 7 each on `chromium-landscape`, `webkit-landscape` and `webkit-portrait`, and 5 on
    `webkit-slim`.
  - `u1-a11y-and-shell`: 13 passed (36.4 s).
  - Total: 39 of 39.
- **Ticket 119 (the builder's)**, 17:14:05. Log: `…/ci-logs/q2-a11y-20261209-171405.log`. 65 passed (6.0 min), as the
  note says.
- **Direct runs of the audit:**

  | Project | Head `1b64a66` | Base `58055a3` |
  |---|---|---|
  | `webkit-split` (507 × 1180) | 3 failed, 1 passed, twice (23.4 s, 22.6 s) (B1) | 4 passed (29.4 s) |
  | `webkit-1024` | 4 passed (52.1 s) | not run |
  | `webkit-pro13` | 4 passed (59.3 s) | not run |

- **Checks run:**

  | Check | Where | Result |
  |---|---|---|
  | Read the 16 changed files, the three briefs and the note's Q2b section | worktree | findings above |
  | Mutants: 7 E2E; 7 unit plus a baseline | `/tmp` copies | table above |
  | SegmentedControl probe: every group a 320 pt user can reach, at 100 and 200 % | `/tmp` copies of head and base, `webkit-slim` | B6 |
  | KI (d) probes: with the coach up, and after "Remind later" | `/tmp` copies of head and base, `webkit-slim` | the fix holds; B4 |
  | Width scope: Settings → Sync at 507, 600, 700, 744, 834 and 1024 pt at 100 and 200 %; the coach at 820 × 1180 and 1180 × 820 | `/tmp` copies of head and base | everything fits; head equals base |
  | Instrumented audit copies: the Trash guard, the Settings loop and the KI (d) branches | `/tmp` copy | B2, B5, B11 |
  | A7 probe: the region at rest, with the canvas menu and the selection More menu open, and after Escape | `/tmp` copy, `chromium-landscape` | correct; focus returns to Pen and to "More selection actions" |
  | The coverage map: all 5 rows, their 25 spec files and the named audit cases | worktree | all exist; rows 1, 2, 4 and 5 overstate (B2, B5) |
  | `git merge-tree --write-tree` at 18:13 against train-12 and four branches | worktree | all clean |

## Seams and fences (Q2b)

Checked with `git merge-tree --write-tree` at 18:13. Every merge is clean (rc 0).

| Branch | Head | Files shared with Q2b |
|---|---|---|
| train-12 | `a5a7a12` | none |
| `v1-visual` | `24d3b92` | `src/ui/primitives/Button.a11y.test.tsx` (minor 9's file); clean |
| `ipad-hotfix-2` | `a4ee9c6` | none |
| `d4d-handoff` | `f8297cd` | none |
| `t12b-ui` | `884b44d` | none; it is an ancestor of the head |

- **Fences:** `src/ui/strings`, `ia.md` and `e2e/d4d-geometry.spec.ts` are unchanged. HF2 shares no file with Q2b,
  and V1 shares only `Button.a11y.test.tsx`.
- **Product files:** each belongs to a listed item: `EditorScreen.tsx` and `SelectionMoreMenu.tsx` (A7);
  `toolbarItems.ts`, `ToolbarCapsule.tsx` and `src/ui/toolbar/types.ts` (minor 8 and nit 14; the maths moved out of
  the capsule); `Forms.module.css` (the residual); `Settings.module.css` and `installHint.module.css` (KI (d)); and
  `GalleryScreen.tsx` (the label, disclosed in the note).
- **The `@/ink` import** (`toolbarItems.ts:8`) is allowed:
  - `docs/ARCHITECTURE.md:103` gives colour maths to `ink/**`;
  - `src/app/editor/selection/barModel.ts:8` already imports from `@/ink`;
  - ESLint's `nen/import-boundaries` rule (`eslint.config.js:125–128`) passes.

## Outside Q2b

Head equals base for each of these.

- **`findTruncatedControls` at 200 %:**
  - the Settings nav labels "General & appearance" and "Handwriting search" at 744–1024 pt;
  - "Scroll (recommended)" and "Nothing" at 507 and 744 pt, and "Scroll (recommended)" at 834 pt;
  - the toolbar position segments at 507–1024 pt.
- **The font family picker** ("JetBrains Mono") overflows by 11 px at 320 pt and 200 %.
- **The coach at 1180 × 820** sits fixed at the top right, over the Sync pane's "Library backup" card. So [SET-1]'s
  Sync sweep at the wide sizes includes the coach, in axe and in geometry.
- **The App updates card:** the "Check for updates" icon touches its label, and the card has an empty band at the
  bottom.

## Checked and fine (Q2b)

- **The ring exceptions** are real rings: `Forms.module.css:250`, the high-contrast rules at `:397` and `:413`, and
  `Library.module.css:311`.
- **The hit-test** uses the centre and four corners inset up to 4 px, clamped to the viewport (`geometry.ts:224–233`),
  and `settleTransitions` runs after each Tab (`:83`). No false hit-test failure on six projects.
- **`requireCycle`** (`geometry.ts:416–419`) fails a walk that reaches `maxSteps` without a repeat, and no run
  reached a cap. The floors are the problem, at 507 pt only (B1).
- **Touch targets:** segments and the KI (d) buttons stay at least 44 pt tall; segments are equal in height, with
  centred text.
- **KI (d) beyond 320 pt** fits at 507–1024 pt, and the coach at 820 and 1180 pt is unchanged.
- **A7:** Escape closes each menu and returns focus to Pen and to "More selection actions". No region is left behind.
  No copy changed: `selection.size` is an existing key.
- **[ONB-1]** (`:523–551`) opens Welcome through Settings → Help and sweeps it.
- **Nit 14:** a colour that fails `/^#[0-9a-fA-F]{6}$/` after `slice(0, 7)` gets neither flag, adds no attribute, and
  does not throw.
- **The note's ticket 119 totals** match the log.

## Unverified (Q2b)

- The floors and the stack branch at 507 pt after B1's fix, and the Settings stop count at 507 pt.
- Whether the Reflow test catches `u14-noslice` (B9).
- The builder's `mc1t`, `mc2t` and `mGal`, which I did not rerun.
- On a real iPad: how VoiceOver reads the "Size" group and the "Additional options" region, and the coach in Slide
  Over with large text.

---

# Q2b fix round re-check

**VERDICT for the Q2b fix round (head `f9d78b7`): PASS.**

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5). The builder was the neon builder. Date: 2026-12-09 (UTC).
- **Change:** branch `Kav-1n/q2b-audit`, re-checked as `git diff 300bd50..f9d78b7`: 5 files, +615/−144, in one
  commit, `f9d78b7`. Before it came two merges of train-12: `d68bd9d` (`a5a7a12`) and `300bd50` (`a0398bb`).
- **Contract:**
  - the coordinator's re-check brief and its five checks;
  - the "Suggested fix" of B1–B6 and B9–B11 in "Q2b review" above;
  - the builder's "Q2b fix round" section, `docs/notes/Q2.md:585–657`.
- **Scope:** B1–B6, B9–B11 and the two merges. Out of scope, and not raised again: B7 and B8 (`geometry.ts` was
  fenced), the optional overlay walks, closing the coach on Escape, and the PageNavigator drawer's
  `trapFocus: false`. I did not redo the ten checks of the Q2b review.
- **`npm run ci`:** not run, and no queued run.
  - Every run was direct: one spec and one project per command, `--workers=1`, under `nice -n 10` and `timeout`, on
    port 5896.
  - Probes and mutants ran in `/tmp` copies of head and of base `300bd50`, which I deleted at the end.
- **Evidence kept**, in the gitignored `.shots/Q2b-recheck/`: 36 screenshots, listed under "Screenshots (re-check)".

## Summary (re-check)

**PASS: 0 blockers, 0 majors, 1 minor and 3 nits.**

- **B1 is fixed.**
  - The audit passes 4 of 4 on `webkit-split`, `webkit-1024` and `webkit-pro13`.
  - Every width branch keys off the viewport width, through a copy of `widthClassFor` that matches it.
  - The medium floors (Library 9, Editor 5, Settings 10) are the exact stop counts at 507 pt.
- **B4 is fixed.**
  - At 320 pt the coach card stays inside the viewport at 100, 150 and 200 %, with its heading and Close at the top.
    At 200 %, Tab and the wheel reach its actions.
  - At 507 and 744 pt, head equals base: the same computed style and box, and byte-identical shots once the storage
    line is masked.
  - At 150 % nothing shows that the card scrolls (R2).
- **B6 fixes the clipping, but changes more than the note says (R1).**
  - At 320 pt no label spills out of its segment, every segment is at least 44 pt tall, and the selected pill is
    intact.
  - But wrapping leaves one segment alone on a row, stretched to the full width, in 7 of the 9 groups at some text
    size. One of them is One-finger drag at 100 %, a screen that the V1 notice says does not change.
  - The rule cannot reach 507 pt and wider.
- **B2, B3, B5, B9, B10 and B11 are closed** (B3 as scoped), and no assertion was weakened.
  - The builder's B4 and B6 fail-first proofs fail as the note says.
  - My B9 unit mutants are all caught, including the three kinds that survived the Q2b review.
  - The new overlay walks check less than the shared walk, and their floors are loose (R4).
- **The two merges brought in only train-12 content:** HF2 and the D4d follow-up, then H2 and HF1. Both reproduce
  with `git merge-tree`, and their remerge diffs are empty.

## Findings (re-check)

### R1. minor: at 320 pt, wrapped segment groups leave one segment alone on a row, and the V1 notice misses a screen

- **File:line:**
  - `src/ui/primitives/Forms.module.css:56–58`, the new `flex-wrap: wrap`, acting on `.segBtn { flex: 1 1 auto; }`
    at `:15`;
  - the claims at `docs/notes/Q2.md:598`, `:643` and `:648–650`.
- **What is wrong:**
  - A wrapping flex line breaks on each segment's one-line label width (its `flex-basis: auto`), not on the narrowest
    width its label could wrap to. So groups that fit on one row at base, with a label on two lines or some padding
    used up, now wrap as well.
  - `flex-grow: 1` then stretches a segment that is alone on its row to the full 236 px track. At some text size, 7
    of the 9 groups that a 320 pt user can reach leave one segment alone:
    - One-finger drag: "Nothing" at 100 %, and "Scroll (recommended)" alone on the first row at 150 and 200 %;
    - Appearance and the three Gestures groups at 200 % ("Dark", "Off");
    - Default dock at 150 % ("Right", split from "Left");
    - Focus puck corner at 150 % ("Bottom right").
  - A lone full-width segment reads more like a separate button than like one choice of several, and splitting Left
    from Right breaks a pair.
  - The note says that groups that fit keep their single-row look and only groups that would overflow wrap (`:598`,
    `:643`), and that at 100 % only Focus puck corner changes (`:648–650`). But One-finger drag fits on one row at
    base at 100 %, and wraps to 2 + 1 at head; the builder's own `seg-320-pencil-100-light.png` shows it. So the V1
    re-shoot list is missing Settings → Pencil & touch at 100 %.
- **Evidence:**
  - A rows probe of the 9 groups at 320 pt, at 100, 150 and 200 %, head against base, on `webkit-slim` (table under
    "Segment rows at 320 pt").
  - Shots: my `rows-pencil-100-*` and `rows-toolbar-150-*`, and the builder's `seg-320-pencil-100-*` and
    `seg-320-gestures-200-*`.
  - It is not a WCAG failure: no label spills out, every segment is at least 44 pt tall, the selected pill is intact,
    and each group is still one radio group.
- **Suggested fix:** one of these, then correct `Q2.md:598`, `:643` and `:648–650`, and add Pencil & touch at 100 % to
  the V1 notice.
  - Keep one row while it fits, and stack every segment in one column when it does not. For example,
    `SegmentedControl` could measure the one-row layout with a `ResizeObserver` and set a stacked state on overflow.
  - Equal-width cells (a grid with `repeat(auto-fit, minmax(…, 1fr))`), so a wrapped row lines up with the one above.
  - `flex: 0 1 auto` with centred rows, so a lone segment keeps its own width.
  - Or keep 2 + 1 on purpose, and record it in the design system.

### R2. nit: at 320 pt and 150 % the coach card gives no sign that it scrolls

- **File:line:** `src/app/pwa/installHint.module.css:22–28`, the capped compact `.card`.
- **What is wrong:** at 150 % the card ends just under "Remind later". "Don't show again" is out of view, and nothing
  shows that the card scrolls: no cut-off line, fade or shadow, and Safari on iPad shows a scroll bar only while
  scrolling. At 200 % a cut-off line of text gives the cue.
- **Evidence:** the builder's `install-coach-320-150-{light,dark}.png`. At 200 %, Tab goes Close → "Remind later" (the
  card scrolls itself to the end) → "Don't show again", then leaves the card, and the wheel scrolls to the end too
  (`coach-320-200-{light,dark}-wheel-bottom-head.png`). I did not test touch scrolling.
- **Suggested fix:** a bottom fade or shadow while the card can scroll further, or a sticky actions row.

### R3. nit: a redundant branch in the Settings floor

- **File:line:** `e2e/q2-a11y-audit.spec.ts:627`: `widthClass === 'compact' ? 6 : widthClass === 'medium' ? 10 : 10`.
- **What is wrong:** both non-compact branches give 10. The value is right (10 stops at 507 pt), but the shape
  suggests a medium value of its own.
- **Suggested fix:** `widthClass === 'compact' ? 6 : 10`.

### R4. nit: the new overlay walks check less than the shared walk, and their floors are loose

- **File:line:** `walkMenuFocusLightDark` (`e2e/q2-a11y-audit.spec.ts:159–227`, used at `:459`) and
  `walkContainerFocusLightDark` (`:229–298`, used at `:507`); the overlay floors at `:371`, `:433`, `:459`, `:461`
  and `:505`.
- **What is wrong:**
  - The two new helpers hit-test only the centre point (`:205`, `:279`), with no inset corners and no scan for
    fixed overlays with `pointer-events: none`.
  - They count any outline of 2 px or more, or any `box-shadow` at all, as a ring (`:208–209`, `:282–283`). So a
    resting elevation shadow passes, and no contrast is checked.
  - The container walk passes if it reaches its cap of 25 without leaving or repeating, and it checks the stop it
    starts on only if focus comes back to it.
  - The floors are far under the counts at 507 pt: the new-notebook sheet 4 of 8, the Pen popover 8 of 20, the More
    menu 5 of 25 and the navigator sheet 4 of 16–19 (table under "Focus-walk floors at 507 pt").
- **Evidence:** reading, and the count probe.
- **Suggested fix:** with B7 and B8, once `geometry.ts` is open again, let these walks reuse its hit-test and ring
  check, and set the overlay floors per width class from measured counts.

## The five checks

| Check | Result | Notes |
|---|---|---|
| 1. B1 on `webkit-split`, `webkit-1024` and `webkit-pro13`, one project at a time | PASS | 4 of 4 on each (1.5, 1.6 and 2.1 min). `viewportWidthClass` (`:16–29`) matches `widthClassFor` (`widthClass.ts:10–16`) and `BREAKPOINT_PX` (`tokens.ts:480–486`). The branches that keyed off the project name (base `:137`, `:237`, `:421`, `:829` and `:1034`) are gone; the one project check left, `:1222`, picks Chromium for forced colours and predates Q2b. The medium floors are the real counts (table below). |
| 2. B4: the six coach shots, and head against base at 507 or 744 pt | PASS; R2 | In all six shots the card is inside the viewport, with its heading and Close at the top. At 507 and 744 pt, at 100 and 200 %, head and base have the same computed style (`maxBlockSize: none`, `overflowY: visible`) and box, and the four masked pairs are byte-identical. |
| 3. B6: the seg shots, General at 320 pt and 100 %, and the media query | clipping fixed; R1 | No label spills out, every segment is at least 44 pt, and the selected pill is intact. General at 320 pt and 100 % is byte-identical to base. The built rule is `@media (width<=400px)`, a viewport query, so it cannot reach 507 pt or wider. Lone full-width segments in 7 of 9 groups (R1). |
| 4. B2, B3, B5, B9, B10 and B11, and two proofs | PASS; R3, R4 | Each closes its finding (next table). The removed lines are guards, screenshot blocks and the remount workaround; no assertion is weaker. The B4 and B6 proofs fail as the note says. |
| 5. Merges `d68bd9d` and `300bd50` | PASS | Only train-12 content ("Merges" below). |

## Q2b items: status (re-check)

| Item | Status | Where and notes |
|---|---|---|
| B1 | fixed | check 1 above |
| B2 | fixed | hard `getByRole('button', { name: 'Delete now, Old Draft' })` (`:326`) and Empty Trash (`:337`); each dialog is swept in both schemes, closed with Escape, and asserted gone |
| B3 | fixed as scoped | light and dark walks in the new-notebook sheet (`:371`), the Pen popover (`:433`), the More menu (`:459`) or its compact sheet (`:461`), and the page navigator, as a sheet below 744 pt (`:505`) or as a drawer (`:507`); R4 |
| B4 | fixed | `installHint.module.css:27–28`; the KI (d) test asserts the card's top, bottom, heading and Close (`:860–870`), sweeps axe and geometry (`:888–889`), then dismisses it with "Remind later" (`:904`) before measuring the controls |
| B5 | fixed | the loop taps `settings-nav-<id>` (`:633`), sweeps the pane, and goes back (`:644`); the KI (d) test sweeps axe and geometry with the coach up and dismissed (`:888–889`, `:933–934`); rows 1, 4 and 5 are corrected |
| B6 | fixed for clipping | R1 |
| B9 | fixed | presets at 2.96 and 3.15:1 on `#FCFCFC` and at 2.87 and 3.04:1 on `#202025` (my ratios match), and two `#RRGGBBFF` presets |
| B10 | fixed | `toHaveCount(0)` on the region at `:404`, `:554` and `:597` |
| B11 | fixed | `hasCard` is returned (`:786`) and asserted (`:796`); hard `toBeVisible`; the dead `else` branch is gone |

## Focus-walk floors at 507 pt

From an instrumented copy of the audit on `webkit-split` (3 passed, 1.9 min) that logged each walk's stop count:

| Walk | Floor | Stops visited |
|---|---|---|
| Library (light, dark, HC) | 9 (`:352`) | 9, 9, 9 |
| New-notebook sheet (light, dark) | 4 (`:371`) | 8, 8 |
| Editor (light, dark, HC) | 5 (`:412`) | 5, 5, 5 |
| Pen popover (light, dark) | 8 (`:433`) | 20, 20 |
| More menu (light, dark) | 5 (`:459`) | 25, 25 items |
| Page navigator sheet (light, dark) | 4 (`:505`) | 19, 16 |
| Settings (light, dark, HC) | 10 (`:627`) | 10, 10, 10 |

- `requireCycle` is on by default (`e2e/support/geometry.ts:73`), so a shared walk that reaches its cap without a
  repeat fails.
- The shared walk's stop key includes the position (`geometry.ts:208`), which probably explains 19 against 16
  (**unverified**).

## Segment rows at 320 pt (head against base)

From the rows probe of the 9 groups on `webkit-slim`. "a \| b" is one row and "/" starts a new row. "Lone" is a
segment alone on its row at the full 236 px. "~N" is how many px a label spills out of its segment at base.

| Group | 100 % | 150 % | 200 % |
|---|---|---|---|
| Appearance | same, 1 row | same, 1 row | head: System \| Light / lone Dark; base: 1 row, System ~2 |
| One-finger drag | **head: Scroll (recommended) \| Draw / lone Nothing; base: 1 row with a two-line label, fits** | head: lone Scroll (recommended) / Draw \| Nothing; base: 1 row, ~16/4/11 | head as at 150 %; base: 1 row, ~44/13/24 |
| Writing hand | same, 1 row | head: 2 rows of 1; base: 1 row, fits | head: 2 rows of 1; base: 1 row, fits |
| Gestures (3 groups) | same, 1 row | same, 1 row | head: 2 / lone Off; base: 1 row, fits |
| Default dock | same, 1 row | head: Top \| Bottom \| Left / lone Right; base: 1 row, fits | head: 2 / 2; base: 1 row, ~1/10/2/5 |
| Focus puck corner | head: 3 / 2; base: 1 row, Automatic ~13, Bottom left ~1 | head: 2 / 2 / lone Bottom right; base: 1 row, ~30/0/1/13/11 | head: 5 rows of 1; base: 1 row, ~48/3/9/25/23 |
| Width | same, 1 row | head: 2 rows of 1; base: 1 row, fits | head: 2 rows of 1; base: 1 row, fits |

At head no label spills out anywhere, every segment is at least 44 pt tall, and the selected pill is intact.

## Fail-first proofs (re-check)

| Copy | Mutation | Result |
|---|---|---|
| `mb4` | the builder's B4 proof: `max-block-size` and `overflow-y` removed from the compact `.card` | caught: "InstallCoachMark (150% light) top >= 0", received −25.53125, as at `Q2.md:635` |
| `mb6` | the builder's B6 proof: `flex-wrap: wrap` removed, `overflow-wrap` kept | caught: "general/Appearance/System (200% light) overflow <= 1 px", received 2, as at `Q2.md:636` |
| `u8-light-lt2` (mine) | `toolbarItems.ts:198`: the light threshold `< 3` became `< 2` | fails: "expected undefined to be true" |
| `u8-dark-lt2` (mine) | `:200`: the dark threshold `< 3` became `< 2` | fails: "expected undefined to be true" |
| `u8-light-lt3.2` (mine) | the light threshold became `< 3.2`, which also covers the Q2b review's `< 12` | fails: "expected true to be undefined" |
| `u14-noslice` (mine) | `slice(0, 7)` removed (`:195`) | fails: "expected undefined to be true" |

The E2E rows ran the KI (d) test (`:739`) on `webkit-slim`. The unit rows ran `toolbarItems.a11y.test.ts`, which
passes 2 of 2 unmutated. In the Q2b review the `< 2`, `< 12` and no-slice mutants survived; all three kinds are caught
now. I did not rerun the builder's B2 and B10 proofs.

## Screenshots (re-check)

- **The builder's shots in `.shots/Q2b-fix/`:**
  - `install-coach-320-*` (6), all opened: the card is inside the viewport, with its heading and Close at the top. At
    150 % it ends just under "Remind later" (R2).
  - Of the 24 `seg-320-*` shots I opened `pencil-100-light`, `toolbar-150-light` and `gestures-200-dark`. They match
    the rows probe: "Nothing" and "Off" sit alone on their rows (R1), and Width stacks at 150 %.
- **My 36 shots in `.shots/Q2b-recheck/`**, on `webkit-slim`:
  - `coach-{507,744}-{100,200}-light-{head,base}` and their `-masked-` versions (16), at 507 × 1180 and 744 × 1133:
    the masked pairs are byte-identical, and the unmasked ones differ only in the storage line ("692 kB" against
    "880 kB used").
  - `coach-320-200-{light,dark}-wheel-bottom-head` (2): the card scrolled to the end by wheel, with both actions in
    view.
  - `settings-general-320-100-light-{head,base}` (2): byte-identical.
  - `settings-toolbar-320-100-light-slot6-{head,base}` (2): Slot 6 is the same in both ("Outside this round").
  - `seg-320-100-{Appearance,Focus-puck-corner}-{head,base}` (4): Appearance is unchanged; Focus puck corner wraps
    3 + 2 at head and spills out at base.
  - `rows-pencil-100-{0,1}-{head,base}` and `rows-toolbar-150-{0,1,2}-{head,base}` (10): R1.

## Runs (re-check)

All direct, under `nice -n 10` and `timeout`, with `E2E_PORT=5896` and `--workers=1`, against a `build:e2e` output.

| Run | Where | Result |
|---|---|---|
| The audit on `webkit-split` | worktree at head | 4 passed (1.5 min) |
| The audit on `webkit-1024` | worktree at head | 4 passed (1.6 min) |
| The audit on `webkit-pro13` | worktree at head | 4 passed (2.1 min) |
| Count probe: the audit with each walk's stop count logged | `/tmp` copy of head, `webkit-split` | 3 passed (1.9 min) |
| Shots probe: the coach at 507 and 744 pt (100 and 200 %), General and Toolbar at 320 pt and 100 %, and the coach's Tab order and wheel at 320 pt and 200 % | `/tmp` copies of head and base, `webkit-slim` | passed on both after two fixes to the probe (open the section through the stack, and wait for the pane to settle) |
| Rows probe: the 9 groups at 320 pt, at 100, 150 and 200 % | `/tmp` copies of head and base, `webkit-slim` | the table above |
| `mb4` and `mb6` | `/tmp` copies, `webkit-slim`, `-g` on the KI (d) test | 1 failed each, as expected |
| Unit mutants: a baseline and four mutants | `/tmp` copy of head, `npx vitest run … --maxWorkers=1` | baseline 2 of 2; each mutant 1 failed and 1 passed |

## Merges

| Merge | Parents | Brought in | Check |
|---|---|---|---|
| `d68bd9d` | `5bb5fff` (my Q2b review) and train-12 `a5a7a12` | HF2 and the D4d follow-up (12 files) | `git merge-tree --write-tree` gives the recorded tree `f2e2d73…`; `git show --remerge-diff` is empty; `git diff --stat a5a7a12 d68bd9d` lists only the 17 Q2 and Q2b files |
| `300bd50` | `d68bd9d` and train-12 `a0398bb` | the H2 legal pages and HF1 (11 files) | the recorded tree `0b7346c…` is reproduced; the remerge diff is empty; `git diff --stat a0398bb 300bd50` lists the same 17 files |

- The brief named train-12 `d57f646`. Train-12 is now at `9f918a5`. Head still merges with it cleanly (tree
  `78d5324…`), and train-12's newer commits touch none of the 17 files.

## Outside this round

- **Toolbar slots at 320 pt:** at 100 % the "Slot N" labels are cut off at the left ("ot 2"), and the slot buttons
  reach the card's right edge (Slot 6 at x 40.2–299.2, in a card at 20–300). Head and base are identical at 100 %. At
  150 %, in the builder's `seg-320-toolbar-150-light.png`, the buttons' right ends are cut off at the card's edge. B6's
  rules select only `.segmented` and `.segBtn`, so they cannot cause it.
- **At 200 %**, as in the Q2b review: the font picker's "JetBrains Mono" (a FaceRadio, not a SegmentedControl)
  overflows, and the "System setting" selects and the pane titles ("Ges…") are truncated.
- **Follow-ups for KNOWN_ISSUES:** B7 and B8, with R4; closing the coach on Escape; the drawer's `trapFocus: false`;
  and the optional overlay walks (Elements, the Find bar, the canvas menu and the selection More menu).

## Checked and fine (re-check)

- **The media query** is `@media (max-width: 400px)` (built as `width<=400px`), a viewport query. 507 pt and wider
  never match it.
- **The 744 pt gates** in the audit match the product: the Settings stack below 744 pt (`:604`,
  `SettingsScreen.tsx:92`), and the navigator as a sheet below 744 pt and a drawer from `regular` up
  (`PageNavigator.tsx:346–347`).
- **`viewportWidthClass`** is a copy of `widthClassFor`, not an import, and matches it today.
- **Scope:** only the 5 files changed. No strings changed, and the fenced files are untouched: `src/ui/strings`,
  `docs/design/ia.md`, `e2e/support/geometry.ts` and `e2e/d4d-geometry.spec.ts`.
- **B5's row 1** now names `e2e/pwa-shell.spec.ts` for `InstallCoachMark`, and that test exists (`:621`,
  "InstallCoachMark fits every width and passes axe").
- **The coach at 320 pt and 200 %:** Tab leaves the card after "Don't show again", which suits a non-modal card, and
  each focused control scrolls into view inside the card.

## Unverified (re-check)

- Touch scrolling of the capped coach card, and `100dvh` with Safari's moving toolbar, on a real iPad.
- How VoiceOver reads a wrapped segment group (R1).
- Why the navigator sheet walk counts 19 stops in light and 16 in dark.
- Where the product sets the 744 pt threshold that `hasTopBarPresets` (`:1171`) mirrors. The audit passes with it
  on all seven projects in the builder's runs, and on three in mine.
- The builder's B2 and B10 proofs, which I did not rerun.

---

# Q2c re-check (087a1a0..948e3e60)

**VERDICT for Q2c (head `948e3e60`): FIX NEEDED.**

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5), Orca task `task_631e1a0c2dcb`. The builder was the neon builder.
  Date: 2026-12-10 (UTC).
- **Change:** branch `Kav-1n/q2b-audit`, re-checked as `git diff 087a1a0..948e3e60`.
  - Two merges come first: `f1b8d6e` (train-12 `8d02531`) and `fce462a` (v1-visual `268b308`).
  - Then three Q2c commits: `ccd8dd0` (the fix), `f6691d9` (tests and two baselines) and `948e3e6` (docs).
    `git diff --stat fce462a..948e3e6` gives 23 files, +946/−64.
- **Contract:**
  - the coordinator's Q2c re-check brief;
  - the "Suggested fix" of R1–R3 in "Q2b fix round re-check" above, and of M1, m1, m2, n1 and n2 in my T12 menu
    landmark review (`48390b3`);
  - the builder's "Q2c" section, `docs/notes/Q2.md:658–714`.
- **Scope:** the eight items, the two merges, the two updated baselines, the builder's shots, and regressions on the
  surfaces that use `SegmentedControl` or show toasts. I did not redo the checks of the Q2b review or its re-check.
- **`npm run ci`:** not run, and no queued run.
  - Every run was direct: one spec and one project per command, Playwright `--workers` 1 or 2 and Vitest
    `--maxWorkers=2`, under `nice -n 10` and `timeout`, on port 5896.
  - Probes and mutants ran in `/tmp` copies of head and of base `fce462a`, which I deleted at the end.
- **Evidence kept**, in the gitignored `.shots/Q2c-recheck/`: 46 screenshots, listed under "Screenshots (Q2c)".

## Summary (Q2c)

**FIX NEEDED: 0 blockers, 1 major, 1 minor and 4 nits.**

- **R1's layout rule works, but its hidden measuring probe makes sheet bodies scroll sideways (C1, major).**
  - Every group is one row when it fits and one column when it does not, at every width from 320 to 1024 pt and at
    100–200 % text. There is no 2 + 1, no flash and no oscillation; segments are at least 44 pt tall, the selected
    pill is intact, and each group is one radio group. Groups that fit look as they did before Q2b.
  - But the probe keeps its one-row width when its group stacks, and nothing clips it. At 320 pt the Export & share
    and Paper & template sheets scroll sideways by 75–98 px at 100 % text, and those two and Pen options by
    320–373 px at 200 %, where a sideways swipe can move all their content out of view. Base `fce462a` does not do
    this. Settings is spared only because its card clips.
  - The long-word guard in stacked segments does not work (C2, minor).
- **R2 and R3 are fixed.** At 320 pt, at 150 and 200 %, in light and dark and with Reduced Transparency, both coach
  actions stay in view with the card scrolled to the top or to the bottom. The new shadow is not a token (C3, nit).
- **M1, m1, m2, n1 and n2 are fixed.**
  - While a sheet menu is open at 320 pt, the toast drops under the scrim, stays in the Notifications landmark, and
    every menu row is hittable. When the menu closes, the toast is back at z 70 with its action hittable.
  - The new E2E test checks only the first half of that (C4, nit).
  - My mutants of the portal target, the landmark rules and the toast flag are all caught.
- **Two more nits:** each group re-measures on every `<html style>` write (C5), and the new `geometry.ts` exemption
  is wider than it needs to be (C6).
- **The two merges are plain**, and head merges with train 13 (`77ad71a4`, now `d66ac32`) with no conflicts.

## Findings (Q2c)

### C1. major: the hidden measuring probe makes sheet bodies scroll sideways at 320 pt and with large text

- **File:line:**
  - `src/ui/primitives/Forms.module.css:72–85`, `.segMeasure` (`position: absolute`, `visibility: hidden`,
    `width: max-content`), inside `.segmented` (`:1–13`), which has `position: relative` and no clip;
  - `src/ui/primitives/SegmentedControl.tsx:196–203`, the probe, rendered as the first child of every group.
- **What is wrong:**
  - The probe always lays out the one-row width, so once its group stacks it is wider than the group: 355 px for
    Export's "Format" in a 278 px sheet body at 100 %, and 607 px at 200 %.
  - `visibility: hidden` hides the probe but keeps its box, and an absolutely positioned box adds to the scrollable
    overflow of every scroll container above it. So each `overflow: auto` ancestor of a stacked group gains a
    sideways scroll range.
  - At 320 pt (Split View and Slide Over), the bodies of the Export & share and Paper & template sheets scroll
    sideways at 100 % text, and those two and Pen options at 200 % (table under "Sheet bodies at 320 pt"). At 200 %
    the range (320–373 px) is wider than the body (278 px), so a sideways swipe, or a diagonal one while scrolling
    down, can leave the sheet blank.
  - Base `fce462a` has 0 px in the same places, apart from the 3, 26 and 99 px it already had with no probe
    involved. So Q2c causes it.
  - Settings is spared only because its `.card` has `overflow-x: hidden` (P6). The same probes overflow there
    (`_section_…` and `_panel_…` report a `scrollWidth` 227–561 px over their width), but nothing can scroll.
  - `SegmentedControl` is used in 15 files besides its own: ExportSheet, PaperTemplateSheet, ToolOptionsPopover,
    ColorPicker, DockPopover, the tool settings, ElementsPopover, SmartViewSheet, SearchResults, GalleryScreen,
    ShortcutOverlay, PageNavigator, TextToolOptions, SettingsRows and the Settings primitives. Any scroll container
    that holds a stacked group gets the same sideways range.
  - Nothing needs the sideways scroll to be read, so it is not a strict 1.4.10 failure. But it puts a second scroll
    axis on primary sheets at the narrow Split View width that AGENTS.md requires, and it can hide all content.
- **Evidence:**
  - P7 and P8 at 320 pt on `webkit-landscape`, head against base (table below). P8 sends a wheel with `deltaX` 400
    to the sheet body.
  - Shots: `p8-head-export-100-320-panned.png` (the content cut off at the left, an empty band at the right)
    against `p8-base-export-100-320-panned.png`, and `p8-head-pen-200-320-panned.png` (the body blank after the
    pan).
  - P9 confirms the cause and the fix (next bullet).
- **Suggested fix:**
  - Clip the probe: wrap it in a `<div aria-hidden="true">` styled `position: absolute; inset: 0; overflow: hidden;
    visibility: hidden; pointer-events: none`, with `.segMeasure` unchanged inside it. P9 did this in the page at
    320 pt: Export 98 → 0 and 350 → 0, Paper 75 → 0 and 320 → 99 (the 99 px base already has), Pen 373 → 3 (the
    3 px base already has). Every probe width was the same before and after, so the fit measurement does not
    change. `contain: strict` on a zero-size box may also work (**unverified**).
  - Add a test: at 320 pt, at 100 and 200 %, `scrollWidth - clientWidth <= 1` on the Export & share and Paper &
    template sheet bodies. Paper at 200 % needs its existing 99 px fixed, or a recorded allowance, first.

### C2. minor: the long-word guard in stacked segments does not work

- **File:line:** `src/ui/primitives/Forms.module.css:63–70` (`.segmentedStacked .segBtn`, with `white-space: normal`
  and `overflow-wrap: break-word`), and the label `<span>` at `SegmentedControl.tsx:231`.
- **What is wrong:**
  - The label `<span>` is a flex item of the button, so its `min-width: auto` resolves to its min-content width.
    `overflow-wrap: break-word` does not lower the min-content width, so a word wider than the button can neither
    shrink nor break, and it spills out.
  - P3 put a 45-letter word in a stacked Focus puck corner segment at 320 pt: it spilled 48 px past the button.
  - A real case: Export's "Format" at 320 pt and 200 %, where "NotEnoughNotes" in "NotEnoughNotes notebook (.nen)"
    spills 11 px past the group's border. Base does the same, so the case is not new, but `Q2.md:668` gives
    `overflow-wrap: break-word` as the guard for stacked segments, and it does not guard.
- **Evidence:** P3 and P3b at 320 pt; shots `longword-320-toolbar.png`, `p7-head-export-320-200.png` and
  `p7-base-export-320-200.png`.
- **Suggested fix:** `.segmentedStacked .segBtn > span { min-width: 0; }`, or `overflow-wrap: anywhere` on
  `.segmentedStacked .segBtn`. P3b tried both in the page: overflow 0, the word on two lines, the segment 53.8 px
  tall.

### C3. nit: the coach's sticky actions use a hard-coded shadow colour

- **File:line:** `src/app/pwa/installHint.module.css:42`, `box-shadow: 0 -8px 16px -8px rgba(0, 0, 0, 0.16)`.
- **What is wrong:** it is the only raw colour in the file; the rest of the rule uses tokens (`--bg-surface`,
  `--border-subtle`). On the dark card (`rgb(32, 32, 37)`) the shadow is close to invisible, and only the hairline
  marks the edge. The cue still works in both schemes in my shots, so R2 is met.
- **Suggested fix:** a shadow token, tuned for the dark theme.

### C4. nit: the M1 test does not check that the toast comes back, or that it stays in its landmark

- **File:line:** `e2e/b3e-elements.spec.ts:1139–1229`: the toast checks at `:1201` and `:1222`, and the closing steps
  at `:1204–1207` and `:1225–1228`.
- **What is wrong:**
  - While a menu is open, the test asserts only `toHaveCount(1)` on the toast. The comment at `:1200` says that the
    toast stays in the Notifications landmark, but nothing checks it.
  - After each menu closes, the test asserts that the menu and the sheet are gone, but not that the toast is back at
    z 70 with its action hittable. A rule that left toasts lowered after the menu closes would pass.
  - The unit test checks that the flag goes away for PageNavigator (`PageNavigator.a11y.test.tsx:365`), but not for
    ElementsPopover, and the ref count in `landmarks.ts:77–97` has no test.
- **Evidence:** reading. My P4 probe checks both halves (table under "Q2c items: status").
- **Suggested fix:** after each close, assert that `<html>` has no `data-sheet-menu-open`, and while the menu is
  open, that the toast is inside `section[aria-label="Notifications"]`.

### C5. nit: every group re-measures on each `<html style>` write, and on each render with inline options

- **File:line:** `src/ui/primitives/SegmentedControl.tsx:128–137` (one `MutationObserver` per group on `<html>`,
  filtered on `style`, `class`, `data-large-text` and `data-width`) and `:156` (effect deps `[options, remeasure]`);
  `src/app/layout/viewport.ts:39–40`; `src/features/text/ui/TextToolOptions.tsx:72`.
- **What is wrong:**
  - `viewport.ts` writes `--vv-height` and `--vv-offset-top` to `<html style>` on every visual-viewport resize and
    scroll frame. So each mounted group runs `remeasure()` (computed styles and a layout read) on each frame while
    the keyboard moves or the page zooms.
  - Callers that pass `options` inline, such as `TextToolOptions.tsx:72`, get new observers and a measure on every
    render.
  - The cost is **unverified**; only a few groups are mounted at once.
- **Suggested fix:** a `ResizeObserver` on the probe instead of the `MutationObserver` and font listeners (the probe
  changes size whenever the text size or the font does), and key the effect on the option labels, not the array.

### C6. nit: the new `geometry.ts` exemption applies even when the container cannot scroll further

- **File:line:** `e2e/support/geometry.ts:698–721` (`inScrollContainer`, then `bottomFold` at `:718–721`), used at
  `:786`.
- **What is wrong:** a row inside a scroll container that can scroll at all (`scrollHeight > clientHeight + 1`) is
  exempt from the bottom edge band, even when the container is already at its end and the row cannot move up.
- **Evidence:** reading. The change is right for the case it targets: with the base `geometry.ts`, the Settings test
  fails on the Toolbar rows "Move up Shapes", "Move down Shapes" and "Shapes" (y 742.2–786.2 against the band at 780
  in 320 × 800), which can scroll up ("Fail-first proofs (Q2c)"). `geometry.ts` was fenced in the Q2b fix round;
  Q2c changes it, and `Q2.md:678` says so.
- **Suggested fix:** exempt a row only while its container has scroll left below it
  (`scrollTop + clientHeight < scrollHeight - 1`).

## Q2c items: status

| Item | Status | Where and notes |
|---|---|---|
| R1: one row when it fits, else one column, never 2 + 1 | fixed | P1 at 320, 507, 744 and 1024 pt in General, Pencil & touch, Gestures and Toolbar; P2 every 8 pt from 320 to 1024 pt (Pencil's One-finger drag is a column up to 367 pt and a row from 368; Toolbar's Focus puck corner is a column up to 551, a row at 552–743, a column at 744–823 where the split layout starts, and a row from 824); the Phase 3 test (`q2-a11y-audit.spec.ts:1019–1109`); mutant d caught |
| R1: no first-paint flash, no oscillation | fixed | P1 logged each group's `data-stacked` per animation frame from mount: none changed after its first frame; P2 found no flip between neighbouring widths; P1-text (100 → 200 → 100 → 150 → 100 % at 507 pt) comes back to the same layout each time |
| R1: the probe is silent to assistive tech | fixed; C1 | first child, `aria-hidden="true"`, no roles, no focusable elements, `visibility: hidden` (P1) |
| R1: 44 pt, the pill, arrow keys, one radio group | fixed | stacked segments at least 44 pt tall and the selected pill inside its segment (P1); arrow keys in `SegmentedControl.a11y.test.tsx` (code at `:158–184`) |
| R1: groups that fit look as before Q2b | fixed | the media query is gone; the two updated baselines carry the pre-Q2b padding ("Baselines (Q2c)"); the other 17 baselines are byte-clean in the builder's ticket 201 |
| R1: containers stretch for stacked groups | fixed | `Settings.module.css:331–334` and `SettingsRows.module.css:90–93`; the `button` rule at `Settings.module.css:336` no longer reaches radios and tabs |
| R1: V1's grid override | fixed | `SegmentedControl.tsx:85–88`; Pen type at 200 % keeps V1's 2 × 2 grid (P7) |
| R1: long words in stacked segments | C2 | |
| R1: side effects | C1, C5 | |
| R2 | fixed; C3 | P5 at 320 pt, 150 and 200 %, light and dark, with Reduced Transparency: an opaque card (`rgb(252, 252, 252)` and `rgb(32, 32, 37)`, no backdrop filter); "Remind later" and "Don't show again" inside the card and hittable with the card scrolled to the top and to the bottom (46 and 46 px tall at 150 %, 56 and 94 px at 200 %); the R2 checks at `q2-a11y-audit.spec.ts:865–936` |
| R3 | fixed | `q2-a11y-audit.spec.ts:627` |
| Docs | fixed | `Q2.md:598` (B6 "superseded by Q2c R1"), `:643` and `:647`; the V1 notice at `:702–707`; item 5 (`:678`) discloses the `geometry.ts` change |
| M1 | fixed; C4 | P4 at 320 pt: with the Elements card menu (5 rows) or the page menu (10 rows) open, the toast is at z 59 with `pointer-events: none`, in the Notifications landmark, not hidden or inert, and every row hits itself; after close the flag is gone and the toast is at z 70 with its "Rename" action hittable; mutant b caught |
| m1 | fixed | `PageNavigator.a11y.test.tsx:292–365` and the axe step at `d4d-contrast.spec.ts:524–529`; mutant a caught by both |
| m2 | fixed | `landmarks.ts:19–55`, tested in `overlays.a11y.test.tsx`; mutants c1 and c2 caught |
| n1 | fixed | `EditorScreen.tsx` exports `OverlayRegion`, and `elements.test.tsx` uses it |
| n2 | fixed | the corrections in `docs/notes/T12-menu-landmark.md` |
| Copy and dependencies | unchanged | `git diff --stat fce462a..948e3e6 -- package.json package-lock.json src/ui/strings/ public/ '*.json'` is empty |
| Regressions: Settings at 320, 507, 744 and 1024 pt | none | P1, P2 and the audit runs |
| Regressions: toasts with no sheet menu, and the drawer from 744 pt | none | P4 at 1024 and 320 pt, and with the Elements sheet open but no menu: z 70, action hittable, Notifications landmark; the drawer page menu portals into the "Additional options" region and does not set the flag |
| Regressions: sheets at 320 pt | C1 | |

## Sheet bodies at 320 pt (head against base)

From P7 and P8 on `webkit-landscape` at 320 × 800. "Overflow" is the sheet body's `scrollWidth − clientWidth` in px
(the body is 278 px wide), with the probes removed from the page in brackets. "Pan" is the body's `scrollLeft` after
a wheel with `deltaX` 400.

| Sheet | Text | Head: overflow (no probes) | Head: pan | Base: overflow | Base: pan |
|---|---|---|---|---|---|
| Export & share | 100 % | 98 (0) | 98 | 0 | 0 |
| Paper & template | 100 % | 75 (0) | 75 | 0 | 0 |
| Pen options | 100 % | 3 (3) | 3 | 3 | 3 |
| Export & share | 200 % | 350 (0) | 350 | 0 | 0 |
| Paper & template | 200 % | 320 (99) | 320 | 99 | 99 |
| Pen options | 200 % | 373 (3) | 373 | 3 | 3 |
| Pen options, custom pen | 200 % | 373 (26) | not panned | 26 | not panned |

- P9, at head with each probe wrapped in a clipping box: 0, 0, 3, 0, 99 and 3 for the first six rows, with every
  probe width the same before and after.
- Base had 2 + 1 rows in Paper's "Apply to" and Export's "Page range" at 100 %; head stacks them, as R1 asks.
- Export's "Format" spills 11 px past its group at 200 % at head and at base (C2).

## Baselines (Q2c)

- `settings-general-light-webkit-slim.png` (46589 → 46590 bytes, md5 `58e46e3d…` → `d3514fe7…`) and
  `settings-general-dark-webkit-slim.png` (46697 → 46701 bytes, `003df7ce…` → `2c559260…`).
- I opened the old and new PNGs. They differ only in Appearance: the System pill moves from x 42–108 to 42–116, and
  the group ends near x 238 instead of 214. That is the 12 px segment padding coming back with the media query gone,
  as `Q2.md:707` says, and it matches the padding before Q2b.
- The builder's ticket 201 passes 19 of 19 baselines after the update. I did not rerun the baseline suite, which is
  a heavy run.

## Screenshots (Q2c)

- **The builder's 34 shots in `.shots/Q2c/`:** I opened 21. The other 13 are light or dark twins of shots I opened.
  - `coach-320-*` (8, all opened): the sticky actions row, with both actions, at the top and the bottom of the card.
  - `seg-320-general-{100,150,200}-light` and `-200-dark`, `seg-320-pencil-100-light`, `-150-dark` and
    `-200-light`, `seg-320-gestures-100-light`, `-150-dark` and `-200-light`, and `seg-320-toolbar-100-light`,
    `-150-light` and `-200-dark`: every group one row or one column, never 2 + 1.
  - `seg-507-general-100-light` and `seg-507-toolbar-100-light`: Appearance and Default dock on one row, Focus puck
    corner in one column.
- **My 46 shots in `.shots/Q2c-recheck/`**, on `webkit-landscape` with the viewport set per shot:
  - `coach-320-{150,200}-{light,dark}-rt-{top,bottom}` (8): the coach with Reduced Transparency, scrolled to the
    top and to the bottom;
  - `toast-320-{no-menu,card-menu-open,page-menu-open,after-close}` and `toast-1024-drawer-page-menu` (5): M1, and
    the drawer at 1024 pt;
  - `seg-{744,1024}-{general,gestures,pencil,toolbar}-100-light` (8): R1 at the wide widths;
  - `longword-320-toolbar` (1): P3's 45-letter word spilling out of its segment (C2);
  - `p7-{head,base}-*` (12): the three sheets at 320 pt, at rest;
  - `p8-{head,base}-*` (12): the same sheets after the sideways pan (C1).

## Fail-first proofs (Q2c)

| Mutant | Change | Run | Result |
|---|---|---|---|
| a | `PageNavigator.tsx:1365`: the page menu portals to `document.body` | `PageNavigator.a11y.test.tsx` | caught: 1 failed of 4, "expected false to be true" |
| a | the same | `d4d-contrast.spec.ts` on `chromium-landscape`, `-g "Library, editor, tool options"` | caught: axe "[moderate] region … `._inlineMenuPopover_rnctv_396`" |
| b | `landmarks.ts:87`: `useSheetMenuOpen` does nothing | `b3e-elements.spec.ts` on `webkit-slim`, `-g "Q2c M1"` | caught: "Page navigator page menu menuitem 8 hit clear of toast at 320 pt" |
| c1 | `landmarks.ts:30`: a header or footer inside sectioning content counts as a landmark | `overlays.a11y.test.tsx` | caught: 1 failed of 7 |
| c2 | `landmarks.ts:23` and `:28`: unnamed regions, sections and forms count | `overlays.a11y.test.tsx` | caught: 1 failed of 7 |
| d | `SegmentedControl.tsx:111`: never stack (`setStacked(false)`) | `SegmentedControl.a11y.test.tsx` | caught: 1 failed of 2, "expected null to be 'true'" |
| d | the same | `q2-a11y-audit.spec.ts` on `webkit-slim` | caught: 2 failed, 3 passed (1.2 min): `segOverflow` 13 > 1 (`:719`, in the Settings test at `:600`), and "general/Appearance/System (200% light) overflow <= 1 px", received 4 (the test at `:778`) |
| geom | `e2e/support/geometry.ts` back to `fce462a` | `q2-a11y-audit.spec.ts` on `webkit-slim` | 1 failed, 4 passed (1.2 min): the Settings test (`:600`) reports the edge band on "Move up Shapes", "Move down Shapes" and "Shapes" (C6) |

- Mutant a is the builder's m1 proof (`Q2.md:699–700`), and it fails as the note says. I did not rerun the builder's
  R1 and R2 proofs (`:697–698`); mutant d and the geom copy cover R1, and P5 covers R2.
- The mutants ran one at a time in a `/tmp` copy of head, with a fresh `build:e2e` for each E2E row, and I reverted
  each one before the next.

## Runs (Q2c)

| Run | Where | Result |
|---|---|---|
| `npm run build:e2e` | worktree at head (copied into the head probe copy); `/tmp` copies of base `fce462a` and of mutants a, b and d | exit 0 each |
| `npx vitest run src/ui/primitives src/ui/overlays src/features/templates/ui src/app/editor/elements --maxWorkers=2` | worktree at head | 11 files, 85 tests passed |
| The audit (`q2-a11y-audit.spec.ts`) on `webkit-slim` | worktree at head | 5 passed (1.0 min) |
| The audit on `chromium-landscape` | worktree at head | 7 passed (46.7 s) |
| `b3e-elements.spec.ts` on `webkit-slim` | worktree at head | 2 passed (16.6 s), with the M1 test |
| Probes P3 (long word), P4 (toasts) and P5 (coach) | `/tmp` copy of head, `webkit-landscape` | passed; P1 and P2 failed in the same run on a probe bug (the Settings stack below 744 pt), fixed for the next run |
| Probes P1 (rows, flash and probe semantics), P1-text and P2 (the sweep) | head copy | P1-text and P2 passed (4.1 min); P1 failed only on my own soft "real overflow" check, which caught another group's probe (clipped by `.card`, as in C1) and the slot button under "Outside this round" |
| Probes P3b and P6 | head copy | passed |
| Probes P7 and P8 | head copy, then base copy | passed: 1 each at head (14.1 and 14.3 s, and P7 again for the shots in 17.5 s), 2 at base (25.4 s) |
| Probe P9 (the clip wrapper) | head copy | 1 passed (10.7 s) |
| Mutants | a `/tmp` copy of head, one mutant at a time | "Fail-first proofs (Q2c)" |
| `git merge-tree --write-tree` for both merges, and against train 13 | worktree | "Merges (Q2c)" |

## Merges (Q2c)

| Merge | Parents | Brought in | Check |
|---|---|---|---|
| `f1b8d6e` | `087a1a0` (my Q2b re-check) and train-12 `8d02531` | 25 files: the T12 menu landmark fix and its review, the train-12 CI #2 test fixes, Q1 follow-up 2 and the C2 pre-commit | `git merge-tree --write-tree` gives the recorded tree `0d9548a…`; `git show --remerge-diff` is empty; the tree equals train-12 `8d02531`, which already had Q2b |
| `fce462a` | `f1b8d6e` and v1-visual `268b308` | 99 files of V1 | the recorded tree `d82b939…` is reproduced; the remerge diff is empty; `git diff --stat 268b308 fce462a` lists only 9 train-12 files that v1-visual did not have yet |

- Head merges with train 13 with no conflicts: `git merge-tree --write-tree 948e3e60 77ad71a4` and the same with
  `Kav-1n/train-13` (now `d66ac32`) both exit 0.

## Outside this round (Q2c)

- **Still open from the Q2b re-check** ("Outside this round" above): the FaceRadio font picker at 200 %, the
  toolbar slot buttons at 320 pt (the "Next preset or color (unavailable)" slot button ends 7 px past its pane),
  and the truncated "System setting" selects at 200 %.
- **New, and not caused by Q2c's probe:**
  - At 320 pt and 150 or 200 %, with Settings open, the document is 49 or 100 px wider than the viewport. The extra
    width comes from the library shell (`_shell_…`) behind the Settings overlay, not from a probe.
  - The Paper & template sheet body overflows by 99 px at 200 %, and the Pen options sheet with a custom pen by
    26 px, with no probe involved and the same at base.

## Checked and fine (Q2c)

- **The `geometry.ts` change** (C6 aside): rows in a scrolling fixed overlay, such as `.settingsOverlayStack`, are no
  longer treated as fixed chrome, and fixed or sticky chrome is still held to the band. The geom copy shows why it is
  needed: Q2c's taller stacked groups push Toolbar rows across the band, where they can still scroll.
- **The coach at the bottom of its scroll:** Close scrolls out of view, but both actions stay in view and both
  dismiss the card, and Close comes back when the card scrolls up.
- **The drawer page menu at 1024 pt** paints above the toast and covers its action while open. That is the order M1
  asks for, and Q2c does not change it.
- **The flag only lowers toasts:** `data-sheet-menu-open` is not in `SegmentedControl`'s attribute filter, and the
  rule at `Overlays.module.css:414–417` touches only `.toast`.
- **No copy change:** `src/ui/strings/editor.ts` changes in the range only through the train-12 merge `f1b8d6e`
  (HF2 and the C2 pre-commit), not in the Q2c commits.

## Unverified (Q2c)

- On a real iPad: how easily a mostly vertical swipe in a sheet also pans it sideways (C1), and how VoiceOver reads a
  stacked group and a lowered toast.
- Sheets at 507 pt and popovers at 744 pt and up with large text, where a group may also stack inside a scroll
  container (C1).
- The native `prefers-reduced-transparency` media query; I set the app's Reduced Transparency attribute instead.
- Whether a toast can time out while it sits under the scrim.
- The real cost of C5.

---

# Q2d re-check (4c4709fb..23a74114)

**VERDICT for Q2d (head `23a74114`): PASS.**

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5), Orca task `task_53cbfd2e4c06`. The builder was the neon builder.
  Date: 2026-12-10 (UTC).
- **Change:** branch `Kav-1n/q2b-audit`, re-checked as `git diff 4c4709fb..23a74114`: 9 files, +395/−43.
  - `ab248a08` is the fix, in `SegmentedControl.tsx` and `Forms.module.css`.
  - `b70cf907` is the tests: `q2-a11y-audit.spec.ts`, `b3e-elements.spec.ts`, `e2e/support/geometry.ts`,
    `elements.test.tsx`, `overlays.a11y.test.tsx` and `SegmentedControl.a11y.test.tsx`.
  - `23a74114` is the docs, the "Q2d" section of `docs/notes/Q2.md`.
- **Contract:**
  - the coordinator's Q2d re-check brief and its six checks;
  - the "Suggested fix" of C1–C6 in "Q2c re-check" above;
  - the builder's "Q2d" section, `docs/notes/Q2.md:718–780`.
- **Scope:** the six items, the new tests, the builder's shots, and regressions in the fit decision and the toast
  flag. I did not redo the checks of the Q2c re-check.
- **`npm run ci`:** not run, and no queued run; release CI runs held both heavy slots.
  - Every run was direct: one spec and one project per command, Playwright `--workers` 1 or 2 and Vitest
    `--maxWorkers=2`, under `nice -n 10` and `timeout`, on port 5896.
  - Probes and mutants ran in `/tmp` copies of head and of base `4c4709fb`, which I deleted at the end.
- **Evidence kept:** no new shots. I opened the builder's 7 shots in `.shots/Q2d/` and left them as they are.

## Summary (Q2d)

**PASS: 0 blockers, 0 majors, 2 minors and 3 nits.**

- **C1 is fixed.** Each probe now sits in an `aria-hidden` clipping box.
  - At 320 pt the Export & share sheet body has no sideways scroll at 100 or 200 %, and Paper & template has none
    at 100 %. What is left is what base `fce462a` already had: 99 px in Paper & template at 200 % and 3 px in Pen
    options.
  - The fit decision is the same as at `4c4709fb` in all 32 cells I compared, and the probe stays out of the
    accessibility tree.
- **C2, C4 and C6 are fixed**, and C3 is left as the brief allows: no shadow token casts upwards.
- **C5 is fixed, with a weakness (D1, minor).**
  - The probe observer replaces the MutationObserver and the font listeners. It re-measures on a label, font or
    text-size change, and not on an equal options array.
  - But when nothing else resizes, it sees a text-size change only through a 0.1 px change from the inherited
    `letter-spacing`. With it, it raises a "ResizeObserver loop completed with undelivered notifications" page
    error, which base does not; without it, it misses the change.
- **The test comments and the note blame the wrong rules for the 99 px and the 3 px (D2, minor).** The bounds are
  1 px looser than the figures they quote (D3), the custom pen is not covered (D4), and one comment is stale (D5).
- **No copy, token or dependency change.** Head merges with train 13 (`3cba0837`) with no conflicts.

## Findings (Q2d)

### D1. minor: the probe observer sees a text-size change only through `letter-spacing`, and can raise a loop error

- **File:line:** `src/ui/primitives/SegmentedControl.tsx:80–112`, `remeasure()`, which writes px `fontSize`,
  `lineHeight`, paddings and `gap` into the probe items (`:96–104`); and `:124–129`, the observer, which now also
  watches the probe.
- **What is wrong:**
  - `remeasure()` pins the probe items' type in px, so a text-size change alone barely moves the probe. T5 measured
    the probes in the same task as a text-size step, before any callback could run: Pencil & touch's two probes
    went 323.1 → 323.0 and 233.6 → 233.5 px, and Toolbar's three moved by 0.1–0.2 px.
  - That 0.1 px comes from `body { letter-spacing: var(--text-body-ls) }` (`src/design/global.css:32`,
    `-0.005em`), which resolves to px on `body` and is inherited by the probe. With `body` letter-spacing set to 0,
    T6 measured no change at all (349.53 and 252.95 px before and after).
  - So when the measuring container and the group keep their size, the text-size re-measure that C5 asks for rests
    on a letter-spacing token. T6 froze the containers, set that letter-spacing to 0 and stepped Pencil & touch
    from 110 to 105 %: the observer never fired, and "Writing hand" stayed stacked where a fresh mount puts it on
    one row, in 2 of 2 runs.
  - When the probe is the only element that changed, the callback writes the new px font size into it, and the
    probe changes size again inside its own callback. The browser then skips it and fires "ResizeObserver loop
    completed with undelivered notifications". The skipped notification arrives one frame later, and the layout
    ends right.
  - T3 freezes each group's measuring container at its size and steps the text down. Head raised the error in 4 of
    4 runs, and base `4c4709fb`, which watched no probe, in 0 of 4. Live stacking equalled a fresh mount in both.
  - In the real Settings layout the containers also resize, so the probe is not the shallowest target. T1 (5 %
    steps, 100 → 150 → 100 %) and T4 (T3 without the freeze, 3 runs) raised no error.
  - No code in `src/` listens for `error` on `window`, so users see nothing. But the E2E error guard fails a test on
    this page error. A group whose container keeps its size on a text-size change will fail any test that changes
    the text size while it is on screen.
- **Evidence:** probes T3–T6 on `webkit-landscape` at 320 pt ("Runs (Q2d)"). Each failed T3 run's
  `error-context.md` reads "Unexpected pageerror (1): : ResizeObserver loop completed with undelivered
  notifications."
- **Suggested fix:** do not write to an observed element from its own callback.
  - Observe a separate hidden sentinel instead of the probe: for example a `<span>` in the clip box with the joined
    labels in inherited, unpinned type, which resizes on label, font and text-size changes. Keep writing only to the
    probe, which is then not observed.
  - Or give the probe its type from CSS (the segment classes plus the caller's `className`), so it needs no px sync.
  - Calling `remeasure` through `requestAnimationFrame` from the callback also stops the error, at the cost of one
    frame.
  - Add a test: freeze a group's container, change the text size, and expect a re-measure and no page error.

### D2. minor: the test comments and the note give the wrong cause for the 99 px and the 3 px

- **File:line:** `e2e/q2-a11y-audit.spec.ts:1686–1687` (Paper & template) and `:1717` (Pen options), and
  `docs/notes/Q2.md:772–773` and `:777–779`.
- **What is wrong:**
  - Paper & template at 200 %: the test comment and the note blame "the template/size grid". The 99 px is the
    "Line spacing" stepper. `.stepper` has `flex-shrink: 0` (`src/ui/primitives/Forms.module.css:214–223`) and
    `.stepperVal` has `min-width: 56px` and the monospace face (`:257–260`). So "−College (34 pt)+" is 357 px wide
    and ends 99 px past the 278 px body (`scrollWidth` 377).
  - Pen options: the note blames a "swatch-ring overhang", and the test comment names no cause. A ring (a shadow or
    an outline) adds no scroll range. The 3 px is the swatch grid itself: six 44 px columns and five 4 px gaps make
    284 px in the 278 px body, centred (`src/app/editor/tools/ui/ToolsUi.module.css:33–39`). So "Deep Teal" and
    "Espresso" end 3 px past the right edge.
  - The brief asks the comments to name the real cause, so that a later fix goes to the right rule.
- **Evidence:** probe B1 at 320 pt listed every element that ends past the body's edge. The other boxes past the
  edge are probes, which the clip now hides. Shot `sheet-paper-320-200-panned.png` shows the 99 px pan.
- **Suggested fix:** correct the two comments and the note. Both causes have small CSS fixes, worth a follow-up
  ("Outside this round (Q2d)").

### D3. nit: the allowed overflow is 1 px over the base figures, and the messages say otherwise

- **File:line:** `e2e/q2-a11y-audit.spec.ts:1704–1707` (Paper & template at 200 %) and `:1722–1725` (Pen options).
- **What is wrong:**
  - The bounds are `toBeLessThanOrEqual(100)` and `toBeLessThanOrEqual(4)`, but the messages say "<= 99 px" and
    "<= 3 px", which are the base figures.
  - These two cases do not assert `scrollLeftAfterPan`, which the other cases do.
- **Suggested fix:** assert `<= 99` and `<= 3`, or keep the 1 px of slack and say so in the message; and assert the
  pan against the same figure.

### D4. nit: the custom pen's 26 px is not covered, though the note says the old overflows are asserted

- **File:line:** `docs/notes/Q2.md:777–779`, and the Pen options block at `e2e/q2-a11y-audit.spec.ts:1717–1730`.
- **What is wrong:** the note lists "26 px on custom pen at 200%" among the overflows "asserted against their
  pre-existing bounds", but the test opens Pen options only with the default pen. A probe leak in the custom pen's
  layout would not be caught.
- **Suggested fix:** add the custom pen at 200 % with a bound of 26 px, or reword the note.

### D5. nit: a comment still names the removed MutationObserver

- **File:line:** `src/ui/primitives/SegmentedControl.a11y.test.tsx:136`, "MutationObserver fires asynchronously;
  also verify ResizeObserver path".
- **Suggested fix:** reword it for the probe observer.

## Q2c items: status (Q2d)

| Item | Status | Evidence |
|---|---|---|
| C1: clip the probe | fixed | `SegmentedControl.tsx:175` and `Forms.module.css:76–82`. F1 found the clip in all 72 group snapshots: `aria-hidden="true"`, `overflow: hidden`, `position: absolute`, `visibility: hidden`, the probe inside, and no focusable or role element in it. B1: Paper & template 0 px at 100 %, 99 px at 200 %, Pen options 3 px at both, as at base |
| C1: the 320 pt test at 100 and 200 % | done, with D2–D4 | `q2-a11y-audit.spec.ts:1563`. Export & share at both sizes and Paper & template at 100 %: overflow ≤ 1 px and `scrollLeft` 0 after a 400 px wheel. Paper & template at 200 % and Pen options: the base figure plus 1 px |
| C2: `min-width: 0` on the stacked label | fixed | `Forms.module.css:72–74`. The test checks each Format radio at 200 %, and the shots show "NotEnoughNotes" broken inside its segment |
| C3: a shadow token | left, as the brief allows | all five `--shadow-*` tokens (`tokens.css:117–121`, `:411–415`) cast downwards; `Q2.md:728` says so |
| C4: the toast while a menu is open, and after | fixed | `b3e-elements.spec.ts`: one Notifications landmark, holding the toast, while each menu is open; after each closes, `data-sheet-menu-open` is gone and the toast action wins `elementFromPoint`. Unit tests for the ref count (`overlays.a11y.test.tsx`) and for Escape (`elements.test.tsx`); mutant B is caught |
| C5: a probe observer | fixed, with D1 | `SegmentedControl.tsx:114–135`: no MutationObserver or font listener is left, and the effect is keyed on `optionSignature`. My unit probe: an equal new options array keeps the observer and does not re-measure; a new label makes a new observer and re-measures |
| C6: exempt only with scroll left below | fixed | `geometry.ts:709`; mutant C is caught |
| No copy, token or dependency change | met | `git diff --stat 4c4709fb..23a74114 -- package.json package-lock.json src/ui/strings/ public/ src/design/` is empty, and no CSS diff adds a custom property |

## The six checks (Q2d)

1. **The fit decision is unchanged, and the probe stays silent.**
   - F1 recorded every group's stacking in Settings (General, Pencil & touch, Gestures, Toolbar) at 320, 507, 744
     and 1024 pt and at 100 and 200 %, at head and at `4c4709fb`: 32 cells and 72 group snapshots, no difference.
   - Every clip box is `aria-hidden="true"` with nothing focusable in it.
   - T1 stepped the text by 5 % from 100 to 150 % and back at 320 and 507 pt: live stacking always matched a fresh
     mount.
2. **The bounds are the base figures plus 1 px (D3), and the comments name the wrong causes (D2).** Both causes are
   worth a follow-up, with small CSS fixes ("Outside this round (Q2d)").
3. **C5 re-measures as asked, with D1.**
   - Text size: yes (T1, and T3 with frozen containers), but only through `letter-spacing` when nothing else
     resizes.
   - Font: swapping `--font-ui` to a monospace face live matched a fresh mount at 320 and 507 pt, at 100 and 150 %
     (FT). A real web-font load is unverified.
   - Label: a new observer and a re-measure (`getComputedStyle` calls 7 → 14, and the probe shows the new text).
   - Equal options array: the same observer, no disconnect, no re-measure.
4. **The mid-word wrap is acceptable.**
   - At 320 pt and 200 %, "NotEnoughNotes" is about 226 px wide and the segment has about 182 px beside its icon, so
     the word must break somewhere. Breaking inside it is the right last resort, and nothing spills.
   - A nicer break, as a follow-up: a `<wbr>` between "NotEnough" and "Notes" when the label is rendered (the same
     visible text, so no copy change), or the icon above the label in stacked segments. `hyphens: auto` will not
     help with a made-up word.
5. **The shots:** under "Screenshots (Q2d)".
6. **My mutants:** A, B and C under "Fail-first and mutant proofs (Q2d)"; all three are caught.

## Screenshots (Q2d)

The builder's 7 shots in `.shots/Q2d/`, all opened, all at 320 pt:

- `export-format-320-200.png` and `sheet-export-320-200-panned.png` are the same file (md5 `7959bbc1…`): Export &
  share at 200 %. The heading is on two lines. Format is stacked: PDF selected, then "NotEnoughN / otes / notebook /
  (.nen)" beside its icon, inside the group. Appearance follows, Prepare export is pinned at the bottom, and there
  is no sideways pan.
- `sheet-export-320-100-panned.png`: Format stacked, with "(.nen)" wrapping at the space; the Appearance cards;
  Page range stacked (All (2) selected, Current (1)). No pan.
- `sheet-paper-320-100-panned.png`: Apply to stacked (This page, All pages, New page default), the paper swatches
  in two columns (White selected, Ivory, Mist, Slate, OLED), the helper text and Done. No pan.
- `sheet-paper-320-200-panned.png`: the body is panned by about 99 px. The label and the segments lose their first
  letters ("to", "his page", "ll pages", "ew page default"), the left column of swatches is cut, and an empty band
  shows at the right. This is the pre-existing 99 px, and a user can pan the same way.
- `sheet-pen-320-100-panned.png`: pen type on one row (Ballpoint selected, Fountain, Fineliner, Pencil), palette on
  one row (Curated, Color-blind safe, Custom), and the 6 × 2 swatch grid from edge to edge, wider than the other
  controls, with the selected ring touching the left edge. The Light/Dark toggle is below.
- `sheet-pen-320-200-panned.png`: the heading "Pen options" on two lines, pen type in V1's 2 × 2 grid with icons
  above labels, and palette stacked (Curated in view). No visible pan.

## Fail-first and mutant proofs (Q2d)

| Mutant | Change | Run | Result |
|---|---|---|---|
| A | `SegmentedControl.tsx:128`: the probe is not observed | `SegmentedControl.a11y.test.tsx` | caught at `:72`: "expected [ …(2) ] to include <div class=_segMeasure…>" |
| B | `src/ui/overlays/landmarks.ts:92`: the cleanup clears `data-sheet-menu-open` without checking the count | `overlays.a11y.test.tsx` and `elements.test.tsx` | caught by "useSheetMenuOpen ref-counts overlapping sheet menus before clearing data-sheet-menu-open (Q2d C4)": "expected null to be 'true'". The 26 elements tests still pass |
| C | `e2e/support/geometry.ts:709`: the guard inverted (`>=`) | `q2-a11y-audit.spec.ts` on `webkit-slim` | caught: 1 failed, 5 passed (1.5 min). The Settings test (`:600`) reports the edge band on "Move up Shapes", "Move down Shapes" and "Shapes" |

- Putting back the Q2c guard would still pass, because C6 only narrows the exemption, and no test pins the
  narrowing. That is fine for a test helper.
- I did not rerun the builder's C1 and C2 proofs (`Q2.md:759–765`). The new test passing at head, F1 and B1 cover
  the same ground.
- Each mutant ran in the `/tmp` copy of head and was reverted, checked with `diff`, before the next.

## Runs (Q2d)

| Run | Where | Result |
|---|---|---|
| The audit (`q2-a11y-audit.spec.ts`) on `webkit-slim` | worktree at head | 6 passed (1.3 min) |
| The audit on `chromium-landscape` | worktree at head | 7 passed (1.3 min) |
| `b3e-elements.spec.ts` on `webkit-slim` | worktree at head | 2 passed (32.8 s) |
| `npx vitest run src/ui/primitives src/ui/overlays src/app/editor/elements src/app/pwa --maxWorkers=2` | worktree at head | 13 files, 129 tests passed (9.6 s) |
| `check-changed.sh -b 4c4709fb` | worktree at head | PASS; `vitest related` ran 165 files: 2057 passed and 2 expected failures (6 min 42 s) |
| Probes F1 (fit grid and clip), T1 (text-size sweep), FT (font swap), FL (web-font load) and B1 (what overflows) | `/tmp` copy of head, `webkit-landscape` | data complete for F1, T1, FT and B1. T1 failed only on my probe's own reload (a `[keymap] load failed` console error); FL timed out (see "Unverified (Q2d)") |
| Probes F1 and T3 | head copy, then a `/tmp` copy of base `4c4709fb` | F1: no difference. T3: failed at head on the loop error (D1), passed at base |
| T3 three more times | head copy, base copy | head: 3 of 3 failed on the loop error. Base: 2 passed, 1 failed on the probe's reload error, no loop error |
| T4 (T3 without the freeze) | head copy ×3, base copy ×2 | no loop error; 2 and 1 runs failed on the probe's reload error |
| T5 (probe widths straight after a step) and T6 (T3 with `body` letter-spacing 0) | head copy | T5: 1 passed (8.5 s). T6: 2 passed (8.0 s), no page error, the re-measure missed (D1); two earlier attempts were spoiled by my probe's navigation |
| My unit probe (observer count, `getComputedStyle` calls, equal options and a new label) | head copy | passed |
| Mutants | head copy, one at a time | "Fail-first and mutant proofs (Q2d)" |
| `git merge-tree --write-tree 23a74114 Kav-1n/train-13` (`3cba0837`) | worktree | exit 0, no conflicts |

## Outside this round (Q2d)

- **The 99 px in Paper & template at 200 %** (D2): the "Line spacing" stepper cannot shrink. A possible fix, not
  tried: `max-width: 100%` and `flex-shrink: 1` on `.stepper`, with `min-width: 0` and wrapping on `.stepperVal`;
  or the stepper under its label in narrow rows. The shot shows that a user can pan this sheet today.
- **The 3 px in Pen options** (D2): six 44 px swatches and five 4 px gaps need 284 px. To keep the 44 pt targets,
  the gap can shrink to fit, for example `column-gap: clamp(0px, calc((100% - 264px) / 5), var(--space-1))`, which
  gives 2.8 px at 278 px (not tried).
- **The custom pen's 26 px at 200 %** (D4): I did not look for its cause.
- **Still open from earlier rounds:** the items under "Outside this round (Q2c)" above.

## Checked and fine (Q2d)

- **The clip does not change the measurement.** `.segmented` has `position: relative`, so the clip's `inset: 0`
  gives the probe the same containing-block width as before. `.segMeasure` keeps `width: max-content` and
  `white-space: nowrap`, and `overflow: hidden` changes neither `scrollWidth` nor the bounding box. F1 agrees.
- **C2 touches only stacked groups:** the rule is `.segmentedStacked .segBtn > span`.
- **C4's tests check what the brief asks**, at 320 pt, with both menus, and the ref count has its own unit test.
- **The `geometry.ts` change** (`:565` and `:709`) only adds `scrollTop` to the snapshot and narrows the exemption.
- **The worktree** was clean apart from the gitignored `.shots/`, and the `dist-e2e` I tested was built from head.

## Unverified (Q2d)

- A real web-font load. FL, which held the `woff2` requests, timed out waiting for the Settings pane; FT covers the
  font-metric path.
- Whether any real container keeps its size on a text-size change (D1). None in Settings did; I did not check the
  sheets and popovers.
- The probes ran on WebKit only; the audit also ran on Chromium. There was no iPad.
- The CSS fixes under "Outside this round (Q2d)" are not tried.

---

# Q2e re-check (aa46761f..4482f148)

**VERDICT for Q2e (head `4482f148`): PASS.**

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5), Orca task `task_158e35738f09`. The builder was the Neon builder.
  Date: 2026-12-10 (UTC).
- **Change:** `git diff aa46761f..4482f148`, one commit, 5 files, +45/−12.
  - The shadow token `edgeTop` in `docs/design/tokens.json`, the regenerated `src/design/tokens.css` and
    `docs/design/tokens.md`.
  - `src/app/pwa/installHint.module.css:42` now reads `box-shadow: var(--shadow-edge-top);`.
  - The "Q2e" section of `docs/notes/Q2.md`.
- **Why:** train 13's check-changed failed `src/ui/strings/noLiterals.test.ts` on the raw `rgba(0, 0, 0, 0.16)` that
  Q2c `ccd8dd0c` added at `installHint.module.css:42`.
- **Scope:** the coordinator's four checks. I did not redo earlier rounds.
- **`npm run ci`:** not run. Every run was direct: one spec on one project, Playwright `--workers=2`, Vitest
  `--maxWorkers=2`, under `nice -n 10` and `timeout`, on port 5896, after one `npm run build:e2e` from head.
- **Evidence kept:** no new shots. I opened the builder's 8 shots in `.shots/Q2e/` and left them as they are.

## Summary (Q2e)

**PASS: 0 blockers, 0 majors, 0 minors and 1 nit.**

- **The token follows the house rules.** `tokens.json` is the source, and `npm run tokens:check` passes: the
  generated files match, and the contrast audit passes 320/320.
  - `--shadow-edge-top` is in all three blocks that define the other shadows. No high-contrast or
    reduced-transparency block overrides a shadow, so none needs it.
  - `tokens.md:238` gives both values correctly.
- **The dark 0.48 is sound.** In the shots the dark cue is now visible but still weaker than the light one; the old
  0.16 was invisible in dark.
- **No raw color literal is left** in any product file Q2 changed, and the raw-color test passes.
- **The audit passes** on `webkit-slim` (6/6), and head merges with train 13 (`d75cc221`) with no conflicts.
- **One nit (E1):** the hand-written specimen `docs/design/specimen/tokens.css` lacks the new token.
- **How my Q2c and Q2d re-checks missed the literal:** both ran `check-changed.sh`, whose `vitest related` picks
  tests by import. `noLiterals.test.ts` reads the files from disk and imports none of them, so it never ran, and I
  did not run it by hand. See "Outside this round (Q2e)".

## Findings (Q2e)

### E1. nit: the hand-written token specimen lacks `--shadow-edge-top`

- **File:line:** `docs/design/specimen/tokens.css:124`, `:418` and `:496`, the `--shadow-page` lines of the light
  block, the dark media query and `[data-theme='dark']`.
- **What is wrong:** the specimen has every other custom property the generator writes; `--shadow-edge-top` is now
  the only one it lacks. `node scripts/tokens.ts --compare-specimen` reports 0 missing, 0 value differences and
  3 additional declarations in generated: the new token in its three blocks.
- **Suggested fix:** add `--shadow-edge-top: 0 -8px 16px -8px rgba(0, 0, 0, 0.16);` after `:124`, and the same with
  `0.48` after `:418` and `:496`, so that the comparison is clean again.

## The four checks (Q2e)

1. **The house rules are met.**
   - `src/design/tokens.css:1–5` says it is generated from `docs/design/tokens.json`. `npm run tokens:check` prints
     "Token files match docs/design/tokens.json" and passes the WCAG audit (320/320). `src/design/tokens.ts` carries
     no shadows, so it needs no change.
   - `--shadow-edge-top` follows `--shadow-page` in the light block `:root, [data-theme='light']`
     (`tokens.css:122`), in the dark media query's `:root:not([data-theme='light'])` (`:417`) and in
     `[data-theme='dark']` (`:496`).
   - The high-contrast blocks (`@media (prefers-contrast: more)` at `:644`, `:root[data-contrast='more']` at `:660`)
     and the reduced-transparency blocks (`:622`, `:635`) override no shadow. No other CSS in `src/` defines a
     `--shadow-*` property.
   - The JSON name `edgeTop` becomes `--shadow-edge-top`, as `touchMin` becomes `--size-touch-min`.
   - `tokens.md:238` lists `edgeTop` with the right light and dark values and says what it is for. It is the only
     place in `tokens.md` that lists shadow values; the table at `:176` covers only `--shadow-glass`.
   - The built CSS in `dist-e2e` has the token in all three blocks (`#00000029` and `#0000007a`).
2. **The dark 0.48 is sound, and I would keep it.**
   - `0 -8px 16px -8px` shrinks the shadow by 8 px and lifts it by 8 px. It starts at the actions' top border and
     fades out about 16 pt above it, and next to the border it is a little under half the alpha.
   - Pixels at x = 560 device px (card background, right of the text), from 1 device px above the border upwards:
     - light, before and after: `#FCFCFC` (252) falls to 234, about 6.3 ΔL*, a 1.17:1 step;
     - dark before (0.16): `#202025` (32, 32, 37) falls to (30, 30, 34), about 1.0 ΔL*, which nobody sees;
     - dark after (0.48): it falls to (25, 25, 29), about 3.5 ΔL*, a 1.08:1 step.
   - So the dark cue is now visible but about half as strong as the light one. That suits a dark surface, where the
     1 px `--border-subtle` line carries most of the separation. 0.48 is the top of the dark range, the same as
     `--shadow-lg`. Matching the light cue would take about 0.8, which would read as a dark band. I see no better
     value.
3. **The raw-color test passes, and Q2 leaves no other literal.**
   - `npx vitest run src/ui/strings/noLiterals.test.ts src/design --maxWorkers=2`: 3 files and 6 tests passed
     (`noLiterals.test.ts`, `cssVars.test.ts` and `frozenPalette.test.ts`).
   - That test scans every non-test `.css` and `.tsx` file under `src/ui`, `src/app` and `src/features/*/ui`, so its
     pass covers those. I also ran its regex and comment stripping over every text file Q2 changed.
   - Q2's base is `8cb83a9` on `Kav-1n/train-12`, and Q2 started on `e2bfce9` (`docs/notes/Q2.md:4`).
   - Q2's own commits (`git log --no-merges e2bfce9..4482f148 ^Kav-1n/train-12 ^Kav-1n/v1-visual`) touch 27 files, 20
     of them text.
     - Literals appear only in `src/design/tokens.css` (the generated tokens, where they belong), in three E2E files
       (`d4d-contrast.spec.ts`, `q2-a11y-audit.spec.ts` and `support/geometry.ts`) and in one unit test
       (`elements.test.tsx`). In the tests they are colours the test compares against.
     - None is in a product `.css`, `.tsx` or `.ts` file. That includes the `.ts` files the test does not scan
       (`src/ui/overlays/index.ts` and `landmarks.ts`).
   - `git diff --name-only 8cb83a9..4482f148` lists 263 files, 155 of them scanned; it also holds the train-12 and V1
     merges. The only other hits are tests, the brand sheets in `docs/design/brand/sheets/`, the static pages in
     `public/` and the ink default in `src/engine/core/defaults.ts`. None is Q2's, and none is in the test's scope.
4. **The audit passes:** `e2e/q2-a11y-audit.spec.ts` on `webkit-slim`, 6 passed (1.5 min), after one
   `npm run build:e2e` (7 s).

## Screenshots (Q2e)

The builder's 8 shots in `.shots/Q2e/`, all opened. Each is 640 × 1600 device px (320 pt at 2×), cropped to the
install coach mark over the library.

- **Light at 150 %** (`before-` and `after-coach-320-150-light.png`, byte-identical): the `#FCFCFC` card with "Add
  to your Home Screen" on two lines and the close button. The body, both bullets and step 1 ("Tap the Share icon in
  Safari's top bar") fill the scroll area. Below the border sit the pinned actions, "Remind later" (a grey button)
  and "Don't show again" (lavender text). A soft shadow rises about 16 pt from the border over the step text.
- **Light at 200 %** (byte-identical pair): the heading is on three lines. The scroll area ends inside the first
  bullet, so the line "clear a website's" is cut by the border and shaded by the same shadow. "Don't show again" is
  on two lines.
- **Dark at 150 %:** the same layout on `#202025`.
  - Before, no shadow shows; the band darkens by 2 levels at most.
  - After, a faint dark band lies over the bottom of "Safari's top bar", deepest at the border (7 levels).
  - Only the band differs: 15,613 px in x 42–597, y 1271–1306, by at most 6 levels per channel.
- **Dark at 200 %:** the light 200 % layout in dark. After, the cut line of the first bullet is darker under the band.
  Only the band differs: 15,244 px in x 42–597, y 1165–1192, by at most 30 levels (on the text strokes).

## Runs (Q2e)

| Run | Where | Result |
|---|---|---|
| `npm run build:e2e` | worktree at head | built in 7 s; the `dist-e2e` CSS has the token in all three blocks |
| `npm run tokens:check` | worktree | "Token files match docs/design/tokens.json"; contrast audit 320/320 passed |
| `node scripts/tokens.ts --compare-specimen` (writes nothing) | worktree | 0 missing, 0 value differences, 3 additional declarations (E1) |
| `npx prettier --check` on `installHint.module.css` and `tokens.css` | worktree | clean |
| `npx vitest run src/ui/strings/noLiterals.test.ts src/design --maxWorkers=2` | worktree | 3 files, 6 tests passed (5.35 s) |
| `e2e/q2-a11y-audit.spec.ts` on `webkit-slim`, `--workers=2`, `nice -n 10`, output in `/tmp` | worktree, port 5896 | 6 passed (1.5 min) |
| Raw-color scan with the test's regex over Q2's files | `/tmp` script | no literal in a product file (check 3) |
| Pixel samples and before/after diffs of the 8 shots (pngjs from `playwright-core`) | `/tmp` scripts | light identical; dark differs only in the band (check 2) |
| `git merge-tree --write-tree 4482f148 Kav-1n/train-13` (`d75cc221`) | worktree | exit 0, no conflicts |

## Outside this round (Q2e)

- **check-changed skips the file-scanning tests.**
  - `vitest related` selects tests by import. `src/ui/strings/noLiterals.test.ts` and `src/design/cssVars.test.ts`
    read files from disk, so no CSS or TSX change selects them.
  - That is how the literal passed check-changed in Q2c, and in my Q2c and Q2d re-checks.
  - A fix for the script's owner: when any `src/**/*.css` or `*.tsx` changes, also run
    `npx vitest run src/ui/strings/noLiterals.test.ts src/design --maxWorkers=2` (about 6 s). Until then, reviewers
    should run it by hand.
- **Still open from earlier rounds:** D1–D5 under "Q2d re-check" and the items under "Outside this round (Q2d)".

## Checked and fine (Q2e)

- **Only the token is used.** `--shadow-edge-top` appears once outside `tokens.css`, at `installHint.module.css:42`.
  Its light value is the old literal, so light is unchanged, and the light shots are byte-identical.
- **High contrast and forced colours:** high contrast keeps the shadow under its stronger border, and forced-colours
  mode drops box shadows anyway.
- **The builder's note** (`Q2.md`, "Q2e") matches what I found: the cause, the values, the files and the light shots.
  Its audit list, `git diff 3cba0837 aa46761f` (train 13 against Q2), is wider than Q2's own files, so it covers
  them.
- **The worktree** was clean before and after, the `dist-e2e` I tested was built from head, and Playwright wrote its
  output to `/tmp`.

## Unverified (Q2e)

- The shots are WebKit at 320 pt only, and there was no iPad. I did not render the coach in high contrast.
- That the 3 additional declarations of `--compare-specimen` are the new token: the script prints only the count.
  The specimen has the token in none of its blocks, the generator writes it in three, and the count is 3.
- I did not rerun `typecheck`, `lint` or `chromium-landscape`. The change touches no TypeScript, and the builder ran
  them.
