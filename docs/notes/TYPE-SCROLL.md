# TYPE-SCROLL: native scroll of the canvas box, and two large-text layouts (2026-12-23)

Branch `Kav-1n/type-scroll`, from `52805054`. By Claude Sonnet 5.6. Nothing pushed or deployed. Not reviewed yet.

**Reviewer: see "The one test change" below.** An existing audit was changed, with the coordinator's conditional OK.

## Fixes, one commit each

1. **Canvas scroll** (about 30 lines, `src/engine/core/engine.ts`, `dom.ts`).
   - A `scroll` on the canvas box puts it back to zero and pans the camera by the same amount. This covers typing, focus,
     find-in-page and selection auto-scroll, because all of them end in that event. `overflow: clip` is still not used on
     the canvas box, so the controls below the page can be brought into view.
   - A native scroll cannot go above or left of the box, so focus moving to something wholly there is revealed by the
     camera (`focusin`).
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

## Also seen, not fixed

All were there before and are in `docs/KNOWN_ISSUES.md`:

- At 820 pt and 200 % the "Appearance" row label runs under its segments.
- At 320 pt and 200 % two chevrons in the Settings section list are past the card's edge.
- At 320 × 800, "Choose template…" focused with Tab sits at y = 739 to 783, and the page number pill covers part of its
  left end. Old and new code give the same positions and cover. It can be scrolled clear (y = 617 to 661).

## Pictures (not committed), `.shots/TYPE-SCROLL/`, `webkit-slim` with the window resized

- `general-820-200-before.png`, `general-820-200-after.png`
- `recognition-320-200-before.png`, `recognition-320-200-after.png`
