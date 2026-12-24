# PULL-ADD-PAGE — pull past the last page to add a page (NEN-PULL-ADD)

Date: 2026-12-24. Branch `Kav-1n/pull-add-page`, based on `f4aded21`. Not pushed, not merged.
**Kavin sees the pictures of the sign before this is merged.**

## The rule

At the end of the note, keep scrolling down with the finger. A sign under the end card says **Pull to add page**, then
**Release to add page**. Letting go then adds a page after the last one and goes to it.

A lift adds a page only when all of this holds:

- The bottom of the last page was already in view when the scroll began.
- The finger travelled at least **120 pt** beyond where normal scrolling stops.
- The lift is not a flick: at most **100 pt** of scrolling on in the last **100 ms**.
- The gesture is one finger in Scroll mode, or two fingers panning in any mode.

Never: the glide (only a lift adds), a pull taken back before the lift, a pinch or zooming two-finger move, the
Pencil, a palm or relaxed touch, a system-cancelled touch, a third finger, a touch a tap owner holds, a text box being
edited, a read-only note, presentation mode, the mouse wheel, the trackpad, mouse or Space-drag. Wheel and trackpad do
not trigger because they have no clear lift. One pull adds at most one page.

The app has no sideways page scrolling, so nothing was needed for it.

## Numbers, and why

| Number | Value | Why |
|---|---|---|
| Add distance | 120 pt of finger travel past the scroll limit | Normal scrolling already allows 35 % of the screen below the last page, so this starts after that. With the rubber band the note moves about 60 pt more, which is visible but not a stretch. An ordinary bounce at the end stays well below it. |
| Sign appears | 16 pt past the limit | A scroll that only bumps the end shows nothing. |
| Flick guard | more than 100 pt in the last 100 ms | A habitual fast swipe at the bottom of the note must not add pages. A deliberate pull slows down before the finger lifts. The window is fixed, so two fingers' events a millisecond apart do not read as a fast move. |

All three are constants in `src/engine/gestures/pull.ts`. They were chosen by reasoning and tested with scripted
touches only, so they need a feel check on the iPad.

## How it works

- `src/engine/gestures/pull.ts`: the pure rule.
- `src/engine/gestures/recognizer.ts`: starts a pull when a scroll or two-finger pan takes the camera, feeds it the
  finger steps, and resolves it at the lift. A released pull springs back instead of gliding. A normal scroll emits
  the same camera effects as before.
- `src/engine/gestures/index.ts`: the guards (text box, presentation, `page.insertAfter` enabled), then the same
  `page.insertAfter` action as the **Add new page** button, so template, size and the single undo step match.
- `src/engine/camera/camera.ts` `roomBelow()`; a new engine snapshot topic `pull`.
- `src/features/templates/ui/PullToAddSign.tsx` under the end card (lazy chunk). It is `aria-hidden`; the button
  stays the way for keyboard and VoiceOver. It has no animation of its own, and under reduced motion the note does not
  move; the sign's text and icon still change.
- Strings `editor.pullToAddPage` and `editor.releaseToAddPage`, also added to `docs/design/ia.md` §8.

## Tests

- `src/engine/gestures/pull.test.ts`, and NEN-PULL-ADD blocks in `recognizer.test.ts` and `index.test.ts` (read-only,
  presentation and text-edit guards).
- `e2e/pull-add-page.spec.ts`. Touches are scripted pointer events on all three iPad projects. One test uses real
  touch events through Chromium's DevTools protocol (WebKit has no such input in Playwright, so it is skipped there).

## What only an iPad can show

- Whether 120 pt and the flick guard feel right: too easy, too hard, or a deliberate quick swipe that is refused.
- Real Safari finger events: event rate, contact sizes (a large fingertip in the relaxed palm class never pulls), and
  how the rubber band and sign feel together.
- Palm and Pencil together while writing near the end of a note.
- Split View and Stage Manager heights, where the sign could sit near the bottom edge.

## Seen, not changed

At 320 pt with 200 % text, the end card's **Choose template…** button is wider than the card and sticks out on both
sides. The card is as it was; the pictures `*-release-320-200pct.png` show it.

## Pictures (not committed)

`.shots/pull-add/`, per project (`chromium-landscape`, `webkit-landscape`, `webkit-portrait`):
`<project>-pulling-light.png`, `-pulling-dark.png`, `-release-light.png`, `-release-dark.png`,
`-release-320-200pct.png`.

## Check results (2026-12-24)

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`vitest run --maxWorkers=2`) | 5948 passed, 2 expected fail, 3 skipped (1 file skipped) |
| `build`, `check:bundle`, `check:deps` | pass; editor 233.2 of 250 KB, library entry 195.9 of 200 KB |
| `pull-add-page`, `hf7-add-page-card`, `gestures-touch` on `chromium-landscape`, `webkit-landscape`, `webkit-portrait` (final tree) | 90 passed, 21 skipped by project guards |
| The same plus `b4-pages` and `editor-camera` (before two small last edits: the icon's opacity and a redundant line) | 105 passed, 24 skipped by project guards |
| Visual baselines (`npm run e2e:baselines`) | 19 passed, 15 skipped by project guards; no baseline changed |
| New E2E spec on `f4aded21` (`chromium-landscape`) | 4 failed (the tests that add a page or need the sign), 5 passed (the "adds nothing" tests) |
