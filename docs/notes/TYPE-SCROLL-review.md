# TYPE-SCROLL review (2026-12-24)

**Verdict: FIX NEEDED.** One major finding (1). Reviewed `52805054..fe00bb88` on `Kav-1n/type-scroll-review`, by Claude
Sonnet 5.6, which did not build it. No app code or test changed. The other two fixes (Settings navigation, Download
button) and the audit change are good.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| 1 | **major** | `src/engine/core/engine.ts:871-877` | Double pan on WebKit for focus that is left of **and** below the view. `focusin` runs before the browser's own scroll. `revealFocusBefore` pans both axes; WebKit then scrolls the box down, computed from the not-yet-redrawn DOM, and `panInsteadOfScroll` pans that distance again. |
| 2 | minor, unproven | `engine.ts:871-877` | `focusin` also fires without a user moving focus. With a text box open and scrolled off above, a re-fired `focusin` pulls the page back to it (dispatched by hand: the page moved 197 px). Browsers can re-fire it when the window or app regains focus; I could not trigger that in a headless browser. If iPadOS does, the page jumps on return from another app, possibly under the first Pencil contact. `focus({ preventScroll: true })` is ignored here too. |
| 3 | minor | `engine.ts:874` | Only a control **wholly** above or left is revealed. After Shift+Tab, "Add new page" rested at x = −143 to 12 (12 px showing) on a zoomed, panned view. The old code could not scroll left either. |
| 4 | minor | `src/engine/core/dom.ts:53` | A text box handle past the page's edge stays clipped when focused from the keyboard. At rest it was clipped before too (`hidden`). The note says this. |
| 5 | nit, by reading | `engine.ts:867` | `panBy` cancels a glide or animated page jump, so a native scroll during one stops it. |
| 6 | nit | `Settings.module.css:81-85` | At 744 and 820 pt and 200 %, only "General & appearance" puts its icon on a line above, and Handwriting search, Help and About now need a scroll of the list. Labels no longer overlap. |

### Finding 1, measured

A text box below and left of a zoomed view (three pages, so the bottom clamp does not hide it). Screen y of the box
after focusing it; correct is about 354 to 466 in landscape.

| Project | How focused | y after |
|---|---|---|
| `webkit-landscape` | `element.focus()` | **−616 to −504**, wholly off the top |
| `webkit-portrait` | real Tab | **−42 to 36**, 36 of 78 px showing |
| `webkit-landscape` | real Tab | 684 to 796, on screen |
| `chromium-landscape` | both | 354 to 466, correct |

Reach: a link or checkbox in a text box, by hardware keyboard, and possibly VoiceOver, while zoomed and panned. The
footer button showed correct positions because the camera's bottom limit absorbs the second pan. On the old code the
box would still be off to the left (by reading, not run), but it would not be thrown past the view vertically.

Suggested fix (not tried): do the `revealFocusBefore` check a frame later, after calling `panInsteadOfScroll()`, with
`measuredOnScreen`. Then the browser's scroll is counted once and only what is still off screen is panned. Add a test
with real focus (no `preventScroll`) on an element left of and below the view, on WebKit.

## What held up

| Tried | Result |
|---|---|
| Pen stroke with a forced native scroll in the middle (`chromium-landscape`) | Ink drawn before the scroll moves with the page; ink after it lands under the pen. |
| Footer buttons focused at the camera limits: 320×400 and 320×800 at 200 %, 1180×300 | On screen, box not scrolled, no bounce or loop (WebKit and Chromium). |
| Focus right of and below, or below only | One pan, correct. |
| Pinch | Untouched by the diff; `gestures-touch` passes. |
| Zoom Box | Its `reveal` call is unchanged; `b3x-ink-extras` passes. |
| `overflow: clip` on page boxes | Nothing visible at rest changes (`hidden` clipped the same). Safari floor is 18.4 (ADR-0001), which has `clip`. Export does not use these DOM boxes (by reading). |

## Settings and Download button

64 pictures, before and after: General and Handwriting search at 320, 744, 820 and 1024 pt, 100 and 200 %, light and
dark (`webkit-slim`, resized). **All 32 at 100 % pairs are byte-identical between old and new.** At 200 %, the overlap
at 744 to 1024 pt is gone and the Download button wraps inside its card at 320 pt. The "Appearance" row label and the
320 pt chevrons are still clipped, as `docs/KNOWN_ISSUES.md` now says. Pictures: `.shots/TYPE-SCROLL-review/`.

## The audit change in `q2-a11y-audit`

Both conditions hold at 320×800, at fit width and zoomed: "Add new page" wheels to y = 472–516 (zoomed 561–605), inside
the 20–780 band with nothing over it; focused by Tab from off screen it is not covered at its corners or centre. The
audit with the new wheel step also passes on the old source, so the step does not hide an old failure.

## Fail first

With `52805054`'s `src/`: `b5-text` "native scroll" fails on `webkit-landscape` and `chromium-landscape` (scrollTop
stays 100); both `t14-reflow` TYPE-SCROLL tests fail (spill up to 39 px; button 46 px left of its card). All pass on
the head.

## Checks

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| Unit tests, all (`--maxWorkers=2`) | 442 files passed, 1 skipped; 5,922 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass (initial 195.9 KB of 200, editor 232.4 KB of 250, precache 10.15 MB of 12) |
| `b5-text`, `q2-a11y-audit`, `editor-camera`, `gestures-touch`, `t14-reflow`, `b3x-ink-extras`, `v1-visual-baselines`, all projects | 211 passed, 39 skipped, 0 failed |

Numbers in the tables above come from temporary specs that are not committed.

## Unproven

- Nothing ran on an iPad: VoiceOver, the on-screen keyboard, find-in-page, app switching (finding 2), Pencil.
- A real find-in-page or selection auto-scroll; only forced scrolls and focus.
- A native scroll during a pinch, a glide, an animated page jump or Zoom Box was not run; the rows above and finding 5
  rest on the tests named or on reading the code.
- A focused control larger than the box was not run. By reading, its top and left edges are shown.
- The pen-stroke result was read on Chromium only.
