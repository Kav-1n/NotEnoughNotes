# ZOOM-SMOOTH: zoom faults and general smoothness (hand-off note)

- **Task:** `task_c85a1df558fe` (2026-12-22). Branch `Kav-1n/zoom-smooth`, from train 14 (`7bdd8f4f`).
- **Report (Kavin):** "The zoom in and out is sometimes a bit buggy. The app in general needs to run a bit smoother."
  iPad with Apple Pencil (release 3, `8b45654a`) and a laptop. Which fault they saw is not known.
- **Against the release:** the camera, pinch recogniser and tile zoom logic are unchanged from `8b45654a` to
  `7bdd8f4f` (train 14 touched `tiles.ts` only for dash and arrow kits), so every fault below is in release 3 too.

## 1. Zoom faults, ranked

| # | Fault | Where it bites | Evidence | State |
|---|---|---|---|---|
| 1 | After a far zoom-out the page stays soft for seconds, or (from about 6× to fit) never sharpens until the next gesture, with the CPU busy. The old, finer tiles kept covering the new view, overflowed the 250 MB pool and re-queued each other. | iPad, laptop | Unit probe (6× → 1.55×: no swap after 5,000 frames); browser probe (5× zoom-out from 7–8×: 4.0–4.6 s to sharp, 71–80 long tasks) | **Fixed** `76cdb229` |
| 2 | A fast pinch-in ending below 90 % of fit width snaps back to fit width (ADR-0006 §3, by design). "Fast" is the momentum threshold, 0.05 pt/ms, so almost any moving pinch counts: you cannot pinch out past fit width unless you stop before lifting. | iPad | Browser probe: a pinch whose fingers slow to a stop still snapped from 1.62× to fit (1.83×); existing unit test `fast pinch to fit width` | **Open: your call** |
| 3 | One Ctrl+wheel notch zooms 2.7× (two notches 7×). | Laptop with a mouse | Router test | **Fixed** `ce146bd3` |
| 4 | After a pinch with one finger still and one moving, lifting the moving finger first makes the page glide away. | iPad | Recogniser test | **Fixed** `a70359c2` |
| 5 | A second quick tap on the More menu's zoom − / + zooms the opposite way (within about 0.15 s, before the percentage updates). | iPad, laptop | Component test | **Fixed** `fa0080b2` |
| 6 | A late Safari gesture event after a touch pinch can apply the whole pinch scale again (a sudden jump). | iPad, Mac Safari | Router test with synthetic events; whether iPadOS sends this order is **unverified** | **Fixed** `45ad6956` |
| 7 | T14d: two fingers held still 0.6 s in a slow pinch undo instead of zooming. | iPad | Already in KNOWN_ISSUES | Left for its own task |
| 8 | Focal point drifts at an edge: the camera is clamped on every pinch step. Pinch out and back in within one gesture at the top of a notebook and the point under the fingers moves about 1,160 px; at a side edge about 95 px. | iPad, trackpad | Camera-model probe | Open. Fix: allow overscroll during a pinch, spring back on release (not small) |
| 9 | Ctrl+wheel or trackpad pinch over the toolbar or a panel outside the canvas zooms the browser page, not the notebook. | Laptop | Read from code only (`router.ts` listens on `.viewport`; ADR-0006 §7 keeps page zoom for accessibility) | Open |
| 10 | Double tap, the zoom buttons and fit width jump with no animation; limits (25 %, 800 %) stop dead with no rubber band. | All | Read from code only | Open (polish) |

Checked and found fine: a pinch without edges returns to the same focal point (0 px drift); the settle swap is atomic
(no blank flash); lifting one finger ends the pinch and the other finger does nothing (by design).

## 2. Pinch settle

**Change (`76cdb229`, `src/engine/render/tiles.ts`):**
- While a sharp generation is rendering, the old one only keeps what it has, so visible sharp tiles are no longer queued
  behind old-scale ones.
- Mid-gesture, the old generation draws visible tiles only (no prefetch), and none once it is more than 2× finer than the
  camera.
- A pending generation is dropped as soon as the zoom changes again.
- Settled tiles render exactly as before (exact `zoom × dpr`, snapped origin, ADR-0002 §6), with an atomic swap.

**Trade-off:** zooming out more than 2× in one gesture now shows paper colour around the old coverage until the sharp
tiles arrive (under 1 s). Before, those areas filled slowly, or thrashed.

**Bench** (`P-PAN` rows of `npm run bench`, `perf-chromium`, 1 worker, before = `7bdd8f4f` build, after = fix build,
alternated, one job holding the only heavy slot, 2026-12-22 20:56–21:06 UTC, 7 timed runs per row per round):

