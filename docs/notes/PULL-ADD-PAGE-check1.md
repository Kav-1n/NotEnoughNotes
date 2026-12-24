# PULL-ADD-PAGE check 1: fix 1 (`1f601228..5b463da8`)

Date: 2026-12-24. Branch `Kav-1n/pull-add-check1`, from `5b463da8`. No app code changed. The first review is
[PULL-ADD-PAGE-review.md](PULL-ADD-PAGE-review.md).

## Verdict: READY

All five findings are fixed and the sixth point (drifting fingers) works in scripted touches. What is left is low
severity and for the iPad feel check.

## The five findings

| # | Finding | Now |
|---|---|---|
| 1 | Quick swipes add pages | Fixed: every row of the table gives 0, and 4 swipes in a row give 0 |
| 2 | Sideways pan adds | Fixed: zoomed sideways pan with 150 pt up, held 400 ms: 0, no sign |
| 3 | Reduced motion pull-back | Fixed: 300 pt up, then 12 or 60 pt back, held: 0, no sign. 6 pt back: 1, sign says Release |
| 4 | No test for "end already in view" | Fixed: unit test fails without the guard; new browser test for a slow long scroll |
| 5 | No test for a two-finger system cancel | Fixed: unit test fails without the guard |

## Accidental and intended cases (same on `chromium-landscape` and `webkit-portrait`, from the scroll limit)

| Gesture | Pages added |
|---|---|
| 150 pt/160 ms, 250 pt/260 ms, 300 pt/100 ms swipes | 0 |
| 300 pt at 2 pt/ms, still 70 ms, lift | 0 |
| 4 swipes of 220 pt/230 ms; the same with 100 or 150 ms rest before each lift | 0 |
| **4 swipes, each resting 300 ms before the lift** | **4** (sign says Release each time) |
| **Swipe of 150 pt, then the finger rests 300 ms (stopping to read)** | **1** (intended hold) |
| Swipe of 250 pt, then 250 ms hold | 1 |
| Drag of 150 pt over 900 ms, lifted at once (only about 190 ms past the line) | 0 |
| Continuous slow scroll, 260 pt/1600 ms, lifted while moving | **1** (under 40 pt per 200 ms counts as still) |
| Continuous scroll, 260 pt/1000 ms | 0 |
| Past the line, then jitter of ±3 or ±15 pt for 400 ms | 1 |
| The same with ±25 pt | 0 |
| Slanted 15, 25, 32 degrees from vertical, held | 1 |
| Slanted 40 degrees, held | 0, no sign |
| Two fingers, separation drifting +4 %, -4 %, +9 % | 1 |
| Two fingers, separation drifting +20 % | 0, no sign |
| 4 slow small pinches at the end (separation ±6 % and ±12 %) | 0 |
| Leave the note with the timer pending | 0, no sign |

The rows in bold add without a deliberate "pull and release" in the user's mind, but each one shows "Release to add
page" first. That is the coordinator's rule, so they are not findings.

## Remaining notes (none blocks)

1. **Low:** under reduced motion, a retreat of more than 8 pt from the farthest point discards the whole pull
   (`src/engine/gestures/pull.ts:106-107`), and another 120 pt is needed beyond that point. Jitter of ±5 pt is enough
   (unit probe: 8 pt back stays ready, 9 pt does not). It errs on the safe side. Check it on the iPad with Reduce Motion.
2. **Note:** the 5 % allowance is camera zoom, counted from where the pinch starts (after 8 pt). In finger distance it
   tolerates about +18/-18 % at 60 pt apart, ±12 % at 120 pt and ±8 % at 300 pt. No add ever had more than 5 % zoom.

## The other points

- **Sign and lift agree:** 40,000 random unit sequences with the timer on time: no mismatch, including gaps of up to
  400 ms between events. In the browser, lifting in the same task as reading the sign, rests of 120 to 260 ms, 78
  trials: no mismatch; it turns at 200 ms. Only if the timer were run late could a lift in that gap add while the sign
  still said Pull (seen only in a unit probe that never fires the timer).
- **Timer:** the `pull` deadline exists only while `d.pull` does; every end of a gesture drops the pull, which cancels
  the router's timer, and `destroy()` clears it. Nothing runs without an active pull.
- **Zoom, pinch, jump to fit:** compared with the `f4aded21` recogniser on 40,000 random one, two and three finger
  sequences (17,395 with zoom, 14,935 with a pinch end): no difference in camera effects or actions, apart from an add
  turning a glide into a spring back. `input/` is unchanged and `camera.ts` only gains `roomBelow()`.
- **Tests fail without their guard:** dwell window, dwell time, sideways ratio, reduced-motion pull-back, zoom
  tolerance, bottom in view, system cancel each have at least one failing unit test (restored after each). The `cancelled`
  check in `reportPull` alone has none, but `liftPull` repeats it.
- **Pictures** (`../t14u-search/.shots/pull-add/`, read only): the sign sits under the card in light and dark, "Pull"
  and "Release" are easy to tell apart, and it wraps inside the screen at 320 pt with 200 % text. The **Choose
  template…** overflow there is the old, known one. I looked at four of the fifteen.

## Checks at `5b463da8`

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`--maxWorkers=2`) | 445 files passed, 1 skipped; 5962 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass; editor 233.6 of 250 KB, library entry 195.9 of 200 KB |
| `pull-add-page`, `gestures-touch`, `hf7-add-page-card`, `b4-pages`, `editor-camera` on `chromium-landscape`, `webkit-landscape`, `webkit-portrait` | 148 passed, 26 skipped by project guards, 0 failed |
| Visual baselines | 19 passed, 15 skipped; none changed |

`dist-e2e` here was rebuilt from `5b463da8`.

## Still only a real iPad can show

Whether 200 ms and 40 pt feel right, whether a reading pause at the end adds pages by surprise, two real fingers in Draw
mode, Reduce Motion with a real fingertip, and palm with Pencil near the end of a note.
