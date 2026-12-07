# B1a: ink math (hand-off note)

- **Task:** B1a, the pure `src/ink/` module. **Author:** claude-opus-5-5 (high). **Date:** 2026-12-07.
- **Branch:** `Kav1n/b1a-ink-math`, from `5123c8a`, with `Kav1n/feat-notenoughnotes-ipad-app` merged in (B0t
  included). The final commit hash is in the `worker_done` message.

## 1. Outcome

All deliverables in `docs/task-specs/B1a.md` have landed, and every acceptance item is met (§10). The module covers
samples and the One Euro stabiliser, the vendored perfect-freehand outline (changes listed in §5), four pens, outlines
(batch and streaming, bit-identical), bounds, the eraser and lasso tests, the precise eraser, transform baking, the
shape recogniser, codec v1, quantisation and OKLCH adaptive colour. All of it is pure and deterministic: no DOM, no
Node, no clock, no ids, no randomness and no module-level mutable state. Each public name is exported from
`src/ink/index.ts`, except the geometry names, which are exported from `src/lib/pure/geometry.ts` and re-exported by
the index.

### Files changed (vs `5123c8a`)

| Area | Files |
|---|---|
| Ink module | `src/ink/{types,quant,detmath,sample,stabilizer,pens,core,outline,builder,stroke,hit,erase,transform,color,index}.ts`, `src/ink/freehand/outline.ts`, `src/ink/shapes/{index,config}.ts`, `src/ink/codec/{index,varint}.ts`, `src/ink/README.md` |
| Ink tests | `src/ink/{builder,color,erase,hit,index,outline,short,stroke,transform}.test.ts`, `src/ink/codec/codec.test.ts`, `src/ink/shapes/shapes.test.ts` |
| Shared fixtures | `src/test/ink/{fixtures,outlineGolden,shapeCorpus,adaptiveGolden,designTokens,raster}.ts`, `src/test/ink/ink.bench.ts` |
| Geometry | `src/lib/pure/geometry.ts`, `src/lib/pure/geometry.test.ts`, the owners line of `src/lib/pure/README.md` |
| Other | `scripts/ink-adaptive-golden.py`, `THIRD_PARTY_LICENSES.md` (intro sentence and new §4 "Vendored Source") |

## 2. Public API (`@/ink`)

Consumer key: **B1b** engine core (wet ink, tiles, rbush, router), **B3** tools (eraser, lasso, transforms, shapes),
**B7** export, **B10** print and plain rendering, **B12** scribble and input thresholds, **B13** Welcome seed strokes.

| Module | Exports | Purpose | Consumers |
|---|---|---|---|
| `lib/pure/geometry` (re-exported) | `Point`, `Rect`, `Matrix`, `Unsubscribe`, `IDENTITY`, `applyMatrix`, `multiplyMatrix`, `invertMatrix`, `determinant`, `fromPoints`, `union`, `inflate`, `intersects`, `containsPoint` | Shared 2D maths; `Matrix` is `[a, b, c, d, e, f]` (canvas order) | all |
| `types` | `StrokeData`, `StrokeStyle`, `SampleColumns`, `ShapeFit`, `ShapeKind`, `SHAPE_KIND`, `AudioRef`, `HlcStamp`, `PressureMode`, `ToolCode`, `TOOL` | The stroke model (ADR-0003) | B1b, B3, B7, B10, B12, B13 |
| `quant` | `POS_SCALE`, `TIME_SCALE`, `MAX_ABS_POSITION(_CODE)`, `NIB_AUTO_CODE`, `HALF_PI`, `TWO_PI`, `quant*`/`dequant*` (pos, time, pressure, altitude, angle, nib), `snapPos`, `snapNib`, `clampPosition`, `isColorHex` | The codec grid; snapping keeps live ink equal to stored ink (E1) | B1b, B3 |
| `sample` | `PointerReading`, `PointerType`, `Sample`, `SampleBuffer`, `SamplePool`, `createSamplePool`, `reserveSample`, `toSample`, `tiltToSpherical`, `pressureSource`, `PressureSource`, `PRESSURE_PROBE_READINGS` | Pointer readings to samples, a pooled buffer and the pressure probe (touch and mouse are simulated; a pen whose first 3 readings all have pressure 0 is simulated, as with the USB-C Pencil) | B1b |
| `stabilizer` | `stabilizerParams`, `stepStabilizer`, `filterBatch`, `createStabilizerState`, `StabilizerParams`, `StabilizerState`, `MIN_DT_MS` | 2D One Euro, one speed-magnitude cutoff | B1b (via builder) |
| `pens` | `penProfile`, `PenProfile`, `CapStyle`, `penHalfWidth`, `maxHalfWidth`, `maxFootprintRadius`, `nibAngleFor`, `calligraphyToPageRadians`, `canRender`, `MIN_RADIUS`, `AUTO_NIB_TAU_MS`, `AUTO_NIB_MIN_WEIGHT`, `FOUNTAIN_DEFAULT_NIB_DEG`, `HIGHLIGHTER_DEFAULT_NIB_DEG` | Per-pen width models; `canRender` gates tool codes 5 and 6 (P1) | B1b, B3, B7 |
| `stroke` | `assertValidStroke`, `isValidShape`, `isValidAudio`, `isValidHlc`, `isRecordingId`, `MAX_SAMPLES`, `MAX_AUDIO_OFFSET_MS`, `MAX_HLC_MS`, `MAX_HLC_COUNTER` | Validation shared by the codec and the builder | B1b, B3, B13 |
| `outline` | `outlineStroke`, `traceOutline`, `PathSink`, `outlineBounds`, `strokeSpine`, `StrokeSpine`, `Outline`, `OUTLINE_FILL_RULE` (`'nonzero'`), `INK_ALGORITHM_VERSION`, `SUPPORTED_ALGORITHM_VERSIONS` | Batch outline, which equals the streaming one bit for bit; `traceOutline` feeds Canvas2D, Path2D or PDF | B1b, B7, B10 |
| `builder` | `createOutlineBuilder`, `OutlineBuilder`, `OutlineBuilderOptions`, `FinishOptions`, `FinishedStroke` | Streaming wet ink: `push`, `peek` (predicted, never committed), `dirtyBounds`, `finish` | B1b |
| `hit` | `strokeBounds`, `strokeTouches`, `lassoSelectsStroke`, `lassoAreaFraction`, `pointInPolygon`, `LASSO_LENGTH_FRACTION` (0.6), `LASSO_MIN_SAMPLES` (5) | Bounds, the stroke eraser, the SEL-1 lasso (strokes by length, objects by area) | B1b, B3 |
| `erase` | `preciseErase`, `sliceStroke`, `SampleRange`, `ERASE_MIN_STEPS`, `ERASE_CUT_STEPS` | INK-5 precise eraser; `sliceStroke` is also B1b's split above 20,000 samples | B1b, B3 |
| `transform` | `bakeTransform`, `BakeOptions`, `isSimilarity`, `SIMILARITY_TOLERANCE` | Bakes a matrix into the samples; width scales by √\|det\| | B3 |
| `shapes` | `recognizeShape`, `RecognizeOptions`, `straightLine`, `snapAngle`, `shapeSamples`, `shapeVertices`, `PointColumns`, `SHAPE_CONFIG`, `ShapeConfig` | SHP-1/2 recogniser and the shape-to-samples conversion | B3, B12 |
| `codec` | `encodeStroke`, `decodeStroke`, `DecodeResult`, `DecodeFailure`, `CODEC_VERSION`, `HEADER_BYTES`, `CODEC_FLAG` | Codec v1 (ADR-0003 §3); decode is total and never throws | B1b, B7, B10, B13 |
| `color` | `resolveInkColor`, `resolvePenInk`, `resolveHighlighterInk`, `adaptCustomInk`, `highlighterComposite`, `HighlighterCompositeSpec`, `HighlighterBlend`, `splitInkHex`, `srgbToOklch`, `oklchToHexClamped`, `contrastRatio`, `relativeLuminance`, `PEN_PALETTE`, `HIGHLIGHTER_PALETTE`, `OKABE_ITO_PALETTE`, `ADAPTIVE_RULE`, `DEFAULT_DARK_PAPER`, the rule constants (`CHROMATIC_LIFT*`, `CONTRAST_LOOP_*`, `GAMUT_*`, `HIGHLIGHTER_*`, `NEUTRAL_*`), `InkRole`, `PaperMode`, `PenSwatch`, `HighlighterSwatch`, `OkabeItoSwatch` | INK-4 adaptive ink, a TypeScript port of `contrast.py` | B1b, B3 (pickers), B7, B10 |

