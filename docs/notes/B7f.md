# B7f — PDF export size follow-up (stroked centrelines, ε 0.3)

Task `task_67c60ed60706`, dispatch `ctx_cc97809c9af6`, branch `Kav-1n/b7f-pdf-size` from `3e87139` (the CP-19
candidate, merge of train-9-stage 50038de). Owner decision PDF-2 1A. The task message is the spec (there is no
`docs/task-specs/B7f.md`).

**State: paused for the VM shutdown (03:47 UTC 2026-12-09), not finished.** This note holds what is measured and
written so far; see "Wind-down state" at the end.

## Outcome so far

- The "before" numbers on `3e87139` and an "ε 0.3 only" run are measured (tables below).
- The centreline export for the fineliner and the highlighter, the coarser ε and a parity metric are written. ESLint
  and all four `tsc` projects pass on them (`check-changed.sh -b 3e87139 -V`, 03:50 UTC). No test was run on them yet.
- Not started: the parity Vitest cases, the after bench, the budget constant and the `[PDF-2]` E2E row, the pdf.js vs
  canvas screenshots, the final checks, the queued gate and the ADR-0005 §3 amendment text.

## Engine facts confirmed (read-only reading of `src/ink/**`)

- **Fineliner** (tool 3): the default `penProfile` (smoothing 0.5, round caps, `endNoise = min(3, 0.2 w)`, short range
  0, no taper), `penHalfWidth = width / 2`. It has no pressure, speed or taper term, so it is truly constant-width: it
  exports as a centreline stroked at `w` with `1 J 1 j`.
- **Highlighter** (tool 4): no pressure, speed or taper term, but a chisel: half-width `half·|sin α| + (w/6)·|cos α|`
  relative to the nib. With the default nib that is `0.5 w` across a horizontal swipe, `0.527 w` at 18.4° and stays in
  `[0.5 w, 0.527 w]` for |α| ≤ 36.9°, falling to `w/6` along the nib. Flat caps; short range = width (shorter strokes
  get chisel ends). So it is constant-width only for near-straight swipes: it exports as a centreline at the middle of
  its half-widths with `0 J 1 j` when the parity check passes, and keeps its filled outline otherwise.
- **Tape**: constant and flat, but not named by the owner and rare; it keeps its filled outline (possible follow-up).
- Kept points: the spine samples with consecutive repeats merged (`coreAdd`); the end-noise rule skips non-last points
  closer than `min(endNoise, total)` to the end before updating the direction; points 0, 1 and the last always push, so
  two or more kept points never draw a dot. The flat end cap faces the segment K−2 → K−1 even when K−2 is skipped.
- Sharp corners (dot < 0) draw 13-segment arcs (a round join); regular turns pinch the inner side up to 0.161 r.
- **Dashed and dotted (C6a)** draw solid in the engine today (`types.ts`: "Dashed is P1 and renders solid in P0"), so
  they export solid, with no `d` operator, exactly as the engine draws them.

## Measurements

Bench: `npx vitest bench --run src/features/export/pdfExport.bench.ts --project "node*"`. Per-stroke bytes are the same
number as KB per 1,000 strokes.

### Before, on `3e87139`

Run in a `git archive 3e87139` copy (`/tmp/b7s-before`). Start 03:36:30 UTC, loadavg 42.29 40.68 41.46; end 03:37:36,
loadavg 41.80. Exit 0.

20-page notebook (6,324 strokes: highlighter 224, ballpoint 3,860, fineliner 920, fountain 980, pencil 340):

| Part                                            | Bytes                                     |
| ----------------------------------------------- | ----------------------------------------- |
| File                                            | 4,740.1 KiB                               |
| Counted (budgeted) part                         | 2,834.1 KiB = 2.98 × the 950.7 KiB budget |
| Pencil (340 strokes, outside the budget per R9) | 166.8 KiB                                 |
| Images                                          | 1,734.1 KiB                               |
| Font objects                                    | 5.0 KiB                                   |

Budget today: 2 × source 16.5 KiB + 180 B × 4,840 variable strokes + 60 B × 1,144 uniform strokes. CPU median
2,798 ms (plan 17, worker 2,783); wall 5,512 ms.

Per stroke, Flate (raw), with the mean segment count:

| Pen         | Words (48 samples)               | Letters (16 samples)            |
| ----------- | -------------------------------- | ------------------------------- |
| Ballpoint   | 497 B (raw 1,571), 66.4 segments | 205 B (654), 30.4               |
| Fountain    | 470 B (1,474), 56.9              | 159 B (489), 18.3               |
| Fineliner   | 493 B (1,559), 67.1              | 203 B (646), 30.2               |
| Highlighter | 115 pt swipes: 245 B (684), 19.9 | 40 pt swipes: 166 B (473), 13.1 |
| Pencil      | 497 B (1,572), 66.5              | 205 B (652), 30.3               |

### ε 0.3 only (the base with `OUTLINE_EPSILON_PT` 0.15 → 0.3, nothing else)

Start 03:40:52 UTC, loadavg 50.66 44.29 42.54; end 03:42:16, loadavg 49.19. Exit 0.

- File 3,970.6 KiB; counted 2,107.2 KiB (2.22 × budget); pencil 124.3 KiB; images 1,734.1 KiB; fonts 5.0 KiB. CPU
  median 2,722 ms.
