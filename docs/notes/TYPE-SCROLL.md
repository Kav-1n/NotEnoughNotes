# TYPE-SCROLL: native scroll of the canvas box, and two large-text layouts (2026-12-23)

Branch `Kav-1n/type-scroll`, from `52805054`. By Claude Sonnet 5.6. Nothing pushed or deployed. Not reviewed yet.

**Reviewer: see "The one test change" below.** An existing audit was changed, with the coordinator's conditional OK.

## Fixes, one commit each

1. **Canvas scroll** (about 30 lines, `src/engine/core/engine.ts`, `dom.ts`).
   - A `scroll` on the canvas box puts it back to zero and pans the camera by the same amount. This covers typing, focus,
     find-in-page and selection auto-scroll, because all of them end in that event. `overflow: clip` is still not used on
     the canvas box, so the controls below the page can be brought into view.
   - A native scroll cannot go above or left of the box, so a focused control still wholly off screen is revealed by the
     camera a frame after `focusin` (changed in fix 1, below).
   - Page boxes now use `overflow: clip`. They could be scrolled natively too, which would move ink and text off the
     page's coordinates.
2. **Settings navigation at large text.** The list squeezed its items below their labels. Items keep their height, a
   label too wide to sit beside its icon goes under it, and the side padding goes from 12 px to 4 px at 200 % so no word
   is split. The padding is unchanged at 100 %.
3. **Download button** (`RecognitionCard.module.css`): the label wraps inside the card.

Pinch behaviour is unchanged.

## Looked at, for fix 1

| Way in | Result |
|---|---|
| Typing, focus by Tab | Covered by the `scroll` handler. The audit's focus walk passes. |
| Screen reader focus | Same events as focus; **not tried with VoiceOver**. |
| On-screen keyboard | Simulated test passes; WebKit may also move the visual viewport, which `reveal` already allows for. **Not tried on an iPad.** |
| Selection handles | Not focusable (pointer only). Text box handles are buttons inside the page box: one past the page's edge is now left clipped, where before the browser could scroll the page box and shift ink and text. |
| Find-in-page | Only as a forced scroll; a real find cannot be driven by the test. |

Scrolling by an ancestor of the canvas box was not looked at.

## Tests

- `b5-text` "a native scroll of the canvas box becomes a camera pan": forces the scroll, checks page, text and a tap,
  the page box, and focus above the box.
- `t14-reflow` "TYPE-SCROLL": navigation at 744, 820 and 1024 pt (no spill, no split word), and the Download button.

All three fail with `52805054`'s `src/` and pass with the fixes.

## Checks

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| Unit tests, all (`--maxWorkers=2`) | 442 files passed, 1 skipped; 5,922 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass (initial 195.9 KB of 200, editor 232.4 KB of 250, precache 10.15 MB of 12) |
| `b5-text`, `q2-a11y-audit`, `editor-camera`, `gestures-touch`, `t14-reflow`, `v1-visual-baselines`, all projects | 187 passed, 39 skipped, 2 failed (the next row, and the audit below) |
| `q2-a11y-audit`, all projects, after its test change | 39 passed |
| V1 "Library Grid signed-in with synced status chip" | failed once ("Failed to load resource"), then 3 of 3 on both old and new code; Library only |
| `b5-text` caret, keyboard and scroll tests, `webkit-landscape`, 30 times each | 90 passed |

No baseline, timeout, retry or skip was changed.

## The one test change (commit `test(a11y): wheel the canvas back to the top…`)

`q2-a11y-audit` "Editor resting chrome…", `webkit-slim`, failed with the fixes: `edge-band "Add new page"
[82.6,743.3,237.4,787.3] vs [20,20,300,780]`. On both old and new code the focus walk leaves the button at y = 683. The
old code held that 220 px as a hidden box scroll, which did not follow the next zoom, so the button ended off screen
(y = 798) and the audit skipped it. Now the zoom keeps the content centred and the button stays visible.

The coordinator allowed the change if a user can still scroll the button clear of the edge band and it is not obscured
when focused with Tab. Checked at 320 × 800 with a temporary spec, at fit width and zoomed in:

| "Add new page" | Result |
|---|---|
| Wheeled to the end of the canvas | y = 561 to 605, clear of the band (780), nothing over it |
| Tab to it, starting with it off screen | y = 683 to 727 (682 to 726 zoomed), nothing over it |
| Shift+Tab back to it from "Choose template…" | the same |

Both hold, so the test now wheels the canvas to the top before its Find bar step. Nothing else in it changed.

## Fix 1, after the review (`docs/notes/TYPE-SCROLL-review.md`)

Branch `Kav-1n/type-scroll-fix1`, from `340c7096`. Not reviewed yet. App change: `src/engine/core/engine.ts` only.

| Fault | Cause | Fix |
|---|---|---|
| Review 1: focus left of **and** below the view panned twice (WebKit) | The reveal ran in `focusin`, before the browser's scroll | The reveal runs a frame later. That alone was not enough: in traced runs WebKit made its Tab scroll **after** that frame, too. So around a focus change, a scroll that arrives while the camera has a move not drawn yet is dropped: the browser measured the old drawing |
| Same family, found while testing: focus moved in the same task as a zoom (234 to 376 px off screen) | The browser measured the old drawing | The same rule |
| Review 2: the window giving focus back jumped the page to the focused control | `focusin` fires again for the same element | Ignored unless the element really lost the focus (on a window blur it stays `activeElement`) |