`src/ink/index.test.ts` checks that every runtime name above is exported; `tsc` checks the types.

## 3. Constants and rationale

| Constant | Value | Why |
|---|---|---|
| Stabiliser mapping | 0 = identity; s > 0: `minCutoff = 60/s` Hz, `beta = 2/s`, `dCutoff = 1` Hz | Monotone in s; 60 Hz at 1 is invisible and 0.6 Hz at 100 is heavy. `beta` scales the same way so fast strokes keep up. `dCutoff` 1 Hz is the paper's default. |
| `MIN_DT_MS` | 0.25 | Shared, reversed or sub-grid timestamps count as one ink clock tick (1/4 ms). A denormal dt used to produce NaN (fixed in `ffe9f77`). |
| Simulated pressure | start 0.5, slow 0.65, drop 0.3, full speed 0.5 pt/ms, τ 20 ms | Starts at the INK-1 0.5. Slow writing goes to 0.65 and fast writing to 0.35, which gives ballpoint-like thinning. τ 20 ms (about 5 samples at 240 Hz) avoids flicker. |
| Freehand smoothing | 0.35 fountain, 0.5 others | The fountain needs a crisper edge. |
| Fountain taper | 2 × width, clamped to 2–16 pt | A visible taper that does not eat short strokes. |
| End noise (`endNoise`) | min(3, 0.2 × width) pt | Hides the pen-up hook. |
| Tail window | max(end noise, end taper) along the stroke | Points beyond it from the live end are final (E1 prefix stability). |
| Half-widths | ballpoint w/2 × (0.6 + 0.4p); fountain w/2 × (0.35 + 0.65\|sin θ\|)(0.7 + 0.3p); fineliner w/2; highlighter chisel w/2 \|sin\| + w/6 \|cos\| | Each pen has its own profile (INK-1). |
| Footprint | 1.02 × the largest half-width | Covers cap and dot chord polygons. |
| `AUTO_NIB_TAU_MS` | 30 | The auto nib follows the barrel within about 4 events and ignores tremor. Smoothing runs in doubled-angle space, weighted by tilt, with no fixed prior. |
| Nib defaults | fountain 45°, highlighter 90° | Classic italic and chisel. |
| Lasso | 60% of spine length; under 5 samples or zero length, any spine point inside | SEL-1 as amended. |
| Shapes | `src/ink/shapes/config.ts`, where every constant has its source | ShortStraw (W 3, 0.95, diagonal/40); ellipse error 0.06; polygon error 0.05; `ellipseTieFactor` 0.6; circle ry/rx > 0.9 (ADR-0002 §7); square > 0.9 (by analogy; no doc gives one); rectangle corners within 20°, axis snap 10°. |

### Shape accuracy (seeded corpus, `src/test/ink/shapeCorpus.ts`, seed `0xb1a`, 50 strokes per kind)

| Kind | DEFAULT noise | NOISY |
|---|---|---|
| line | 50/50 | 49/50 |
| polyline | 50/50 | 26/50 |
| triangle | 50/50 | 50/50 |
| rectangle | 50/50 | 49/50 |
| square | 50/50 | 49/50 |
| ellipse | 50/50 | 50/50 |
| circle | 50/50 | 49/50 |
| quadrilateral | 49/50 | 49/50 |
| pentagon | 50/50 | 50/50 |
| hexagon | 50/50 | 49/50 |
| heptagon | 50/50 | 47/50 |
| octagon | 32/50 | 42/50 |
| scribble (must be `null`) | 50/50 | 50/50 |
| open curve (must not be a polygon) | 50/50 | 50/50 |

- **Polygon false-positive rate** (circles and ellipses read as polygons): 0% on DEFAULT and 1% on NOISY.
- **NOISY square rule:** 47 of 49 squares were called squares. **NOISY circle rule:** 48 of 49 circles were called
  circles.
- **Tie sweep** (octagon accuracy and polygon FP rate on DEFAULT):

| `ellipseTieFactor` | Octagons | FP rate |
|---|---|---|
| 0.6 | 32 | 1% |
| 0.7 | 38 | 3% |
| 0.8 | 40 | 5% |
| 0.9 | 44 | 6% |

  I kept 0.6. A circle drawn as an octagon is a worse failure than an octagon drawn as a circle.
- The test pins these counts (`EXPECTED_DEFAULT` and `EXPECTED_NOISY` in `shapes.test.ts`), so the numbers reproduce.

## 4. Guarantees and how they are tested

- **E1** (`builder.test.ts`): streaming equals batch across random settings and chunkings. `finish()` with random
  `peek` calls equals `outlineStroke(decodeStroke(encodeStroke(s)))` bit for bit. `peek` mutates nothing. The prefix
  beyond the tail window never changes. `dirtyBounds` covers every changed traced quadratic segment, including the
  peeked tail, with no padding (review fix 3).
- **D3** (`codec.test.ts`): decode is total. Every malformed case in the spec returns `{ ok: false }` and does not
  throw or mutate its input, including truncation at every byte, overlong varints, huge counts (checked before
  allocation), reserved and conflicting flags, and unknown tools and versions.
- **Determinism:** trigonometry goes through `detmath.ts` (`detSin`/`detCos`, built only from IEEE-exact operations),
  so outlines are bit-identical on every engine.