| Pinch settle, ms (p50 / p95) | Before r1 | Before r2 | After r1 | After r2 |
|---|---|---|---|---|
| 3,000-stroke page | 960 / 1,008 | 974 / 1,031 | 837 / 858 | 830 / 864 |
| Pencil page | 630 / 669 | 625 / 660 | 611 / 638 | 609 / 635 |
| 1-min load (3,000 row) | 4.4→3.3 | 1.0→1.1 | 2.2→1.6 | 0.9→0.9 |

Tile canvases placed or removed per 7 pinches: 1,232–1,320 → 948. Pinch and pan frames stayed at about 60 fps, p95
16.7–16.8 ms. Pan settle (500–516 ms, the momentum glide) did not change.

| Large pinch probe, 3,000 strokes (3 runs each) | Before | After |
|---|---|---|
| 5× zoom-out from 7–8×: time to sharp | 3,959–4,554 ms | 628–686 ms |
| same: long tasks (count / total) | 71–80 / 5.0–5.6 s | 4 / 0.36–0.40 s |
| 2.4× zoom-out: time to sharp | 999–1,088 ms | 857–912 ms |

(The "after" 5× runs end at fit width, 1.83×, because fault 2 fired; "before" ended at 1.4–1.6×.)

**Not met:** the 250 ms budget, and long tasks up to about 120 ms remain around a pinch. The scheduler's 8 ms budget
counts only the JavaScript; the canvas raster is paid later, in the frame commit (the largest main-thread item in the
pinch profile). Headless Chromium has no GPU, so iPad figures will differ.

**Design for the rest (not built):**
1. Budget visible-tile work by stroke and pixel cost as well as time, so one commit never carries many dense tiles.
2. Swap per page instead of per generation, so the page under the fingers sharpens first. Per-tile swap is not safe:
   the transparent ink layers would double up.
3. Start the settle at finger lift when there is no glide, saving the 120 ms timer.
4. Measure on the iPad first (Diagnostics HUD), since steps 1 and 2 depend on GPU raster cost.

## 3. General smoothness: top three causes (not fixed)

CPU and trace profile (CDP, 500 µs sampling, Chromium, 3,000-stroke page, after build).

1. **The tape actions decode every stroke on the page on every editor re-render.** `tape.revealAll` and `tape.hideAll`
   `enabled()` (`src/engine/tape/extension.ts:132`, `:151` → `pageHasTapeInState`, `toggle.ts:80`), called from
   `toolbarItems` in `EditorScreen`. Writing 30 strokes: **1.15 s, about 38 ms per stroke**, the largest JavaScript cost
   while writing. Four pans: 0.21 s. It grows with page density. Fix idea: keep a per-page tape count in the stroke
   index, or cache by page revision. Small, and the best next task.
2. **Canvas raster on zoom and open** (main-thread `Commit`): 6.3 s over 4 pinches (about 1.5 s each), 1.5 s over 3 opens
   of the dense page (about 0.5 s each); long tasks up to 123 ms. Pans: 3.9 s over 4 gestures, with no long task and
   60 fps. Software raster here; confirm on the iPad.
3. **Opening a dense page builds everything in long tasks:** 23 long tasks over 3 opens, max **191 ms**, about 550 ms per
   open (first ink at 205–248 ms). Stroke outline and path building is about 260 ms per open, decoding about 50 ms; the
   index is built in one synchronous loop (`pageView.ts`). Fix idea: slice index and path building across frames,
   visible area first. A 100-page notebook of light pages opens in about 55 ms with no long task.

Writing and panning had no long task (over 50 ms).

## 4. iPad and laptop steps (on a build that contains this branch)

1. On a page full of writing, pinch in until the page menu shows about 600 %, then pinch out in one movement to fit.
   The writing should turn sharp within about a second.
2. Rest your thumb, move only your index finger to zoom, then lift the index finger first. The page should stay put.
3. In **More**, tap zoom **+** twice quickly. The percentage should only go up.
4. Laptop: hold Ctrl and turn the mouse wheel one notch. The zoom should change by about a quarter (100 % → 125 %).
5. To check fault 2: pinch out quickly to make the page small. If it jumps back to fit width, turn off
   **Settings → Gestures → Fast pinch-in fits width** and tell us whether that was the bug you meant.

## 5. Behaviour changes a reviewer should know

- One wheel event now zooms by at most one step. Five specs zoomed to a level with a single large Ctrl+wheel event;
  they now send a run of small events through `e2e/support/zoom.ts`.
- The tape finding (section 3) and fault 2 are the two I would plan next.

## 6. Checks (2026-12-22)

