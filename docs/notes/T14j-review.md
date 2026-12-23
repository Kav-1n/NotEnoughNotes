# T14j review: the app at 320 pt with 200 % text

**Verdict: FIX NEEDED** (2 blockers, 3 majors)

Reviewed: `git diff 1590bcc3 493c67dd` (`8465aea6`, `5fe36b01`, `493c67dd`) against `docs/notes/T14j.md` and row T14j.
Reviewer: claude-sonnet-5-6, branch `Kav-1n/t14j-review`, 2026-12-23. No product code changed.

The five sheet and title overflows named in row T14j are gone at 320 pt and 200 %. The new layout code causes two worse
problems, and one of the new tests usually hangs.

## Findings

### B1 (blocker): stacked segmented controls with icons flip layout without stopping

`src/ui/primitives/Forms.module.css` (`.segmentedStacked .segBtn { flex-direction: column }`) together with
`src/ui/primitives/SegmentedControl.tsx` `remeasure()`, which copies the live button's `flex-direction` to the hidden
probe. Once stacked, the probe is measured with icons above labels, so it is narrower, "fits", and the control
unstacks. The row form does not fit, so it stacks again.

`data-stacked` changes counted over 800 ms with the sheet idle (base `1590bcc3`: none anywhere):

| Control | Widths that loop (text size) |
|---|---|
| Export, Format | 400, 414, 430 pt (**100 %**); 480 pt (125 %) |
| Eraser options | 320 (**100 %**); 320, 340, 350 (125 %); 350 to 1180 (150 %); 430, 450 (200 %) |

Seen in WebKit (6 to 44 changes) and Chromium (41 to 49). It raises no ResizeObserver loop error, so no test or error
monitor notices. On an iPad the buttons would flicker and move under the finger; 414 and 430 pt are ordinary widths.
The sweep sampled those widths only, so treat the ranges as samples, not limits.

Suggested fix: remove `flex-direction: column` (and its `gap`) from `.segmentedStacked .segBtn`; `<wbr />` alone keeps
the export label from breaking mid-word (see T1). If the column layout is wanted, `remeasure()` must not copy the
stacked direction to the probe. Either way, add a test that fails on a second `data-stacked` change.

Partly confirmed in a temporary copy: with only `flex-direction: column` removed, a 64-combination sweep went from 10
looping combinations to 1 (Eraser, 320 pt, 100 %), and 1d still passed. That copy kept the stacked `gap: var(--space-1)`,
which the probe also copies (live `space-1-5` against stacked `space-1`), so it is the likely cause of the last loop.
Removing both was **not run**.

### B2 (blocker): Library content is now unreachable at 200 %

`src/app/library/Library.module.css:5-6` (`.shell { max-width: 100%; overflow-x: clip }`). At 320 pt and 200 % the empty
Library's "Start your first notebook" (x 44 to 396), "New notebook" and "Restore from Google Drive" (x 25 to 415) run
past the 320 pt screen. Base let the user pan 100 px to read them; head clips them with no way to scroll. Also at 150 %
(49 px) and 375 pt 200 % (45 px). The change hides the overflow that the new "document behind Settings" test measures.
Restore from Drive is the recovery path on a new iPad.

Suggested fix: drop the clip and make the empty state wrap (or limit the clip to the case where Settings covers it).

### M1 (major): the 1e test usually hangs, so the 1f checks do not run

`e2e/t14-reflow.spec.ts:306-313` asks once whether the install card is visible, then clicks Back. The card appears just
after the check and covers Back; the click waits until the 240 s timeout (trace: `nen-install-coach` intercepts pointer
events). Head's 1e hung in 12 of 14 runs on this server (4 of 4 in a dedicated repeat), and base hung too. With
`page.addLocatorHandler` for the card it passed 4 of 4. The 1f toolbar and document checks come after this point. The
note reports the spec as passing.