- Per stroke, Flate (raw), words / letters: ballpoint 370 (1,137) / 157 (487); fountain 342 (1,043) / 118 (353);
  fineliner 372 (1,147) / 159 (493); highlighter 167 (448) / 120 (326); pencil 370 (1,142) / 160 (495).

### After (centrelines + ε 0.3)

Not measured yet.

## Code written (in the WIP commit, not yet tested)

- `src/features/export/pdf/paths.ts`: `OUTLINE_EPSILON_PT = 0.3` (it also sets `PdfPathSink`'s quadratic-to-line
  threshold); new `simplifyPolyline(points, eps, pinned)` (open Ramer–Douglas–Peucker reusing `rdp()`, keeping the
  first, last and pinned points) and `writePolylinePath(points, parts, digitsAt)` (writes `m`/`l`, drops repeated
  rounded points, returns the written points).
- `src/features/export/pdf/content.ts`: `GraphicsState.join` and `lineJoin(0 | 1 | 2)`, which writes `j` with a cache.
- `src/features/export/pdf/parity.ts` (new): `outlinePolygons` (the engine outline traced through a flattening sink,
  0.01 pt), `PolygonRegion` (nonzero winding, edge chunks with boxes), `StrokeRegion` (a polyline stroked with round
  joins and round or butt caps) and `regionDistance` (both one-sided maxima over boundary samples).
- `src/features/export/pdf/centreline.ts` (new): `CENTRELINE_PARITY_PT = 0.5`, `CENTRELINE_CHECK_SPACING_PT = 0.2`,
  `centrelineCandidate` (kept spine without the end-noise points, butt caps keep K−2; width = min + max of the kept
  half-widths, rounded 0.01; RDP at ε 0.3 with the cap segments pinned for butt caps; 0.1 pt coordinates, 0.01 pt for
  the cap-direction points), `centrelineDistance` and `strokeCentreline` (candidate plus the runtime parity check).
- `src/features/export/pdf/strokes.ts`: a `StrokePaint` union (`line` or `outline`); `strokePaint` tries the
  centreline and falls back to the outline; `writePaint` strokes a line (`RG`, `w`, `J`, `1 j`, path, `S`) or fills an
  outline (`rg`, path, `f`). Highlighters stay inside the page's isolated group with the same blend and opacity.

## Open issues found so far

1. **The parity metric cannot see a hole that one region has and the other fills** (for example a winding-0 pocket in
   the engine's outline under a solid centreline): both one-sided maxima are then not on the sampled boundaries. The
   `parity.ts` header still claims they always are; correct it. Plan: check interior coverage on a fine grid in the
   Vitest corpus (not at runtime), state the limit in the header and here.
2. **CPU cost of the runtime parity check** is unmeasured; my estimate is 1–2 ms per fineliner stroke, which could add
   1–2 s to the 2.8 s notebook export. If it is too slow: sample only the outer join arcs of the stroke region (not
   whole circles), index the polygon edges, or skip the check below a width threshold backed by test evidence.
3. `build.test.ts` expectations that will change: "paints highlighters…" (`/^f$/` count 2 in the group), "keeps the
   pencil's grain holes…" (compares fineliner and tape content) and the tape alpha test (`/G gs` ca values).

## Screenshots

None taken yet. The task needs `.shots/B7f/` (not created yet): one exported page per changed pen rendered with pdf.js
next to the engine canvas at 200 %, light and dark.

## Wind-down state

- **Step I was on:** step 3 of 9, "write centrelines and coarser simplification". The code is written and compiles
  (ESLint and `tsc` clean via `check-changed.sh -b 3e87139 -V` at 03:50 UTC; Prettier then flagged `centreline.ts`
  and `parity.ts`, which I formatted with `npx prettier --write` before the WIP commit). No test has run on it.
- **Done and verified:** the engine reading above; the before bench and the ε-only bench (tables above, exit 0 both).
- **Half done:** `paths.ts`, `content.ts`, `strokes.ts`, `parity.ts`, `centreline.ts` as described above, untested.
  Not started: `centreline.test.ts` and `parity.test.ts`, the `build.test.ts` updates, the budget module
  (`src/features/export/pdf/budget.ts`, one exported constant read by the bench and the `[PDF-2]` E2E row at
  `e2e/b7-pdf.spec.ts:1130-1138`), the after bench, the screenshots, the final checks, the gate, the ADR amendment.
- **Exact next command** (from the worktree):
  `. scripts/env.sh && timeout 1800 nice -n 10 npx vitest run src/features/export/pdf --maxWorkers=2`
  (after writing `src/features/export/pdf/centreline.test.ts` with the parity probe: fineliner widths 0.5–16 and
  highlighter widths 10–36 on words, letters, straight lines, sharp V and 60° corners, end hooks, diagonal and vertical
  swipes; print the max distance and the per-stroke time of `strokeCentreline`).
- **Queued or running commands cut off:** none. No heavy-queue ticket was taken. The last command,
  `check-changed.sh -V`, finished before the pause.
- **Temporary files of mine:** `/tmp/b7s-before` (a `git archive 3e87139` copy with a `node_modules` symlink; remove the
  symlink with `rm`, never follow it), `/tmp/b7s-bench-before.log`, `/tmp/b7s-bench-eps.log`. Delete them when B7f
  finishes.
