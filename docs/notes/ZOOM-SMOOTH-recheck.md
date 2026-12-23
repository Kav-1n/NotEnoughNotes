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