Suggested fix: `page.addLocatorHandler` for the card, or set it as dismissed before the test.

### M2 (major): normal text size does not look unchanged

The same `flex-direction: column` moves icons above labels at **100 %** in Export Format (320 and 375 pt) and Eraser
options (320 pt): `base-`/`head-export-375-100-light.png`, `eraser-320-100-light.png`. The V1 baselines do not cover
these sheets. The B1 fix removes this.

### M3 (major): rows wrap at normal text size

`src/app/editor/tools/ui/ToolsUi.module.css` `.rowBetween { flex-wrap: wrap }` is global to every such row. A long label
now pushes its switch onto a second line, left-aligned, where the label used to wrap beside it: "Return to previous tool
after lifting" at 320 pt 100 % (and 1180 pt 200 %), "Hold to snap straight line" at 200 %, "Apple Pencil hover preview"
at 200 %. (The toolbar "Slot 6" row also wraps at 100 %, which is an improvement: its button ran off screen on base.)

Suggested fix: scope the wrap to the rows with a `<Button>`, or give `.rowLabel` `flex: 1 1 0; min-width: 8em`.

### T1 (minor): parts of the fix are not guarded

With only the CSS column change reverted, 1d passes. With only the `<wbr />` insertion reverted, 1d passes. It fails
only with both reverted. There is no unit test for `renderLabelWithWbr`. The 1f select `max-width` revert also passes
(with the card handled): nothing tests it.

### N1 (nit)

The `renderLabelWithWbr` comment writes `Not<wbr/>Enough<wbr/>Notes`, which the regex does produce, while
`docs/notes/T14j.md` and the test describe the break as `NotEnough` / `Notes`. Harmless.

## Do the tests fail with each fix reverted?

One build per reverted fix, `e2e/t14-reflow.spec.ts` on `webkit-slim`.

| Reverted | Result |
|---|---|
| 1a stepper | fails (99 px) |
| 1b swatch gap | fails (3 px) |
| 1c custom pen button | fails (26 px) |
| 1d column layout only | **passes** (T1) |
| 1d `<wbr />` only | **passes** (T1) |
| 1e Settings header | fails |
| 1f toolbar row wrap | **inconclusive**: 60 s timeout before any assertion, cause not found. Base buttons do run to x=577, so the check should fail if reached (not shown) |
| 1f select `max-width` | **passes** (T1) |
| 1f Library clip | fails (100 px) |
| D1 sentinel | fails (e2e and unit) |
| all (base) | fails; Q2d in `q2-a11y-audit.spec.ts` fails too |

**Q2d bounds:** `overflow <= 1` and `scrollLeft == 0` are the natural zero bounds, not numbers fitted to the output.
They pass on head and fail on base.

## Checked with no finding

- Paper stepper, swatch grid, custom pen button, export label and Settings section titles: fixed in the 320 pt 200 %
  screenshots, light, dark and Increase Contrast.
- Touch targets: no new button under 44 pt on the measured screens.
- No ResizeObserver loop error event in any run.
- Observers left behind: none. Live ResizeObservers stayed at 2 and detached targets at 0 across five open and close
  cycles of the Export, Paper and Eraser sheets.
- Keyboard: ArrowDown in the stacked Format group moves selection and focus, with a 2.5 px outline
  (`run2/head-focus-export.png`).

## Not covered

- `FaceRadio` (skipped by the author, owned by T14gh).
- A real iPad and VoiceOver.
- The sweep lost some export and eraser combinations to my own harness (a menu left open). Highlighter and Shapes option
  screenshots did not open in my harness.
- Screenshots are in `.shots/T14j-review/` (gitignored). The author's owner sheet is not in this worktree.

## Other checks

