# ZOOM-SMOOTH review

**Verdict: FIX NEEDED**, for one Medium finding in `76cdb229` (M1). The other four fixes pass. Reviewed
`git diff 7bdd8f4f e9c6eed1` on 2026-12-23. No product code changed.

**Not seen in a browser.** The one heavy job ran, but my temporary spec read the zoom through a path that does not exist,
so both builds failed before the first screenshot. I did not queue a second job. Everything below about appearance comes
from the code and from unit probes of the tile manager.

## Findings

### M1 (Medium): a pinch-out past 2× leaves most of the view blank until the fingers lift

`coverMode` (`src/engine/render/tiles.ts`) starts no tiles once the shown generation is more than 2× finer than the
camera. The old coverage is the view plus half a viewport on each side, so it runs out at exactly 2×. From there the rest
of the page shows bare paper for as long as the camera keeps moving, then until the sharp tiles arrive.

Probe: 60-frame pinch-out to 1×, 2 tiles rendered per frame, share of the visible page with no tile at the last frame.

| From | Before (`7bdd8f4f`) | After |
|---|---|---|
| 200 % | 0 % | 0 % |
| 300 % | 0 % | 54 % |
| 400 % | 0 % | 69 % |
| 600 % | 10 % | 86 % |

This is worse than before in a common action: zooming out from close work to see the page, slowly, to find a place. The
writing around the old view vanishes while the user is looking for it. `ZOOM-SMOOTH.md` says "until the sharp tiles
arrive (under 1 s)"; it lasts for the whole gesture as well. Ruled lines, PDF rasters and canvas images are drawn in the
base tile, so they are missing there too.

The probe is idealised. On a device the old code filled more slowly on dense pages, and from high zoom it could thrash
(the fault this commit fixes), so the fix itself should stay.

Direction, not tried: let the gesture fill something beyond 2×, bounded by pool bytes rather than by the ratio, or draw
a coarse generation. Filling the whole view at the old scale cannot fit the 250 MB pool at large ratios. A test should
assert coverage during a slow pinch-out, which the current thrash test forbids by expecting no render calls.

### L1 (Low): while the sharp generation renders, newly exposed areas stay blank, including new ink

The old generation now only keeps what it has. After a zoom-out under 2×, the edge the gesture had not yet drawn stays
blank until the swap (3 % of the view in the probe, against 0 % before). A stroke written on a spot with no tile would
disappear when the wet layer clears and return at the swap, because `append` draws only into existing tiles (read from
code, not reproduced). Nothing is lost.

### Nits

- `a70359c2`: a planted finger with the other moving mostly across the line between them (more than about 60°) still
  flings, because the finger distance changes less than the centroid moves (from the geometry, not run).
- `ce146bd3`: the cap is per event. A browser that merges trackpad events during a long task would have the excess cut
  off (unverified), and a mouse that reports one notch as several events can still zoom more than one step.
- `76cdb229`: `pendingVisible()` reads 0 and `whenVisibleDrawn()` can resolve while M1's blank area is on screen. Today
  only engine open waits on it, where the scales match.

## Tiles: what else was tried

| Question | Result |
|---|---|
| Soft for ever, blank after settle, two scales, orphaned canvases | 400 random runs (pinch, pan, invalidate, DPR change, page drop, small pools): every one ended sharp, at one scale, fully covered, with pool entries equal to placed canvases |
| Pan right after a zoom-out | Better: swap after 4 probe frames, against 43 before |
| Pan right after a zoom-in | No blank area, before or after |
| Interrupted pinch | The pending generation is dropped and the shown one resumes |
| Memory | `forget` releases both canvases and leaves both queues; no leak found |
| Page change, resize, theme change during settle | `dropPage` and `invalidate` cover both generations (code, and the random runs for page drop and DPR) |
| Dark mode, PDF pages, pages of images | Read from code only; see M1 |
| Sharpness (ADR-0002 §6) | Settled tiles are rendered as before |

## Gestures and stepper

- **Ctrl+wheel and trackpad pinch:** Chrome and Edge deltas up to 22 px are unchanged; larger ones, including line-mode
  and page-mode deltas, zoom one step. Safari's trackpad pinch uses gesture events, which the cap does not touch.
- **`45ad6956`:** no real gesture is newly ignored. The touch test is the same as before, `gesturestart` resets the
  scale, and only the stored scale now updates under a touch. The iPadOS event order it guards against stays unverified.
- **Palm and Pencil rules:** unchanged by the diff.
- **`fa0080b2`:** right at speed and at both limits. The stepper and the handler read the same snapshot, the buttons are
  disabled at 25 % and 800 %, and the camera clamps.

## Tests and specs

- Each fix reverted alone fails its own new test: `76cdb229` 2 tests, the other four 1 each. The six touched or
  related unit files pass at `e9c6eed1` (211 tests).
- `7b2f4cfd` does not weaken the specs. `ctrlWheel` sends the same total delta at the same point in steps under the cap,
  and the assertions are unchanged. The router test covers the single large event.

## Measurements

The raw bench and probe output is no longer on disk, and the probes were not committed, so this is a consistency check.

- The bench alternated builds over two rounds with load reported. The 3,000-stroke gain (about 960 to 835 ms p50) holds
  in both rounds. The pencil-page gain (about 3 %) is too small to claim much.
- The 5× zoom-out probe is not like for like: the runs ended at different zooms (1.83× after, 1.4 to 1.6× before). The
  size of its drop fits the thrash fix, but the figures cannot be checked.
- Neither measures blank area during a gesture, so neither shows M1's cost.
