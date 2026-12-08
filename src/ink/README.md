# `src/ink/`

- **Purpose:** Pure TypeScript ink mathematics (`tsconfig.ink.json` — no DOM, no Node, no React): input samples, One Euro stabiliser, outline generation (vendored & adapted `perfect-freehand` in `ink/freehand/`), pen models (pencil shading and paper grain, tape included), shape recognition, geometry and hit-testing math, binary stroke codec v1, OKLCH dark-paper colour adaptation, and quantisation.
- **May import (`src/`):** `lib/pure` only.
- **Allowed npm packages:** none.
- **Owning tasks:** B1a; B1p adds the pencil and the tape (tools 5 and 6, `pencil.ts`); B12 adds `scribble.ts`.

Import everything from `@/ink` (the `index.ts` barrel). Deep imports are for this folder's own tests.
No module here keeps module-level mutable state, mints ids or reads a clock: callers pass the HLC
stamp, the audio reference and the sample pool.

## Module map

| File | What it does | Main consumers |
|---|---|---|
| `types.ts` | `StrokeData`, `StrokeStyle`, `SampleColumns`, `TOOL`, `SHAPE_KIND` and friends | everyone |
| `quant.ts` | The codec grid: positions 1/64 pt, time 1/4 ms, pressure /255, angles, nib 0.01°; `snap*` helpers | codec, builder, B3 |
| `sample.ts` | `PointerReading` → `Sample` (tilt to altitude/azimuth), pressure-source probe, pooled SoA buffers | B1b |
| `stabilizer.ts` | One Euro filter (`stepStabilizer`, `filterBatch`), stabiliser 0–100 → parameters | builder |
| `pens.ts` | Pen profiles (ballpoint, fountain, fineliner, highlighter, pencil, tape), half-widths (the pencil's pressure and tilt factors), nib angles, `canRender`, `isTapeRevealed`, `TAPE_REVEALED_ALPHA` | builder, B3, B3x, B7, B13 |
| `pencil.ts` | Pencil coverage (`pencilCoverage`), the page-anchored grain lattice (`toothAt`, `grainCell`), hole quads, cell ownership and settling (§ Pencil; the grain state is internal to the core) | core, B3x, B7 |
| `core.ts` | The incremental outline core shared by the builder and `outlineStroke`, the pencil's grain included (internal) | builder, outline |
| `freehand/outline.ts` | Adapted perfect-freehand 1.2.3 outline geometry (MIT; header lists every change) | core |
| `builder.ts` | `createOutlineBuilder`: wet ink (`push`, `peek`, `finish`) | B1b |
| `outline.ts` | `outlineStroke`, `strokeSpine`, `traceOutline` (`bodyOnly`), `outlineBounds`, `Outline.bodyContours`, `INK_ALGORITHM_VERSION` | B1b, B7, B13 |
| `hit.ts` | `strokeTouches` (eraser; body contours only), `lassoSelectsStroke` (SEL-1, 60 % of length), `strokeBounds` | B1b, B3 |
| `erase.ts` | `preciseErase` and `sliceStroke` (INK-5 precise eraser) | B1b, B3 |
| `transform.ts` | `bakeTransform`, `isSimilarity` (move, scale, rotate, mirror baked into samples) | B3 |
| `shapes/` | `recognizeShape` (hold-to-shape), `straightLine`, `shapeSamples` (returns `null` for a fit `isValidShape` rejects: keep the raw or previous stroke), `shapeVertices`, `SHAPE_CONFIG` | B1b, B3, B12 |
| `scribble.ts` | INK-6 scribble-to-erase: `isScribbleStroke` (path length, sharp alternating reversals in one window; loops never count), `findScribbleEraseTargets` (overlap, ink contact, and the shading, hatching and cross-hatching exceptions), `SCRIBBLE_CONFIG`, `SCRIBBLE_TOOLS` | B12 (`engine/gestures/scribbleFilter.ts`) |
| `codec/` | `encodeStroke` / `decodeStroke` (binary stroke record v1, ADR-0003 §3), varints | B1b, B7, B10, B13 |
| `color.ts` | Pen and highlighter palettes, dark-paper adaptation (`resolveInkColor`), contrast helpers | B1b, B7, B13 |
| `stroke.ts` | `assertValidStroke`, HLC/audio/shape validation, recording-id bytes | codec, builder, B2 |
| `detmath.ts` | Deterministic `detSin` / `detCos` (fdlibm kernels) so outlines match on every engine (internal) | core |

## Guarantees

- **E1: wet ink equals committed ink.** `finish().outline` is bit-identical to `outlineStroke(stroke)`
  for the stored stroke, for any chunking of `push` calls and any `peek` calls in between. Samples
  are snapped to the codec grid before they enter the core, so decoding a record and outlining it
  gives the same outline again. Committed outline points never move once emitted; `peek` stores
  nothing. The pencil's grain holes are part of the outline and obey E1 too (§ Pencil, finality).
  Tests: `builder.test.ts` (`[E1] …`), `outline.test.ts` (golden outlines), `pencil.test.ts`
  (`[E1] …`).
- **D3: a record the codec cannot read is never lost or rewritten.** `decodeStroke` is total: it
  never throws, bounds-checks before allocating, and returns `{ ok: false, reason }` for unknown
  versions, tools, flags, shape kinds or truncated input. There is no repair API; callers keep the
  bytes. Since B1p, `canRender` (and the codec) accept tools 1–6; a record with any other tool
  byte still fails to decode (`unknown-tool`, bytes untouched) and is never drawn or indexed.
  Tests: `codec/codec.test.ts` (`[D3] …`), `pencil.test.ts` (`[D3] …`).
- **Determinism.** The same stroke gives the same outline on every device: the outline path uses
  only IEEE-exact operations (`+ − × ÷`, `Math.sqrt`, `Math.fround`) and `detmath.ts` instead of
  `Math.sin`/`cos`, fixed iteration orders and grid-snapped inputs.
  `algorithmVersion` 1 is locked by `src/test/ink/outlineGolden.ts` (within 1e-9 pt), and the
  pencil and tape by `pencilGolden.ts` and `tapeGolden.ts`. The pencil grain uses integer hashes
  (`Math.imul`, shifts) and the same exact arithmetic.
- **Equivariance.** Outlining a rigidly moved stroke equals moving its outline, within the codec
  grid, the round-cap polygon chord and the outline's vertex decimation (`transform.test.ts`).
  **Exception (B1p): the pencil grain is page-anchored.** The pencil and tape body contours
  stay within the same bound; the holes of a moved pencil stroke are re-sampled from the lattice
  where it lands, so it shows a different but equally dense grain (`pencil.test.ts`,
  `[equivariance] …`; § Pencil).
- **Extreme transforms and times (B1a review R2-1, R2-2; B1p ruling P8).** `isSimilarity` is
  false when the matrix's scale is not finite (overflowing column lengths would otherwise pass
  any stretch). `bakeTransform` returns the input stroke unchanged (the same object) when any
  raw mapped coordinate (before `clampPosition`) is not finite, the f32 scaled width is not
  finite or not > 0, or a baked shape parameter is not finite; a finite baked shape outside
  ±2⁴⁴ keeps R1.6 (the shape is dropped, the samples are clamped). `shapeSamples` returns
  `null` when the raw duration (last `t` minus first) is not finite and spaces times as
  `(acc / perimeter) × duration`, so huge finite spans stay finite. Tests: `transform.test.ts`
  and `shapes/shapes.test.ts` (`[P8] …`).
