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
| Ink tests | `src/ink/{builder,color,erase,hit,index,outline,stroke,transform}.test.ts`, `src/ink/codec/codec.test.ts`, `src/ink/shapes/shapes.test.ts` |
| Shared fixtures | `src/test/ink/{fixtures,outlineGolden,shapeCorpus,adaptiveGolden,designTokens}.ts`, `src/test/ink/ink.bench.ts` |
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
| `codec` | `encodeStroke`, `decodeStroke`, `DecodeResult`, `DecodeFailure`, `CODEC_VERSION`, `HEADER_BYTES`, `CODEC_FLAG` | Codec v1 (ADR-0003 §3); decode is total and never throws | B1b, B2 (through the engine), B7, B13 |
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
  beyond the tail window never changes. `dirtyBounds` covers every changed vertex, including the peeked tail.
- **D3** (`codec.test.ts`): decode is total. Every malformed case in the spec returns `{ ok: false }` and does not
  throw or mutate its input, including truncation at every byte, overlong varints, huge counts (checked before
  allocation), reserved and conflicting flags, and unknown tools and versions.
- **Determinism:** trigonometry goes through `detmath.ts` (`detSin`/`detCos`, built only from IEEE-exact operations),
  so outlines are bit-identical on every engine.
- **Equivariance** (`transform.test.ts`): random strokes of every pen and random rigid motions, reflections included.
  The test checks that the boundary Hausdorff distance between `outlineStroke(bakeTransform(s, m))` and
  `m · outlineStroke(s)` is at most √2/32 + R·π/256 + R·(1 − cos(π/13)), where R is the footprint radius.
  - √2/32 covers the input and output position snaps.
  - R·π/256 is the effect on width of a half step in angle.
  - R·(1 − cos(π/13)) is the sagitta of the 13-gon chord for caps and dots. The spec named only the first two terms;
    I added this third one (deviation 12).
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