| Check | Result |
|---|---|
| `npm run typecheck` | 4 of 4 projects pass |
| ESLint and Prettier on changed files | pass |
| Vitest `src/ui/primitives`, `src/features/export`, `src/app/settings` | 49 files, 497 tests pass |
| `git merge-tree` with `Kav-1n/train-14` (`7bdd8f4f`) | no conflict |
| `git merge-tree` with `Kav-1n/c6b-menu-arrows` (`6db261ea`) | no conflict |
| `git merge-tree` with `Kav-1n/t14-lazy` (`83cc17df`) | no conflict |
| Q2d test, head / base | pass / fail |

## Re-check of the fix round (`c710b95c`, 2026-12-23)

**Verdict: PASS WITH NITS.** Both blockers and all three majors are fixed. One new minor: the Eraser sheet loses a little
scroll position when it re-measures. Reviewer: claude-sonnet-5-6, branch `Kav-1n/t14j-recheck`. No product code changed.

### Earlier findings

| Finding | Status | Where, and what was seen |
|---|---|---|
| B1 layout loop | **fixed** | `SegmentedControl.tsx:104-131` reads styles with the stacked state off; `Forms.module.css:63-70` has no column layout or gap. Sweep below: no flip. |
| B2 Library clipped | **fixed** | `Library.module.css:1-7` (clip removed), `Overlays.module.css:471, 498, 514, 518-525`. See "Library at 200 %". |
| M1 1e hang | **fixed** | `e2e/t14-reflow.spec.ts:227-235` turns the card off. The spec passed 7 of 7 (one run, so not a flake measurement). |
| M2 icons above labels | **fixed** | Gone with the column layout; guard at `e2e/t14-reflow.spec.ts:551`. |
| M3 rows wrap at 100 % | **fixed** | `ToolsUi.module.css:431-451` wraps only at large text; guard at `e2e/t14-reflow.spec.ts:573`. |
| T1 unguarded parts | **mostly** | `<wbr />` has a unit test, select width a browser test (`:360`). The toolbar row wrap was not mutated again. New gap in R2. |
| N1 comment wording | not changed | `SegmentedControl.tsx:69`. Harmless. |

### B1: live sweep

Export, Eraser, Pen and Paper sheets, WebKit, each left open while the window width changed (540 down to 320 pt in 3 pt
steps and back, at 100, 125, 150 and 200 %) and while the text size changed (100 to 200 % and back, at 320, 375, 414,
480 and 820 pt). 2,556 steps with 112 stacked/unstacked switches recorded: no control changed twice for one step, none
changed while idle, and no ResizeObserver loop error. The author's B1 test also passes on `chromium-landscape` and
`webkit-landscape`. The old `remeasure()` fails the new unit test.

### New findings

**R1 (minor): the Eraser sheet jumps up when it re-measures.** `SegmentedControl.tsx:110`. Scroll the sheet to the
bottom, then resize the window by 1 pt and back: it moves from 259 to 213 px (320 pt, 100 %), 496 to 431 (320 pt,
200 %), 282 to 235 (375 pt, 150 %). `1590bcc3` holds its position, and so does a copy of `c710b95c` without the two
removal lines, so the cause is the temporary removal of the stacked state (the one-row form is shorter and the scroll
position is clamped). Export and Eraser at 414 pt did not move. Suggested fix, **not tried**: save the scrolling
ancestor's `scrollTop` before the read and restore it after.

**R2 (nit):** removing only `group.classList.remove(stackedClass)` (`SegmentedControl.tsx:110`) leaves all 4 unit tests
passing. The real stacked CSS is keyed on that class; the test's stand-in keys on `data-stacked`.

### Library at 200 %

Checked at 320, 375 and 507 pt, 150 and 200 %: empty, and with a folder, a tag and two long-named notebooks; plus the
New menu, More menu, sidebar and a card menu at 320 pt 200 %. The document never pans sideways, and every control of the
empty Library is on screen. On `1590bcc3` it panned 45 to 100 px.

Still cut off, **the same on `1590bcc3`**: one long notebook title, "All notebooks" and a long folder name (ellipsis) in
the sidebar, and a long tag chip that runs past the sidebar's edge. Trash and search results were not checked.