- **Every valid shape can be drawn, sampled and encoded.** `isValidShape` (`stroke.ts`) accepts a
  fit only when its parameters are finite as f32, its sizes are ≥ 0 and every point it draws lies
  within ±`MAX_ABS_POSITION` (2⁴⁴ pt). The codec, `recognizeShape`, `straightLine`,
  `shapeVertices`, `shapeSamples` and `bakeTransform` all use it: the recognisers return `null`
  beyond the range, `shapeVertices` returns `[]` and `shapeSamples` returns `null` for an invalid
  fit, and `bakeTransform` drops a shape that baking makes invalid (the samples stay the truth).
  Tests: `shapes/shapes.test.ts` (`[R1] …`), `transform.test.ts` (`[R1] …`).

## Short strokes

A tap, a comma, an i-dot or a short flick must stay visible with every pen. Without a rule, a
fountain stroke a few points long vanishes: its start and end tapers (2–16 pt each) both act on
the whole stroke, so the radius stays near the minimum everywhere. The rule (`core.ts`,
`shortWeight`; `pens.ts`, `shortRange`):

- **Range.** Each pen has a short range `S`: fountain `max(2 × taper, 4 × width)` (both tapers
  fit, and the nib can sweep its full width), highlighter `width` (its chisel dot), ballpoint and
  fineliner 0 (they have no tapers, so a short stroke is already a capsule as wide as a tap).
