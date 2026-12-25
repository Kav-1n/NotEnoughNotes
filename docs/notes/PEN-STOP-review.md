# PEN-STOP review

Date: 2026-12-25. Reviewed `b580fb64..00c40473` on `Kav-1n/pen-stop-review`. No app code or test changed.

## Verdict: READY

No finding of medium severity or worse. One part 2 check failed once (the 50 ms budget below); it also fails on
`b580fb64`, so it does not come from this change.

## Findings (all low)

1. **A click or tap that draws nothing now stops a gliding page** (`src/engine/input/router.ts:684`). The hold is
   taken for every pen or primary-mouse contact while a tool or the selection interceptor exists, and the interceptor is
   installed on every writable note. So a mouse click or pen tap on a link, with select or the text tool, or a pen in the
   page margin or on a page that is not open yet, stops a glide or a page jump. On `b580fb64` it kept moving. Canvas
   controls, read-only notes, hover, palm and finger are unaffected. This is how a tap on a gliding list usually behaves;
   say so to Kavin rather than change it. Found by reading.
2. **A held, over-scrolled page can still be pulled back** (`src/engine/camera/camera.ts:267` `setViewport`, `:309`
   `panBy`, and `setZoom`/`fitWidth`). These still clamp while held, so a rotation, resize, keyboard inset, wheel scroll
   or zoom during a stroke begun past the end snaps the page inside the limits. They work as before; `b580fb64` moved
   the page under the stroke here anyway. The `hold` comment ("the view stays exactly where it is") is wider than what
   is enforced. Found by reading.
3. **A jump that starts after the Pencil is down still animates** (`src/engine/camera/camera.ts:371` `scrollTo`). Only
   animations already running are stopped. A page key, a toolbar page button pressed by a finger, or an insert that
   resolves just after the pen lands can still move the page under the stroke, as on `b580fb64`. Found by reading.

## The questions in the brief

1. **Stuck or early release: none found.** Every removal of a holding contact goes through `onUp` or `endContact`, and
   both call `letGo` after the tool's handler: up, cancel, lost capture, blur, hidden, `destroy`, and a reused pointer id
   (the stale contact is ended first; its spring back is cancelled by the new hold in the same task). A tool or claim
   that throws leaves the contact tracked, so its up still releases. Tool change and read-only mid-stroke do not matter.
   Two contacts: the last one releases. Palm reclassification keeps the contact until its up. `held` and dropped contacts
   are touches, which never hold. `release` returning early leaves no drag state (`dragging` is already false). If a pen
   up were lost altogether, the page would stay "held" until a blur; finger drags would still spring back.
2. See findings 2 and 3. No lasso or text-drag auto-scroll exists in the engine. Find's own animation stops (unit test).
3. Nothing between the old and new place of `ownerAt` reads `pageId`. The lookup and every first sample now come after
   the hold, on one code path for all tools.
4. Hover, palm and finger tap stop nothing (browser test). The pinch, fit, glide and palm-ease code is not touched.
5. Not the same as before: finding 1.
6. **First ink: no added delay.** Three alternating rounds, 200 strokes each (handler time, mean / p95 ms):

   | Round | chromium base | chromium fix | webkit base | webkit fix |
   |---|---|---|---|---|
   | 1 | 0.81 / 1.5 | 0.73 / 1.0 | 1.08 / 2 | 1.10 / 2 |
   | 2 | 0.78 / 1.1 | 0.74 / 1.1 | 1.11 / 2 | 1.06 / 2 |
   | 3 | 0.77 / 1.1 | 0.78 / 1.1 | 1.17 / 2 | 1.08 / 2 |

   All 200 strokes showed ink in the first frame in every run.
7. **Tests:** on `b580fb64` sources, 11 of the new unit tests fail, and the browser spec has 10 failures and 4 passes
   (zoom ease and the guard), as claimed. On the fix, 10 repeats on chromium-landscape and webkit-landscape: 140 passed.
8. **Fit with the add-page swipe (`4ee2207e`).** `git merge-tree` reports one conflict,
   `src/engine/camera/camera.test.ts` (both append a `describe` at the end; keep both). `camera.ts`, `engine.ts` and
   `types.ts` merge by themselves. A throwaway export of the merged tree (both blocks kept) typechecked, passed the
   engine, search and templates unit tests (1,742 passed, 2 skipped), and passed `pen-stop` and `pull-add-page` plus a
   probe on chromium-landscape and webkit-landscape (45 passed, 1 skipped). The probe: with the sign at "Release to add
   page", the Pencil lands; the sign goes, the page count stays 3, the page stands still while the pen is down, and the
   ink is under the tip.

## Part 2

| Check | Result |
|---|---|
| format:check, typecheck, lint | pass |
| Unit (all) | 445 files passed, 1 skipped; 5,951 passed, 2 expected failures, 3 skipped |
| build, check:bundle, check:deps, build:e2e | pass |
| pen-stop, gestures-touch, editor-camera, editor-ink, b3-ink, b3-tools, b3x-ink-extras, hf2, hf4a, hf7, visual baselines | 187 passed, 46 skipped, 0 failed; no baseline changed |
| b10-search, b3-shapes, hf3, b3s-selection, b3s-selection-fix, b3s-lasso-options, b5-text, c2b-text-canvas | 197 passed, 23 skipped, **1 failed** |

**The failure:** `c2b-text-canvas.spec.ts:1199`, webkit-landscape, "text boxes add at most 50 ms before the first preview
frame": 70 ms. The builder did not run this spec. The same test was then run 13 times on each build, alternating, one
worker (load 4 to 7), median pair delta in ms:

- `b580fb64`: 13, 6, 13, 11, 80, 13, 26, 22, 80, 26, 7, 10, 65. Median 13, over budget 3 times.
- PEN-STOP: 7, 18, 49, 76, 66, 18, 17, 42, 21, 40, 9, -2, 9. Median 18, over budget 2 times.

The budget is unreliable on this server with or without the change. Worth a KNOWN_ISSUES line by the coordinator.

## Stays unproven

- Everything on a real iPad with a real Pencil (the list in `PEN-STOP.md`): all browser input here is synthetic
  `PointerEvent`s, and timing figures are from a Linux server.
- The Find jump being stopped has a unit test only, no browser test.
- Findings 1 to 3 were not reproduced in a browser.
- The merged tree had only the checks named in point 8. The full browser run comes with the combined batch.

## Logs

`.shots/pen-stop-review/` (ignored by git): run scripts, logs and JSON reports. The builder's logs were not changed.
