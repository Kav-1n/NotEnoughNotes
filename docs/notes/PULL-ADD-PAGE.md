# PULL-ADD-PAGE — pull past the last page to add a page (NEN-PULL-ADD)

Date: 2026-12-24. Branch `Kav-1n/pull-add-page`, based on `f4aded21`. Not pushed, not merged.
**Kavin sees the pictures of the sign before this is merged.**

## The rule

At the end of the note, keep scrolling down with the finger. A sign under the end card says **Pull to add page**, then
**Release to add page**. Letting go then adds a page after the last one and goes to it.

A lift adds a page only when the pull is **ready**, and the sign says "Release to add page" exactly then:

- The bottom of the last page was already in view when the scroll began.
- The finger is at least **120 pt** beyond where normal scrolling stops.
- It has stayed past that line, moving at most **40 pt**, for **200 ms**. A finger resting completely still sends no
  moves, so the recogniser's timer makes the pull ready; the timer goes with the pull at every end of the gesture.
- The movement since the scroll began is mostly vertical (at least 1.5 times the sideways movement).
- The gesture is one finger in Scroll mode, or two fingers panning in any mode.

Once ready, it stays ready until the finger is back under 112 pt (8 pt of jitter), the movement turns sideways, or the
pull is dropped.

Under reduced motion the camera has no rubber band, so pulling back moves the view off the end at once. There, going
back more than 8 pt from the farthest point cancels, and the count resumes only when the finger returns to that point.

Never: a swipe, the glide, a pull taken back before the lift, a pinch or a real two-finger zoom, the Pencil, a palm or
relaxed touch, a system-cancelled touch, a third finger, a touch a tap owner holds, a text box being edited, a
read-only note, presentation mode, the mouse wheel, the trackpad, mouse or Space-drag. Wheel and trackpad do not
trigger because they have no clear lift. One pull adds at most one page.

The app has no sideways page scrolling, so nothing was needed for it.

## Numbers, and why

| Number | Value | Why |
|---|---|---|
| Add distance | 120 pt of finger travel past the scroll limit | Normal scrolling already allows 35 % of the screen below the last page, so this starts after that. With the rubber band the note moves about 60 pt more. |
| Sign appears | 16 pt past the limit | A scroll that only bumps the end shows nothing. |
| Dwell | 200 ms | The review found that a speed check at the lift let ordinary swipes (150 to 300 pt) add pages. A swipe is over, or lifted, before 200 ms past the line; a deliberate pull is a short rest. |
| Still enough | at most 40 pt of travel in the dwell (under 0.2 pt/ms) | Loose enough for a resting fingertip's jitter and a slow continuing pull, far under any swipe. Kept at the starting value: every swipe tested is refused and a 0.14 pt/ms pull adds. |
| Hysteresis | 8 pt | Jitter at the line does not flicker the sign. |
| Mostly vertical | 1.5 : 1 | Reaching across a zoomed page while writing near the bottom is not a pull. A thumb's arc while pulling stays well above it. |
| Two-finger zoom allowed | 5 % of total camera zoom since the gesture began | Two real fingers drift apart while panning; the pinch starts after 8 pt, so about 15 to 25 pt of drift in all is tolerated (with fingers 100 to 300 pt apart). Beyond 5 % the pull is dropped for good. Zoom, pinch and jump to fit are unchanged. |

All are constants in `src/engine/gestures/pull.ts`. They were tested with scripted touches only, so they need a feel
check on the iPad.

## How it works

- `src/engine/gestures/pull.ts`: the pure rule.
- `src/engine/gestures/recognizer.ts`: starts a pull when a scroll or two-finger pan takes the camera, feeds it the
  finger steps and zoom steps, sets the `pull` deadline, and resolves it at the lift. An added page springs back
  instead of gliding. A normal scroll emits the same camera effects as before.
- `src/engine/gestures/index.ts`: the guards (text box, presentation, `page.insertAfter` enabled), reduced motion, then
  the same `page.insertAfter` action as the **Add new page** button, so template, size and the single undo step match.
- `src/engine/camera/camera.ts` `roomBelow()`; a new engine snapshot topic `pull`.
- `src/features/templates/ui/PullToAddSign.tsx` under the end card (lazy chunk). It is `aria-hidden`; the button
  stays the way for keyboard and VoiceOver. It has no animation of its own.
- Strings `editor.pullToAddPage` and `editor.releaseToAddPage`, also added to `docs/design/ia.md` §8.

## Tests

- `src/engine/gestures/pull.test.ts`, NEN-PULL-ADD blocks in `recognizer.test.ts` and `index.test.ts` (read-only,
  presentation and text-edit guards), and `roomBelow()` in `camera.test.ts`.
- `e2e/pull-add-page.spec.ts`. Touches are scripted pointer events on all three iPad projects. One test uses real
  touch events through Chromium's DevTools protocol (skipped on WebKit).

## What only an iPad can show

- Whether 120 pt, the 200 ms rest and the 40 pt limit feel right, or a deliberate pull gets refused.
- Real Safari finger events: event rate, contact sizes (a large fingertip in the relaxed palm class never pulls), and
  how the rubber band and sign feel together.
- Whether two real fingers in Draw mode stay within the 5 % zoom allowance.
- Palm and Pencil together while writing near the end of a note.
- Split View and Stage Manager heights, where the sign could sit near the bottom edge.

## Seen, not changed

At 320 pt with 200 % text, the end card's **Choose template…** button is wider than the card and sticks out on both
sides. The card is as it was; the pictures `*-release-320-200pct.png` show it.

## Pictures (not committed)

`.shots/pull-add/`, per project (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`):
`<project>-pulling-light.png`, `-pulling-dark.png`, `-release-light.png`, `-release-dark.png`,
`-release-320-200pct.png`.

## Check results (2026-12-24, after review fix 1)

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`vitest run --maxWorkers=2`) | 5962 passed, 2 expected fail, 3 skipped (1 file skipped) |
| `build`, `check:bundle`, `check:deps` | pass; editor 233.6 of 250 KB, library entry 195.9 of 200 KB |
| `pull-add-page`, `gestures-touch`, `hf7-add-page-card`, `b4-pages`, `editor-camera` on `chromium-landscape`, `webkit-landscape`, `webkit-portrait` | 147 passed, 26 skipped by project guards, 1 failed: the new slow-long-scroll test on `webkit-portrait`, whose setup left the end in view (one page fits that screen) |
| `pull-add-page` alone, after giving that test three pages | 43 passed, 2 skipped |
| Visual baselines (`npm run e2e:baselines`) | 19 passed, 15 skipped by project guards; none changed |
| Guards removed one at a time, unit tests (dwell, stillness, hysteresis, sideways, clamped camera, zoom 0 % and unlimited, end in view, cancel, timer) | each fails at least one test |
| Guards removed one at a time, browser test (dwell, stillness, sideways, end in view, clamped camera, zoom 0 % and unlimited, timer) | each fails its test |

The sign's look is unchanged; the pictures were taken again.