| Check | Result |
|---|---|
| `format:check`, `lint`, `typecheck` | pass |
| `vitest run --maxWorkers=2` (full) | 5,836 passed, 2 expected fail, 3 skipped. One earlier targeted run had one failure in the C4 `guides` property test (untouched code); it passed on rerun |
| `build`, `check:bundle` | pass; editor chunk 248.8 of 250 KB, library entry 195.6 of 200 KB |
| Playwright, gesture, hf2, tile and zoom specs, all default projects, 2 workers | first run 465 passed, 86 skipped, 14 failed: `b4-pages`, `b7-pdf` and `b10-search` zoom cases that used one large wheel event |
| Rerun after `7b2f4cfd`: `b4-pages`, `b7-pdf`, `b10-search`, `hf4a`, `b5-text`, `hf6`, `hf7`, `c2b`, `editor-core` | 206 passed |

The two browser probes behind section 2 and section 3 were temporary specs and are not committed.

## 7. Fix 1: review finding M1 and the Low (2026-12-23)

Branch `Kav-1n/zoom-smooth-fix1` (from the T14d tip, with the review `c387f34c` merged). This replaces the section 2
trade-off "paper colour around the old coverage".

**Change (`src/engine/render/tiles.ts`, `core/dom.ts`):** a coarse generation of each mounted page, at no more than
1 device px per pt, sits under the sharp tiles. It renders on the `prefetch` lane after a settle, which never runs under
a finger or the Pencil, and only when the page reaches past its prefetched margin. It is put on screen only when a
zoom-out leaves part of the view without an old tile, and taken off at the swap. A gesture that finds it missing renders
it on the `visible` lane. An evicted old-scale tile is no longer redrawn while the layer covers it, so the two cannot
take each other's canvases for ever. The 6× to fit thrash and late sharpening stay fixed. It costs about 7 MB of the
250 MB tile pool per mounted iPad page.

**Blank share of the page in view** (worst frame, slow pinch of 180 moves to about 100 %, 3,000-stroke page,
`perf-chromium` / `perf-webkit`, sampled from the canvases in the DOM):

| From | Original `7bdd8f4f` | Reviewed `e9c6eed1` | Fix `4800f3c7` |
|---|---|---|---|
| 300 % | 2 % / 2 % | 24 % / 8 % | 0 % / 0 % |
| 600 % | 2 % / 0 % | 73 % / 45 % | 0 % / 0 % |

Screenshots taken mid-gesture show filled, soft content to the edges around a sharp centre.

**Pinch bench** (`P-PAN`, `perf-chromium`, reviewed and fix alternated, two rounds, load 1.0 to 6):

| | Reviewed r1 / r2 | Fix r1 / r2 |
|---|---|---|
| Settle p50, 3,000 strokes, ms | 827 / 831 | 811 / 810 |
| Settle p50, pencil page, ms | 618 / 591 | 614 / 593 |
| Frame p95, both pages, ms | 16.7–16.8 | 16.7–16.8 |

Original, from the first round of the same day: settle 1,051 / 992 ms (3,000 strokes), 634 / 621 ms (pencil).

The first two versions of this fix put frame p95 at 33 ms (about 10 % of frames over 20 ms): one rendered the layer
during the pinch, the other showed it for small pinch-outs the old tiles still covered.

**Large zoom-out** (same probe as section 2, 3,000 strokes, 3 runs):

| Time to sharp after fingers up | Original | Reviewed | Fix |
|---|---|---|---|
| From about 2×–4× zoom (240 px travel) | 1,045–1,160 ms | 875–884 ms | 839–892 ms |
| From 7×–8× (640 px travel) | 4,469–5,047 ms | 657–675 ms | 601–630 ms |
| Long tasks, 640 px travel | 77–84 | 4 | 4–5 |

Runs end at slightly different zooms (pinch snap), as before. Raw output and screenshots: `.shots/zoom-fix/out`
(original and reviewed builds), `out2` (the second version), `out3` (final), ignored by git.

**Checks:** `typecheck`, `lint`, `format:check` pass; `src/engine` unit tests 1,412 passed, 2 skipped; `check:bundle`
passes, editor chunk **249.4 of 250 KB** (0.6 KB left), library entry 195.6 KB. Gesture, ink, palm, editor, page, PDF,
search, text and tool-lock specs on all default projects: 356 passed, 89 skipped, 4 failed.
- `c2b-text-canvas.spec.ts:1199` (50 ms preview budget) and `hf4d-pen-window.spec.ts:97`: both also fail on the base
  `16998271` in five repeats.
- `b5-text.spec.ts:51` and `:215`: WebKit cancelled the lazy `search` chunk during a reload (page error). They passed in
  the two earlier runs and were not rerun.
- `c8-tool-lock.spec.ts:370` failed in earlier runs, not this one; it also fails on the base.

Not measured: a real iPad (headless has no GPU), and memory on a long notebook at low zoom.