### Normal text size

Every scroll position of Paper, Export, Pen, Pen Custom, Eraser, Highlighter, Shapes, five Settings panes, About and the
Library, `1590bcc3` against `c710b95c`, at 320, 507, 820 and 1180 pt: 98 screenshots, 83 identical.

- Paper (320, 507, 820, 1180) and Toolbar (all four widths): 16 to 64 edge pixels, at most 9 of 255.
- Export at 320 pt: one 16×16 px patch (at most 41 of 255) in the stacked label, not visible by eye.
- Shapes popover: identical at 820 and 1180 pt; at 820 pt 200 % it wraps and scrolls to its last row.
- Highlighter and Shapes options did not open in my script at 320 or 507 pt on either build, so they are unchecked
  there. 375 pt was not compared.

### Tests against `1590bcc3`

No test is weaker. In `e2e/q2-a11y-audit.spec.ts` the pen bound at 100 % is `<= 4` px again, as on `1590bcc3`; at 200 % it
is tighter (`<= 1` and no pan, was `<= 4`), Paper at 200 % is tighter (`<= 1`, was `<= 100`), and the custom pen check is
new. No other existing test file changed except those of this task.

### The two older 320 pt defects

- **`Kav-1n/c6b-menu-arrows` (`6db261ea`) does not fix Slot 6.** Its T14p More button is in the lasso selection bar
  (`SelectionActionBar`), not the Settings radial palette.
- **No overlap:** the two branches change no file in common, so no rule in common.
  `git merge-tree --write-tree c710b95c 6db261ea` exits 0.
- **Pen 3 px:** move the `.swatchGrid` `column-gap` line (`ToolsUi.module.css:434-436`) out of the container query. Tried
  by injecting the CSS: overflow 3 px to 0. The swatches shift by a few px at 320 pt.
- **Slot 6:** it shows with the long "(unavailable)" label (Settings opened before the editor); with a short label the
  button ends at x=283 and fits. Smallest change, **not tried**: let `.rowBetween > button:not([role='switch'])` shrink
  and wrap its text at every size, without `flex-wrap` on the row. The first round's unconditional row wrap did fix it
  but also moved the row at 375 pt.

### Checks

Typecheck 4 of 4; ESLint and Prettier on changed files pass; Vitest `src/ui`, export, settings, library: 78 files, 718
tests pass; `t14-reflow` (`webkit-slim`) 7 pass; Q2d passes. Screenshots and logs: `.shots/T14j-recheck/`,
`.shots/review/re/` (gitignored). The first of two heavy jobs hit its probe time limit before the screenshots; the second
(under 4 minutes) took those.

## Check of the second fix round (`0681931a..c0104289`, 2026-12-23)

**Verdict: FIX NEEDED** (1 major, 2 nits). The sheet jump and Slot 6 are fixed. The way the jump was fixed lets the
stacked styles reach the measurement again. Reviewer: claude-sonnet-5-6, branch `Kav-1n/t14j-check2`. No product code
changed.

### R3 (major): colour tabs stay stacked after the window widens

`src/ui/primitives/SegmentedControl.tsx` `readOneRowStyles` appends the throwaway copy inside the real group
(`probe.parentElement`). The copy has no stacked class, but its ancestor still does, so descendant rules such as
`.segmentedStacked .segBtn` (`Forms.module.css:63`) still match the copied button. That rule outranks
`.colorTabStrip button` and gives 12 px side padding where the row has 8 px, so a stacked control measures wider than
the same control in a row.

Same width and text size, opened there against opened at 320 pt and widened (Pen options, "Color palette", widths 356
to 468 pt in 8 pt steps, WebKit):

| Text | `c0104289`: opens as a row, but stays stacked after widening | `0681931a` |
|---|---|---|
| 115 % | 356, 364, 372, 396, 404, 412 pt | none |
| 125 % | 372, 380, 412, 420, 428 pt | none |
| 150 % | 468 pt | none |