- **Blend.** For a stroke of total spine length `L < S`, the weight `σ = 1 − L / S` blends each
  point from the tapered radius towards the tap's radius (`tapHalfWidth`), and the ends stay round
  (chiselled for the highlighter) while `σ > 0`. At `L = 0` the stroke is exactly the old tap; at
  `L = S` the rule is off. `σ` is continuous in `L`, so the outline grows smoothly as a stroke
  starts, with no 3 pt jump from a dot to a stroke.
- **Two points.** A tapering stroke with only two distinct points renders through the upstream
  perfect-freehand interpolation of two points into five (`twoPointView`), which our port had
  dropped; otherwise both points sit at taper 0 and the stroke is a sliver.
- **Wet ink.** While `L < S` (or a tapering stroke has fewer than 3 points) nothing is committed
  and `dirtyBounds()` is `full`, so the short wet stroke is redrawn whole. Taps and short strokes
  are cheap, and E1 (wet = committed, bit for bit) holds.

Tests: `short.test.ts` (C1a visible: area ≥ 0.7 × the tap over the length sweep; C1b continuous;
C1d taps unchanged bit for bit). The handwriting look wins over strict physical accuracy here: a
real broad nib also leaves a full-width mark on a short stop.

## Pencil (tool 5, B1p)

A round, untapered pen whose width and shading follow pressure and tilt. Shading and paper grain
are outline geometry: small reverse-wound hole quads inside the body, so the one nonzero fill
every renderer already uses shows paper through them at any zoom, in tiles, thumbnails and
export. No texture, no renderer change. Tests: `pencil.test.ts` unless named.

- **Width (`pens.ts`).** `penHalfWidth` = `half × wP(p) × wT(alt)`. `p` is the core's effective
  pressure, exactly as for tools 1–4 (measured; simulated from velocity for touch, mouse and a
  pen whose first readings are 0; 0.5 for `'none'`): no new pressure path. `alt` is the kept
  point's altitude (core plane `kalt`, π/2 without angle planes). `wP(p) = 0.65 + 0.35 × clamp(p)`
  is non-decreasing; `wT(alt) = 1 + 1.5 × τ²` with `τ = clamp(1 − alt / (π/3))` is 1 at 60° and
  above, non-increasing in altitude and at most `PENCIL_MAX_TILT_WIDEN` (2.5, flat on the page).
  `maxHalfWidth` is 2.5 × half, so `maxFootprintRadius`, `strokeBounds` and `dirtyBounds` stay
  conservative. The profile is B1a's default branch: smoothing 0.5, round caps, no taper,
  `endNoise` `min(3, 0.2 × width)`, short range 0 (a short pencil stroke is already a capsule).
- **Coverage (`pencil.ts`).** `pencilCoverage(p, alt) = 0.25 + 0.7 × clamp(p) × (1 − 0.5 × τ)`:
  the share of the lead's footprint that is graphite, from the floor 0.25 (a feather-light line
  never vanishes) to 0.95 at full pressure upright. Tilt lightens: the lead's side touches only
  the tooth's peaks. Non-decreasing in pressure and in altitude. In geometry it is the share of
  hole-eligible cells that stay solid. The rastered paper share is smaller, because holes exist
  only inside the ownership capsule and each covers a quarter of its cell: 8–13 % of a 3 pt line
  at the lowest coverage (measurements in `docs/notes/B1p.md`).
