# T14d and zoom fix 1: recheck

Reviewed on 2026-12-23 at `7c7a8672`. No product code changed.

| Change | Verdict |
|---|---|
| T14d (`16998271..60816a07`) | **PASS WITH NITS**, with an iPad check of the 4 pt limit before release |
| Zoom fix (`234d3dd5`, `3f14b6c4`, `4800f3c7`) | **PASS WITH NITS** |

## T14d

A slow pinch or pan no longer undoes above about 7 pt/s of finger distance, a still hold and the two-finger tap still
undo, and the three-finger hold is unchanged. With `creeping` switched off, 9 tests fail. The thresholds are in screen
points (contacts are client coordinates), so they behave the same at every zoom level (from the code).

- **T1 (Low): 4 pt may be too tight for a real hold.** It is measured from where each finger first landed, so it also
  counts the fingertip settling as it flattens. A model (200 pt apart, each finger settling up to the given distance in
  a random direction over 150 ms, plus noise) gives the share of 0.7 s holds that undo nothing: 1 % for 2 pt, 8 % for
  3 pt, 19 % for 4 pt, 46 % for 6 pt, all at 0.3 pt noise; 35 % for 3 pt at 0.7 pt noise. The same drift can end a long
  repeating hold early (3 s hold, 6 pt settle: median 5 steps of 20). Real iPad figures are unknown, so this is not
  proof. It fails safely: nothing is undone. If the iPad shows misses, take the reference position 100 to 150 ms after
  the second finger lands instead of raising the limit.
- **T2 (Nit):** fingers that rest still, or creep under about 7 pt/s, still undo. `T14d.md` and KNOWN_ISSUES say so.

iPad check: hold two fingers still ten times, some briefly and some for 3 s. Each should undo, and the long ones should
keep undoing.

## Zoom fix

### The first review's findings

| Finding | State | Where |
|---|---|---|
| M1, blank view during a far pinch-out | **Fixed**, seen in Chromium and WebKit | `tiles.ts:581`, `:589` |
| L1, blank edge while the sharp tiles render | **Fixed** by the same layer | `tiles.ts:581` |
| L1, new ink lost in a blank spot | **Fixed**, except N1 below | `tiles.ts:637` |
| Nit: planted finger, other moving across, still flings | **Not fixed** | `minimalPanPinch.ts:97` |
| Nit: wheel cap is per event | **Not fixed** | `router.ts:1323` |
| Nit: `pendingVisible()` reads 0 over a blank area | **Fixed in effect**: the area is now covered | `tiles.ts:678` |

With the old `tiles.ts`, the 6 new tile tests fail.

### In the browser

Synthetic two-finger pinch, 1180×820 at DPR 2, a 3,000-stroke page with two more pages, `chromium-landscape` and
`webkit-landscape`. "Blank" is the worst share of the visible page under no canvas. Both engines gave the same pinch-out
figures for the first two rows. Base is `16998271`, which has the zoom code of the first review.

| Gesture | Base | Tip |
|---|---|---|
| Slow pinch-out from 300 % | 24 % | 0 % |
| Slow pinch-out from 600 % (light and dark) | 72 % | 0 % |
| Pan to the next page during a pinch | 100 % | 0 % |
| Pinch-out in the cancel, snap back, resize and Ctrl+Z runs | 29 to 39 % | 0 % |

- **Screenshots** (mid-gesture and at the end, before and after) show the page filled to its edges with soft writing
  around a sharp centre; the base shows bare background there.
- **Flicker:** the layer went on screen once per gesture and off after it. It sits under opaque base tiles, so it cannot
  show over sharp ones.
- **Leftovers:** after pointer cancel, a snap back to fit, a page change, a resize and Ctrl+Z, no coarse canvas stayed
  on screen and nothing was blank. No page errors. The Ctrl+Z runs had no history of their own to undo, so editing
  during a pinch is covered by the unit tests and N1 only.
- **Memory:** peak canvases on screen 164 / 159 MB against 140 / 147 MB, so about 24 canvases and 12 MB more. Hidden
  coarse canvases also stay in the pool and are not in these figures. The 250 MB cap is unchanged. Not measured on an
  iPad.
- **Dark mode:** same result. Faint hairlines between tiles are visible mid-gesture, on the base too.

Screenshots and logs: `.shots/zoom-recheck/` (ignored by git).

### New findings

- **N1 (Low): the coarse layer can permanently miss a pen stroke.** A highlighter or filled shape marks a drawn coarse
  tile `queued` for its base only. A pen stroke committed before the idle redraw is skipped (`tiles.ts:650`: not drawn
  and not placed), and the redraw does not repaint ink. Probe: pen alone is appended to the coarse tile; after a
  highlighter it is neither appended nor redrawn. The stroke is then missing from the soft surroundings in every later
  pinch-out, and reappears at the swap. Nothing is lost. An item change that redraws only the base does the same. The
  same line applies to already drawn pending tiles (from the code; it predates this change). Fix: set `needsInk` with
  `needsBase` at `tiles.ts:656`, or append to any tile that has an ink canvas, and add the two-commit test.
- **N2 (Nit):** if a zoom ends at its starting scale while sharp tiles are still rendering, the coarse layer stays on
  screen under them until the next settle (`tiles.ts:603` runs only on a settled update). Unit probe: 12 canvases; not
  seen in the browser. Invisible, costs compositing only.

## The author's browser failures

`b5-text` five times on each build, `webkit-landscape` and `webkit-portrait`, no retries:

