# HF4a — No White Cuts Inside Pen Strokes (Outline Necks) (Hotfix)

Date: 2026-12-09 (UTC)
Branch: `Kav-1n/ipad-hotfix-4a` (based on `68f6943`)
Worktree: `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf4a-ink`
Model: Opus (build); Neon reviews.

## Outcome

The thin paper-coloured cuts across Kavin's Ballpoint line (iPad Air, 203 %, dpr 2) came from the shared outline
(`src/ink/freehand/outline.ts`, stepped by `src/ink/core.ts`). Wet and committed ink both draw that outline, so the cuts
showed while writing and after the lift. Five changes to the outline (Changes 9 to 13 in the file's header) remove them
in place, in algorithm v1. Stored samples are unchanged, so every stroke, old or new, re-renders without the cuts. No
golden or freeze fixture changed (see "Fixtures").

Headline numbers, all on synthetic Pencil input through the real builder and the app's nonzero fill at dpr 2:

- **Ballpoint and Fineliner at 1, 2 and 4 pt, full matrix (8640 cells):**
  - failing cells: 508 on `68f6943`, 31 on HF4a;
  - cells with a neck: 99, then 1;
  - narrowest section: 29 % of the width, then 49 % (at 400 %).
- **Kavin's setting** (Ballpoint 2 pt, 203 %): 36 of 360 cells fail on the base. On HF4a, 1 fails: two notches of 3 px
  in total, with no neck.
- **Other pens:** the Pencil body and the Highlighter have no necks. The Fountain goes from 54 cells with a neck to 17;
  none of those 17 is a cut across.
- **Fidelity:** clean writing changes by at most 1.94 % of its ink. The one exception is the 16 pt Highlighter's k at
  6.2 %, all of it ink added at a corner the old outline pinched. Dots keep their size exactly; ends do not move;
  corners stay within 0.3 pt.
- **Speed:** building costs 4.8 % more per sample.
- **Tests and E2E:**
  - two PDF export tests were updated to the new geometry (see "PDF export");
  - a new E2E spec checks the real input path at 203 % and 179 %, wet and committed. It passes on HF4a in Chromium and
    WebKit. It also passes on `68f6943`, so it is a guard and not the fail-first proof (see "E2E and shots");
  - shots of all five pens at 203 % and 179 % (WebKit, base against HF4a) show no paper cut across a stroke on either
    build. HF4a's lines are fuller and smoother. On stems drawn from whole-px input it shows small beads where the base
    had notches (see "E2E and shots" and "Residuals");
  - the one queued run (the seven specs that read stroke pixels or compare wet and committed ink, on three projects)
    gave 93 passed, 0 failed, 0 flaky and 45 skipped by the specs' project filters (see "Commands and results").

## The real cause

perfect-freehand (vendored, MIT) expects smoothed input whose points are about one radius apart. The app feeds it raw
Apple Pencil samples (240 Hz, after the 1€ stabiliser), which are:

- often a few hundredths of a point apart;
- noisy;
- on whole CSS pixels, which makes a staircase with 1/zoom pt steps (0.49 pt at 203 %).

Six mechanisms let a turn back shorter than the half-width reach the outline. There it either crosses the outline's two
sides, so that the nonzero fill cancels to 0 right across the stroke (the HF4 report's mechanism b′), or pinches the
stroke below half its width:

1. **Stale cap vector.** A corner cap rotated `per(prevV)`, the vector of the last _regular_ point. After another cap,
   or after a turn of nearly 90°, that vector could be off by up to 180°. Another cap comes from a zigzag, or a backtrack
   shorter than the width. The cap then swept round the wrong side and twisted the outline into a bowtie: an empty
   "neck" right across the stroke. This was the main cause at handwriting speed. Whole-px input turns by 90° at every
   staircase step, so caps follow caps.
2. **Reversals spread over several points.** Some hairpins and tremor apexes are tighter than the half-width but are
   made of points that each turn by less than 90°. These never counted as a corner, because the `nextDpr < 0` test is
   per point. The two sides crossed over without a cap (a swallowtail).
3. **The 60°–90° pinch.** A regular point (one turning less than 90°) offsets perpendicular to upstream's lerp of its
   two vectors, `next + (v − next) · cos θ`. Between 60° and 90° that lerp is up to 16 % short (0.87 at 60°, 0.84 at
   70°) and swings toward the next vector alone. At a right angle the side point therefore lands on the line of the
   incoming segment, and the edge cuts in toward the spine. Every step of a whole-px staircase is such a turn, so the
   line narrowed at each step.
4. **Skipped sides after a cap.** The first point after a cap kept a side only if it was farther than `minDistance`
   from the cap's end. A side could therefore jump across the stroke from the cap to a point a radius further on.
5. **Side spacing wider than the radius.** Upstream skips side points closer than `(width × smoothing)²`. For a light
   Ballpoint (radius 0.6 × width/2 at low pressure) that is larger than the radius². On a diagonal staircase one side
   then lagged a whole radius behind the other, and the section narrowed to 47 % of the width.
6. **Dense noisy vectors** make mechanisms 1 to 5 more frequent. When samples are closer together than the noise, each
   sample's vector is mostly noise. The HF4 report's fix B1 addressed this one by dropping input points closer than a
   fraction of the half-width. It was tried and dropped (see "Why not B1").

The other routes the task listed reach the outline only through these mechanisms:

- **WebKit samples out of order, duplicated, or with equal timestamps:** after the stabiliser these become a backtrack
  or a repeated point. `coreAdd` merges repeated positions, so a duplicate never makes a zero-length vector.
- **The per-side minimum distance:** this is mechanisms 4 and 5.

Speed matters less than the report's sweep suggested. Whole-px coordinates make a 90° staircase at any speed
(mechanisms 1 and 3), and tremor adds mechanism 2.

**What the evidence covers.** The unit harness measures each of these mechanisms exactly:

- the winding number at every point of the traced spine;
- a supersampled coverage field at dpr 2.

At device pixels in Chromium and WebKit, the synthetic E2E strokes on `68f6943` show the narrowing and the edge notches.
They do not show a complete white line across the stroke like Kavin's crops (see "E2E and shots"). The geometry that
cuts the stroke is established, and HF4a removes it. Which exact input produced the visible cuts on his iPad is for his
trace to confirm (see "What a real trace should confirm").

## Changes

`src/ink/freehand/outline.ts` (the header list "Changes (NotEnoughNotes task HF4a)"):

- **9.** A corner cap turns from this point's own vector (or from the reference vector of Change 11), and leaves `prevV`
  reversed, as the cap leaves the sides. Fixes mechanism 1.
- **10.** A regular point turning more than 60° (`nextDpr < 0.5`) offsets along the normalised bisector `v + next`.
  - **Why 60°:** that is where the lerp has already lost 13 % of the radius. Below 60° the lerp stays as upstream draws
    it, so smooth curves keep their exact v1 vertices.
  - **The division is safe:** `nextDpr ≥ 0` there, because sharper turns are caps, so `|v + next| ≥ √2`. The vectors
    are unit length because `coreAdd` merges repeated positions.
  - Fixes mechanism 3.
- **11.** A reversal within one radius is a corner.
  - `core.ts` passes a reference vector from this point back to the latest kept point at least one radius behind it
    (not before the last cap, `capI`). A next vector against it (`rv · next < 0`) draws a cap.
  - **Why one radius:** that is the scale at which a turn back makes the sides cross.
  - The search gallops back from `k − 1` and then bisects on `krun` (strictly increasing). It costs O(log n) per point
    on slow dense input.
  - It is bit-identical to the linear walk it replaced: hashes of every outline float match over 1 in 11 matrix cells
    for six pens.
  - Fixes mechanism 2.
- **12.** The first point after a cap always adds both sides. Fixes mechanism 4.
- **13.** `core.ts` passes the side spacing as `min((width × smoothing)², radius²)`, so a side never skips more than a
  radius. Fixes mechanism 5.
  - This does not apply to the Fountain and the Highlighter, whose radius follows the direction of each kept point.
    With dense noisy points that direction jumps from sample to sample, and upstream's wider spacing evens the jumps
    out.
  - With the radius spacing, the Fountain followed every thin sample and gained 43 cells with a neck where `68f6943`
    had none.

`src/ink/core.ts`: the reference-vector search (Change 11) and the side spacing (Change 13), in `stepPoint`, the single
caller of `stepOutlinePoint`. Nothing else in the pipeline changed. The only new constants are 60° (Change 10) and one
radius (Changes 11 and 13).

## Why not B1

The coordinator preferred the HF4 report's fix B1: drop or merge input points closer than a fraction of the local
half-width to the last kept point, in `push`, `peek` and `finish`. I built it: it dropped points closer than 0.5 × the
half-width, kept the last point, and left dots unchanged. It removed most necks, but it broke the precise eraser's
invariant (PRD INK-5, `src/ink/erase.test.ts`, "kept ink stays put outside the documented window"). A piece cut out of
a stroke must keep the original's half-widths and outline vertices within 1/128 pt, away from its new ends. Two
counterexamples from that property test:

- seed 2842, Ballpoint, stabiliser 1, width 0.5: a half-width moved by 0.0078 pt (more than 1/128) far from the cut;
- Highlighter, stabiliser 10, width 0.5: an outline vertex moved by 0.038 pt.

The cause is structural, not a matter of tuning. "Closer than X to the last kept point" is a greedy chain, so which
points survive depends on where the chain starts. A piece that starts at a different sample keeps a different chain all
the way along. Fixing that needs a decimation that does not depend on the start (for example lattice cells), which is
too big a change for a hotfix.

B1 was also not needed. Changes 9 to 13 work on the outline step itself and reach zero necks without dropping any input
(see "Measurements"). The report's B2 (a reversal within the radius is a corner) is Change 11.

## Measurements

**Harness:** `src/test/ink/neck.ts` and `neckCases.ts`. They are adapted from the HF4 report's `dotlib.ts`,
`beads.test.ts`, `measure.test.ts` and `replay-trace.test.ts`, in the report's `scratch/dotted/` folder.

Each cell is one 30 pt handwriting stroke (loops, stems and a crossing) built from its seed. Its points are rounded to
whole CSS px or kept fractional, with σ 0.05 pt noise either way. The stroke is fed to the real builder in 60 Hz batches
and filled with the app's nonzero rule at dpr 2. Per cell the harness counts:

- **necks:** cross-sections of the ink along the clean spine narrower than half the local nominal width. This is the HF4
  report's definition; a white cut across the line is a neck of ratio 0.
- **holes:** enclosed paper-coloured regions reaching more than 0.75 device px inside the ideal stroke.
- **cuts:** paper-coloured device pixels in the inner half of the ideal stroke and at least 1 device px inside its
  edge.

A cell fails with a neck, a hole or more than 2 cut pixels. The matrix (1440 cells per pen and width) crosses:

- zoom 1.27, 1.79, 2.03 and 4;
- fractional or whole px;
- 2.5, 10, 40, 80 and 160 pt/s;
- tremor 0, 0.1, 0.2 and 0.3 pt;
- 240, 120 and 60 Hz;
- stabiliser 0, 10 and 20.

**Ballpoint and Fineliner, full matrix (1440 cells each):**

| Pen, width | `68f6943` failing cells (zoom ≤ 2.03) | necks (cells) | min section | HF4a failing cells (zoom ≤ 2.03) | necks | min section |
| ---------- | ------------------------------------- | ------------- | ----------- | -------------------------------- | ----- | ----------- |
| Ballpoint 1 | 82 (18) | 27 | 0.29 | 0 (0) | 0 | 0.63 |
| Ballpoint 2 | 132 (81) | 38 | 0.29 | 10 (1) | 1 | 0.49 |
| Ballpoint 4 | 110 (76) | 20 | 0.31 | 3 (1) | 0 | 0.58 |
| Fineliner 1 | 38 (18) | 3 | 0.33 | 3 (2) | 0 | 0.64 |
| Fineliner 2 | 63 (31) | 3 | 0.38 | 9 (3) | 0 | 0.57 |
| Fineliner 4 | 83 (56) | 8 | 0.39 | 6 (2) | 0 | 0.67 |
| **Total** | **508 (280)** | **99** | | **31 (9)** | **1** | |

The 31 cells HF4a leaves are listed under "Residuals". At Kavin's settings (Ballpoint 2 pt, zoom 2.03) the base fails 36
of the 360 cells and HF4a fails 1 (seed 969: two notches of 3 px in total at a tremor apex, no neck). At that setting the base's necks
are pinches, with sections at 35 to 50 % of the width, mostly at 10 pt/s.

**Fountain 2.5 pt, full matrix:**

| Measure | `68f6943` | HF4a |
| --- | --- | --- |
| Cells with a neck | 54 | 17 |
| Necks | 63 | 20 |
| Minimum section | 0.20 | 0.36 |
| Cells with a hole | 20 | 10 |
| Failing cells | 124 | 50 |
| Cells with a neck at zoom ≤ 2.03 | 33 | 7 |

- **Worse than the base:** six cells have more necks than the base. Seeds 72, 412, 1299 and 1311 had none; seeds 1088
  and 1142 had one. Their sections are at 36 to 48 % of the direction-dependent nominal width, where the base had 46 to
  59 %. All are narrow pinches with no cut across.
- **Pockets:** eight cells have more enclosed pixels than the base (pockets of 1 to 2 px).
- **The CI test:** the default-subset test checks "never more necks than the base" on 47 cells.

**Pencil 2 pt body, full matrix:** no necks (minimum section 0.58). One cell has a pocket of 1 to 2 px where the end
cap meets a side (seed 1098, zoom 4). The grain is intentional and not measured.

**Highlighter 16 pt:** no necks on `68f6943` or HF4a in the 8 cells measured (every 186th cell, two per zoom). A 16 pt
stroke takes about 5 s per cell to measure, so the full matrix was not run. The chisel is not a disc sweep, so the cut
and hole measures, which assume a round nib, do not apply. The fidelity test below covers its corners.

**Direct cases** (`necks.test.ts`, second block): two inputs that turn back within the width, each on the pens where
`68f6943` left part of the traced spine bare:

- a lateral zigzag smaller than the half-width (0.2 pt forward and 0.3 pt across per sample, 10 pt/s, pressure 0.3,
  stabiliser 0), on the Ballpoint 1 and 2 pt and the Pencil 2 pt;
- a right angle followed by a 0.5 pt reversal, on the Ballpoint 1 and 4 pt.

Each case checks two things: every point of the traced spine keeps its half-radius disc inked, and `outlineStroke`
equals `finish()` (E1). On the same inputs `68f6943` cut no other pen. A clean backtrack, a staircase or a hairpin cut no
pen at all (they need the matrix's noise), so the matrix carries those.

**Fail-first:** I ran the new tests on `68f6943` in a `/tmp` copy with the new test files.

- `necks.test.ts` fails 13 of its 36 tests there:
  - the Ballpoint 1, 2 and 4 pt subsets (5 failing cells each);
  - the Fineliner 1, 2 and 4 pt subsets (2, 3 and 3 cells);
  - the Pencil body (1 cell);
  - the wet ink (3 prefixes);
  - all 5 direct cases, with bare spine points 306, 167 and 133 for the zigzag on the Ballpoint 1 and 2 pt and the
    Pencil, and 12 and 30 for the right angle on the Ballpoint 1 and 4 pt.
- The coverage, Fountain and Highlighter tests pass on the base. The Fountain test compares with the base by design.
- On HF4a all 36 tests pass, as do `src/ink/outline.test.ts` (15) and `hf4aFidelity.test.ts` (3). The fidelity test
  compares with the base by design, so it has no fail-first.

## Fidelity

`src/test/ink/hf4aFidelity.test.ts` builds a corpus of clean writing for the Ballpoint 2, Fineliner 2, Fountain 2.5 and
Highlighter 16:

- handwritten "Kavin" strokes with loops and crossings;
- taps and i-dot dabs;
- a right angle, a V and a straight line.

Each stroke goes through the real builder (240 Hz in 60 Hz batches, pressure 0.3 to 0.5, stabiliser 0). The test
compares it with its `68f6943` outline (`hf4aBaseOutlines.ts`) on the nonzero fill at 203 % and dpr 2:

| Check | Limit | Measured |
| --- | --- | --- |
| Device pixels inked in one outline and not the other, as a share of the base's ink | 5 % (the Highlighter's k: 7 %) | at most 1.94 % (Highlighter "Kavin" 3); 1.47 % or less for every other pen; the Highlighter's k 6.2 %, all of it added at the corner the old lerp pinched to about half the chisel |
| Dots and i-dots: area | within 2 % | 0.00 % for every pen |
| Right angle, V: the outer corner's reach | within 0.5 pt | the right angle's corner reaches 0.20 pt (Ballpoint), 0.25 pt (Fountain) and 0.29 pt (Fineliner) further out (fuller, from Change 10); the V apex at most 0.001 pt |
| Line and corner ends: the reach past each end | within 0.5 pt | 0.000 pt for every pen |

## PDF export

The PDF export draws the same outline, and HF4a changed two of its tests. I re-measured both; they are dependents of the
outline geometry, not behaviour changes in the export.

**1. `src/features/export/pdf/budget.test.ts`.** The bytes per stroke for the 100-stroke corpus:

| Pen | File bytes per stroke, `68f6943` → HF4a | Decoded content per stroke, `68f6943` → HF4a | Stroked centrelines / fills |
| --- | --- | --- | --- |
| Ballpoint 2 words | 409.0 → 437.2 (+6.9 %) | 1277.1 → 1388.9 (+8.8 %) | 0 / 100 both |
| Fountain 2.5 words | 372.3 → 407.1 (+9.4 %) | 1148.0 → 1278.3 (+11.4 %) | 0 / 100 both |
| Fineliner 1.5 words | 135.7 → 122.3 (−9.9 %) | 383.3 → 344.1 (−10.2 %) | 90 / 10 → 95 / 5 |
| Fineliner 2 words | 279.9 → 225.4 (−19.5 %) | 854.3 → 679.4 (−20.5 %) | 45 / 55 → 68 / 32 |
| Highlighter straight and wavy | unchanged (16.2 / 61.2; 110.4 / 285.8) | unchanged | 100 / 0 and 94 / 6 |
| Pencil 2 words | 407.1 → 438.3 (+7.7 %) | 1271.6 → 1392.9 (+9.5 %) | 0 / 100 both |

- **Why it changed:** caps at sharp reversals (Changes 9 and 11) and the closer side spacing (Change 13) add outline
  vertices, so the Ballpoint, Fountain and Pencil grew. The fuller corners (Change 10) let more Fineliner words pass
  the export's centreline check, so they are written as a stroked line, which is smaller.
- **What failed:** only the Fountain's decoded content went over the test's +10 % regression guard (1278.3 against 1265).
- **What I did:** I followed the test's documented procedure for a deliberate change: it "takes a new measurement". I
  re-measured all pens, so every guard stays at 110 % of what HF4a writes, and I updated the comment on the centreline
  counts.
- Every pen stays within PDF-2's `pdfSizeBudget`, which the same test checks.

**2. `src/features/export/pdf/centreline.test.ts`,** "keeps the filled outline where the engine chamfers a turn wider
than the bound allows". Change 10 offsets a right angle along the bisector, so the chamfer the test relied on is
smaller:

| Width | Chamfer before | Chamfer with HF4a | Limit | Result with HF4a |
| --- | --- | --- | --- | --- |
| 1.5 pt | 0.44 pt | 0.335 pt | 0.4 pt (the check) | the export now accepts the centreline |
| 3 pt | 0.86 pt | 0.473 pt | 0.5 pt (the bound) | no longer over the bound |
| 4 pt | 1.05 pt | 0.577 pt | 0.5 pt (the bound) | still a filled outline |

- The test now loops over 4 pt only.
- A new test checks that the 1.5 pt right angle exports as a centreline whose corner stays within the check.

## Performance

`src/ink/builder.perf.test.ts` is skipped unless `HF4A_PERF=1`. Its inputs:

- 10,000 samples of handwriting loops at zoom 2.03 with whole-px rounding;
- the Ballpoint, Fountain, Fineliner and Pencil, at stabiliser 0 and 10;
- three speeds: 2.5 pt/s at 240 Hz with 0.2 pt tremor, 40 pt/s at 240 Hz with 0.1 pt tremor, and 160 pt/s at 120 Hz.

It times `push` in pairs plus `finish`, and `push` plus `peek` on every sample of 400-sample strokes. I ran five rounds
each of base and head, interleaved, and took the minimum of rounds 3 to 5 per case (rounds 1 and 2 measured the earlier
linear search):

| Measure                        | `68f6943` | HF4a     | Change |
| ------------------------------ | --------- | -------- | ------ |
| `push` + `finish`, 24 cases    | 49.6 µs   | 53.2 µs  | +7.2 % |
| `push` + `peek`, 12 cases      | 126.6 µs  | 131.5 µs | +3.9 % |
| Total per sample, all 36 cases | 176.2 µs  | 184.7 µs | +4.8 % |

- **The total is within the +15 % budget.** The cost per sample on the iPad is for the real trace to confirm.
- **Single cases are noisy.** The server ran at load 25 to 31 on 16 cores, and the same case varied by 20 to 40 %
  between rounds. Per case, `push` ranged from −14.5 % to +34 % and `push` + `peek` from −10 % to +23 %.
- **The fast cases (160 pt/s) were over the budget per case** (`push` +0.4 to +32 %). At that speed the reference
  search ends at the first step, because the previous point is already a radius away. The added work per point is one
  square root and a few multiplications, so I attribute the spread to the noise above.
- **The search cannot grow with stroke length.** It costs O(log n) per point on slow dense input (it gallops back and
  bisects).

## Stored and cached data

No stored data changes and no migration is needed:

- Strokes store raw samples (the ADR-0003 codec). The codec and `INK_ALGORITHM_VERSION` (1) are untouched.
- Everything that draws or bounds a stroke rebuilds the outline from the samples, so old strokes redraw without the
  cuts on the next render. That covers the `Path2D` cache (`src/engine/render/path2dCache.ts`, outline fill at lines
  70-87), the wet layer (`src/engine/wet/wetLayer.ts:142-144`) and the tiles.
- The caches are per session and keyed by stroke; nothing cached survives a reload.
- `strokeBounds` is the spine's box inflated by 1.02 × the largest half-width. The new outline stays inside it: the
  changes move vertices only toward the spine, or along the bisector by at most one radius. Dirty regions and hit boxes
  therefore still cover the ink.
- The code that reads half-widths reads `halfWidth`, which HF4a does not change: `src/ink/erase.ts:168`,
  `src/features/export/pdf/centreline.ts:77` and `src/ink/scribble.ts:496`.

## Fixtures

- **Re-frozen:** none. `src/test/ink/outlineGolden.ts`, the pencil and tape goldens and every other freeze fixture pass
  unchanged. An earlier variant changed the outline golden; with the final side spacing of Change 13 those strokes'
  outlines are bit-identical, so I dropped the re-freeze.
- **New fixture:** `src/test/ink/hf4aBaseOutlines.ts`, the outlines of the fidelity strokes generated on `68f6943`
  (before HF4a) with the same builder calls the fidelity test makes. The test can therefore compare head with the base
  without checking out the base.
- **Re-measured values:** the PDF byte guards in `budget.test.ts` are measured values rather than fixtures. They are
  listed under "PDF export".

## ADR-0002 amendment (for the coordinator to apply)

In `docs/adr/0002-app-architecture-and-ink-engine.md` §5, the **Outline** bullet (line 223) ends "…and an
`algorithmVersion` so old strokes keep rendering identically after changes." Proposed replacement for that sentence:

> …and an `algorithmVersion` so old strokes keep rendering identically after changes. Exception (2026-12-09, HF4a):
> version 1 was corrected in place to remove white cuts across the stroke (the outline's sides crossed where the input
> turned back within the stroke's width). Stored samples did not change and no version was added; every v1 stroke
> re-renders from its samples without the cuts. On the fidelity corpus at most 2 % of a stroke's ink changed (6.2 % at
> one Highlighter corner that the old outline pinched); dots, ends and tapers stayed as they were, and right-angle
> corners became up to 0.3 pt fuller. See `docs/notes/HF4a.md`.

## Pens and tools

- **Ballpoint, Fineliner, Pencil body:** all of Changes 9 to 13.
- **Fountain, Highlighter:** Changes 9 to 12. The side spacing stays upstream's (Change 13 is skipped, see above).
- **Pencil grain:** unchanged. The grain holes are cut out of the body as before, and the body is measured without them.
- **Tape:** shares `createCore` and `stepPoint`, so it gets the same changes. Its golden is unchanged.
- **Shapes** (line, arrow, rectangle, ellipse, polygon) do not use the outline core and are unaffected.
- **PDF export:** draws the same outline (see "PDF export").

## E2E and shots

**Spec:** `e2e/hf4a-ink-necks.spec.ts` (chromium-landscape and webkit-landscape; other projects skip it).

What it does:

1. Opens a notebook, turns snapping off, and zooms with Ctrl+wheel to 203 % (and to 179 % in a second test).
2. Draws two Ballpoint strokes with timed pen PointerEvents through the real input path. Each event is stamped with
   its own time and dispatched at that pace.
   - **The zigzag:** the unit test's lateral zigzag, 30 pt long.
   - **The staircase:** a 30 pt line rising 0.3 pt per pt at 10 pt/s and 240 Hz, with σ 0.05 pt noise, rounded to
     whole CSS px (so with repeated samples).
3. Takes a screenshot before pointerup (wet) and after the commit.
4. Scans every interior column of device pixels across the stroke, leaving out 6 pt at each end. Each column must have:
   - a pixel over half ink;
   - no paper-coloured pixel between its inked rows;
   - at least half the median column ink.

**Results** (single-spec runs, `--workers=1`, port 5911):

- On HF4a: 2 of 2 tests pass in Chromium and 2 of 2 in WebKit.
- **On `68f6943` the spec also passes in both projects, so it is not a fail-first proof.**

There, these inputs leave the spine bare only in slivers much thinner than a device pixel, which the unit tests find by
winding number. The column scan shows the difference but stays above its thresholds:

| Stroke, WebKit, 203 % | `68f6943` | HF4a |
| --- | --- | --- |
| Zigzag: median ink per column (device px) | 5.74 | 7.49 (the union of the nib's discs, as drawn) |
| Staircase: thinnest column / median | 0.56 (13 columns under 0.7) | 0.68 (2 columns under 0.7) |

Chromium gives the same picture: zigzag 5.66 → 7.49, staircase 0.54 → 0.68. At 179 % the staircase's thinnest column is
0.63 on the base and 0.61 on HF4a. That ratio there follows the staircase's own steps rather than the outline.

I kept the spec as a guard on the real input path, wet and committed, at Kavin's zoom. Tightening its thresholds to the
measured gap would make it flaky.

**Shots:** `.shots/HF4a/` (gitignored), 184 files. Each shot is at device pixels 1:1 and has a `-x4.png`
nearest-neighbour crop.

**Ballpoint, from the spec (64 files):**
`<base|head>-<chromium|webkit>-landscape-<z203|z179>-<zigzag|staircase>-<wet|committed>.png`. I opened the 203 % ones:

- **Base zigzag:** a thinner line with a dotted, broken top edge and a blob at the start.
- **HF4a zigzag:** a uniform full-width line with a fine scalloped top edge.
- **Base staircase:** ragged, with sharp notches cutting into both edges at several steps.
- **HF4a staircase:** an even width with beaded edges (the round caps at the steps) and no notches.

**Every pen, WebKit (120 files):** `<base|head>-webkit-landscape-<pen>-<z203|z179>-<zigzag|staircase|kavin>-committed.png`
for the Ballpoint, Fountain, Fineliner, Pencil and Highlighter at their default widths, committed ink only.

- They come from a temporary copy of the spec in `/tmp` (not committed). It uses the same input path, snapping off and
  the same Ctrl+wheel zoom.
- Each pen draws three strokes: the zigzag, the staircase, and a handwritten "Kavin".
- "Kavin" uses the fidelity test's letter paths (the K 20 pt tall, the small letters 10 pt), sampled every 0.25 pt at
  240 Hz (60 pt/s). It adds σ 0.05 pt noise (seed 969), rounds to whole CSS px, and uses pressure 0.3 + 0.2 sin(i/9).
- The 10 tests (shots only) passed on each build.

I opened every pen's strokes on sheets at ×2 (both zooms, base and HF4a), and the Ballpoint's and the Fountain's "Kavin"
at ×3:

- **Ballpoint:**
  - the base's staircase and the stems of its "Kavin" (K, i, n) have sawtooth notches cutting into the line;
  - HF4a's are fuller and more even. On the vertical stems (whole-px input) it shows small beads, the round caps at the
    reversals, where the base had notches;
  - the zigzag is fuller on HF4a.
- **Fountain:**
  - the zigzag and the staircase are fuller and smoother on HF4a;
  - "Kavin" stays ragged on both builds: hairline spikes and notches on the base, beads and blobs on HF4a (the K's stem
    and the n's right stem);
  - the K's diagonal is smoother on HF4a. At 179 % both builds show spikes at the K and the n.
- **Fineliner:**
  - HF4a's zigzag is thicker and uniform, and its staircase smoother;
  - the stems of "Kavin" are notched on the base and beaded on HF4a.
- **Pencil:**
  - HF4a's zigzag is a clean rounded bar, where the base's has bumps, and the staircase is smoother;
  - the grain is there on both builds, as intended.
- **Highlighter (16 pt chisel):**
  - the zigzag is the same on both builds;
  - the base's staircase has a jagged edge (at 179 %, a sharp rectangle). HF4a's is rounder (at 179 %, a rounded
    blob with a small spike);
  - in "Kavin" the base draws sharp chisel blocks and HF4a rounder lobes. That is a visible change of shape on letters
    the size of the chisel, as the fidelity test's 6.2 % for the k predicted.

No shot shows paper cut across a stroke, on either build. In the Ballpoint set, the wet and committed shots are
pixel-identical in the scan, on both builds.

## What a real trace should confirm

No trace from Kavin's iPad was available: his two exports were empty, and the in-note export ships with HF6. The proofs
are therefore synthetic:

- real-size Pencil input: zoom, whole-CSS-px rounding, tremor, 240/120/60 Hz, stabiliser;
- through the real builder: `push` in 60 Hz batches, `peek`, `finish`;
- filled with the app's nonzero rule at dpr 2.

A real trace (HF6 export) should confirm:

1. **The input pattern.** Three things to read from the trace:
   - the spacing of consecutive samples at 203 %. Expected: many pairs closer than 0.1 pt at handwriting speed, and
     steps of one CSS px (0.49 pt) if WebKit reports whole CSS px;
   - how often consecutive samples turn back (a dot product of successive moves below 0), and by how much. Expected:
     under the 1 pt half-width;
   - whether coalesced samples arrive duplicated, out of order or with equal timestamps.
2. **The base reproduces the cuts.** Replayed through the unit harness, `68f6943` should show necks at the spots of the
   screenshot (sections under half the width, down to 0 where the cut is visible), and HF4a none. The numbers to
   compare are the neck count and the minimum section ratio per stroke. In this harness the base's minimum is 0.29 to
   0.31 for the Ballpoint; head's is 0.49 or more, and 0.63 or more at 203 % and below.
3. **The base shows the cuts at device pixels.** The same trace replayed through `e2e/hf4a-ink-necks.spec.ts`'s input
   path (or `hooks.trace.replay`) should show a paper-coloured column on `68f6943` at 203 %. If it does, that trace can
   replace the synthetic strokes and make the spec a fail-first proof.
4. **Light pressure.** Change 13 matters for the Ballpoint at low pressure (half-width 0.6 × width/2). The trace's
   pressure range shows how often that applies.
5. **Cost on the device.** Per-sample `push` and `peek` time on the iPad Air (A14 class). This server measured 1.3 to
   3.7 µs per sample for `push`, and 5.6 to 23.6 µs for `push` plus `peek`; the total grew by 4.8 %.
6. **Beads and Highlighter shapes.** Replayed on HF4a at Kavin's zoom, the trace shows two things:
   - whether his stems show the small beads that whole-px input gives in the shots;
   - whether his highlighting looks rounder than on the base.

## Residuals and open issues

1. **31 Ballpoint and Fineliner cells of 8640 still fail the strict per-cell bar** on the full matrix. The default
   subset in CI has none of them. 22 are at zoom 4 and 9 at zoom ≤ 2.03. All but two are slow (10 pt/s) with tremor
   0.1 to 0.3 pt:
   - 23 cells have notches of 3 to 12 device px (one to five regions) on the inner half of the line, at a tremor apex
     or a staircase corner. None goes across the stroke.
   - 7 cells have an enclosed pocket of 1 to 2 px, most where the end cap meets a side. These are seed 767 at 203 % for
     the Ballpoint 4 and Fineliner 4; seeds 1114, 1140, 1152 and 1323 at 400 %; and Ballpoint 2 seed 1320 at 400 %.
   - One cell has a section at 49 % of the width (Ballpoint 2, seed 1312: 400 %, whole px, 10 pt/s, 60 Hz, tremor
     0.1).

   For the Ballpoint 2 pt at 203 % (Kavin's setting), only seed 969 fails (two notches, 3 px in total; whole px,
   10 pt/s, tremor 0.3, 120 Hz, stabiliser 20). Follow-up: the end-cap
   pocket is the cap's arc crossing the last side point. A cap that starts from the last kept side point would close
   it.

2. **Fountain:** six cells have more necks than the base (see "Measurements"); none is a cut across. I measured two
   alternatives and neither was better: a Fountain-specific reference window (the widest half-width instead of the
   local one) gave 16 cells with a neck, and turning Change 11 off for the Fountain gave 26, against 17 for HF4a.
3. **No real trace yet,** and no synthetic E2E input that cuts the base visibly at device pixels (see "E2E and shots"
   and "What a real trace should confirm"). The E2E spec is a guard, not a fail-first proof.
4. **Shots not taken:**
   - Chromium and wet shots for the pens other than the Ballpoint;
   - Kavin's own width and pressure range.
5. **Beads on stems with whole-px input.** Where the input is whole CSS px plus noise, HF4a draws small beads along
   vertical stems (round caps at reversals under the half-width), where the base drew notches. The Fountain's "Kavin"
   stays ragged on both builds: spikes on the base, blobs on HF4a. Neither is a cut. A real trace shows whether
   Kavin's iPad gives that input (see "What a real trace should confirm"). Follow-up (unverified): smooth whole-px
   input before the outline.
6. **Highlighter shapes on small letters.** On letters the size of its 16 pt chisel, the Highlighter draws rounder
   lobes instead of sharp chisel blocks. Its k changes by 6.2 % of its ink, over the spec's 5 % bar; the fidelity test
   allows 7 % for that one stroke (see "Fidelity"). A real trace of his highlighting should confirm whether this is
   visible in use.
7. **PDF content** grows by 7 to 11 % for the Ballpoint, Fountain and Pencil (still within PDF-2's budget). The
   Fineliner shrinks by 10 to 20 %.
8. **Per-case performance noise** on this server (see "Performance").

## Files changed

| File | Change |
| --- | --- |
| `src/ink/freehand/outline.ts` | Changes 9 to 12, and the side spacing parameter of Change 13 (header list "Changes (NotEnoughNotes task HF4a)") |
| `src/ink/core.ts` | `stepPoint`: the reference-vector search (Change 11) and the side spacing (Change 13) |
| `src/test/ink/neck.ts` | Harness: coverage field, winding field, neck, hole and cut measures (adapted from the HF4 report's `dotlib.ts`) |
| `src/test/ink/neckCases.ts` | The matrix: seeded handwriting strokes, rounding, noise, rates, stabiliser |
| `src/test/ink/necks.test.ts` | Matrix subsets per pen, the wet ink, and the direct cases |
| `src/test/ink/hf4aFidelity.test.ts` | Fidelity against the base: ink, dots, corners, ends |
| `src/test/ink/hf4aBaseOutlines.ts` | Base outlines of the fidelity corpus (generated on `68f6943`) |
| `src/ink/builder.perf.test.ts` | Opt-in performance comparison (`HF4A_PERF=1`) |
| `src/features/export/pdf/budget.test.ts` | Re-measured bytes per stroke, and the comment on the centreline counts |
| `src/features/export/pdf/centreline.test.ts` | The right-angle chamfer test now uses 4 pt; new test for the 1.5 pt centreline |
| `e2e/hf4a-ink-necks.spec.ts` | E2E guard at 203 % and 179 %, wet and committed |
| `docs/notes/HF4a.md` | This note |

Commits on `Kav-1n/ipad-hotfix-4a`, after `68f6943`:

- `797c124` fix(ink): no white cuts inside pen strokes (HF4a)
- `81b5520` test(ink): HF4a neck matrix, fidelity and perf tests
- `acf1600` test(pdf): re-measure the PDF budget and the right-angle chamfer after HF4a
- `7d7db4a` test(e2e): HF4a guard, no paper inside strokes at 203 % and 179 %
- `bdfc1de` docs(hf4a): hand-off note
- `bb8783c` docs(hf4a): shots for every pen in the note
- the commit that adds the queued run's result to this note

## Commands and results

All in the worktree unless marked `/tmp`, each after `. scripts/env.sh`. The `/tmp` copies were rsynced (for the shots
of every pen, exported with `git archive`) from `68f6943` (base) or from the head.

- **Pre-review check:** `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh` (Prettier, ESLint
  `--cache`, incremental `tsc` for the four tsconfigs, `vitest related`). It passed at `81b5520` (`-V`). With the PDF
  test changes it passed in full: `vitest related` ran 2517 passed, 2 expected fail and 1 skipped (2520). At `7d7db4a`
  it passed again with `-V` (Prettier, ESLint, and `tsc` including `tsconfig.node.json`, which covers the E2E spec).
- **Related Vitest at `81b5520`, before the PDF test update** (`/tmp` head copy): 2514 passed and 2 failed, in 191
  files. The two failures were the PDF tests above; both pass on the base.
- **The two PDF tests:**
  `nice -n 10 npx vitest run src/features/export/pdf/budget.test.ts src/features/export/pdf/centreline.test.ts --maxWorkers=2`
  gives 31 passed (2 files).
- **The ink folder and the engine render tests:**
  `nice -n 10 npx vitest run src/ink src/engine/render src/test/ink --maxWorkers=2` gives 24 files passed and 1
  skipped, 392 tests passed and 1 skipped (the skipped one is the opt-in `builder.perf.test.ts`).
  `nice -n 10 npx vitest run src/engine/wet --maxWorkers=2` gives 4 passed (1 file).
- **`necks.test.ts`:** on `68f6943` (`/tmp`), 13 failed and 23 passed. On HF4a, 36 passed.
- **Fidelity printout** (`/tmp` copy of `hf4aFidelity.test.ts` with logging): the numbers under "Fidelity".
- **E2E, single spec** (`/tmp` copies, each with its own `npm run build:e2e`):
  `SHOTS=1 HF4A_BUILD=<base|head> E2E_PORT=5911 nice -n 10 npx playwright test e2e/hf4a-ink-necks.spec.ts --project=<chromium-landscape|webkit-landscape> --workers=1`
  gives 2 passed in each of the four runs (base and head, Chromium and WebKit).
- **Shots of every pen** (`/tmp` copies, each with its own `npm run build:e2e`, plus the temporary shots spec):
  `E2E_PORT=5911 HF4A_BUILD=<base|head> timeout 600 nice -n 10 npx playwright test e2e/hf4a-shots.spec.ts --project=webkit-landscape --workers=1`
  gives 10 passed on each build.
- **The one queued run:** ticket 175, log
  `/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/hf4a-ink-20261209-222531.log`.
  - Command (built with `ci-slot.sh -p 5911 -r <worktree> -c '…'`):
    `timeout 2700 dbus-run-session -- sh -c "npm run build:e2e && npx playwright test $(ls e2e/hf4a-ink-necks.spec.ts 2>/dev/null) e2e/hf2-ink-sharpness.spec.ts e2e/b3-ink.spec.ts e2e/editor-ink.spec.ts e2e/b3x-ink-extras.spec.ts e2e/b7-pdf.spec.ts e2e/b14p-present.spec.ts --project=chromium-landscape --project=webkit-landscape --project=webkit-portrait --workers=2"`.
  - The `$(ls …)` adds the new spec if it is in the worktree when the slot starts. It was committed before then.
  - Why these specs: they are the ones that compare wet and committed ink, or read stroke pixels. Found with
    `grep -l -E "wet|committed" e2e/*.spec.ts | xargs grep -l -E "decodePng|getImageData|screenshot\("`, plus the two
    ink specs `b3-ink` and `editor-ink`, and `b14p-present` (it reads canvas pixels).
  - Result: it ran in slot 2 from 22:57:46 to about 23:02:45 UTC, on `bb8783c`. That commit has the source of `bdfc1de`
    and only changes this note. `npm run build:e2e` passed. Playwright then ran 138 tests with 2 workers: **93 passed,
    0 failed, 0 flaky, 45 skipped** (4.9 min).
    - chromium-landscape: 45 passed, 1 skipped (the `@layout` export-sheet test);
    - webkit-landscape: 29 passed, 17 skipped (15 in `b7-pdf`, 2 in `editor-ink`);
    - webkit-portrait: 19 passed, 27 skipped (22 in `b7-pdf`, 3 in `editor-ink`, 2 in `hf4a-ink-necks`).

    Every skip is a spec's own project filter (`onlyOn` in `b7-pdf`, the project list in `editor-ink`; `hf4a-ink-necks`
    runs on the two landscape projects only). The HF4a spec passed all four of its runs (203 % and 179 %, Chromium and
    WebKit).