- **Equivariance** (`transform.test.ts`): random strokes of every pen and random rigid motions, reflections included.
  The test checks that the boundary Hausdorff distance between `outlineStroke(bakeTransform(s, m))` and
  `m · outlineStroke(s)` is at most √2/32 + R·π/256 + R·(1 − cos(π/13)) + width·smoothing, where R is the footprint
  radius.
  - √2/32 covers the input and output position snaps.
  - R·π/256 is the effect on width of a half step in angle.
  - R·(1 − cos(π/13)) is the sagitta of the 13-gon chord for caps and dots. The spec named only the first two terms;
    I added this third one (deviation 12).
  - width·smoothing (review fix 5) is the vertex decimation: the vendored outline skips an offset vertex when
    `dlx² + dly² <= minDistance` against the last kept one, and `minDistance = (width × smoothing)²` (`core.ts`). A
    moved copy can keep a vertex the original skips, and every skipped vertex lies within √minDistance =
    width·smoothing of a kept one. Regression: a property test at seed `0x20261207` (width 0.25, sub-point steps,
    every pen, 1,000 runs) asserts the new bound. The reviewer's case (0.071 pt against the old 0.049 bound) came
    from the pre-fix short-stroke paths (the dot fallback and flat caps). After those fixes, searches (3,000 runs, widths 0.25 to 2, step
    scales 0.02 to 3) found no case above the old bound. The term stays because it is a proven upper bound.
  - The measured maximum is 0.5 × the bound over 2,000 runs; the worst cases are fineliner dots.
- **INK-5 precise eraser** (`erase.test.ts`, the documented window): pieces store the filtered spine (stabiliser 0)
  and the effective pressure. Positions and pressure are therefore kept exactly. Half-widths and outline vertices
  match within 1/128 pt outside a window at each new end. The window is:
  - the first 2 samples after a new start;
  - spine length under W + 2R from a new end, where W is the tail window and R the footprint radius;
  - for the auto-nib fountain, the first 10 τ (300 ms) after a new start, while the nib smoothing restarts.

  Probe results (300 runs): 108 pieces, spine and half-width error 0, worst vertex 0.00093 pt, 1,162 of 4,462
  vertices checked. Pieces are never zero length. Audio offsets advance by the start time of each piece.
- **SEL-1:** both sides of 60% and of 5 samples; dense-outside versus sparse-inside judged by length; a lasso drawn
  twice round; area fraction against a dense grid.
  - **New:** `lassoSelectsStroke` now has an exact bounding-box reject (`47df018`). The spine always lies in the box
    of the snapped raw samples, because the stabiliser output is a convex step and snapping is monotone.
  - A property test checks the result against a reference without the reject (300 runs). It uses grid coordinates:
    at denormal scale the floating winding test itself misjudges points outside the box, and there the reject is
    the right answer.
- **Invariants:** no NaN or infinity for arbitrary finite input; the outline lies inside `strokeBounds`; the filtered
  spine lies inside the raw bounding box.
- **INK-1 to INK-4, SHP-1/2 and colour:** as listed in the spec. The colour checks:
  - The F11 parity test compares the palettes with `INK_TOKENS`.
  - All 8,192 golden entries and the §2.5 worked examples pass.
  - Custom pens reach ≥ 4.5:1 on `#222129` and `#000000` outside the white-out domain.
  - Hue is kept within 8° when the output chroma is ≥ 0.03. Neutrals get the 290° cast by design.
  - **Curated LUT pairs below 4.5:1: none.**

## 5. Vendored perfect-freehand

- `src/ink/freehand/outline.ts` is vendored from perfect-freehand 1.2.3 (MIT, gitHead
  `f56f097e0e211fffa1601b93883e4d9f9dccf122`). It carries the MIT header, the provenance and an 8-item change list in
  its header (lines 33–51). In short: streaming per-point steps, external half-widths per pen, deterministic
  trigonometry, the codec grid, and no allocation per point.
- It imports nothing.
- `THIRD_PARTY_LICENSES.md` §4 lists it.
- Coverage: 100% lines and 100% branches.

## 6. Codec v1 (ADR-0003 §3; spec §6)

**Layout:**
- A 24-byte little-endian header. Flags use bits 0–6; reserved bits fail decoding.
- Optional audio: 12 + 4 bytes.
- Optional shape: kind as u8, n as u8, then n × f32.
- A varuint sample count.
- Sample planes:
  - x and y as zigzag varint deltas on the 1/64 pt grid;
  - dt on the 1/4 ms grid;
  - byte planes for pressure, altitude and azimuth, and twist. Azimuth and twist deltas wrap.

**Properties:**
- Encoding is canonical: `encode(decode(b)) = b`.
- Error bounds: ≤ 1/128 pt, ≤ 1/8 ms, pressure ≤ 1/510, angles ≤ half a step.

**Golden vectors** (`codec.test.ts`): the minimal record, each flag on its own, shape kinds 1–6, and every flag
together.

**Bytes per sample on realistic input:** 6.37 B/sample, header included. The input was 240 Hz cursive at about
150 pt/s with pressure and tilt, no twist: 40 strokes per pen, 7,140 samples per pen, 45,508 B. ADR-0003 §3 expects
5–8.

## 7. Outline size (input to B7's PDF-2 size budget)

The same realistic input gives these outline vertices per stroke (about 178 samples per stroke):

| Pen | Vertices per stroke | Vertices per sample |
|---|---|---|
| ballpoint | 271 | 1.52 |
| fountain | 285 | 1.59 |
| fineliner | 270 | 1.51 |
| highlighter | 236 | 1.32 |

The golden strokes give:
- tools 1 and 3: 90 vertices;
- tool 2: 49 vertices;
- tool 4: 50 or 51 vertices;
- dots: 13 vertices (12 for the chisel).

## 8. Golden fixtures

- **Adaptive colour:** `python scripts/ink-adaptive-golden.py` regenerates `src/test/ink/adaptiveGolden.ts`. Run it
  with `--check` to verify instead.
  - It uses Python 3.12 and imports `docs/design/tools/contrast.py`.
  - It generates 8,192 entries with no exceptions; `--check` passes.
- **Outlines:** `src/test/ink/outlineGolden.ts` locks `algorithmVersion` 1, within 1e-9 pt, for fixed strokes per pen
  (`goldenStrokes()`). It stores 15 significant digits.
  - `src/ink/README.md` gives the regeneration and new-version procedure. A change to the outline maths needs a new
    `algorithmVersion`, not a regenerated golden.

## 9. Benchmarks

**Command** (verified): `npx vitest bench --run src/test/ink/ink.bench.ts`. It runs once per Vitest project; the
node run is the reference. `--project node` does not match in bench mode ("No projects matched the filter"). The
benches are not part of `ci`.

**Machine:** Windows 11, Intel Core i7-1355U (laptop, 10 cores), Node 26.14.0, Vitest 5.1.2.

**Caveats:**
- The machine was shared and heavily loaded: other projects ran Playwright and Vitest, and the CPU was at 77–100%.
- Vitest warns that its module runner's export getters add overhead in these benches, so every number is an upper
  bound. Removing that overhead needs root config changes, which this task may not make.
- The hit-testing rows are brute force over all 3,000 strokes, with no spatial index. B1b adds rbush.

Results from the node project, final commit (the jsdom run was 1.2–2.5× slower):

