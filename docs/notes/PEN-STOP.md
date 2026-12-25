# PEN-STOP: the page stands still once the Pencil touches it

Date: 2026-12-25. Branch `Kav-1n/pen-stop` from `b580fb64`.

## Cause

Nothing told the camera that a stroke had begun. Samples are mapped to the page through the camera's view at the time of
each event, and these kept moving that view under a contact:

- the glide after a finger scroll (`camera.ts`, `momentum`);
- the animated page jump and the spring back at the end of the note (`camera.ts`, `tween`);
- a spring back started by the pen-down itself: the pen ends a finger drag, and a drag past the end then springs back;
- the Find jump, which pans with its own animation frames (`features/search/extension.ts`).

## Fix

- The router calls `camera.hold()` for a pen or primary-mouse contact that will reach a tool or a selection claim, after
  the pen-down has ended any finger gesture and before the page is looked up and the first sample is mapped. It calls
  `unhold()` when the last such contact ends, after the tool's own end handler.
- `hold` drops the animation and keeps the view exactly, rubber band included. While held, a relayout, a late release
  of the fingers or `setExtent` does not pull an over-scrolled view back. `unhold` springs it back (a snap under Reduced
  Motion).
- The Find jump gives up when `camera.holdCount` changes.
- Unchanged: pinch, jump to fit, glide and scrolling; hover, palm and finger taps; canvas controls; pan by Space or the
  middle button.

**Mouse in Draw mode:** it is the same code as the Pencil, so the same rule applies: a left-button press stops the page.

## Zoom animation: a judgement call for Kavin

The only animated zoom is the palm rule's 120 ms ease back to the view before a touch pinch, started by a Pencil hover
(ADR-0006 §2 rule 4). The palm shield already finishes it at the pen-down, before the first sample, so the stroke starts
under the tip and nothing moves afterwards. It does not freeze the ease half way: the view goes to where the ease was
heading, as it does at once when a pen lands without a hover. This is unchanged from `b580fb64`, and the browser test for
it passes on both builds.

## Tests

- `e2e/pen-stop.spec.ts` (7 tests; 14 runs on chromium-landscape and webkit-landscape, also passing on webkit-portrait): glide, page jump, mouse, spring back,
  drag past the end, zoom ease, and the guard that hover, palm and finger tap leave a glide going. On `b580fb64`
  sources: 10 fail; the zoom and guard tests (4) pass on both, as intended.
- Unit: `camera.test.ts` (`camera hold`), `router.test.ts` (`the Pencil stops the page`: hold before the first
  `ownerAt`/`toPage`, unhold after the tool's up), `search/extension.test.ts` (Find jump).

## Figures

Delay before first ink: 200 Pencil strokes on a resting page (pen-down plus first move, handler time), two rounds, each
build measured the same way (`.shots/pen-stop/zz-latency.spec.ts.txt`, not committed).

| Project, round | `b580fb64` mean / p95 ms | PEN-STOP mean / p95 ms | Strokes with ink in the first frame |
|---|---|---|---|
| chromium-landscape 1 | 0.77 / 1.1 | 0.88 / 2.6 | 200 / 200 both |
| chromium-landscape 2 | 0.74 / 1.0 | 0.74 / 1.1 | 200 / 200 both |
| webkit-landscape 1 | 1.11 / 2 | 1.29 / 3 | 200 / 200 both |
| webkit-landscape 2 | 1.10 / 2 | 1.05 / 2 | 200 / 200 both |

No added delay: the higher first round did not repeat. The new work at pen-down is two field writes in the camera; no
frame is waited for.

Bundle (production build), `b580fb64` to PEN-STOP: library entry 196.0 KB gz on both, editor chunk 232.7 to 232.8 KB gz.

Checks on this branch: format:check, typecheck, lint, all unit tests (5,951 passed, 2 expected failures, 3 skipped), build, check:bundle, check:deps
pass. Browser: 187 passed, 46 skipped, 0 failed for pen-stop, gestures-touch, editor-camera, editor-ink, b3-ink,
b3-tools (eraser), b3x-ink-extras, hf2, hf4a, hf7 and the visual baselines, on their projects; no baseline changed. HF5
has no browser spec: its sweep and corpus are unit tests and pass with the rest.

## Only an iPad can show

- Whether a real Pencil landing on a fast glide feels like it stops the page at once, and the first ink has no lag.
- Whether the hand coming down (palm first, then tip) stops the page as expected; a finger or palm alone never does.
- A stroke begun past the end of the note, and the spring back on lifting the Pencil.
- Whether Safari sends a hover before the tip lands, and how the zoom ease above then looks.
- The second Pencil action right after the first, while the page springs back.

## Limits

- Drawing with a finger (touch in Draw mode) does not stop a glide: the task covers the Pencil and the mouse.
- A Pencil tap inside the text box being edited is left to Safari, as before, and does not stop the page.
- A Pencil tap on the "Add new page" card does not stop the page.

## Logs

`.shots/pen-stop/` (ignored by git) holds the run scripts, logs and JSON reports until another worker has checked them.
`.shots/pull-add/` is untouched.
