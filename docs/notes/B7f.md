# B7f — PDF export size: smooth stroked centrelines, ε 0.3, the PDF-2 budget

Task `task_1a21d8a9b79f`, dispatch `ctx_6d2f76ad710f` (the resumed round; the first round, `task_67c60ed60706` /
`ctx_cc97809c9af6`, paused for the VM shutdown at 03:47 UTC). Branch `Kav-1n/b7f-pdf-size` from `3e87139`, with main
`6091088` (CP-19) merged at `eaf3a7a`. Owner decision PDF-2 1A (stroked centrelines inside the parity bound);
coordinator decision B (06:47 UTC): smooth cubic centrelines. The task message is the spec (there is no
`docs/task-specs/B7f.md`). Date: 2026-12-09.

Fix round 1 (`task_b8d517572704`, dispatch `ctx_959d0cebdb98`) answers review Issue 1 with a per-pen
bytes-per-stroke test: see [Fix round 1](#fix-round-1-review-issue-1) at the end.

## Outcome

**Succeeded.** Head `af32838` (code; this note and the gate tail are docs-only commits on top). The pre-review
gate (every CI stage except E2E) passed at `85a0abf`.

- **Bytes.** The 20-page bench notebook: file 4,740.1 → 3,961.9 KiB (−16 %), counted part 2,834.1 → 2,083.6 KiB
  (−26 %), which is 0.72 of the new budget. Fineliner words (1.5 pt): 493 B per stroke on the base, 175 B with
  straight centrelines, **129 B with the cubic centrelines** (Flate; raw 1,559 → 533 → 371 B).
- **Which pens.** The Fineliner and the Highlighter export as stroked centrelines (`S` at width `w`): cubic Béziers
  fitted to the centre the engine draws, within ε 0.3 pt of it both ways, sharp corners kept sharp. The fineliner has
  round caps and joins (`1 J 1 j`); the highlighter is stroked across its chisel with flat caps and round joins
  (`0 J 1 j`) inside its isolated group. Any stroke whose stroked centreline would lie more than 0.5 pt from the
  engine's outline anywhere keeps its filled outline (a runtime check, 0.4 pt measured on samples 0.2 pt apart).
  Ballpoint, fountain pen, pencil and tape keep filled outlines.
- **Outlines** simplify at ε 0.3 pt (was 0.15) and keep the points the canonical quadratic path needs to pass within
  ε of the engine's own path (`keepTrace`), so coarser simplification never cuts a corner or a round cap.
- **Budget.** `PDF_SIZE_BUDGET` in `src/features/export/pdf/budget.ts`: the counted part ≤ 2 × the source PDF +
  520 B per variable-width stroke (ballpoint, fountain) + 360 B per uniform-width stroke (fineliner, highlighter). The
  bench and the `[PDF-2]` E2E row both read it. The PRD is not edited; the coordinator amends PRD §5.8 `PDF-2`.
- **CPU.** On the same VM at the same load, the export of the 20-page notebook takes +9 to +13 % CPU over the base
  (medians 4,449 and 4,696 ms against 4,078 and 4,144 ms). The 5,000 ms bench limit holds, with little room (open
  issue 8).

## Files changed (vs main `6091088`)

| File                                         | Change                                                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/features/export/pdf/fit.ts`             | New. `engineCentre` (the centre the engine draws through the kept points) and `fitCentreline` (cubic fit with corners, lines and the two-way check).                                                                                 |
| `src/features/export/pdf/fit.test.ts`        | New. 21 cases (listed below).                                                                                                                                                                                                        |
| `src/features/export/pdf/centreline.ts`      | New. `CENTRELINE_PARITY_PT` 0.5, `CENTRELINE_CHECK_SPACING_PT` 0.2, `centrelineCandidate`, `centrelineDistance`, `strokeCentreline`.                                                                                                 |
| `src/features/export/pdf/centreline.test.ts` | New. 21 cases: which tools get a centreline; dots, sub-step and short highlighter strokes; straight and curved fineliners; flat highlighters; turns of 90–170° at widths 0.5–16; chamfered right angles; steep highlighters; dashes. |
| `src/features/export/pdf/parity.ts`          | New. `outlinePolygons`, `PolygonRegion` (nonzero), `StrokeRegion` (round or butt caps, round joins), `regionDistance`, nearest-piece queries that walk on from the last hit.                                                         |
| `src/features/export/pdf/parity.test.ts`     | New. 17 cases, including the pocket limitation.                                                                                                                                                                                      |
| `src/features/export/pdf/inkParity.test.ts`  | New. 7 cases over a seeded handwriting corpus: acceptance per fineliner width, highlighter swipes, a grid check for pockets, filled-outline parity.                                                                                  |
| `src/features/export/pdf/paths.ts`           | `OUTLINE_EPSILON_PT` 0.15 → 0.3; `keepTrace`; `simplifyOutline(outline, eps, lineEps)`.                                                                                                                                              |
| `src/features/export/pdf/paths.test.ts`      | New. 5 cases (ε 0.3 vs 0.15, small contours, slivers, sharp corners, the small-m rule).                                                                                                                                              |
| `src/features/export/pdf/content.ts`         | `lineJoin` (`j`) with the width, cap and join cache kept in step with `q`/`Q`; a faster `num` that writes the same strings.                                                                                                          |
| `src/features/export/pdf/content.test.ts`    | New. 4 cases (`num` against rounding then `String` for every decimal count, edge cases; the `j` cache).                                                                                                                              |
| `src/features/export/pdf/strokes.ts`         | `strokePaint`: the centreline, else the outline (built once, also the check's reference); `writePaint`: `RG w J j … S` or `rg … f`.                                                                                                  |
| `src/features/export/pdf/build.test.ts`      | Highlighter rows count `S` in the group; new row for the centreline operators of both pens.                                                                                                                                          |
| `src/features/export/pdf/budget.ts`          | New. `PDF_SIZE_BUDGET` `{ sourceFactor: 2, variableStrokeBytes: 520, uniformStrokeBytes: 360 }` (frozen) and `pdfSizeBudget()`. No imports, so the E2E spec loads it directly.                                                       |
| `src/features/export/pdf/budget.test.ts`     | New. 2 cases; fix round 1 adds 7 per-pen cases (see the end).                                                                                                                                                                        |
| `src/features/export/pdfExport.bench.ts`     | Reads the budget; per-pen size probes (Flate and raw bytes, segments, subpaths); the fineliner at its default 2 pt; loadavg at start and end.                                                                                        |
| `e2e/b7-pdf.spec.ts`                         | Only the `[PDF-2]` row: `pdfSizeBudget(source, 6, 1)` instead of `2 × source + 6 × 180 + 60`, and its import (line 13).                                                                                                              |
| `docs/notes/B7f.md`                          | This note.                                                                                                                                                                                                                           |

`src/ink/**` and `src/engine/**` are unchanged (read only).

## Measurements

Bench: `npx vitest bench --run src/features/export/pdfExport.bench.ts --project "node*"`, one export warm-up then five
measured exports. Bytes per stroke equal KB per 1,000 strokes. Each pen writes 1,000 strokes on four blank pages, minus
the same pages without strokes. Load is the 1-minute loadavg at the start and the end (16 vCPUs since the VM
restarted at 04:05 UTC, 8 before).

### 20-page notebook (6,324 strokes)

| Run                                    | File        | Counted                      | Pencil (R9) | Images      | Fonts   | CPU median           | Load          |
| -------------------------------------- | ----------- | ---------------------------- | ----------- | ----------- | ------- | -------------------- | ------------- |
| Base `3e87139` (03:36)                 | 4,740.1 KiB | 2,834.1 KiB (2.98 × old)     | 166.8 KiB   | 1,734.1 KiB | 5.0 KiB | 2,798 ms (8-vCPU VM) | 42.29 → 41.80 |
| ε 0.3 only (03:40)                     | 3,970.6 KiB | 2,107.2 KiB (2.22 × old)     | 124.3 KiB   | 1,734.1 KiB | 5.0 KiB | 2,722 ms (8-vCPU VM) | 50.66 → 49.19 |
| Straight centrelines (A, 07:46)        | 3,991.5 KiB | 2,112.9 KiB (0.73 × new)     | 139.4 KiB   | 1,734.1 KiB | 5.0 KiB | 4,479 ms             | 39.79 → 47.63 |
| **Cubic centrelines (B, head, 07:44)** | 3,961.9 KiB | **2,083.6 KiB (0.72 × new)** | 139.2 KiB   | 1,734.1 KiB | 5.0 KiB | 4,631 ms             | 37.39 → 41.00 |
| Cubic, second run (07:47)              | same bytes  | same                         | same        | same        | same    | 4,837 ms             | 47.63 → 52.04 |

"Old" budget: 2 × 16.5 KiB + 180 B × 4,840 + 60 B × 1,144 = 950.7 KiB. "New": 2 × 16.5 KiB + 520 B × 4,840 +
360 B × 1,144 = 2,892.9 KiB. The ε-only run is the base with `OUTLINE_EPSILON_PT` at 0.3 and nothing else: it is the
smallest outline run because the canonical path then cuts corners (see `keepTrace` below); the later runs pay about
12 % on outlines for parity (ballpoint words 370 → 415 B). The pencil differs by 0.2 KiB between A and B only through
Flate's context: its paths are the same. The base and ε-only CPU times come from the 8-vCPU VM before the restart,
so they do not compare with the later rows; the CPU section below has a same-VM comparison.

### Per pen, bytes per stroke: Flate (raw in the content stream; mean path segments)

| Pen, sample                             | Base              | ε 0.3 only        | Straight centrelines | **Cubic (head)**    | Base → head |
| --------------------------------------- | ----------------- | ----------------- | -------------------- | ------------------- | ----------- |
| Ballpoint 2 pt, words                   | 497 (1,571; 66.4) | 370 (1,137; 48.5) | 415 (1,302; 61.0)    | 415 (1,302; 61.0)   | −16 %       |
| Ballpoint 2 pt, letters                 | 205 (654; 30.4)   | 157 (487; 21.7)   | 178 (569; 28.3)      | 178 (569; 28.3)     | −13 %       |
| Fountain 2.5 pt, words                  | 470 (1,474; 56.9) | 342 (1,043; 41.5) | 382 (1,189; 53.1)    | 382 (1,189; 53.1)   | −19 %       |
| Fountain 2.5 pt, letters                | 159 (489; 18.3)   | 118 (353; 13.0)   | 138 (421; 18.7)      | 138 (421; 18.7)     | −13 %       |
| **Fineliner 1.5 pt, words**             | 493 (1,559; 67.1) | 372 (1,147; 49.3) | **175 (533; 28.0)**  | **129 (371; 12.2)** | **−74 %**   |
| Fineliner 1.5 pt, letters               | 203 (646; 30.2)   | 159 (493; 22.1)   | 33 (97; 5.8)         | 36 (98; 2.5)        | −82 %       |
| Fineliner 2 pt (default), words         | not measured      | not measured      | 285 (884; 44.0)      | 268 (818; 36.1)     | —           |
| Fineliner 2 pt (default), letters       | not measured      | not measured      | 47 (137; 7.6)        | 47 (132; 4.3)       | —           |
| Highlighter 16 pt, 115 pt swipes        | 245 (684; 19.9)   | 167 (448; 12.9)   | 57 (166; 8.3)        | 97 (268; 7.9)       | −60 %       |
| Highlighter 16 pt, 40 pt swipes         | 166 (473; 13.1)   | 120 (326; 10.1)   | 157 (465; 14.3)      | 149 (435; 13.2)     | −10 %       |
| Pencil 2 pt, words (outside the budget) | 497 (1,572; 66.5) | 370 (1,142; 48.9) | 416 (1,306; 61.1)    | 416 (1,306; 61.1)   | −16 %       |
| Pencil 2 pt, letters                    | 205 (652; 30.3)   | 160 (495; 22.3)   | 177 (564; 27.9)      | 177 (564; 27.9)     | −14 %       |

- The 2 pt fineliner row came with the budget commit, so the base has no number for it; on the base an outline's
  bytes hardly depend on the width (ballpoint 2 pt words 497 B, fineliner 1.5 pt words 493 B).
- Cubic vs straight centrelines: fineliner words 175 → 129 B (−26 %), 2 pt words 285 → 268 B, the 20-page counted part
  2,112.9 → 2,083.6 KiB. The 115 pt highlighter swipes grow 57 → 97 B: hand swipes wobble, so both need about eight
  segments, and a cubic writes six numbers where a line writes two (see the follow-ups). They stay at 0.27 of the
  360 B budget.
- Decision B's fallback limit was about 262 B Flate for fineliner words; the cubic gives 129 B, so B stays.

### CPU (PRD §7.1: 20 annotated pages ≤ 5.0 s desktop, ≤ 8.0 s iPad)

The bench asserts the median process CPU time of five exports ≤ 5,000 ms; it is not part of `npm run ci`. CPU time
on this server rises with load (shared cores and caches), and the VM restarted at 04:05 UTC with 16 vCPUs (8 before),
so the base and ε-only CPU times above (03:36, 03:40) do not compare with any later run. Only runs on the same VM at
a similar load compare.

Same-VM A/B, alternating runs at 08:23–08:27 (the base is `git archive 3e87139` in a temporary folder using this
worktree's `node_modules`; same notebook, same bench file as the base):

| Run                    | CPU median | Five exports   | Wall median | Load          |
| ---------------------- | ---------- | -------------- | ----------- | ------------- |
| Head `af32838` (08:23) | 4,449 ms   | 3,939–4,872 ms | 4,009 ms    | 22.59 → 22.73 |
| Base `3e87139` (08:24) | 4,078 ms   | 3,907–4,276 ms | 3,857 ms    | 20.00 → 23.09 |
| Head `af32838` (08:25) | 4,696 ms   | 4,222–4,954 ms | 4,651 ms    | 26.85 → 28.66 |
| Base `3e87139` (08:26) | 4,144 ms   | 3,939–4,327 ms | 4,147 ms    | 28.66 → 28.24 |

- **At the same load the head costs about +370 to +550 ms CPU over the base (+9 to +13 %)**; the means of the
  medians are 4,572.5 and 4,111 ms. Every median stays under 5,000 ms, with little room for either: the head uses
  0.89–0.94 of the limit at loads 22–29, the base 0.82–0.83.
- How the added time splits between the fit, the centreline check and `keepTrace` was not profiled at the head (open
  issue 8).
- Getting there (straight centrelines, before the cubic fit): 7,702 ms (the first correct version, 05:32) → 5,445 →
  4,235 ms (05:44, 06:07; `Math.sqrt` for `Math.hypot`, incremental `keepTrace`, early exits, lazy queries, a faster
  `num`), then 3,301 ms at load 9.78 → 14.91 (06:21).
- Straight vs cubic in one load band (07:44–07:48): straight 4,479 ms (load 39.79 → 47.63), cubic 4,631 ms
  (37.39 → 41.00) and 4,837 ms (47.63 → 52.04). The difference, +150 to +360 ms, is within the spread between runs at
  that load. Single exports in the second cubic run ranged 4,555–5,361 ms: above load 40 single exports can pass the
  limit while the median stays under it.

## How it works

### The centre the engine draws (`engineCentre`) and why the fit targets it

The engine does not draw through its kept points: between them its centre is the quadratic B-spline through the
midpoints of the kept segments (each kept point is the control point), and it runs through a kept point only where
it caps a turn of more than 90° (dot < 0; at exactly 90° it does not cap). A flat cap's end segment runs from the end
point to the middle of the first segment. `engineCentre` flattens that curve finely and is what the fit approximates.

A probe over 120 strokes per row (acceptance: the stroked result within 0.5 pt of the engine's outline; mean distance
in brackets) settled it:

| Fitted spine                          | Fineliner 1.5 pt words | Fineliner 2 pt words | Highlighter 40 pt |
| ------------------------------------- | ---------------------- | -------------------- | ----------------- |
| Polyline through the kept points      | 87                     | 43                   | 3                 |
| The engine's centre, as a polyline    | 113 (0.272 pt)         | 63                   | 12                |
| Cubic fitted to the raw kept points   | 81                     | 39                   | 3                 |
| RDP of the kept points                | 89                     | 54                   | 6                 |
| **Cubic fitted to the engine centre** | **111**                | **68**               | **16**            |

A curve through the kept points strays outside the drawing by the corner the engine cuts at each of them (up to a few
tenths of a point), which uses up most of the 0.5 pt bound; the engine's centre does not.

### The fit (`fitCentreline`, coordinator decision B)

- **Corners:** a spine point where the chords to the points about 1 pt behind and ahead turn by more than 60° is a
  corner (the sharpest point of each run of such points); a chord shorter than 0.5 pt makes no corner. Segments meet
  there without a shared tangent (C0) and the round join draws the corner, so a V or a cusp stays sharp.
- **Smooth elsewhere:** each piece between corners is fitted by least squares with fixed end tangents and at most four
  Newton reparameterisations (Schneider, Graphics Gems 1990), with a Wu–Barsky fallback for the tangent lengths, at
  tolerance 0.2 pt. A piece that misses is split at its worst point, both halves taking the spine's direction there,
  so they share one tangent.
- **G1, not C1:** neighbouring cubics share the tangent direction, not its length. A stroked path shows only geometry
  (its ink is every point within `w/2` of the curve), so equal directions already give a join without a kink; equal
  lengths would only constrain the fit for nothing visible. The 0.1 pt rounding of the control points tilts a shared
  tangent a little: the worst join measured in the tests is 3.42° (the small loops), the circle closes with 0.00°,
  and the tests allow 10°.
- **Tangents:** at a split, along the chord between the points about 0.5 pt behind and ahead; at a cusp, one-sided;
  at a corner or an end, the slope of the parabola through the spine points about 0.5 pt and 1 pt along (right to
  second order).
- **Lines:** a run within the tolerance of its chord is one line, and a fitted cubic whose control points lie within
  0.05 pt of its chord (and not beyond its ends) is written as a line, so straight-mode highlighter swipes stay
  straight segments.
- **Flat caps** (highlighter): the first and the last spine segment are written whole, as lines with their points at
  0.01 pt, and the curve between leaves and joins them along their directions, so the flat ends face where the
  engine's caps face.
- **The check, on what is written:** every segment is checked after its end points are rounded to their written
  coordinates (0.1 pt; 0.01 pt for the flat caps' points) and its control points to 0.1 pt, and after the curve is
  flattened with `ceil(sqrt(0.75 · M / 0.02))` steps (at most 128; M is the larger second difference of the control
  points), so within 0.02 pt. The flattened curve must lie within ε (0.3 pt) of the spine and the spine within ε of
  it, everywhere: each segment of one polyline is covered exactly by the parameter intervals that lie within ε of the
  segments of the other (no sampling). A segment that misses splits again; a piece between two neighbouring spine
  points that still misses is written as their chord, which is the spine itself.
- **Error budget:** 0.2 pt fit + up to 0.071 pt rounding + 0.02 pt flattening < 0.3 pt, so most segments pass the
  check at once.
- **Deterministic:** only +, −, ×, ÷, √ (correctly rounded in IEEE 754), rounding and comparisons decide anything, so
  the same stroke gives the same bytes in every engine (a test compares two runs).
- **Exact coverage, not halving:** the first check halved a segment until a piece was within ε; its depth limit broke
  on lines longer than about 153 pt. The interval coverage has no depth and no sampling error.

Tolerance sweep (200 strokes; Flate bytes per stroke):

| Fit tolerance | Fineliner words | Highlighter 115 pt swipes | Accepted (fineliner 1.5 / 2 pt, of 200) |
| ------------- | --------------- | ------------------------- | --------------------------------------- |
| 0.15 pt       | 106 B           | 130 B                     |                                         |
| **0.2 pt**    | **95 B**        | **90 B**                  | 178 / 101                               |
| 0.25 pt       | 90 B            | 73 B                      |                                         |

0.25 pt saves 5 B but leaves no room for the rounding inside ε; 0.2 pt was kept (the probe's strokes differ from the
bench's, so its bytes are lower than the bench's 129 B).

### The parity bound

- `CENTRELINE_PARITY_PT` = 0.5 pt (pinned): the fit's 0.3 pt plus two coordinate steps, about the same as the filled
  outline's own error, and a quarter of the thinnest default ink line.
- The export checks every centreline at runtime against the engine's outline: boundary samples 0.2 pt apart, limit
  0.4 pt, so the true distance is at most 0.5 pt. A stroke that fails keeps its filled outline.
- Turn probe (fineliner centreline vs outline): the engine chamfers turns of 60–90° on the outside and the round join
  overshoots the chamfer, so these widths and turns fail and keep the outline: w 1.5 at 80–90°, w 2 at 91–120°,
  w 3 at 80–120°, w 6 at 60–120°, w 8 at 60–150°.
- Acceptance in `inkParity.test.ts` (at least, of 40): fineliner words 38 / 34 / 28 / 21 at 0.5 / 1 / 1.5 / 2 pt,
  letters 38 / 38 / 38 / 34; highlighter swipes at 16 pt 38 of 40 and every flat one.
- Filled outlines (the fallbacks and the other pens) stay within `FILLED_PARITY_PT` 0.45 pt; worst measured 0.414 pt,
  a 16 pt fineliner turning 120°.
- **Limitation:** both one-sided maxima are measured on boundary samples, so a pocket of one region inside the other
  (a winding-0 hole of the outline under a solid stroke) is invisible to the check. A test pins the limitation (an
  annulus measures 0 from the disk that covers its hole), and a grid check over loops, a hook, words and swipes in
  `inkParity.test.ts` finds no such pocket in practice.

### `keepTrace` (outlines at ε 0.3)

RDP keeps a contour's control points within ε, but the canonical quadratic path rounds each kept point off by an
eighth of its two kept edges: at ε 0.3 that cut the inner corner of a thin 90° turn by up to 5 pt, a flat cap's corner
by 0.9 pt, and could drop the round caps of a stroke thinner than 2ε. `keepTrace` keeps more points until the path
through the kept points passes within ε of the engine's path at the middle of each edge and each piece. It measures
again only around newly kept points (every point while five or fewer are kept; a test covers that case, which first
under-marked a tiny highlighter dash).

## fit.test.ts cases (21)

All run through `fitChecked`, which parses the written path, flattens it with 400 chords per cubic and measures exact
distances on samples 0.01 pt apart: written path ↔ spine within ε both ways, and the flattened points within 0.02 pt of
the true curve.

1. A dot: no point, one point, repeats, or ends that round to one coordinate give no path (the outline draws it);
   flat-cap ends 0.01 pt apart give one line.
2. Two points: one line, with and without flat caps.
3. A 200 pt straight run with ±0.05 pt noise: one line.
4. Exact repeats and points 1e-4 pt apart on a half circle: finite numbers, at most 6 smooth segments.
5. A sharp V (legs turning 126.87°): `100 100 m`, `120 140 l`, `140 100 l`, the corner kept.
6. A curved V (two arcs of radius 200 meeting at about 128.3°): one corner at `… 120 187.2 c`, every other join
   below 10°.
7. A cusp (turning back 175.71°): two lines, the corner kept.
8. Four small loops at three sizes (prolate cycloids a / b = 1.46 / 5, 0.5 / 2.5 and 0.25 / 1.25; tip radii 2.5, 1.6
   and 0.8 pt):
   cubics only, at most 16, joins below 10°.
9. A closed circle of radius 10: starts and ends at `110 100`, at most 6 cubics, smooth where it closes.
10. A long wave (12 waves of 25 pt, amplitude 4 pt, 300 pt): cubics only, at most 30.
11. A sparse polygon (7 points 30° apart on a circle of radius 20): a smooth curve through them strays 0.68 pt from the
    chords between them, which the least squares at the points cannot see; the check splits it down to the 6 chords.
12. A quarter circle of radius 30: exactly `130 100 m`, `130 116.3 116.3 130 100 130 c`, the same bytes twice.
13. Flat caps, a straight swipe: `100 300.01 m`, `102 300.01 l`, `198 300 l`, `200 300 l`.
14. Flat caps, a half circle: the first and the last segment as lines at 0.01 pt, cubics between, joins below 10°.
15. Flat caps, a straight-mode swipe on the 0.1 pt grid (points up to 0.05 pt off the line): straight lines only.
16. `engineCentre`, a turn of more than 90°: runs through the apex.
17. `engineCentre`, a gentler turn: the quadratic between the segments' midpoints, as the engine draws it.
18. `engineCentre`: collinear points stay on their line, repeats merge.
19. `engineCentre`: two points, one point and none come back as they are.

(Cases 1–15 are 17 tests: case 8 is three; cases 16–19 are 4.)

## Mutation proofs

Each mutation applied to the head, `npx vitest run src/features/export/pdf --maxWorkers=2` (113 tests), restored with
`git checkout`.

| Mutation                                              | Failed | Which                                                                                                                                                                  |
| ----------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MB1 corners off (`CORNER_COS = -2`)                   | 5      | fit: sharp V, curved V, cusp; inkParity: fineliner words at 2 pt; centreline: chamfered right angle keeps its outline                                                  |
| MB2 the whole check off                               | 1      | fit: the sparse polygon (0.676 pt > 0.3 pt). Before that test was added, none failed.                                                                                  |
| MB3 fit the kept points, not `engineCentre`           | 4      | inkParity: fineliner words at 2 pt; centreline: flat highlighter; build: highlighter group, centreline operators                                                       |
| MB4 only the curve near the spine (spine → curve off) | 0      | Survives: the least squares already bounds the distance at each spine point (the parametric error is at least the true distance), and spine points lie ≤ 0.5 pt apart. |
| MB5 only the spine near the curve (curve → spine off) | 0      | Survives: a smooth cubic with matched ends that strays from the spine also leaves part of the spine uncovered, so the other direction catches it.                      |

Both directions stay because the bound is defined both ways (ε 0.3 pt from the written path to the spine and back): a
one-sided difference needs a fold of the curve or the spine, which the corner rule splits first. The straight
centrelines had their own proofs earlier: M1 (no `keepTrace`) 8 failures, M2 2, M3 3.

## Budget (`PDF_SIZE_BUDGET`)

- 520 B per variable-width stroke = ballpoint words 415 B × 1.25, rounded up to 10 B; it fills 0.80 with ballpoint
  words and 0.74 with fountain words.
- 360 B per uniform-width stroke = fineliner 2 pt words 285 B (straight centrelines, when it was set) × 1.25. With the
  cubic centrelines the 2 pt row is 268 B (0.74), fineliner 1.5 pt words 129 B (0.36), highlighter swipes 97 B
  (0.27). As instructed, 360 stays; the cubic needs less.
- 2 × the source PDF's bytes, unchanged.
- The 20-page notebook fills 0.72. The pencil is outside the budget (R9). Tape has no share: neither the bench nor
  the E2E row draws it.
- The `[PDF-2]` E2E row (6 ballpoint strokes and 1 highlighter on a one-page source) and the bench read the constant.

## Proposed ADR-0005 §3 amendment (for the coordinator)

Replace item 4 of "Draw order per page" with:

> 4. pen ink: the engine's outline as a nonzero fill, simplified with ε = 0.3 pt, keeping the points the canonical
>    path needs to pass within ε of the engine's path, coordinates rounded to 0.1 pt. The constant-width pens (the
>    fineliner; the highlighter across its chisel, in its group) are stroked centrelines instead: cubic Béziers fitted
>    within ε of the centre the engine draws, corners sharper than 60° kept, round joins, round caps (fineliner) or
>    flat caps (highlighter), used only where the stroked centreline lies within 0.5 pt of the engine's outline (checked
>    at export). Pencil exports its body contours (R9). Size budget: PRD `PDF-2`.

Amendment log line: `2026-12-09 · B7f (owner PDF-2 1A, coordinator decision B) · §3 · ε 0.3 pt with trace keeping;
fineliner and highlighter as stroked cubic centrelines on the engine's centre inside a 0.5 pt parity bound`.

## Screenshots (`.shots/B7f/`, gitignored)

A temporary Playwright spec took them (not committed; `SHOTS=1`, `chromium-landscape`, 1180 × 820 at DPR 2, the e2e
build of `af32838`). It draws six bands on one A4 page with synthetic Pencil input, exports through the app's Export
sheet, renders the PDF with pdf.js 6.5.438 at the editor's pixels per point and puts the engine's canvas (left) next to
pdf.js's render (right); each caption counts the operators written for its band. A band is cursive loops (a prolate
cycloid, tapered pressure), a zigzag with four sharp turns, a 1.7 pt tick, a 20 pt dash and a wave (2.5 periods over
100 pt, amplitude 3 pt). The highlighter band is three swipes (straight 190 pt, wavy 70 pt, a steep diagonal) over two
ballpoint strokes. A test-only style hides the editor's top bar and floating tool capsule while it captures
(`visibility: hidden`, asserted with `toBeHidden()`): the first 100 % run had caught the capsule over the engine panel.

| Files                                                                              | What                                                                                                                                   |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `{ballpoint,fountain,fineliner,fineliner-1pt,pencil,highlighter}-{light,dark}.png` | 200 % (4 px per pt), 2164 × 606, engine left, pdf.js right                                                                             |
| the same names with `-100`                                                         | 100 % (2 px per pt), 1116 × 382                                                                                                        |
| `overview-{light,dark}.png`                                                        | the whole page at 100 %, 2264 × 846: 12 `S`, 18 `f`                                                                                    |
| `crop-smooth-{loops,wave}-{light,dark}.png`                                        | 200 %, 3× nearest-neighbour, three rows: the engine; the PDF with straight centrelines (the `polyline/` run); the PDF at head (cubics) |
| `crop-smooth-{loops,wave}-{light,dark}-100.png`                                    | 100 %, 5× nearest-neighbour: the engine; the PDF at head                                                                               |
| `polyline/` (06:36, straight centrelines)                                          | kept for before and after: the pen shots, the overviews and `crop-facets-{loops,wave}-light.png`                                       |

I opened all 34 PNGs at head and the `polyline/` files I compare with:

- **Fineliner 2 pt (the default) and 1 pt:** 5 `S`, 0 `f` each. The loops and the wave are smooth and lie on the
  engine's strokes at 100 % and 200 %; the zigzag's corners stay sharp with round joins, as the engine draws them. In
  the `polyline/` shots and the crops' middle rows the loops and the wave show facets; the head rows do not.
- **Highlighter:** the straight and the diagonal swipe are centrelines (the group's 2 `S`); the wavy swipe keeps its
  outline (1 `f`: a turning chisel is not a constant-width stroke, and the runtime check rejects it). The ballpoint
  strokes under it are outlines (the pens' 2 `f`). The blend over the ink looks the same in both panels.
- **Ballpoint, fountain pen, pencil:** 0 `S`, 5 `f` (outlines at ε 0.3). At 200 % the bottoms of the tight loops show
  slight lumps, within the 0.45 pt filled parity. The pencil's PDF is the solid soft body (R9); the engine shows grain.
- **At 100 %** the engine's thin last zigzag leg (fineliner 1 pt, fountain pen) looks lighter, from its anti-aliasing;
  the PDF draws it evenly.
- **Dark:** both panels show the dark paper with the same light ink.
- **`polyline/` caveats:** its overviews still show the tool capsule over the top band and a wrong caption ("200 %,
  4 px per pt" on a 100 % shot); its pen shots at 200 % are not affected.

## Commands and results

All at head `af32838`, in the foreground, one at a time, under `nice -n 10` and `timeout` (load is the 1-minute
loadavg at the start, on 16 cores):

| Command                                                                                                                 | Result                                                                                                             | Load        |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------- |
| `check-changed.sh -b 3e87139` (while building, last at `af32838`)                                                       | PASS: Prettier, ESLint, incremental `tsc`, `vitest related` (11 files, 113 tests)                                  |             |
| `npm run typecheck`                                                                                                     | all 4 TypeScript projects passed (55 s)                                                                            | 26.06       |
| `npm run lint`                                                                                                          | passed, `--max-warnings 0` (3 min 38 s)                                                                            | 22.30       |
| `npx vitest run src/features/export --maxWorkers=2`                                                                     | 31 files, 319 tests passed (14 s)                                                                                  | 19.53       |
| `npm run build`                                                                                                         | passed; precache 388 entries (10,146 KiB)                                                                          | 23.36       |
| `npm run check:bundle`                                                                                                  | PASS: initial JS 192.7 KB gzip (≤ 200), editor chunk 223.4 KB (≤ 250), precache 9.91 MB (≤ 12)                     | 22.62       |
| `npm run check:dist`                                                                                                    | passed (387 files; CSP verified in `index.html`)                                                                   | 22.62       |
| `npx vitest bench --run src/features/export/pdfExport.bench.ts --project "node*"`, head and `3e87139` copy, alternating | passed: CPU medians 4,449 / 4,696 ms (head), 4,078 / 4,144 ms (base), all ≤ 5,000; head counted part 0.72 × budget | 20.00–28.66 |
| `npm run build:e2e` (08:07, sources unchanged since)                                                                    | passed (18 s)                                                                                                      |             |
| `node scripts/bundle-report.ts --base 3e87139 --head HEAD` (dev tool, temp dirs)                                        | passed (both trees built; numbers below)                                                                           | 22.38       |
| `e2e/b7-pdf.spec.ts --project=chromium-landscape`                                                                       | 21 passed, 1 skipped (the `webkit-split` row) in 1.1 min                                                           | 20.79       |
| `e2e/b7-pdf.spec.ts --project=webkit-landscape`                                                                         | 7 passed, 15 skipped (the rows that run on Chromium only) in 34 s                                                  | 30.90       |
| `e2e/b7-pdf.spec.ts --project=webkit-portrait`                                                                          | 22 skipped: no row of this spec runs on that project                                                               | 23.47       |
| `e2e/b7-pdf.spec.ts --project=webkit-split`                                                                             | 1 passed (the `@layout` export sheet row) in 10 s                                                                  | 22.52       |

The `[PDF-2]` size row, the one row this task changes, runs on `chromium-landscape` only and passed there. Playwright
ran with `E2E_PORT=5944 E2E_WORKERS=2 --workers=2` against the `dist-e2e/` build of `af32838`.

Bundle against `3e87139` (`node scripts/bundle-report.ts --base 3e87139 --head HEAD`, both trees built from
`git archive`; gzip level 9, bytes):

| Chunk                                     | `3e87139`           | `af32838`           | Change                             |
| ----------------------------------------- | ------------------- | ------------------- | ---------------------------------- |
| Export worker (`export-*.js`, raw / gzip) | 1,381,869 / 609,370 | 1,401,871 / 616,861 | +20,002 / +7,491 (+1.4 % / +1.2 %) |
| Library entry (initial JS, gzip)          | 197,349 (192.7 KB)  | 197,359 (192.7 KB)  | +10 (a chunk hash)                 |
| Editor chunk (gzip)                       | 228,732 (223.4 KB)  | 228,734 (223.4 KB)  | +2                                 |

The export worker carries the fit, the centreline check and the parity regions; nothing new reaches the library or
the editor.

### Gate (the queued pre-review run)

Every CI stage except E2E, in CI order, through `ci-slot.sh -p 5944` at head `85a0abf`: heavy ticket 26, queued at
08:32 UTC, ran in slot 1 from 10:26:49 to 10:48:56 UTC, **exit 0**.

| Stage           | Result                                                                                                                                                                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format:check`  | All matched files use Prettier code style                                                                                                                                                                                                                                                    |
| `lint`          | passed (`eslint . --max-warnings 0`)                                                                                                                                                                                                                                                         |
| `typecheck`     | All 4 TypeScript projects passed                                                                                                                                                                                                                                                             |
| `tokens:check`  | token files match `docs/design/tokens.json`; 294 of 294 contrast checks passed                                                                                                                                                                                                               |
| `test:coverage` | 373 files, 4,430 tests passed (826.8 s); all files 89.78 % statements, 80.38 % branches, 88.75 % functions, 91.53 % lines; `src/features/export/pdf` 95.94 / 78 / 98.9 / 97.09                                                                                                               |
| `build`         | passed; precache 388 entries (10,146.05 KiB)                                                                                                                                                                                                                                                 |
| `check:dist`    | passed (387 files checked; CSP verified in `index.html`)                                                                                                                                                                                                                                     |
| `check:bundle`  | initial JS 192.7 KB gzip (≤ 200), editor chunk 223.4 KB (≤ 250), precache 9.91 MB, 383 files (≤ 12)                                                                                                                                                                                          |
| `check:deps`    | passed (597 packages verified, 105 runtime)                                                                                                                                                                                                                                                  |
| `audit`         | the production gate found 0 vulnerabilities; the informational full audit lists 4 moderate advisories in build tooling (`glob` and `minimatch` under `workbox-build` and `vite-plugin-pwa`); this branch changes no dependency (`package.json` and `package-lock.json` match main `6091088`) |

Coverage of the files this task adds or changes (statements / branches / functions / lines): `budget.ts` 100 / 100 /
100 / 100, `fit.ts` 97.57 / 78.46 / 100 / 98.16, `centreline.ts` 94.59 / 84.05 / 100 / 96.72, `parity.ts` 98.46 / 73.1
/ 95.83 / 98.88, `paths.ts` 99.57 / 74.43 / 100 / 100, `content.ts` 95.06 / 85.36 / 100 / 95.58, `strokes.ts` 89.47 /
85 / 100 / 91.04.

Tail of the gate's log:

```text
> notenoughnotes@0.1.0 check:bundle
> node scripts/check-bundle.ts

---------------------------------------------------------------------------------------------------
Budget Metric                        | Measured           | Limit            | Status
---------------------------------------------------------------------------------------------------
Initial JS (library entry, gzip)     | 192.7 KB           | <= 200.0 KB      | PASS
Editor chunk JS (gzip)               | 223.4 KB           | <= 250.0 KB      | PASS
Precache raw total (383 files)       | 9.91 MB            | <= 12.00 MB      | PASS
---------------------------------------------------------------------------------------------------

> notenoughnotes@0.1.0 check:deps
> node scripts/check-deps.ts

check:deps passed (597 packages verified, 105 runtime; singletons: yjs@13.6.33, prosemirror-model@1.25.13, prosemirror-state@1.4.4, prosemirror-view@1.44.1, prosemirror-transform@1.12.8).

> notenoughnotes@0.1.0 audit
> node scripts/audit.ts

Running production vulnerability gate (`npm audit --audit-level=high --omit=dev`)...
found 0 vulnerabilities

Running informational full audit (`npm audit`)...
# npm audit report

glob  <=14.0.5
Severity: moderate
Glob: AbortSignal cancellation bypass allows post-timeout filesystem traversal - https://github.com/advisories/GHSA-3g3m-2fjr-6pw4
Glob: Absolute `ignore` pattern silently bypassed when `root`/`cwd` path contains braces - https://github.com/advisories/GHSA-c6wh-w8c3-cv3g
Depends on vulnerable versions of minimatch
fix available via `npm audit fix --force`
Will install workbox-build@7.3.0, which is a breaking change
node_modules/glob
  workbox-build  >=7.4.0
  Depends on vulnerable versions of glob
  node_modules/workbox-build
    vite-plugin-pwa  >=1.2.0
    Depends on vulnerable versions of workbox-build
    node_modules/vite-plugin-pwa

minimatch  7.0.0 - 11.0.7
Severity: moderate
minimatch has potential denial of service via globparts amplification - https://github.com/advisories/GHSA-g3hv-75wg-m249
minimatch: minimatch.escape() output matches more or less than the literal input - https://github.com/advisories/GHSA-c859-jr93-m5j4
fix available via `npm audit fix --force`
Will install workbox-build@7.3.0, which is a breaking change
node_modules/glob/node_modules/minimatch

4 moderate severity vulnerabilities

To address all issues (including breaking changes), run:
  npm audit fix --force
GATE_EXIT=0 at 10:48:56
```

## Decisions

- **Fit the engine's centre**, not the kept points (probe above). The note's "spine" is that centre.
- **G1 rather than parametric C1** (above).
- **Tolerance 0.2 pt** capped at ε; the unused `tolerance` option was removed.
- **Dashed and dotted strokes export solid**, as the engine draws them today (`types.ts`: dashed is P1 and renders
  solid in P0); a test pins it.
- **The 2 pt fineliner probe** was added to the bench because 2 pt is the pens' default; the notebook keeps its 1.5 pt.

## Open issues and follow-ups

1. **Highlighter bytes:** wobbly 115 pt swipes cost 97 B as cubics vs 57 B as straight segments. For wide strokes,
   facets of 0.3 pt are invisible: a line-first rule (write a piece as its chord whenever the chord passes the
   two-way check) above some width would recover most of it.
2. **Split at inflections:** an S-curve splits at its worst point, which can give four cubics where two would do.
3. **G1-preserving rounding:** round a join's two control points along the shared tangent so the 0.1 pt rounding
   cannot tilt it (today ≤ 3.42°).
4. **Tape** could export as a centreline too (constant width, flat caps); not named by the owner, so it keeps its
   outline, and the budget has no share for it.
5. **Wide fineliners at 60–150° turns** keep their outlines (the engine chamfers what the round join rounds); a
   chamfer-aware join (`0 j` bevel where the engine bevels) could take more of them.
6. **Short highlighter strokes** (below the short range, with the tap's chisel ends) keep their outlines.
7. **A finer runtime check** (0.1 pt samples) would accept a few more strokes near the bound, at more CPU.
8. **CPU margin:** at loads 22–29 the head's median is 4,449–4,696 ms against the base's 4,078–4,144 ms, so the
   5,000 ms bench limit holds with little room for either, and one single export reached 5,361 ms at load 48–52.
   Profile the centreline work and `keepTrace` to see where the added time goes, and time the export on an iPad,
   where PRD §7.1 allows 8.0 s.

## Earlier states

- The first round's code and wind-down are in `53cce83` (on origin); this round rewrote that note.
- `eaf3a7a` merged main `6091088` (only docs and four E2E specs: `e2e/b13/settings.spec.ts`,
  `e2e/b3e-elements.spec.ts`, `e2e/u2-presets.spec.ts`, `e2e/gestures-keyboard.spec.ts`); clean.

## Fix round 1 (review Issue 1)

Task `task_b8d517572704`, dispatch `ctx_959d0cebdb98`, from `5b66b1a`. Date: 2026-12-09.

The review (`docs/notes/B7f-review.md`, Issue 1, medium) found that the budget of the `[PDF-2]` E2E row has kilobytes
of headroom over its seven strokes, so the review's mutant M9a (every filled outline written twice, the copy's
coordinates shifted) and even the pre-B7f writer stay green there. Issue 2 (`src/test/bench/pdf.bench.ts` on train 11)
is outside this branch: the coordinator handles it with the PRD `PDF-2` and ADR-0005 §3 amendments.

### Outcome (fix round 1)

**Succeeded.** Test commit `719d649`; this section is a docs-only commit on top. `budget.test.ts` now holds each pen's
bytes per stroke, through the real writer, to PDF-2 and to a regression guard 10 % above what the pen measures today,
with a second guard on the decoded content. It fails on M9a for every pen that has filled outlines, on the fineliner
and highlighter written as filled outlines again, on a centreline path written twice, and on the pre-B7f writer for all
seven pens. The file runs in under a second. No source, E2E row, bench or budget value changed.

### The test

`describe('PDF-2 bytes per stroke, per pen (B7f fix round 1)')`: seven cases (`it.each`) after the two earlier ones.

- **Corpus:** 100 seeded strokes per pen, laid out as in `pdfExport.bench.ts`: its handwritten words (`wordSamples`, 48
  samples, rows of 20, seed `0xb7f1`; every pen writes the same words) or its 115 pt highlighter swipes with a hand's
  wave (rows of 4, seed `0xb7f2`). The straight-mode swipes are the same swipes as `shapeSamples` stores them: snapped
  to the horizontal through the first sample, samples 2 pt apart, one pressure.
- **Path:** the strokes are encoded with `encodeStroke` into a one-page `ExportPlan` (612 × 792 pt, light, blank: no
  source, images, fonts or text) and written by `buildPdf`, which the export worker's `handleExportRequest` runs. Bytes
  per stroke = (file − the same page without strokes, 908 B) / 100, as the bench measures. With no source, the whole
  file is PDF-2's counted part.
- **Assertions, per pen:**
  1. Every stroke is painted once: `f` plus `S` in the decoded content streams (the page and the highlighter group) adds
     exactly 100.
  2. PDF-2, except for the pencil (R9 keeps it outside the budget): bytes per stroke ≤ 520 B (ballpoint, fountain pen)
     or 360 B (fineliner, highlighter), and the whole file, blank page included, ≤
     `pdfSizeBudget(0, variable, uniform)`.
  3. Bytes per stroke ≤ the pen's guard.
  4. Decoded content bytes per stroke ≤ the pen's content guard. Flate stores a path written twice verbatim as a
     back-reference of a few bytes, so only the decoded content sees it (the verbatim mutant below).

  Assertions 2–4 use `expect.soft`, so a failure lists every bound a pen breaks.

- **Guards:** 110 % of the value measured at `5b66b1a` (kept in the `CASES` table), rounded up to 5 B (to 1 B under
  100 B). The export is deterministic (the same strokes give the same bytes; the measurement and the mutation control
  gave the same values), so the headroom is only for deliberate changes to the pens, the fit or the writer: one that
  grows a pen's strokes by more than about a tenth fails here and records a new measurement. PDF-2's limits alone would
  let the ballpoint grow by 27 % and a straight swipe to 22 times its size. The pencil has the guards only; they catch a
  return to the grain outline (R9) or a doubled path.
- **Run time:** the file's nine tests take 482–756 ms; `npx vitest run` of the file takes 1.33–2.12 s wall (loads
  4–12).

### Per pen: measured, guards and limits (bytes per stroke)

| Pen, corpus                        | File  | Decoded content | Centrelines | Guards (file / content) | PDF-2 | Share of PDF-2 | Bench, 1,000 strokes |
| ---------------------------------- | ----- | --------------- | ----------- | ----------------------- | ----- | -------------- | -------------------- |
| Ballpoint 2 pt, words              | 409.0 | 1,277.0         | 0 of 100    | 450 / 1,405             | 520   | 0.79           | 415                  |
| Fountain pen 2.5 pt, words         | 372.3 | 1,148.0         | 0           | 410 / 1,265             | 520   | 0.72           | 382                  |
| Fineliner 1.5 pt, words            | 135.7 | 383.3           | 90          | 150 / 425               | 360   | 0.38           | 129                  |
| Fineliner 2 pt, words              | 279.9 | 854.3           | 45          | 310 / 940               | 360   | 0.78           | 268                  |
| Highlighter 16 pt, straight swipes | 16.2  | 61.2            | 100         | 18 / 68                 | 360   | 0.05           | not measured         |
| Highlighter 16 pt, wavy swipes     | 110.4 | 285.8           | 94          | 125 / 315               | 360   | 0.31           | 97                   |
| Pencil 2 pt, words (R9)            | 407.1 | 1,271.6         | 0           | 450 / 1,400             | none  | —              | 416                  |

- "Centrelines" counts the strokes written as stroked centrelines (`S`); the rest are filled outlines (`f`).
- The 100-stroke figures lie within −2.5 % to +13.8 % of the bench's 1,000-stroke figures.
- The review suggested guards of 450 B (ballpoint), 200 B (fineliner 1.5 pt) and 160 B (highlighter); these are 450 B,
  150 B, and 125 B (wavy) or 18 B (straight).
- The ballpoint's whole file, 41,806 B, holds `pdfSizeBudget(0, 100, 0)` = 52,000 B.

### Mutation proofs (fix round 1)

In `/tmp/b7f-fix1` (`git archive 5b66b1a`, this test, this worktree's `node_modules`): each mutation applied alone to
`strokes.ts` and `paths.ts` from untouched copies, then `npx vitest run src/features/export/pdf/budget.test.ts`. The
copy has been deleted.

| Mutation                                                                                 | Failed (assertions) | Bytes per stroke under the mutant                                                                                                                                            |
| ---------------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| None (control)                                                                           | 0 of 9              | as measured                                                                                                                                                                  |
| M9a: each filled outline written twice, the copy's numbers +0.1 pt (the review's mutant) | 6 of 9 (17)         | ballpoint 783.2, fountain pen 714.1, fineliner 1.5 pt 180.2, 2 pt 496.7, wavy swipes 123.1 (content 322.1 > 315), pencil 779.8; the straight swipes have no outline and pass |
| The fineliner and highlighter as filled outlines at ε 0.15 (the centreline skipped)      | 4 of 9 (12)         | fineliner 1.5 pt 554.0, 2 pt 577.0, straight swipes 76.4, wavy swipes 274.3                                                                                                  |
| The same at ε 0.3                                                                        | 4 of 9 (12)         | fineliner 1.5 pt 408.7, 2 pt 423.6, straight swipes 78.3, wavy swipes 220.3                                                                                                  |
| Each centreline path written twice, verbatim                                             | 4 of 9 (5)          | file: fineliner 1.5 pt 143.9, 2 pt 284.9, wavy swipes 119.2 (all inside their guards), straight swipes 19.0 > 18; content: 616.7 > 425, 970.5 > 940, 526.6 > 315, 119.9 > 68 |
| Each centreline path written twice, the copy +0.1 pt                                     | 4 of 9 (8)          | fineliner 1.5 pt 212.3, 2 pt 318.2, straight swipes 28.1, wavy swipes 189.8                                                                                                  |
| The pre-B7f writer (`strokes.ts` and `paths.ts` from `3e87139`)                          | 7 of 9 (18)         | ballpoint 489.5, fountain pen 457.7, fineliner 1.5 pt 486.9, 2 pt 510.3, straight swipes 63.3, wavy swipes 249.3, pencil 490.4                                               |

- The `[PDF-2]` E2E row stays green under M9a and the pre-B7f writer (review §5); this test fails both, for every pen
  they change.
- PDF-2's limits alone catch only part of this: M9a on the ballpoint, fountain pen and 2 pt fineliner, and the outline
  mutants and the pre-B7f writer on the fineliner. The guards catch the rest, for example the pre-B7f ballpoint (489.5
  B, inside 520 B) and the highlighter as outlines (76.4 and 274.3 B, inside 360 B).
- The verbatim duplicate is why the content guard exists: in the file, Flate hides it for three of the four pens.

### Commands and results (fix round 1)

At `5b66b1a` plus the new test (the same code as `719d649`), under `nice -n 10` and `timeout`:

| Command                                                                                            | Result                                                                                              | Load  |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----- |
| `check-changed.sh -b 5b66b1a`                                                                      | PASS in 20 s: Prettier, ESLint, `tsc` on the 4 projects, `vitest related` (1 file, 9 tests, 640 ms) | 10.10 |
| `npx vitest run src/features/export --maxWorkers=2`                                                | 31 files, 326 tests passed in 10.62 s (`budget.test.ts` 482 ms)                                     | 7.85  |
| `npx vitest run src/features/export/pdf/budget.test.ts`, once per mutation in `/tmp/b7f-fix1`      | the mutation table above                                                                            | 4–12  |
| `npx prettier --ignore-path /dev/null --check docs/notes/B7f.md` (`docs/` is in `.prettierignore`) | passes                                                                                              | —     |

No E2E file changed, so no E2E run; no queued run (light checks only, as the task asked).

### Files changed (fix round 1)

| File                                     | Change                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `src/features/export/pdf/budget.test.ts` | The per-pen test: the corpus, `exportPage`, `CASES` with the measured values, `guard`; the two earlier cases unchanged. |
| `docs/notes/B7f.md`                      | This section, the pointer under the title and the `budget.test.ts` row of the files table.                              |

### Decisions (fix round 1)

- **In `budget.test.ts`**, next to the constant it checks; `build.test.ts` stays about the operators.
- **100 strokes per pen**, as the review proposed: within 15 % of the bench, and fast enough for every CI run.
- **Guards at 110 % of a deterministic measurement**, because PDF-2 alone leaves 27 % to 22 times of headroom per pen.
- **A content guard next to the file guard**, because Flate hides verbatim duplicates.
- **The centreline share is not pinned** (90, 45, 100 and 94 of 100; it is in the `CASES` comment): the byte guards
  catch a pen that loses its centrelines (the outline mutants), and a pinned share would fail on harmless changes to
  the parity check.
- **The pencil has guards but no PDF-2 assertion**, since R9 keeps it outside the budget.

### Open issues and follow-ups (fix round 1)

1. **Thin margins where a mutant touches few of a pen's strokes.** Under M9a the wavy swipes (6 of 100 are outlines)
   fail only their content guard, by 2.3 % (322.1 against 315 B). Under the centreline mutants the 2 pt fineliner (45
   of 100 are centrelines) fails by 3.2 % (content 970.5 against 940 B) and 2.6 % (file 318.2 against 310 B). For each
   mutant, the cases where it touches most strokes (the ballpoint and fountain pen for M9a; the 1.5 pt fineliner and
   both swipe sets for the centreline mutants) fail by 40 % or more.
2. **The guards are measurements.** A deliberate change to the pens, the fit or the writer that moves a pen by more
   than 10 % fails here: re-measure, update `measured` in `CASES` (the failure message gives the new value) and say why
   in that task's note. The PDF-2 follow-up should do this for the pens it changes.
3. **Not covered:** tape (no PDF-2 share; open issue 4 above), the 40 pt highlighter swipes and the bench's single
   letters. The bench still prints those.
4. The `[PDF-2]` E2E row is unchanged and keeps its headroom; this test is the per-pen check.
