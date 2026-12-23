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
