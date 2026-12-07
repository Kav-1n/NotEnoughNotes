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
| `quant.ts` | The codec grid: positions 1/32 pt, time 1/4 ms, pressure /255, angles, nib 0.01°; `snap*` helpers | codec, builder, B3 |
| `sample.ts` | `PointerReading` → `Sample` (tilt to altitude/azimuth), pressure-source probe, pooled SoA buffers | B1b |
| `stabilizer.ts` | One Euro filter (`stepStabilizer`, `filterBatch`), stabiliser 0–100 → parameters | builder |
| `pens.ts` | Pen profiles (ballpoint, fountain, fineliner, highlighter), half-widths, nib angles, `canRender` | builder, B7, B13 |
| `core.ts` | The incremental outline core shared by the builder and `outlineStroke` (internal) | builder, outline |
| `freehand/outline.ts` | Adapted perfect-freehand 1.2.3 outline geometry (MIT; header lists every change) | core |
| `builder.ts` | `createOutlineBuilder`: wet ink (`push`, `peek`, `finish`) | B1b |
| `outline.ts` | `outlineStroke`, `strokeSpine`, `traceOutline`, `outlineBounds`, `INK_ALGORITHM_VERSION` | B1b, B7, B13 |
| `hit.ts` | `strokeTouches` (eraser), `lassoSelectsStroke` (SEL-1, 60 % of length), `strokeBounds` | B1b, B3 |
| `erase.ts` | `preciseErase` and `sliceStroke` (INK-5 precise eraser) | B1b |
| `transform.ts` | `bakeTransform`, `isSimilarity` (move, scale, rotate, mirror baked into samples) | B3 |
| `shapes/` | `recognizeShape` (hold-to-shape), `straightLine`, `shapeSamples`, `shapeVertices`, `SHAPE_CONFIG` | B1b, B3, B12 |
| `codec/` | `encodeStroke` / `decodeStroke` (binary stroke record v1, ADR-0003 §6), varints | B2 storage, B10, B13 |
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
  grid and the round-cap polygon chord (`transform.test.ts`).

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