**iPad step:** on a full page, pinch in to about 600 %, then pinch out very slowly. The page around should stay filled
(soft is expected), and turn sharp within about a second of lifting.

## 8. Fix 2: recheck nits (2026-12-23)

Branch `Kav-1n/zoom-smooth-fix2`, from `ca95f34c` (`ZOOM-SMOOTH-recheck.md`). Each new test failed before its fix.

| Finding | Change | Commit |
|---|---|---|
| N1: a pen stroke after a highlighter could be missing from a tile awaiting its redraw | `append` draws on every tile that still has its canvases, on screen or not (coarse and pending alike) | `90ccfef7` |
| N2: the coarse layer stayed on screen after a zoom that ended at its starting scale | It now comes off as soon as the camera is at rest and the sharp tiles are whole, not only on a settle update | `27d60ba2` |
| A planted finger with the other moving across still flung the page | No fling when one finger travelled under a quarter as far as the other since the gesture started | `a8502aab` |

**Left as it is: the Ctrl+wheel cap per event** (`router.ts:1323`). The review names two opposite cases: a browser that
merges trackpad events would want a higher cap, a mouse that splits one notch into several would want a shared one.
A cap per time window fixes the second and would cut off a fast trackpad pinch. Neither case was seen on a device, so
changing it now would be a guess. To decide it, we need the wheel events from a device that zooms too far.

The 4 pt hold limit is unchanged and waits for the iPad check below.

**Checks** at `a8502aab`: `format:check`, `lint`, `typecheck` pass; `src/engine` unit tests 1,417 passed, 2 skipped (one
earlier run had one failure in the C4 `guides` property test, untouched code); `build` and `check:bundle` pass, editor
chunk **249.5 of 250 KB** (0.5 KB left), library entry 195.6 of 200 KB. Gesture, camera, editor, ink, HF4 and palm specs
on all default projects, 2 workers: 142 passed, 27 skipped, 2 failed, both the one-finger real-time palm steps of
`gestures-touch.spec.ts:545` (`webkit-landscape`, `webkit-portrait`). That test then passed 20 of 20 repeats on both
`a8502aab` and the base `ca95f34c`: a timing flake under load. The blank-area probe and pinch bench were not rerun.

### G1: a flick at the end of a pinch lost its glide (`f790505e`)

`planted` judged each finger from where the gesture started, so after a pinch a flick along the same axis cancelled one
finger's travel. There is now no glide only when a finger looks planted **both** since the start and over the last
samples, as the recheck suggested (`minimalPanPinch.ts`). The last samples alone would not do: with one event per finger
they can hold a single step of each. Three pinch-then-flick cases failed before and pass after; both planted-finger
cases still do not fling. iPad step 3 below now covers it. One narrow case glides again: a planted thumb that rolls more
than a quarter as far as the moving finger during the last 80 ms.

**Checks** at `f790505e`: `format:check`, `lint`, `typecheck` pass; `src/engine` unit tests 1,420 passed, 2 skipped;
`build` and `check:bundle` pass, editor chunk 249.5 of 250 KB, library entry 195.6 of 200 KB. Gesture, camera, editor,
HF4 and palm specs on all default projects, 2 workers: 135 passed, 27 skipped, 3 failed, all seen before this change and
not rerun here: the one-finger palm step of `gestures-touch.spec.ts:545` on both WebKit projects (20 of 20 repeats
passed at `a8502aab` and its base) and `hf4d-pen-window.spec.ts:97` on `webkit-portrait` (also fails on `16998271`).

## 9. iPad steps for Kavin (about 5 minutes, on a build that has this branch)

Use a page that is full of writing.

1. **Slow pinch from far in.** Spread two fingers (more than once if needed) until the page is about six times its
   normal size. Then bring them together very slowly, and stop before you lift. The page around should stay filled
   (a little soft is fine, white gaps are not) and turn sharp within about a second.
2. **Quick pinch.** Pinch in and out fast, five times. No white patches and no stutter. A quick pinch inwards may jump
   to full page width; that is meant to happen.
3. **One still finger, then a flick.** Zoom in. Rest your thumb, move your index finger around, then lift the index
   finger first. The page should stay where you left it. Then pinch a little and, without lifting, flick both fingers
   upwards: the page should glide on.
4. **Two-finger hold, ten times.** Draw about 30 short lines first. Hold two fingers still on the page: five times for
   about a second, five times for about three seconds. Each hold should undo, and the long ones should keep undoing.
   After each hold, hold three fingers still until all the lines are back. Count the two-finger holds that did nothing
   and tell us.
5. **Writing on a full page.** Zoom in, highlight a word, switch to the pen right away and write over it with the
   Pencil, then pinch out slowly. Everything you wrote should stay visible the whole time.

If something is off, note the step number and what you saw.