| Bench | Result | ADR-0002 §11 budget |
|---|---|---|
| Builder push + peek per pointermove (2 coalesced and 2 predicted readings, 480-sample strokes, 4 pens, n = 19,200) | p50 0.010 ms, **p95 0.023 ms**, max 5.0 ms | JS per pointermove ≤ 4 ms p95: **met** with a wide margin |
| One whole fountain stroke: 240 moves, then `finish` | mean 5.7 ms, p99 13.8 ms | n/a |
| `outlineStroke`, 120-sample stroke | ballpoint 0.22, fountain 0.29, fineliner 0.37, highlighter 0.47 ms mean | Feeds open-to-first-page ≤ 500 ms (B1b measures it) |
| `strokeTouches`: one eraser move against 3,000 outlines | mean 3.4 ms, p99 7.0 ms | Within one 120 Hz event even without an index |
| `lassoSelectsStroke` against 3,000 strokes | mean 276 ms, min 149 ms (772 ms before the box reject) | No budget. Needs rbush and cached spines (§13) |
| `decodeStroke` + `outlineStroke`, 1,000 strokes | mean 269 ms, min 183 ms | Open-to-first-page ≤ 500 ms. A first page holds far fewer than 1,000 strokes, and tiles cache |
| `bakeTransform` (rotate and scale) + `encodeStroke`, 1,000 strokes | mean 109 ms, min 79 ms | Re-encode of 1,000 strokes < 20 ms. **Not met here.** B3 measures it (spec line 268) |

The re-encode row is the one to watch. It bakes and encodes together, under load and with getter overhead, so it
overstates encode alone. B3 must measure it on the target and, if needed, batch or defer the re-encode off the
gesture's critical path (unverified on iPad).

## 10. Acceptance checklist

- [x] Every public name in the spec exists, is typed and is exported (§2; `index.test.ts`).
- [x] Non-test `src/ink/**` imports only `ink` and `lib/pure` (ESLint boundaries). `tsc --noEmit -p
  tsconfig.ink.json` passes.
- [x] The E1, D3, equivariance, codec, ink and colour property tests pass with fixed seeds (`INK_SEED = 0xb1a`). The
  codec matches §6 byte for byte (golden vectors).
- [x] F11 parity, all 8,192 golden entries and the worked examples pass, and the generator's `--check` passes.
- [x] The INK-1/2/3/4/5, SEL-1 and SHP-1/2 tests pass, and the corpus results are in §3.
- [x] `freehand/` carries the MIT header, provenance and change list, and `THIRD_PARTY_LICENSES.md` lists it.
- [x] Coverage is ≥ 85/80, `npm run ci` is green and the bench results are in §9 (see §11).

## 11. Commands and results

**Coverage** (from the `ci` coverage stage at the final code commit; thresholds 85/80):

| Scope | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| All files | 98.91% | 85.41% | 100% | 99.11% |
| `ink` | 99.1% | 83.2% | 100% | 99.43% |
| `ink/codec` | 99.65% | 89.86% | 100% | 99.58% |
| `ink/freehand` | 100% | 100% | 100% | 100% |
| `ink/shapes` | 97.77% | 86.03% | 100% | 97.91% |
| `lib/pure` | 100% | 100% | 100% | 100% |

Most of the remaining uncovered branches are unreachable `?? 0` defaults required by `noUncheckedIndexedAccess`.

**Other commands run** (all green at the final code commit):
- `npx vitest run src/ink src/lib --project node`;
- `npx eslint src/ink src/test/ink`;
- `npx tsc --noEmit -p tsconfig.ink.json` (through `npm run typecheck`, 4 isolated projects);
- `npx prettier --check`;
- `python scripts/ink-adaptive-golden.py --check`;
- `npx vitest bench --run src/test/ink/ink.bench.ts` (§9).

**`npm run ci`** ran on `2230bbe`, which is the merge of the latest feature branch plus the export test, with
`E2E_WORKERS=2`. Only this note was committed after it. Tail of the output:

```text
==================================================================================
NotEnoughNotes CI Summary
==================================================================================
  [1/9] format:check   PASS     6.45s  Prettier format check
  [2/9] lint           PASS    59.33s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    13.81s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     2.02s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS    83.96s  Vitest unit tests & coverage thresholds
         projects: node: 255 ran, 0 skipped · jsdom: 3 ran, 0 skipped
  [6/9] build          PASS    93.82s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS   485.45s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 6 ran, 2 skipped · webkit-portrait: 6 ran, 2 skipped · chromium-landscape: 8 ran, 0 skipped · webkit-pro13: 1 ran, 0 skipped · webkit-1024: 1 ran, 0 skipped · webkit-split: 1 ran, 0 skipped · webkit-slim: 1 ran, 0 skipped · chromium-desktop: 1 ran, 0 skipped
  [8/9] check:deps     PASS    33.20s  Licences, singletons & exclusions
  [9/9] audit          PASS     7.43s  Security vulnerability audit
----------------------------------------------------------------------------------
  Result: ALL STAGES PASSED · Total duration: 785.48s
==================================================================================
```

The e2e skips and the 4 moderate audit advisories (minimatch, via workbox-build) come from the base. B1a adds no
e2e tests and no dependencies.

## 12. Decisions and deviations

These are flagged for review. None of them changes an accepted ADR.

1. **The filter output is snapped to the 1/64 pt grid; the filter state is not.** Live ink is therefore built from the
   same values that decoding reproduces (E1).
2. **The eraser's `minDistance` uses a ternary search** (`ERASE_MIN_STEPS` 60) and cuts use bisection
   (`ERASE_CUT_STEPS` 50), so both are exact to within 3e-11 of a segment.
3. **`dirtyBounds` includes the peeked tail**, so B1b repaints predicted ink when it changes.
4. **`OutlineBuilderOptions.twistSeen` is required, not optional.** B1b must forward `caps.twistSeen` explicitly.
5. **`outlineStroke` throws on an unsupported `algorithmVersion`.** Decoding already rejects such records, so only
   hand-built strokes can reach the throw.
6. **`straightLine` returns `null` for a zero-length stroke.**
7. **`recognizeShape` takes an optional `RecognizeOptions`:** `kinds` (the kinds the caller accepts; a rejected
   rectangle falls back to a 4-gon) and `config` (partial `SHAPE_CONFIG` overrides, for tests and tuning).