One behaviour is wider than before: a control focused while wholly off screen on **any** side is now brought into view,
where only above or left was. A control partly off the left edge still stays partly off (review finding 3).

**Cases the review had not run** (order forced in each): a bare scroll and `focus()` during a pinch and a glide, during
an animated page jump, and mid-stroke with the Zoom Box closed and open. None needed a fix. A scroll or a reveal during
a glide or page jump stops it where it is, as a wheel does; the camera stays free.

**Tests** (`e2e/type-scroll.spec.ts`, new; `webkit-landscape`, `webkit-portrait`, `chromium-landscape`): with
`340c7096`'s `src/`, 16 fail and 41 pass; with the fix, 57 pass. The failures are the focus and window tests, for Tab and
`focus()`, in both orientations (the double pan and the undrawn zoom are WebKit only). The ink tests switch hold to snap
off and look for ink on the ink layers: an earlier version of mine also accepted bare paper, so it proved nothing.

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| Unit tests, all (`--maxWorkers=2`) | 442 files passed, 1 skipped; 5,922 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass (initial 195.9 KB of 200, editor 232.6 KB of 250, precache 10.15 MB of 12) |
| `type-scroll` (as it then was), `b5-text`, `q2-a11y-audit`, `editor-camera`, `gestures-touch`, `t14-reflow`, `b3x-ink-extras`, `v1-visual-baselines`, all projects | 259 passed, 39 skipped, 0 failed |
| `type-scroll`, 8 times each (before the jump-scroll and ink-in-motion tests were added) | 384 passed |
| Its ink and jump-scroll tests in their final form, 10 times each | 150 passed |

**Unproven:** all of this is Playwright's WebKit and Chromium on Linux. The order of WebKit's focus scroll against a
frame is what the fix turns on, and it was not observed on an iPad, nor was app switching, VoiceOver or the on-screen
keyboard.

## Fix 2, after check 1 (`docs/notes/TYPE-SCROLL-check1.md`)

Branch `Kav-1n/type-scroll-fix2`, from `20801d58`. Not reviewed yet. App change: `src/engine/core/engine.ts` only.

**The rule, in one place (`onFocusIn`):** focus that comes back to the element in the canvas that last had it, and not by
Tab, was given back by the app or the window. The page stays where it is: no reveal, and the browser's own scroll for it
is put back without panning. Focus on any other element, or moved by Tab, is followed as before. This covers Find, menus,
sheets, dialogs, Settings, the Zoom Box and window switching without a change to any of them. It replaces fix 1's
`focusout` handling.

What follows from the rule:

- A control that gets the focus back while off screen stays off screen. Tab moves on from it and shows the next one.
- `focus()` on that same element is treated as given back, whoever calls it. So is VoiceOver returning to it after
  leaving the canvas for a control that is not in it (by reading, not tried).

**Check 1's tests that forced no collision** are kept and now force it. The two page-jump tests hold the page's clock and
move it 30 ms a frame, so the 300 ms jump is still running when the box is scrolled. The closed Zoom Box case zooms away
from the box before calling `focus()`. Each asserts that the disturbance happened while the camera could move. These
tests guard the camera and the ink; they are not fail-before tests of this fix.

**Not changed:** check 1's finding 3 (after a dropped scroll, an element that still shows is revealed anyway).

**Fail before:** with `20801d58`'s `src/`, the given-back-focus and closing-Find tests fail on all three projects (12
runs); they pass with the fix.

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| Unit tests, all (`--maxWorkers=2`) | 442 files passed, 1 skipped; 5,922 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass (initial 195.9 KB of 200, editor 232.6 KB of 250, precache 10.15 MB of 12) |
| `type-scroll`, `--repeat-each=3`, its three projects | 216 passed |
| `b5-text`, `b10-search`, `search-field`, `q2-a11y-audit`, `editor-camera`, `t14-reflow`, all projects | 165 passed, 22 skipped, 0 failed |

Unproven as before: nothing ran on an iPad or in Safari, and VoiceOver was not tried.

## Also seen, not fixed

All were there before and are in `docs/KNOWN_ISSUES.md`:

- At 820 pt and 200 % the "Appearance" row label runs under its segments.
- At 320 pt and 200 % two chevrons in the Settings section list are past the card's edge.
- At 320 × 800, "Choose template…" focused with Tab sits at y = 739 to 783, and the page number pill covers part of its
  left end. Old and new code give the same positions and cover. It can be scrolled clear (y = 617 to 661).
- The pen does not stop a glide or an animated page jump (`stopAnimation` is called only when a touch gesture begins),
  so the page moves under a stroke begun during one, and the stroke stays on the page it started on.

## Pictures (not committed), `.shots/TYPE-SCROLL/`, `webkit-slim` with the window resized

- `general-820-200-before.png`, `general-820-200-after.png`
- `recognition-320-200-before.png`, `recognition-320-200-after.png`