- **Paper tooth.** A square lattice in page pt, anchored at the page origin. The cell is
  `grainCell(width) = max(0.6, √(0.25 × maxHalfWidth))` of the width rounded to f32
  (`Math.fround`, as strokes store it; NaN, zero or negative input gives 0.6): 0.6 pt up to a
  width of about 1.15 pt, then `√(0.3125 × width)` (2.24 pt at 16 pt), so the holes per 100 pt,
  and the vertex budget, stay flat as the pencil widens. The width is fixed when the stroke
  starts, so E1 holds. Cell
  (ix, iy) has a tooth `toothAt(ix, iy)` in [0, 1), a hole-centre jitter of at most ±0.14 cell
  per axis (`grainJitter`) and a turn of k × π/16, k < 8 (`grainTurn`): murmur3's 32-bit
  finaliser over `Math.imul` of the cell indices and three fixed seeds. No per-stroke seed: the
  builder learns `createdAt` only at `finish`, and one fixed tooth keeps erase pieces, tile
  splits and zoom buckets equal. A frozen table pins the hash.
- **Holes.** A hole is a square of side `cell / 2` (a quarter of its cell), turned by its cell's
  turn and wound opposite to the body: negative shoelace in page coordinates, the body's
  positive (in y-up terms the hole is clockwise and the body counter-clockwise; on the y-down
  screen it is the other way round). Under nonzero fill a hole's winding cancels the body's, so
  the page shows through. Jitter plus the half-diagonal stay inside the cell (0.14 + 0.354 <
  0.5), so holes never overlap. The outline is the body contour, then one 4-vertex contour per
  hole (`bodyContours: 1`).
- **Ownership.** A cell is decided once per stroke, by the first kept segment, in order, whose
  capsule contains its jittered centre. The capsule radius at a point is
  `wP(p) × (half × wT(alt) − ρ / 0.65)`, where `ρ` (`grainClearance`) is the hole's
  half-diagonal plus 0.1 cell; a segment takes the smaller of its two ends. The cell is a hole
  when `toothAt ≥ coverage` (pressure and altitude interpolated along the segment) and the disc
  of radius ρ lies inside the traced body of the segment's local polygon (`holeFits`: nonzero
  winding at the centre, and the disc misses every midpoint–vertex–midpoint triangle, the only
  places where `traceOutline`'s quadratics leave the polygon). So every hole vertex lies strictly
  inside the body and holes never add ink outside it. The capsule scales with `wP` like the
  width, so the share of the body that can hold holes is the same at every pressure: pressure
  changes the shading only through coverage.
- **Finality and E1.** A segment's local polygon is built from the outline vertices of the kept
  points within `reach = capsule radius + 2ρ + width × smoothing` of its ends. Once that window
  ends at a point at least the tail window before the last one, and the point is committed, the
  segment settles (`settleGrain`, after each commit): its cells are decided from committed
  vertices and never change. Every `peek`, `current` and render decides the later segments fresh
  (`renderGrain`: from the render's side buffers when the window is final, otherwise from the
  assembled body) and rolls those decisions back. Both read only the kept points, so streaming
  equals batch bit for bit: `finish().outline` = `outlineStroke(stroke)`, holes included.
  `dirtyBounds` adds the bounds of every unsettled hole, before and after. A dot (one kept point,
  a 13-gon of radius r) owns the cells within `r × cos²(π/13) − ρ × wP / 0.65` of its centre.
- **Self-overlap.** The first pass over a cell decides it. Where the body overlaps itself
  (winding 2), a hole of the first pass leaves winding 1: graphite, which reads as darker
  graphite, like a pencil going over its own line (accepted, ruling P6). Strokes of one width
  share the lattice, so two overlapping light strokes have coincident holes and the overlap is
  not darker (backlog if users ask).