8. **I added shape constants beyond those in the spec,** all in `SHAPE_CONFIG`, each with its source.
9. **`shapeVertices` takes a spacing parameter** (default 2 pt, per the spec's ≤ 2 pt).
10. **The codec's `FLAG` is exported as `CODEC_FLAG`,** so the name is unambiguous in the barrel.
11. **The vendored freehand has local changes** (§5).
12. **The equivariance bound has a chord term** (§4).
13. **`lassoSelectsStroke` has an exact bounding-box reject.** It is a performance change only; the results are
    unchanged and tested.

## 13. Open issues and follow-ups

- **Octagons:** 64% accuracy on DEFAULT noise. Raising the tie factor trades this against circle false positives.
  Revisit with B12 or with real user strokes.
- **NOISY polylines:** 52%. Heavy noise merges or splits corners. Low priority, because polylines are an aid, not a
  promise.
- **NOISY polygon false positives:** 1%.
- **Auto-nib smoothing after an erase:** the restart decays exponentially, so the window is bounded at 10 τ and not
  finite. Outside it, the half-width differences are below 1/128 pt.
- **Lasso and `strokeBounds` cost.** Both compute `strokeSpine`, which runs the full core, at about 0.2 ms per
  stroke. **B3 and B1b** should cull with rbush and cache spines and bounds per stroke id. The new bounding-box reject
  helps only for strokes outside the lasso's box.
- **The bench numbers are desktop numbers under heavy load.** Q1 must verify them on an iPad (unverified).

## Review fixes

Review: `docs/notes/B1a-review.md` (commit `c563088`), FIX NEEDED. Rulings: `docs/task-specs/reviews/B1a-fix.md`. I
merged `Kav1n/feat-notenoughnotes-ipad-app` first (merge `1a5ddfa`), then applied every ruling.

### Issue → fix → files → test → result

| Issue | Fix | Files | Test | Result |
|---|---|---|---|---|
| C1 short strokes | Per-pen short range `S`; the weight `σ = 1 − L/S` blends the radius towards the tap radius, ends stay round (chiselled for the highlighter) while `σ > 0`; upstream's two-point view (2 → 5 lerp) restored; no commits while `L < S` or a tapering stroke has < 3 points; short highlighter strokes get chisel ends that blend from the dot to the flat cap | `pens.ts`, `core.ts`, `README.md` § Short strokes | `short.test.ts` `[C1a]` ×2, `[C1b]`, `[C1d]`, `[C1]`; existing E1, prefix-stability, dirtyBounds and OUTLINE_GOLDEN tests | pass |
| 1 erase slivers | Cuts are snapped to the 1/64 pt grid before pieces are built; zero-length pieces are dropped; `null` when untouched, `[]` when fully erased | `erase.ts` | `erase.test.ts` `[Issue 1]` ×2 (repro + codec round-trip property) | pass |
| 2 dirtyBounds | `full` until `committedLeft ≥ 2` and `committedRight ≥ 2`; new `span(lo, hi)` rounds a rect's width up so `x + w ≥ maxX` (fixes 1-ulp misses in `union`, `fromPoints` and `vertexBounds`) | `core.ts`, `outline.ts`, `src/lib/pure/geometry.ts` | `builder.test.ts` `[Issue 2]` ×2 (segment property with no pad, reviewer repro); `geometry.test.ts` span unit test and containment property | pass |
| 3 angle planes | Angles turn on at the first sample that reports them; earlier samples store altitude π/2 and azimuth 0; the set is rebuilt | `builder.ts` | `builder.test.ts` `[Issue 3]` ×3 (reviewer repro, first-k property streaming = batch, touch/mouse/no-angle pens) | pass |
| 4 equivariance bound | Added the `width × smoothing` decimation term (derivation in §4); the bound moved to `src/test/ink/fixtures.ts` | `src/test/ink/fixtures.ts`, `transform.test.ts` | `[Issue 4]` width-0.25 property (seed `0x20261207`, 1,000 runs); `[Issue 4]` endNoise repro (width 16, `x = [0, −191.5000001/64]`, rotated 1e-3) | pass |
| 5 shapes | No argument spread (loops instead of `Math.min(...xs)`); `null` on any non-finite parameter; `isValidShape` guard on every return | `shapes/index.ts` | `shapes.test.ts` `[Issue 5] extreme input`: 3 reviewer repros, a 70,000-sample stroke, property over scales 1e-300…1e300 (seed `0x20261207`, 500 runs) | pass |
| 6 fdlibm notice | The fdlibm copyright and permission notice added to `detmath.ts` and THIRD_PARTY §4 | `detmath.ts`, `THIRD_PARTY_LICENSES.md` | review | done |
| Nits | README: 1/64 pt; erase consumers B1b and B3; codec row cites ADR-0003 §3 and lists B1b, B7, B10, B13. Note §2 codec row adds B10. Mojibake fixed (no `â€`/`Ã` sequences and no BOM in any touched file) | `README.md`, this note | scripted check | done |

### Repros (all pass)

- C1: the 4 × 3 × 6 grid below; `[C1d]` taps bit for bit.
- Issue 1: `tool 3, width 4, x = [0, 10]`, erase at `(−0.001, 0)` radius 8 → `[]` (was a zero-length piece after the
  codec).
- Issue 2: `builder.test.ts` "the reviewer's repro: a changed curve next to the start cap is covered".
- Issue 3: `builder.test.ts` "the reviewer's repro: angles that start at the second sample keep both planes".
- Issue 4: the endNoise repro above. The reviewer's decimation case (0.071 pt against the old 0.049 bound) came from
  the pre-fix short-stroke paths (the dot fallback and flat caps). After those fixes no search (3,000 runs, widths 0.25 to 2, step scales
  0.02 to 3) finds a case above the old bound. The new term stays because it is a proven upper bound, and the
  property asserts it.
- Issue 5: `recognizeShape` at `1e155` and `1e39` scales and `straightLine` at `1e39` return `null`.

### C1 before/after

Filled area in pt² (ratio to the L = 0 area): straight horizontal stroke, 5 evenly spaced samples, pressure 0.5,
nonzero fill rasterised with 400 scanlines (`filledArea` in `src/test/ink/raster.ts`). Before = `1a5ddfa`, measured
with the same probe.

| Pen | Width | | L = 0 | L = 0.5 | L = 1 | L = 2 | L = 3 | L = 6 |
|---|---|---|---|---|---|---|---|---|
| ballpoint | 2 | before | 1.90 (1.00) | 2.78 (1.46) | 3.58 (1.88) | 5.17 (2.72) | 6.78 (3.57) | 11.58 (6.10) |
| | | after | 1.90 (1.00) | 2.78 (1.46) | 3.58 (1.88) | 5.17 (2.72) | 6.78 (3.57) | 11.58 (6.10) |
| ballpoint | 4 | before | 7.60 (1.00) | 7.60 (1.00) | 11.10 (1.46) | 14.30 (1.88) | 17.50 (2.30) | 27.11 (3.57) |
| | | after | 7.60 (1.00) | 9.50 (1.25) | 11.10 (1.46) | 14.30 (1.88) | 17.50 (2.30) | 27.11 (3.57) |
| ballpoint | 8 | before | 30.40 (1.00) | 30.40 (1.00) | 30.40 (1.00) | 44.40 (1.46) | 50.81 (1.67) | 70.00 (2.30) |
| | | after | 30.40 (1.00) | 34.82 (1.15) | 38.01 (1.25) | 44.40 (1.46) | 50.81 (1.67) | 70.00 (2.30) |
| fountain | 2 | before | 2.14 (1.00) | **0.01 (0.00)** | **0.09 (0.04)** | **0.56 (0.26)** | **1.44 (0.67)** | 4.67 (2.18) |
| | | after | 2.14 (1.00) | 2.70 (1.26) | 3.09 (1.44) | 3.73 (1.74) | 4.33 (2.02) | 5.97 (2.79) |
| fountain | 4 | before | 8.57 (1.00) | 8.57 (1.00) | **0.02 (0.00)** | **0.33 (0.04)** | **0.71 (0.08)** | **5.73 (0.67)** |
| | | after | 8.57 (1.00) | 9.91 (1.16) | 10.80 (1.26) | 12.36 (1.44) | 13.61 (1.59) | 17.31 (2.02) |
| fountain | 8 | before | 34.30 (1.00) | 34.30 (1.00) | 34.30 (1.00) | **0.03 (0.00)** | **0.72 (0.02)** | **2.76 (0.08)** |
| | | after | 34.30 (1.00) | 37.70 (1.10) | 39.62 (1.16) | 43.19 (1.26) | 46.49 (1.36) | 54.46 (1.59) |
| fineliner | 2 | before | 2.96 (1.00) | 4.08 (1.38) | 5.08 (1.71) | 7.08 (2.39) | 9.08 (3.06) | 15.07 (5.09) |
| | | after | 2.96 (1.00) | 4.08 (1.38) | 5.08 (1.71) | 7.08 (2.39) | 9.08 (3.06) | 15.07 (5.09) |
| fineliner | 4 | before | 11.85 (1.00) | 11.85 (1.00) | 16.32 (1.38) | 20.32 (1.71) | 24.31 (2.05) | 36.31 (3.06) |
| | | after | 11.85 (1.00) | 14.32 (1.21) | 16.32 (1.38) | 20.32 (1.71) | 24.31 (2.05) | 36.31 (3.06) |
| fineliner | 8 | before | 47.40 (1.00) | 47.40 (1.00) | 47.40 (1.00) | 65.28 (1.38) | 73.28 (1.55) | 97.24 (2.05) |
| | | after | 47.40 (1.00) | 53.31 (1.12) | 57.30 (1.21) | 65.28 (1.38) | 73.28 (1.55) | 97.24 (2.05) |
| highlighter | 2 | before | 1.33 (1.00) | 1.00 (0.75) | 2.00 (1.50) | 4.00 (3.01) | 6.00 (4.51) | 12.00 (9.02) |
| | | after | 1.33 (1.00) | 1.99 (1.50) | 2.66 (2.00) | 4.00 (3.01) | 6.00 (4.51) | 12.00 (9.02) |
| highlighter | 4 | before | 5.31 (1.00) | 5.31 (1.00) | 4.00 (0.75) | 8.00 (1.51) | 12.00 (2.26) | 24.00 (4.52) |
| | | after | 5.31 (1.00) | 6.63 (1.25) | 7.96 (1.50) | 10.61 (2.00) | 13.27 (2.50) | 24.00 (4.52) |
| highlighter | 8 | before | 21.28 (1.00) | 21.28 (1.00) | 21.28 (1.00) | 16.00 (0.75) | 24.00 (1.13) | 48.00 (2.26) |
| | | after | 21.28 (1.00) | 23.94 (1.13) | 26.60 (1.25) | 31.92 (1.50) | 37.24 (1.75) | 53.20 (2.50) |

Before, every pen stayed a dot until the old `endNoise` length `min(3, 0.2 × width)` (the "(1.00)" cells at L > 0),
then jumped. The fountain then vanished to 0–8 % of its tap until its tapers fitted, and the highlighter dipped to
0.75. After, every row grows
monotonically and continuously from the tap.

**Minimum area ratio over the full C1a grid** (every pen; widths 0.5–16, highlighter also 24; pressure 0.2/0.5/1;
2–8 samples; L 0–40): ballpoint 1.000, fineliner 1.000, highlighter 0.998, fountain 1.000 horizontally and 0.873 at
−45° (width 8, 3 samples, pressure 1, where the nib's thin direction lies along the stroke). All are ≥ 0.7.

### Goldens

- `OUTLINE_GOLDEN`: `src/test/ink/outlineGolden.ts` is unchanged and `outline.test.ts` passes. The golden strokes are
  all longer than their short range, so the rule leaves them untouched.
- Codec golden vectors: unchanged; `codec.test.ts` passes.
- `python scripts/ink-adaptive-golden.py --check`: passes ("src\test\ink\adaptiveGolden.ts is up to date").
- Taps: `[C1d]` compares an FNV-1a digest of the outline bits of the L = 0 grid (4 pens, all widths and pressures,
  1–8 coincident samples) with `35098e35`, computed from `1a5ddfa`.

### Benchmarks

Same command as §9 (node project), same machine. The machine was loaded (CPU at about 56 % from other projects), so I
ran the base (`1a5ddfa`, a clean extraction) and this branch back to back. Run-to-run noise is 5–13 % rme, and the
base's own node and jsdom runs differ by up to 60 %.

| Bench | §9 (original) | Base, this session | After fixes, this session |
|---|---|---|---|
| push + peek per pointermove, p95 | 0.023 ms | 0.050 ms | 0.054 ms |
| push + peek per pointermove, p50 | 0.010 ms | 0.018 ms | 0.022 ms |
| `outlineStroke` mean: ballpoint / fountain / fineliner / highlighter | 0.22 / 0.29 / 0.37 / 0.47 ms | 0.24 / 0.30 / 0.25 / 0.30 ms | 0.26 / 0.36 / 0.33 / 0.40 ms |
| Whole fountain stroke (240 moves + finish), mean | 5.7 ms | 7.9 ms | 7.5 ms |
| `strokeTouches`, 3,000 outlines, mean | 3.4 ms | 2.6 ms | 3.2 ms |
| decode + outline, 1,000 strokes, mean | 269 ms | 255 ms | 228 ms |
| bake + encode, 1,000 strokes, mean | 109 ms | 97 ms | 103 ms |

No regression beyond the noise. The fineliner's `outlineStroke` moved as much as the highlighter's, and its code path
is unchanged (short range 0, so the rule is skipped), which shows the size of the noise. Long strokes pay only one
length comparison per sample for the rule. The highlighter's chisel ends (16 vertices each) are built only while
`σ > 0`, so they cost nothing on the 120-sample bench stroke. All budgets in §9 are still met with the same margins
(p95 0.054 ms against 4 ms).

### Decisions (review fixes)

1. **The handwriting look wins.** A short fountain or highlighter stroke now renders as a full-width mark that grows
   from the tap, rather than the taper-correct sliver. Users expect a comma or i-dot to show, and a real broad nib
   also leaves a full-width mark on a short stop.
2. **Short range per pen.** Fountain `max(2 × taper, 4 × width)`: both tapers must fit, and at width 16 the nib needs
   4 widths before the tapered outline reaches 0.7 × the tap (2 widths gave 0.595). Highlighter `width`: its chisel
   dot. Ballpoint and fineliner 0: without tapers their short strokes are already capsules at least as wide as a tap.
3. **Two-point view.** Upstream perfect-freehand interpolates a 2-point stroke into 5 points; the port had dropped
   it. Restoring it removes the K = 2 fountain sliver without a special case.
4. **Short highlighter strokes get chisel ends** (`CHISEL_END_VERTICES = 16`), a half-parallelogram chain whose
   corners reach out by `σ`. The base drew any non-dot highlighter stroke with flat caps, so a stroke just past the
   dot covered only 0.75 × the chisel dot. The ends blend continuously from the dot (`σ = 1`) to the flat cap
   (`σ = 0`), and the minimum ratio is now 0.998.
5. **`algorithmVersion` stays 1.** Short-stroke outlines changed, which §8 and the README say needs a new version.
   No build has persisted a stroke yet (B2 storage is not built) and `OUTLINE_GOLDEN` is unchanged, so no stored ink
   can render differently. From B2 on, the rule in §8 applies unchanged.
6. **`span` in `@/lib/pure/geometry`.** The 1-ulp `minX + (maxX − minX) < maxX` rounding affected every rect builder,
   so the fix belongs in the shared helper, not in the ink module.
7. **C1b sampling.** Hausdorff distance is measured on outlines sampled every `max(0.1, w/20)` pt, so the limit adds
   half that spacing to `step + equivarianceBound`. Exact polygon Hausdorff over the full sweep took 190 s.

### Commands (review fixes)

Run before committing the fixes (all green): `npx vitest run src/ink src/lib src/test --project node` (14 files, 236
tests), `npm run lint`, `npm run typecheck`, `npm run format:check`, `python scripts/ink-adaptive-golden.py --check`
and the benches above.

**`npm run ci`** ran on `5fd13f1`, which is the fix commits plus a merge of the latest feature branch (docs only),
with `E2E_WORKERS=2` and `E2E_PORT=5870`. Only this note was committed after it. Coverage: all files 98.42 / 83.7 /
100 / 98.69 (statements / branches / functions / lines), `ink` 98.32 / 80.9 / 100 / 98.76; thresholds 85/80. Tail:

```text
==================================================================================
NotEnoughNotes CI Summary
==================================================================================
  [1/9] format:check   PASS    21.71s  Prettier format check
  [2/9] lint           PASS   119.79s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    25.69s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     2.12s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   314.87s  Vitest unit tests & coverage thresholds
         projects: node: 283 ran, 0 skipped · jsdom: 3 ran, 0 skipped
  [6/9] build          PASS    40.83s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS   160.27s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 6 ran, 2 skipped · webkit-portrait: 6 ran, 2 skipped · chromium-landscape: 8 ran, 0 skipped · webkit-pro13: 1 ran, 0 skipped · webkit-1024: 1 ran, 0 skipped · webkit-split: 1 ran, 0 skipped · webkit-slim: 1 ran, 0 skipped · chromium-desktop: 1 ran, 0 skipped
  [8/9] check:deps     PASS    14.47s  Licences, singletons & exclusions
  [9/9] audit          PASS     5.83s  Security vulnerability audit
----------------------------------------------------------------------------------
  Result: ALL STAGES PASSED · Total duration: 705.57s
==================================================================================
```

## Re-check fixes

Re-check: `docs/notes/B1a-review.md` § Re-check, FIX NEEDED (R1 minor, R2 and R3 nits). Rulings:
`docs/task-specs/reviews/B1a-fix.md` § Re-check rulings (second round). I took over from the original author's session,
merged `Kav1n/feat-notenoughnotes-ipad-app` (`cff9d4b`) first (merge `a7564b2`, no conflicts, lockfile unchanged so
no `npm install`), then applied R3, R1 and R2. `src/ink/**` at `b05e76b` equals the merge base of this work, so "on
`b05e76b`" below means the four R1 source files checked out from `b05e76b` over this branch.

Commits: `2552e2b` (R3), `46c350f` (R1 source and README), `f60a73e` (R1 shapes and codec tests), `e9f707a` (R1
bake test, R2 tests), `76cf236` (test hardening: step-cap canary before every huge-fit call, 60 s timeouts on the
heavy shape properties), then this note.

### Ruling → files → tests → mutation probe

Probes ran `npx vitest run src/ink/shapes/shapes.test.ts src/ink/codec/codec.test.ts src/ink/transform.test.ts
--project node -t "R1"` (8 tests). "All four" = `stroke.ts`, `codec/index.ts`, `shapes/index.ts` and `transform.ts`
from `b05e76b`; the per-file rows revert one file at a time. Every probe finished in seconds with an assertion
failure, none hung, and every file was restored with `git checkout HEAD -- <file>` (`git status` clean after each).

| Ruling | Files | Tests (all pass at HEAD) | Probe result |
|---|---|---|---|
| R1.1 `isValidShape` bound | `stroke.ts` | `shapes.test.ts` "bound cases: f32 overflow, just past the bound, exactly at it" (P = 2^43, U = 2^20, next f32 above 2^44 = 2^44 + 2^21; ellipse and rectangle on x and y, vertex kinds, at-bound line and circle); "the reviewer repros" (`isValidShape` false for the 1e20 fit, 1e308 ellipse, ±1e308 line) | All four: 8/8 fail. `stroke.ts` only: 6/8 fail (bound cases, repros, both properties, codec test, 1e30 bake) |
| R1.2 codec uses `isValidShape` | `codec/index.ts` | `codec.test.ts` "[R1] shapes that draw beyond ±2^44 pt fail both ways; shapes at the bound pass": 9 past-bound fits (ellipse, rectangle, line, triangle, polygon, polyline) give `bad-shape` on decode and throw `bad shape` on encode; 8 at-bound fits decode and encode | `codec/index.ts` only: the codec test fails (`expected true to be false`: the old decoder accepts `[2^43, 0, 2^43 + 2^20, 0, 0]`) |
| R1.3 recognisers refuse out-of-range input | `shapes/index.ts` | "[R1] a 70,000-sample stroke runs through all five functions" (an in-range circle fits and is usable; the same circle centred at 2^44 − 40 gives `null` from both recognisers); bound cases (`recognizeShape` with a sample at 2^44 + 1, `straightLine` with either endpoint past, an at-bound `straightLine`) | All four: fails (`expected { kind: 5 … } to be null`). `shapes/index.ts` only: fails (`straightLine` returns a line at 2^44) |
| R1.4 `shapeVertices` | `shapes/index.ts` | "shapeVertices: any spacing finishes; bad spacings become the default; steps are capped": spacings NaN, Infinity, −1, 0 equal the default (33 vertices for `[0, 0, 10, 5, 0]`); 1e-300 gives `MAX_SAMPLES − 1` = 19,999; 5 fits × 7 spacings (0, −1, NaN, ∞, 1e-300, 2, 1e300) finish with 1…19,999 finite vertices; invalid fits give `[]` (repros, property) | All four and `shapes/index.ts` only: fails at once (NaN spacing gave `[]`; the step-cap canary got 25,134 vertices instead of 19,999) |
| R1.5 `shapeSamples` → `StrokeData \| null`, clamped | `shapes/index.ts`, `README.md` | Repros and the arbitrary-fit property: invalid fits give `null`; every valid fit's samples pass `assertValidStroke`, have ≤ `MAX_SAMPLES` samples and round-trip the codec; a circle touching 2^44 reaches exactly 2^44, a rotated one stays encodable | All four: fails (repros: old fit not rejected; property: canary) |
| R1.6 `bakeTransform` drops invalid shapes, clamps samples | `transform.ts` | `transform.test.ts` "[R1] a shaped stroke under a 1e30 scale bakes to an encodable stroke with no shape" (samples `[0, 2^44]`, encode/decode ok; a ×2 bake keeps `[0, 0, 20, 10]`) | `transform.ts` only: fails (`expected { kind: 1 … } to be undefined`) |
| R1.7 coverage | `shapes.test.ts`, `codec.test.ts`, `transform.test.ts` | The tests above, plus "[R1] all five functions are safe at any scale (property)" (scattered points at 1e-300…1e300 and recognisable figures centred across ±2^44, `snapAngle` with NaN, ±∞, ±MAX_VALUE angles and arbitrary targets/tolerances; seed `0x20261207`, 500 runs) and "arbitrary fits: valid ones draw, sample and encode; invalid ones give [] and null (property)" (every kind and count, values incl. NaN, ±∞, 1e-300, the straddle set; seed `0x20261207`, 400 runs) | All four: both properties fail on the canary (25,134 ≠ 19,999) |
| R2 Issue 4 tests | `transform.test.ts` | endNoise test now asserts both outlines have > 26 vertices; new "[R2] a gentle bend needs the decimation term" (tool 3, width 16, stabiliser 0, `x = [0, 20, 24.75, 45, 65]`, `y = [0, 0, 3, 0, 0]`, rotation 0.19 rad plus (0.1, −0.1)): distance 3.7904 pt, bound 8.3814 pt, bound without the decimation term 0.3814 pt | `core.ts` from `d7732c9`: the endNoise test fails (`expected 13 to be greater than 26`); the bend test passes. `+ decimation` removed from `equivarianceBound`: the bend test fails (`expected 3.790440123699336 to be less than or equal to 0.3814472094607495`); the endNoise test passes |
| R3 FreeBSD commit | `detmath.ts`, `THIRD_PARTY_LICENSES.md` | review | Recorded `0dd5a5603e7a33d976f8e6015620bbc79839c609` (verified by the reviewer through the GitHub commits API on 2026-12-07) |

**Hang safety.** On `b05e76b`, `shapeVertices` loops for spacing 0 or 1e-300 and for any huge ellipse. Every test
that could reach such a call first runs `expectStepCap()` (an 8,000 pt circle must give 19,999 vertices; `b05e76b`
returns 25,134 at once) or puts the NaN/∞/−1 spacings first. A first mixed probe (`shapes/index.ts` only, before
`76cf236`) ran the reviewer-repro test into an out-of-memory crash because the new `isValidShape` let it reach the old
`shapeVertices(oldFit)`; `76cf236` adds the canary there and in the bound-cases test, and the rerun failed in 2.6 s.
The same commit gives the two shape properties and the 70k test a 60 s timeout: under the machine's load the arbitrary
fit property took more than the default 5 s once (it takes about 2.7 s unloaded).

### Goldens

- `OUTLINE_GOLDEN`: `git diff b05e76b HEAD -- src/test/ink` is empty, and `outline.test.ts` passes.
- Codec vectors: unchanged. The only removed lines in `codec.test.ts` are the `withShape` and `f32` helpers, which
  moved from the "bad shape kinds and counts" test to the describe scope so the new test can share them. The version
  stays 1.
- `python scripts/ink-adaptive-golden.py --check`: "src\test\ink\adaptiveGolden.ts is up to date".

### For B3 and B3s: `shapeSamples` now returns `StrokeData | null`

- `shapeSamples(fit, raw)` returns `null` when `fit` fails `isValidShape` (a parameter not finite as f32, a negative
  size, or a point drawn beyond ±2^44 pt). On `null`, keep the raw stroke (B3 hold-to-shape) or the previous stroke
  (B3s edit release); do not commit anything else. Fits from `recognizeShape` and `straightLine` always pass, so
  `null` only happens for fits built or edited elsewhere (for example a B3s handle drag far off the page).
- Every returned sample position goes through `clampPosition`, so the result always encodes.
- `shapeVertices` returns `[]` for an invalid fit, falls back to `SHAPE_CONFIG.sampleSpacing` (2 pt) for a spacing that
  is not finite and > 0, and caps an ellipse at `MAX_SAMPLES − 2` edges (edges then grow past the spacing).
- `bakeTransform` may now drop `shape` (when the baked fit is invalid, for example under a 1e30 scale) and clamps
  baked positions to ±2^44 pt. The samples stay the truth, as with erase.

### Decisions (re-check)

1. **The bake clamps but does not snap.** Clamping is a no-op for in-range results, so in-range bakes stay bit-identical
   and the existing "maps samples exactly" test is unchanged.
2. **The decoder keeps its early `isValidShapeCount` check.** It must know the parameter count before the truncation
   check; `isValidShape` then runs on the decoded block.
3. **The rectangle bound is conservative.** `(w + h) / 2` bounds the rotated half-extent for any angle without trig,
   as the ruling asks. It can refuse a rotated rectangle whose true reach is just inside the limit, but only when
   `|c| + (w + h) / 2` exceeds 2^44 pt, which no page comes near.
4. **`isValidShape` rounds internally.** `bakeShape` keeps returning unrounded params (existing tests compare them);
   the predicate checks the f32 values, which is what the codec stores.

### Open issues (re-check)

- A finite, non-singular matrix such as `[1e300, 0, 1e300, 1e-300, 0, 0]` (determinant 1) can make a baked
  position `∞ − ∞ = NaN` before the clamp (for a sample with x = −y and |x| above about 2e8), and `clampPosition(NaN)` is NaN. Derived from
  the code, not tested. `bakeTransform` does not guard this (the ruling does not cover it, and no UI gesture produces
  such matrices). A follow-up could reject matrices whose products overflow.

### Commands (re-check)

Before committing (all green): `npx vitest run src/ink src/test --project node` (12 files, 234 tests),
`npx eslint src/ink --max-warnings 0`, `npm run typecheck` (4 projects), `npx prettier --check` on the changed files,
`python scripts/ink-adaptive-golden.py --check`, and the probes above.

**`npm run ci`** ran on `131ed2a` (the fix commits and the note above) through the CI queue
(`chinook/scripts/ci-slot.ps1 -Port 5870`, so `E2E_WORKERS=2` and `E2E_PORT=5870`). An earlier run was killed in stage 3
by the Orca restart; this is the rerun. Only this paragraph was committed after it. Coverage: all files 93.65 / 81.96 /
90.75 / 94.51 (statements / branches / functions / lines), `ink` 98.34 / 81.38 / 100 / 98.78; thresholds 85/80. Tail:

```text
==================================================================================
NotEnoughNotes CI Summary
==================================================================================
  [1/9] format:check   PASS     8.46s  Prettier format check
  [2/9] lint           PASS    67.85s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    11.96s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     1.06s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   141.87s  Vitest unit tests & coverage thresholds
         projects: node: 328 ran, 0 skipped · jsdom: 52 ran, 0 skipped
  [6/9] build          PASS    35.45s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS   359.35s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 24 ran, 2 skipped · webkit-portrait: 24 ran, 2 skipped · chromium-landscape: 26 ran, 0 skipped · webkit-pro13: 2 ran, 0 skipped · webkit-1024: 2 ran, 0 skipped · webkit-split: 2 ran, 0 skipped · webkit-slim: 2 ran, 0 skipped · chromium-desktop: 2 ran, 0 skipped
  [8/9] check:deps     PASS     5.23s  Licences, singletons & exclusions
  [9/9] audit          PASS     2.18s  Security vulnerability audit
----------------------------------------------------------------------------------
  Result: ALL STAGES PASSED · Total duration: 633.43s
==================================================================================
```