On an iPad this follows a Split View drag and lasts until the popover is reopened. The tabs stay usable.

It also removes the guard against the B1 loop. With a stacked-only `flex-direction: column; gap: 4px` injected (the
first round's CSS), `c0104289` changes layout 5 to 44 times in 800 ms in all 8 cases tried; `0681931a` never does. The
unit test cannot see this: its stand-in asks `el.closest('[role="radiogroup"]')`, which finds the copy, not the stacked
ancestor.

Suggested fix, **not tried**: make the two stacked selectors child selectors (`.segmentedStacked > .segBtn`, and
`> .segBtn > span`), so they cannot reach a copy nested deeper; or insert the copy outside the group. Add a browser test
for "opened there" against "widened to there".

### The sheet jump (R1)

**Fixed.** The `R1:` browser test passes, and fails on `0681931a` (212 to 168, 449 to 386, 235 to 190).

| Asked about the copy | Seen (Export, Eraser, Pen, Paper; 20 resizes each with a segment focused) |
|---|---|
| Duplicate ids | none |
| Focus and selection | unchanged; segments are `button`s with `role="radio"`, not named radio inputs, so a copy cannot uncheck one |
| Screen reader | accessibility snapshot identical before and after; the copy sits in the `aria-hidden` box and is removed in the same task |
| Leftovers | 0 groups after closing; every copy made was removed |
| Cost | 0.1 to 1.3 ms mean per copy, 4 ms worst |

**Flips on the real CSS:** none. 808 width and text-size steps with the sheets open (77 stacked/unstacked switches): no
double change, no idle change, no ResizeObserver loop error. The author's B1 test passes on `chromium-landscape`.

### Slot 6

**Fixed.** The `Slot 6:` test passes, and fails on `0681931a` (right edge 327 of 320 pt). On head at 320 pt and 100 % the
button spans x=69 to 283 and is 52 pt tall.

- **N2 (nit):** at that size the row label wraps to "Slot" / "6" (24 pt wide).
- **N3 (nit):** other widths do change at 200 % text. At 820 and 1180 pt the radial palette buttons grow from 44 to 52 pt
  (the new `padding-block`), moving rows down by 8 to 12 pt. At 820 pt the longest "(unavailable)" button now wraps; on
  `0681931a` it ran to x=979, so that part is a fix.

Geometry, `0681931a` against head: 31 size and width combinations identical, 4 differ (the 200 % ones above), and 21 could
not be compared because my probe read the page before the pane had loaded. Most of those are direct-entry ones, including
320 to 375 pt.

### The Sync popover failure

Nothing on this branch explains it. `b11w-sync-status.spec.ts` passed 40 of 40 (two repeats, `webkit-landscape` and
`chromium-landscape`), and `1590bcc3..c0104289` adds no URL, image, `fetch` or dynamic import. The resource errors logged
in that run were expected ones: mocked Drive 403 and 404 replies, and the lazy `LibraryCoverThumbnail` chunk failing to
load (offline, or a WebKit "internal error"). A late load of that chunk is my guess for the one failure; the failing run's
URL is not known to me.

### Checks

Typecheck 4 of 4; ESLint and Prettier on changed files pass; Vitest `src/ui`, editor tools, export: 59 files, 607 tests
pass; `t14-reflow` (`webkit-slim`) 9 pass. Screenshots and data: `.shots/T14j-check2/`; scripts and logs:
`.shots/review/c2/` (gitignored). Two heavy jobs, under 10 minutes of run time together.

## Check of 333775b0..ea5e8d06 (final state, 2026-12-23)

**Verdict: PASS WITH NITS. It may go into train 14.** No blocker or major found. R3 is fixed.

Head `ea5e8d06`, compared with `333775b0`. Product code unchanged by this check. Browser runs used WebKit
`webkit-slim`, with viewports set by the probe, on port 4978.

### 1. R3 (stacked state feeding the measurement): fixed

- A stacked-only rule injected both ways (`[data-stacked] button` and the hashed class) on Export, Eraser, Pen and
  Paper at 10 width/size pairs: 0 flips in 20 cases.
- Narrow-versus-wide, 14 widths from 320 to 820 pt, waiting until the states held still: **no differences** on Pen,
  Highlighter, Eraser, Shapes, Export, Paper, page navigator, Elements, Toolbar dock, Shortcuts, the lasso More menu
  and Settings general (each at 100, 115, 130, 150, 200 %), Settings pencil and toolbar (115, 130, 200 / 115, 130,
  150 %) and Settings gestures (150 %). A first pass with a 100 ms wait showed differences; they were my probe
  reading too early and none remained. Search filter, smart view and Settings sync showed none in the first pass.
  The Text tool popover was not reached (not checked).
- The measuring copy beside the control: over 96 insertions (Export, Eraser, Pen, Paper) the parent's other children
  did not move or change margin while it was attached, the slowest measurement took 9 ms, and ids, focus, checked
  state, group count and the ARIA snapshot were the same before and after. It is `aria-hidden` and
  `visibility: hidden`, holds no native radio input, and is removed in the same task, so focus and screen readers
  cannot reach it. No first-child, last-child or sibling rule in the CSS applies to these parents.
- Mutation: putting the old `SegmentedControl.tsx` back fails 1 of its 4 unit tests.

### 2. `widthClass.ts` (app-wide)

- First load, `resize` (rotation, Split View) and `style`/`class` changes on `<html>` still update synchronously.
  Only an update that comes from the ResizeObserver alone now waits one frame.
- The observer is started once for the app, not per page; dispose cancels a pending frame. A hidden page pauses the
  frame until it is visible again; the `resize` path does not depend on it.
- Pen stroke with the viewport resized mid-stroke (1180→820, 820→507, 507→1180): every stroke was committed, a
  following stroke worked, no errors. Same on the old code.
- No unit test or e2e spec that I ran depended on the class being set in the same frame.
- **Nit N4.** In compact Settings, 3 of 132 sampled frames during 33 resizes showed the previous `data-width`
  (0 of 115 before). It lasts one frame and the library (0 of 191) and editor (0 of 66) showed none. This fits the
  author's finding that WebKit delivers ResizeObserver before `resize` there.
- **Pre-existing, not from this change.** A root font size change made by a stylesheet only (no `style`/`class`
  change, no change of the `<html>` box) does not update `data-large-text`, on either version. Whether iPadOS text
  settings reach the app this way is **unverified**.

### 3. Tests and loop errors

- `e2e/t14-reflow.spec.ts` on head: 15 passed. The new tests on the old `src`: 6 failed, 2 passed (Slot 6, both R3
  tests, Settings help, about and general panes fail; the Pen options sheet loop test passes either way, as the
  author says). With only the old `widthClass.ts`: the three Settings pane tests fail, 2 pass.
- ResizeObserver loop errors over 11 sizes including rotation, at 100 % and 200 %: Library (empty and seeded), all
  8 Settings sections and the editor (plain, Pen, Eraser, Export, Paper, navigator): **0 on head**. On the old code,
  2 each in Settings general, gestures, toolbar, sync and recognition at 200 %.
- `npm run typecheck` passed; ESLint and Prettier on the changed files passed; Vitest `src/ui src/app
  src/features/export src/features/search`: 198 files, 2038 tests passed.
- Heavy jobs: 610 s, 561 s and an extra 125 s approved by the coordinator. Job 2 hit a test timeout before the
  last Settings surfaces, which is why job 3 ran. Job 3's old-code run had one failure from the old loop error.

Probe data is in `.shots/T14j-check3/` (not committed). Full CI was not run.