| Build | Result |
|---|---|
| Tip `7c7a8672` | 159 passed, 1 failed |
| Base `16998271` | 160 passed |

The failure is the same kind the author saw: `webkit-portrait`, `b5-text.spec.ts:215`, WebKit cancels the lazy `search`
chunk during a reload. One in 160 against none cannot show that the change makes it more likely, and the diff does not
touch chunk loading. The layer does add idle rendering that could shift timing, so this is not ruled out. `c2b` and
`hf4d` were not rerun.

## Size

The editor chunk grows by about 0.4 KB over the T14d gate (249.0 to 249.4 of 250 KB), which is reasonable for a layer of
about 100 lines. I did not rerun `check:bundle`.

---

# Check of zoom fix 2 (`ca95f34c..80e26c6a`, 2026-12-23)

Branch `Kav-1n/zoom-smooth-check2`. Docs only were changed.

## Verdict: PASS WITH NITS

The three findings are fixed. The planted-finger fix brings one new, small gesture fault (G1).

| Finding | Result | Where | New test with the fix reverted |
|---|---|---|---|
| N1, pen stroke missing from a coarse tile | Fixed | `src/engine/render/tiles.ts:659` (any tile of the page that has canvases gets the ink) | 2 fail (coarse tile and pending tile), 16 pass |
| N2, coarse layer left on after a zoom that ends where it began | Fixed | `tiles.ts:457` (`hideUnderIfSharp`), called at `:432` and `:595` | 1 fails, 17 pass |
| Fling with one planted finger | Fixed for that case; see G1 | `src/engine/input/minimalPanPinch.ts:89` and `:111` | 1 fails, 11 pass (the second new test is a guard) |

`vitest run src/engine` at the tip: 1,417 passed, 2 skipped.

**Ctrl+wheel cap left alone:** the reason is sound. The two cases pull in opposite directions, both are theoretical, and
a cap over a time window would slow a fast trackpad pinch. It needs real wheel events from a device to tune.

## New risks

- **Strokes drawn twice (darker highlighter):** none found. Highlighters never go on the ink canvas, and every queued
  redraw clears the canvas before drawing.
- **Work per pen stroke:** unchanged in the steady state. The only extra appends are to tiles that are waiting for a
  redraw and are not on screen. TAPE-PERF's 11.4 ms was not measured again.
- **G1 (Low, new): a flick at the end of a pinch can lose its glide.** `planted` measures each finger from the start of
  the gesture. Pinch apart, then flick both fingers together without lifting: one finger's travel largely cancels, so it
  counts as planted. Unit probe: with 40 pt of spread per finger a 40 pt flick stops dead; with 100 pt, flicks of 80,
  100 and 150 pt stop dead. All of them glided before. A plain two-finger flick still glides. No data is at risk.
  Suggested change at `minimalPanPinch.ts:111`: skip the glide only if the finger was planted both since the start and
  over the last samples, `!(planted(state.start, last.pair) && planted(first.pair, last.pair))`. Tried temporarily:
  `src/engine` passed (1,418 with the probe, 2 skipped) and every probe case glided. Not applied.

## Browser results on the tip

The queued job did not fit in one run: the blank-area probe hit its time limit at load 7 to 9 and its preview server
blocked the gesture spec. The rest was run in further queued jobs.

**Blank share of the page in view:** 0 % in every sample. `chromium-landscape`: slow pinch-out from 300 % and 600 %
(light and dark), pan to the next page during a pinch, snap-back. `webkit-landscape`: 300 % and 600 % (light) only.
Cancel, resize and undo were not rerun. Peak canvases 164 tiles / 159 MB, the same as at `7c7a8672`.
In one `webkit-landscape` 300 % run at load 7.5 the coarse layer and old tiles were still there 3 s after lifting. Three
repeats at load 2 were all sharp with the layer off at 3 s (and at 8 and 15 s), so it was slow, not stuck.

**Pinch bench** (`P-PAN`, `perf-chromium`, one run each, back to back; base is `src` at `ca95f34c`):

| | Base | Tip |
|---|---|---|
| Settle p50 / p95, pinch, 3,000 strokes, ms | 813 / 867 | 802 / 851 |
| Settle p50 / p95, pinch, pencil page, ms | 583 / 630 | 620 / 642 |
| Frame p95, pinch, both pages, ms | 16.8 | 16.7–16.8 |
| Load at start | 6.1 to 11.5 | 4.2 to 5.7 |

No regression seen. The pencil-page settle difference (37 ms in p50, 7 runs) is within what the author's runs show
(591 to 618 ms) and the load differed. An earlier tip run at load 7 had frame p95 33 ms; it did not repeat.

**`gestures-touch.spec.ts:545`, five repeats:** `webkit-portrait` 5 of 5 passed. `webkit-landscape`: 5 finished with no
failure reported before the job's time limit (the run was cut off during the portrait repeats that followed).

## iPad steps (`ZOOM-SMOOTH.md` section 9, corrected)

- Step 4 could not work: ten holds undo about 125 steps (4 per 1 s hold, 21 per 3 s hold) and only about 30 lines are
  drawn. It now restores the lines after each hold.
- Step 2 asked for "no sudden jump", but a quick pinch-in jumps to fit width by design (Kavin, 2026-12-23).
- Step 1 now says to stop before lifting; step 3 adds the pinch-then-flick check for G1 (expected to fail on this tip
  when the flick is short compared with the pinch).

The T14d 4 pt hold limit still waits for the iPad (step 4).
