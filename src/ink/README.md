# `src/ink/`

- **Purpose:** Pure TypeScript ink mathematics (`tsconfig.ink.json` — no DOM, no Node, no React): input samples, One Euro stabiliser, outline generation (vendored & adapted `perfect-freehand` in `ink/freehand/`), pen models, shape recognition, geometry and hit-testing math, binary stroke codec v1, OKLCH dark-paper colour adaptation, and quantisation.
- **May import (`src/`):** `lib/pure` only.
- **Allowed npm packages:** none.
- **Owning tasks:** B1a; B12 adds `scribble.ts`.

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
| `pens.ts` | Pen profiles (ballpoint, fountain, fineliner, highlighter), half-widths, nib angles, `canRender` | builder, B7, B13 |
| `core.ts` | The incremental outline core shared by the builder and `outlineStroke` (internal) | builder, outline |
| `freehand/outline.ts` | Adapted perfect-freehand 1.2.3 outline geometry (MIT; header lists every change) | core |
| `builder.ts` | `createOutlineBuilder`: wet ink (`push`, `peek`, `finish`) | B1b |
| `outline.ts` | `outlineStroke`, `strokeSpine`, `traceOutline`, `outlineBounds`, `INK_ALGORITHM_VERSION` | B1b, B7, B13 |
| `hit.ts` | `strokeTouches` (eraser), `lassoSelectsStroke` (SEL-1, 60 % of length), `strokeBounds` | B1b, B3 |
| `erase.ts` | `preciseErase` and `sliceStroke` (INK-5 precise eraser) | B1b, B3 |
| `transform.ts` | `bakeTransform`, `isSimilarity` (move, scale, rotate, mirror baked into samples) | B3 |
| `shapes/` | `recognizeShape` (hold-to-shape), `straightLine`, `shapeSamples` (returns `null` for a fit `isValidShape` rejects: keep the raw or previous stroke), `shapeVertices`, `SHAPE_CONFIG` | B1b, B3, B12 |
| `codec/` | `encodeStroke` / `decodeStroke` (binary stroke record v1, ADR-0003 §3), varints | B1b, B7, B10, B13 |
| `color.ts` | Pen and highlighter palettes, dark-paper adaptation (`resolveInkColor`), contrast helpers | B1b, B7, B13 |
| `stroke.ts` | `assertValidStroke`, HLC/audio/shape validation, recording-id bytes | codec, builder, B2 |
| `detmath.ts` | Deterministic `detSin` / `detCos` (fdlibm kernels) so outlines match on every engine (internal) | core |

## Guarantees

- **E1: wet ink equals committed ink.** `finish().outline` is bit-identical to `outlineStroke(stroke)`
  for the stored stroke, for any chunking of `push` calls and any `peek` calls in between. Samples
  are snapped to the codec grid before they enter the core, so decoding a record and outlining it
  gives the same outline again. Committed outline points never move once emitted; `peek` stores
  nothing. Tests: `builder.test.ts` (`[E1] …`), `outline.test.ts` (golden outlines).
- **D3: a record the codec cannot read is never lost or rewritten.** `decodeStroke` is total: it
  never throws, bounds-checks before allocating, and returns `{ ok: false, reason }` for unknown
  versions, tools, flags, shape kinds or truncated input. There is no repair API; callers keep the
  bytes. Tests: `codec/codec.test.ts` (`[D3] …`).
- **Determinism.** The same stroke gives the same outline on every device: the outline path uses
  only IEEE-exact operations (`+ − × ÷`, `Math.sqrt`, `Math.fround`) and `detmath.ts` instead of
  `Math.sin`/`cos`, fixed iteration orders and grid-snapped inputs.
  `algorithmVersion` 1 is locked by `src/test/ink/outlineGolden.ts` (within 1e-9 pt).
- **Equivariance.** Outlining a rigidly moved stroke equals moving its outline, within the codec
  grid, the round-cap polygon chord and the outline's vertex decimation (`transform.test.ts`).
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

## Benchmarks

`src/test/ink/ink.bench.ts` (not run by `ci`; Q1 owns the budgets of ADR-0002 §11):

```powershell
npx vitest bench --run src/test/ink/ink.bench.ts
```

It runs once per Vitest project (node and jsdom); read the node run. Vitest warns that its module
runner's export getters add overhead, so the numbers are upper bounds. The last measured numbers
and their caveats are in `docs/notes/B1a.md`.
