# FOCUS-CLEAR: check of fix 1

Date: 2026-12-26. Branch `Kav-1n/focus-clear-check1`. Checked `4b7b9ce3..4d8eba62` and `87cd1436..4d8eba62`. No app
code or test changed.

## Verdict: READY

Findings 1 to 4 of `FOCUS-CLEAR-review.md` are gone. No medium or worse finding. Two low findings and two nits below.
All gates, the listed specs, the visual baselines and 10 repeats passed.

## The review's findings, by my own probes

| Finding | Before | Now |
|---|---|---|
| 1. Format bar counted: 2-line text box, Shift+Tab (webkit) | moved 168 px | 19 px, 12 of 12 rounds |
| 1. Same, 11-line box | no move, stayed covered | 20 px, 12 of 12 rounds |
| 2. Hit tests for one Tab, any case | up to 36,994 | 4 |
| 2. Focus frame, p95 / max (webkit; chromium) | up to 1,908 ms | 1 / 2 ms; at most 0.6 / 1.2 ms |
| 3. Shift+Tab to a link at the top of page 1 | 44 of 45 points covered | same as at the top of the note |
| 4. Lost keyup, then focus from code | page moved | stays, after blur, page hidden, a pointer or another key (both engines) |

The large links: 900 × 660 moves to a clear place, 900 × 700 has none and stays, 240 × 44 moves. With none of the
four clearing events a synthetic keydown still moves the page; no real way to lose a keyup like that is known.

**Drift (question 4):** 60 alternating Tab and Shift+Tab between two links at the end of a partial pan, at six size
and zoom combinations, and 40 Tabs to each large link: one page transform throughout, in both engines.

## The bars read off the DOM (question 2)

In webkit I listed what `barBoxes` finds and compared it with a hit test on an 8 px grid over the canvas, at 1180,
820 and 320 wide: rest, after zoom, menus, page navigator, find bar, selection with its toast, recording, audio
player, microphone banner and after dismissing it, toolbar docked left, right and bottom, focus mode, zoom box,
elements, pen popover, link chip, text editing and the docked format bar.

- No point under something outside the canvas was missed in any state.
- Page number, toolbar on each side, banners, toasts, find bar, audio pill and player, focus puck and the docked format
  bar are counted. The zoom box pane lies below the canvas. Placed format bar and selection bar are not counted.
- The boxes are read again on every Tab, so a changed or removed bar is followed (seen: the wider page number after
  zoom, the dismissed banner).
- Menus and popovers come with a full-screen layer, which counts. Tab stays inside them.
- A link put under the find bar was cleared at 320 and 1180. A text box under the docked format bar (1180, keyboard
  height simulated) was moved above it by Shift+Tab.

## Findings

### 1. Low: the locked PDF page's unlock button follows the page and is not marked

`src/features/pdf/ui/PdfOverlay.tsx:99`: the frame takes no pointer events and the button does, so `barBoxes` counts the
button. It is placed over its page and moves with it, so a focused link under it makes the page move and stay covered.
By reading; not probed. It needs a link on a locked PDF page under that button. Adding `data-nen-follows-page` to the
frame would do it.

### 2. Low: a marked bar held at the screen edge no longer follows

The selection bar and the placed format bar are skipped even when they are clamped to the screen
(`src/features/text/ui/FormatBar.tsx:73` onward). A control under one of them stays covered. While they follow the page
no pan can clear it, so this is only a loss in the clamped case. By reading.

### Nits

- `src/engine/core/clearOfBars.ts:49`: the hit test at an element's centre accepts anything outside the canvas, not
  only that element. An element behind the canvas or hidden, with its centre under a bar, would count with its whole
  box. No such element turned up in the states above.
- `docs/notes/FOCUS-CLEAR.md` and `docs/KNOWN_ISSUES.md` say Chromium does not check Shift+Tab back into a text box. It
  depends on timing: it moved in 19 of 24 probe rounds. My review's finding 5 said the same too strongly.

## Marks "follows the page" (question 3)

On the placed format bar, the selection bar, the transform overlay (both branches) and the crop controls. They are data
attributes only; no style or script of those parts reads them, and the visual baselines did not change. Missing one:
finding 1. The link chip is placed once and does not follow, so it is rightly counted.

## Unchanged paths (question 5)

The fix touches no router, gesture, camera or ink code. It adds window listeners for `pointerdown` (sets one boolean,
also for the Pencil), `blur` and `visibilitychange`. `editor-camera`, `pen-stop` and `type-scroll` pass.

## Fit with the default branch `7407f32f` (question 7)

`git merge-tree` reports no conflict. Both sides changed `engine.ts` (the pull snapshot and hooks; the focus code),
`camera.ts` (`roomBelow`; `held`), `camera.test.ts`, `type-scroll.spec.ts` (the same change) and docs. The pull-to-add
sign is inside the canvas box and takes no pointer events, so it is not a bar. The new pan is hard-clamped, so it
cannot start a pull. The merged tree was not built or tested.

## Checks

| Check | Result |
|---|---|
| New tests on `46881612` app code (chromium-landscape, webkit-landscape) | 16 failed, 2 skipped, each at its own assertion |
| The same on `4d8eba62` | 16 passed, 2 skipped |
| format:check, typecheck, lint | pass |
| Unit (all, `--maxWorkers=2`) | 446 files passed, 1 skipped; 5,962 passed, 2 expected failures, 3 skipped |
| build, check:bundle, check:deps | pass; library entry 196.0 of 200 KB, editor 233.5 of 250 KB, precache 10.15 of 12 MB |
| focus-clear, pen-stop | 175 passed, 2 skipped |
| editor-camera, gestures-keyboard, b4-pages | 80 passed, 5 skipped |
| type-scroll | 72 passed |
| q2-a11y-audit, u1-a11y-and-shell, b5-text, c2b-text-canvas | 139 passed, 4 skipped |
| Visual baselines | 19 passed, 15 skipped; none changed |
| 10 repeats of `focus-clear.spec.ts` | chromium-landscape 500 passed, 20 skipped; webkit-landscape 520 passed; 0 failed |

## Unproven

- Anything on a real iPad: hardware and on-screen keyboard, VoiceOver, Switch Control. All input is synthetic.
- The canvas context menu (my right click did not open it), present mode, and a locked or downloading PDF page.
- The docked format bar at 820 wide (my probe could not open a box there).

## Logs

`.shots/focus-clear-check1/` (ignored by git): probe specs `zz-check*.spec.ts`, probe logs, run scripts, gate and spec
logs, JSON reports. No spec or gate failed. Failures in my probes, all in the probe itself: the lost-keyup case on
webkit did not wait for the end card (`probe-webkit.log`, passed in `probe2-webkit.log`); the pen popover click used the
wrong locator and ran out the test's time (`probe2-webkit.log`, popover opened in `probe3-webkit.log`); a text box did
not open at 820 wide (`probe4-webkit.log`, not rerun).