- **Hostile records.** Two bounds, both counted in segment order, so the wet and committed
  outlines stop at the same cell; past either the rest of the body is solid graphite. One stroke
  decides at most `PENCIL_GRAIN_MAX_CELLS` (2¹⁸) cells: hand-drawn pencil decides at most about
  800 per 100 pt, so only one continuous stroke of about 30,000 pt reaches it. One stroke visits
  at most `PENCIL_GRAIN_MAX_VISITS` (2²⁴) cells, the work bound (about 0.5 s on the server).
  Consecutive capsules overlap, so a segment revisits most of its neighbour's cells: held flat
  and pressed hard, a segment visits about 21 cells per point of width (measured with samples
  1.25 pt apart: 66 at 2.5 pt, 172 at 8 pt, 329 at 16 pt, 510 at 24 pt, 798 at 40 pt), so a
  record of the most samples (20,000) stays under the bound up to about 40 pt wide. A stroke
  scaled up by `bakeTransform` visits more per segment, so a very long one scaled several times
  can still reach it. No lattice loop runs without spending budget (B1p-fix): columns a
  segment's capsule cannot reach (at most four per segment) count against a second bound of
  2²⁴; a segment whose column range, or one column's row range, exceeds 2²⁴ cells, or whose
  lattice indices are not safe integers, spends the whole visit bound at once (walking would
  have spent it); a dot whose lattice box is wider or taller than 2¹⁸ cells is solid at once
  (walking would spend its bound in the box's first column, outside the disc). A pencil wider
  than `PENCIL_GRAIN_MAX_WIDTH_PT` (2²⁰ pt, about 370 m) has no grain, decided once from its f32
  width: there the smallest capsule holds over four times `PENCIL_GRAIN_MAX_CELLS` cells, so
  every wider stroke spent its whole budget on its first segment or dot, or hung (a 10³⁶ pt
  width put the lattice indices past 2⁵³, where `ix++` stands still). Positions are clamped to
  ±2⁴⁴ pt, so below the cap every lattice index is a safe integer. These bounds change only
  records that hung or spent the whole budget before (widths over 2²⁰ pt, segments spanning
  over 2²⁴ lattice columns or rows, about 3.75 × 10⁷ pt at 16 pt), plus, through the
  skipped-column bound, strokes of over 2²² segments (about 210 times `MAX_SAMPLES`, in memory
  only). No UI produces any of them: the algorithm version stays 1 and every golden is unchanged.
- **Equivariance exception (ruling P6).** The body contours move with the stroke within B1a's
  bound; the holes are re-sampled from the lattice where the stroke lands, so a moved pencil
  stroke shows a different grain of the same density (`[equivariance]`).
- **Monotone shading.** Mean coverage (filled raster over body raster) rises with pressure and
  with altitude in expectation over the stroke's placement on the lattice: `[monotone]` checks
  the mean over 8 lattice phases (tolerance 1e-3). One stroke at one position can dip slightly
  (worst −0.03 measured) because lattice rows enter the hole-eligible band as the stroke widens.
- **Ink fraction.** A hole covers a quarter of its cell and needs its clearance disc inside the
  body, so holes take at most half of any body's raster area (`[fraction]`, worst 0.153): taps,
  periods and i-dots stay visible. Tool 5 is in the C1 table (`short.test.ts`).
- **Tiles and erase.** A stroke's raster equals the union of its tile rasters (`[grain]`).
  `preciseErase` pieces keep every hole farther than
  `D = tailWindow + 4R + 2ρ + 0.5 × width + 2 × gap` from every cut (R = `maxFootprintRadius`).
- **Vertex budget.** At most 2,000 vertices per 100 pt at the lowest coverage, widths 0.5–16 pt
  (`[budget]`, worst 1,772). Counts per width and for `pencilShadingFixture()` are in
  `docs/notes/B1p.md`.
- **Rendering and export.** The full outline (body plus holes) is the exact vector form under
  `OUTLINE_FILL_RULE` (nonzero). `traceOutline(outline, sink, { bodyOnly: true })` traces only
  the first `bodyContours` contours: a flat-opacity approximation for exports that cap path
  counts. `strokeTouches` tests body contours only, so erasing over a hole still erases the
  stroke; `outlineBounds`, `strokeBounds`, the lasso, precise erase and `bakeTransform` are
  unchanged. `strokeSpine`, which `strokeBounds`, the lasso and precise erase read, takes its
  core from `spineCore`, built with `grain: false`: the holes never move the centreline, so
  these queries do no hole work (about 3× faster on `pencilShadingFixture()`). Callers pass
  role `'pen'` to `resolveInkColor` for tools 5 and 6; holes show the paper, so dark paper
  needs no new colour code.

| Constant | Value | Why |
|---|---|---|
| `PENCIL_PRESSURE_WIDTH_MIN` (`pens.ts`) | 0.65 | Width at zero pressure; a pencil point spreads less than a ballpoint (0.6–1), and coverage carries most of the pressure response |
| `PENCIL_TILT_ONSET` (`pens.ts`) | π/3 | The lead's side touches the paper once the pencil leans more than 30° from upright |
| `PENCIL_MAX_TILT_WIDEN` (`pens.ts`) | 2.5 | A lead flat on the page draws a broad shading stroke, while `maxFootprintRadius` stays modest |
| `PENCIL_SMOOTHING` (`pens.ts`) | 0.5 | perfect-freehand's default, as for the other round pens |
| `PENCIL_MIN_COVERAGE` | 0.25 | A feather-light line keeps a quarter of its hole-eligible cells solid, and each hole leaves three quarters of its cell graphite: it never vanishes |
| `PENCIL_MAX_COVERAGE` | 0.95 | Full pressure upright is nearly solid; a few specks of paper remain, as on real paper |
| `PENCIL_FULL_PRESSURE` | 1 | The effective pressure that reaches `PENCIL_MAX_COVERAGE` (the top of the scale) |
| `PENCIL_TILT_LIGHTEN` | 0.5 | A lead on its side lays graphite on the tooth's peaks only: at altitude 0 the pressure term halves |
| `PENCIL_GRAIN_CELL_PT` | 0.6 pt | The tooth pitch of narrow pencils: a 0.3 pt hole is 0.6 device px at zoom 1 (1 CSS px per pt) on a 2× iPad, so the grain reads as a tone and resolves into specks when zoomed in |
| `PENCIL_GRAIN_AREA_PT` | 0.25 pt | Cell growth `√(0.25 × maxHalfWidth)`: at most about 800 cells per 100 pt of the widest body at any width, inside the vertex budget |
| `PENCIL_GRAIN_HOLE_PT` | 0.3 pt | Hole side at the smallest cell, scaled with the cell: half a cell wide, a quarter of its area (ink fraction ≤ 1/2) |
| `PENCIL_GRAIN_JITTER` | 0.14 | Breaks up the grid; with the half-diagonal (0.354 cell) a hole stays inside its cell, so holes never overlap |
| `PENCIL_GRAIN_MARGIN` | 0.1 | Clearance beyond the half-diagonal (cells): holes stay off the body's edge, so the edge stays a clean line |
| `PENCIL_GRAIN_TURNS` | 8 | Hole rotations in π/16 steps over a square's quarter turn: no visible grid direction |
| `PENCIL_GRAIN_MAX_CELLS` | 2¹⁸ | Bounds the decided cells and the hole count of hostile records (about 30,000 pt of the widest body) |
| `PENCIL_GRAIN_MAX_VISITS` | 2²⁴ | Bounds the grain's work on hostile records (cells visited, and separately columns passed over); a record of 20,000 samples stays under it up to about 40 pt wide |
| `PENCIL_GRAIN_MAX_WIDTH_PT` | 2²⁰ pt | Widest pencil with grain (about 370 m, far above every preset): every wider stroke spent its whole grain budget on its first segment or dot anyway, and below it lattice indices stay safe integers |

## Tape (tool 6, B1p)

- **Geometry (`pens.ts`).** A constant half-width `fround(width) / 2` at every point: no
  pressure, tilt, taper or grain. Flat caps (the highlighter's `CapStyle`): a straight tape ends
  exactly at its spine ends and its corners reach 1.02 × half. Smoothing `TAPE_SMOOTHING` (0.5,
  perfect-freehand's default; the width is constant). A tap is the round dot of B1a's default
  pens. Tests: `tape.test.ts`.
- **Reveal is a colour convention.** A revealed strip is the tape colour with alpha
  `TAPE_REVEALED_ALPHA`, `'4D'` (77/255, about 30 %): `#RRGGBB4D`. `isTapeRevealed(stroke)` is
  true for tool 6 whose colour is `#RRGGBBAA` with alpha other than `FF`, in either case; a
  colour without alpha is opaque, and a malformed colour is not revealed. B3x and B7 share this
  one rule; `src/ink` keeps no tape state.
- **Contrast.** Obsidian ink over a revealed strip of any `ink.pen.*` colour, and seen through
  it, after `resolveInkColor`, is at least 5.60 : 1 on every paper (worst: Obsidian tape on the
  dark paper). The table is in `docs/notes/B1p.md`; `tape.test.ts` recomputes every row.

## Algorithm version (B1p ruling P1)

`INK_ALGORITHM_VERSION` stays 1 and `SUPPORTED_ALGORITHM_VERSIONS` stays `[1]`: tools 5 and 6
rendered nothing before B1p, and `outlineGolden.ts` proves tools 1–4 unchanged. No codec change
and no persisted field. Until the first deploy (H1) no user stroke exists, so the pencil and tape
constants may still be retuned (after B3x's or Q1's measurements) with re-frozen `pencilGolden.ts`
and `tapeGolden.ts` and no version bump. From H1 on, any output change of any tool needs version
2 (see the outline golden below). B1p-fix's grain bounds (the width cap and the lattice-loop
guards, § Pencil, Hostile records) change only records that hung or spent the whole grain
budget, which no UI produces, so they keep version 1 and every golden.

## Regenerating golden fixtures

- **Adaptive colour golden** (`src/test/ink/adaptiveGolden.ts`, 8,192 entries): generated from
  `docs/design/tools/contrast.py` and `docs/design/tokens.json` with Python 3.12 (standard library
  only). From the repo root:

  ```powershell
  python scripts/ink-adaptive-golden.py           # regenerate
  python scripts/ink-adaptive-golden.py --check   # exit 1 when the committed file is stale
  ```

- **Outline golden** (`src/test/ink/outlineGolden.ts`): `outlineStroke` of each
  `goldenStrokes()` entry in `src/test/ink/fixtures.ts`, written with 15 significant digits
  (`Number(v.toPrecision(15))`). It must not change for `algorithmVersion` 1. If an outline
  change is intended, add a new `algorithmVersion` (dispatch in `outlineStroke`), keep version 1
  reproducing the old golden, and generate a second golden for the new version with a temporary
  test that prints `JSON.stringify` of the rounded points per entry.
- **Pencil and tape goldens** (`src/test/ink/pencilGolden.ts`, `tapeGolden.ts`): `outlineStroke`
  of each `pencilGoldenStrokes()` and `tapeGoldenStrokes()` entry in `fixtures.ts`: the
  `goldenStrokes()` shapes (S-curve measured, simulated, dot) as a 6 pt pencil and a 12 pt tape,
  pencil fixtures (measured pressure, USB-C zero pressure, finger, strong tilt, tap) and a
  revealed tape strip. The tape and every pencil body are stored like the outline golden (15
  significant digits, checked within 1e-9 pt). Pencil holes are stored as their exact lattice
  cells plus a digest (`goldenDigest`: FNV-1a over the coordinates rounded to a 2⁻²⁰ pt grid),
  which keeps the file small. They freeze version 1 of tools 5 and 6: regenerate them only
  before H1 (ruling P1), with a temporary test that writes each file in the format its header
  describes.

## Benchmarks

`src/test/ink/ink.bench.ts` (not run by `ci`; Q1 owns the budgets of ADR-0002 §11):

```bash
. scripts/env.sh && npx vitest bench --run src/test/ink/ink.bench.ts
```

It runs once per Vitest project (node and jsdom); read the node run (`--project` does not match
in bench mode). Vitest warns that its module runner's export getters add overhead, so the numbers
are upper bounds. B1p adds the pencil and tape rows: push + peek per pointermove (pencil at 2.5
and 8 pt, tape at 12 pt, p50/p95/max printed), the pencil's `outlineStroke` at 100 and 1,000 pt
(vertex counts printed) and one whole stroke of each. The last measured numbers and their caveats
are in `docs/notes/B1a.md` (tools 1–4) and `docs/notes/B1p.md` (pencil and tape).
