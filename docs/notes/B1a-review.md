VERDICT: FIX NEEDED

- **Task:** B1a-review — Independent review of `B1a` (`src/ink/`, `src/lib/pure/geometry.ts`, `scripts/ink-adaptive-golden.py`, `THIRD_PARTY_LICENSES.md`)
- **Reviewed commit:** `d7732c9` on branch `Kav1n/b1a-ink-math` (merge-base with `Kav1n/feat-notenoughnotes-ipad-app`: `0fae09b9390b53f2b3ce9f63395b57314408853f`; 43 files changed, +12,660 / −6 lines)
- **Author:** `claude-opus-5-5` (high) · **Reviewer:** Gemini 4 Carbon (High) · **Date:** 2026-12-07
- **Issue counts:** 0 blockers · 3 major · 3 minor · 2 nits

---

## 1. `npm run ci` Result

Ran once at `d7732c9` with `. .\scripts\env.ps1; $env:E2E_WORKERS = '2'; $env:E2E_PORT = '5870'; npm run ci`. All 9 stages passed in **604.29s** (`10m07s` wall-clock).

```text
==================================================================================
NotEnoughNotes CI Summary
==================================================================================
  [1/9] format:check   PASS    17.49s  Prettier format check
  [2/9] lint           PASS   175.27s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    26.34s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     2.66s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   113.25s  Vitest unit tests & coverage thresholds
         projects: node: 255 ran, 0 skipped · jsdom: 3 ran, 0 skipped
  [6/9] build          PASS   108.93s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS   144.18s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 6 ran, 2 skipped · webkit-portrait: 6 ran, 2 skipped · chromium-landscape: 8 ran, 0 skipped · webkit-pro13: 1 ran, 0 skipped · webkit-1024: 1 ran, 0 skipped · webkit-split: 1 ran, 0 skipped · webkit-slim: 1 ran, 0 skipped · chromium-desktop: 1 ran, 0 skipped
  [8/9] check:deps     PASS    11.50s  Licences, singletons & exclusions
  [9/9] audit          PASS     4.61s  Security vulnerability audit
----------------------------------------------------------------------------------
  Result: ALL STAGES PASSED · Total duration: 604.29s
==================================================================================
```

---

## 2. Independent Probe Table

All probes were run in temporary Vitest (`--project node`, seed `0x20261207`) and Python 3.12 scripts and deleted before committing.

| Property | Reviewer probe | Expected | Actual | Result |
|---|---|---|---|---|
| **E1 streaming = batch & round-trip bit-exactness** | 250 random strokes (`seed = 0x20261207`) across tools 1–4, `pen`/`touch`/`mouse`, `stabiliser` 0–100, random chunk sizes 1–7, interleaved `peek` calls | `Object.is` bit-exact equality across streaming `finish().outline`, single-batch `finish().outline`, and `outlineStroke(decodeStroke(encodeStroke(stroke)).stroke)`; `peek` mutates neither `sampleCount` nor `current().points` | 250/250 bit-exact; `peek` mutated nothing | **OK** |
| **E1 prefix stability** | Inspected `coreCommit` (`src/ink/core.ts:377-386`) and ran random multi-step strokes | Points with `totalLength - runningLength >= tailWindow` (`max(endNoise, taperEnd)`) never move on later pushes | Committed `left`/`right` prefixes and `startCap` stay bit-identical once `committedLeft >= 1 && committedRight >= 1` | **OK** |
| **E1 `dirtyBounds` covers every curve change** | Fineliner `width: 4, stabiliser: 0`: `push([(0,0,0), (5,0,8)])` → `current(); dirtyBounds()` → `push([(10,4,16)])` → `current(); dirtyBounds()`, comparing actual `traceOutline` quadratic Bezier curves at `t ∈ (0, 1)` | Every moved point on every `traceOutline` curve lies inside `dirtyBounds()` | `dirtyBounds()` returned `{ x: 0, y: -2, w: 12.00, h: 8.00 }` (`x >= 0`), missing the changed `right[0] → startCap[0]` curve at `x = -0.059 pt` (up to `-0.23 pt` at `width = 16`) | **DEFECT** (Issue 2) |
| **Angle planes captured when pen tilts** | Fountain `nibAngle: 'auto'`: `push` 11 pen readings with only `tiltX`/`tiltY` where sample 0 is vertical (`0, 0`) and samples 1–10 are tilted (`35°, 35°`) | `stroke.samples.altitude` and `azimuth` populated; auto nib follows barrel | `stroke.samples.altitude` and `azimuth` are both `undefined`; entire stroke falls back to fixed 45° | **DEFECT** (Issue 3) |
| **D3 decoder totality & pre-allocation guard** | 3,000 random `Uint8Array`s (`0..300` B, `seed = 0x20261207`), 26-byte record claiming `count = 20,000` (`A0 9C 01`), overlong varints, reserved/conflicting flags, unknown versions/tools/algorithms, truncations | Never throws, never mutates or aliases input, rejects unchecked `count` before allocating, canonical `encode(decode(b)) = b` when `ok` | 3,000/3,000 safe; `count = 20,000` on short buffer failed `'bad-count'` before `new Float64Array(count)` (`src/ink/codec/index.ts:311`) | **OK** |
| **Codec byte layout (spec §6 hand-encoding)** | Hand-derived 2 new byte vectors from spec §6 text alone: (A) fountain with all optional planes + `dashed` + explicit `45.5°` nib + wrapped azimuth `+8` and twist `−128` boundary; (B) highlighter with `simulated` + `rectangle` shape + `audio` (`BAAA____________`) | `encodeStroke` matches hand-computed bytes; `encodeStroke(decodeStroke(b).stroke)` equals `b` | Exact byte-for-byte match on both (43 B and 65 B) | **OK** |
| **Nib angle & doubled-angle smoothing** | Right-handed grip (`azimuth = 50°`, cap down-right) auto fountain nib; doubled-angle tilt-weighted smoothing with zero initial prior | Broad edge at `40°` calligraphy (rising right); rotated input rotates smoothed nib from sample 0 | `sin(pageNib - (-40°)) = 0` (`< 1e-15`); zero fixed prior verified in `src/ink/core.ts:233-244` | **OK** |
| **Stabiliser speed-magnitude equivariance** | 7-sample jittered stroke (`dt = 0` step included, `strength = 75`) under arbitrary rotation + reflection `refl` | `filterBatch(refl · pts) === refl · filterBatch(pts)` | Max error `< 1e-11 pt` | **OK** |
| **Rigid-motion outline equivariance (with reflections)** | 200 random strokes + reflections/rotations (`seed = 0x20261207`) plus targeted 2-point stroke near `endNoise` (`width = 16`, `x = [0, -191.5000001/64]`, rotated `1e-3` rad) | Hausdorff distance `<= √2/32 + R·π/256 + R·(1 − cos(π/13))` | `bakeTransform` math is exact on spines (`<= √2/32`), **but** crossing `endNoise` (`3.0 pt`) collapses the stroke to `dotRender` at `p_0`, jumping **3.112 pt** vs `0.381 pt` bound; `minDistance` decimation also reaches `0.071 pt` vs `0.049 pt` at `width = 0.25` | **DEFECT** (Issue 4) |
| **Lasso by length (SEL-1)** | 201 dense outside samples (`0..20 pt`, step `0.1`) + 1 sparse inside segment (`31 pt` = 60.8% vs `29 pt` = 59.2%); 4 vs 5 samples; double-wound CW/CCW lassos | `true` at 60.8%, `false` at 59.2%; `< 5` samples selects on any spine point; nonzero rule selects `2×` loop | All assertions matched exactly | **OK** |
| **Precise eraser metadata & kept-ink stability** | 150 random strokes (`seed = 0x20261207`) across tools 1–4 with audio, erased at midpoint | Pieces keep `tool`, `style` (`stabiliser: 0`), `createdAt`, monotone `audio.offsetMs`; vertices outside window move `<= 1/128 pt` | 150/150 passed (`> 200` settled vertices checked, all `<= 1/128 pt`) | **OK** |
| **Precise eraser no zero-length pieces** | Fineliner `(0,0) → (10,0)`, `width: 4`, erased with `[{ x: -0.001, y: 0 }]`, `radius: 8` (cuts at `x = 9.999`) | Cut within `1/128 pt` of end snaps to `(10, 0)` → zero-length piece filtered out (`[]`) | Returned 1 piece `[9.999, 10]` whose `strokeSpine` and `decode(encode(piece))` have **length `0`** (`[10, 10]`) and whose `outlineStroke` draws a full radius-2 dot back to `x = 8.004` inside the erased zone | **DEFECT** (Issue 1) |
| **Shapes on independent noisy seed & corpus** | `runShapeCorpus(0x51a9e5, 30)` + reproduction of `0xb1a` corpus + extreme finite coordinates (`1e39`, `1e155`) and `150,000`-sample array | 0% circle/ellipse → polygon FP on `0x51a9e5`; `0xb1a` matches note; valid `ShapeFit` or `null` for any finite input | Corpus passed (0% FP); **however**, `1e155` returns `params: [NaN,…]`, `1e39` returns `params: [0,0,Infinity,0]` (`isValidShape === false` in both `recognizeShape` and `straightLine`), and `150k` samples throws `RangeError` in `Math.max(...xs)` | **DEFECT** (Issue 5) |
| **Colour 24-bit parity & F11 token guard** | `python scripts/ink-adaptive-golden.py --check`; 6,000 random 24-bit `#RRGGBB` pairs (`2,000 × 3` dark papers) comparing `contrast.py` vs `src/ink/color.ts`; mutated cloned `INK_TOKENS` | `--check` exits 0; 6,000/6,000 exact hex match; F11 check fails on 1-LSB swatch or rule change | `--check` exited 0; **0 diffs across all 6,000 24-bit pairs**; cloned token mutation caught | **OK** |
| **Vendored `perfect-freehand` & licences** | Fetched upstream `steveruizok/perfect-freehand` at `f56f097e0e211fffa1601b93883e4d9f9dccf122` + npm `1.2.3` metadata + FreeBSD `lib/msun/src/k_sin.c` | `freehand/outline.ts` matches MIT + provenance + 8 changes and imports nothing; all third-party code properly attributed | `perfect-freehand` provenance & 8-item change list verified exact; **however**, `src/ink/detmath.ts` adapts Sun Microsystems `fdlibm` (`k_sin.c`/`k_cos.c`) and mislabels it "public domain" without Sun's copyright notice | **DEFECT** (Issue 6) |
| **Purity & `isolate: false` safety** | Static scan of all non-test `.ts` files in `src/ink/**` and `src/lib/pure/**` for imports, globals, clocks/RNG, top-level `let`/`var`, and unfrozen exports | Only `@/lib/pure` and relative imports; `freehand/` imports nothing; zero globals, clocks, RNG, or module-level mutable state | 0 bad imports, 0 `freehand/` imports, 0 globals/clocks/RNG, 0 top-level mutable bindings | **OK** |

---

## 3. Numbered Issues (Most Severe First)

### Issue 1 — **major** — `src/ink/erase.ts:132-139, 277`
- **What is wrong:** `preciseErase` filters surviving slices with `pieceLength(piece) > 0` on **unsnapped** float64 coordinates (`erase.ts:132-139, 277`), whereas `outlineStroke`/`strokeSpine` (`outline.ts:148-149`) and `encodeStroke` (`codec/index.ts:178`) snap sample positions to the `1/64 pt` codec grid (`snapPos`). Whenever an eraser cut lands within `1/128 pt` (`0.0078125 pt`) of a stroke endpoint—or two eraser segments cut within `1/64 pt` of each other—`preciseErase` returns a piece whose unsnapped length is `> 0` but whose snapped spine and encoded record have **zero length** (all samples collapse to one grid point). Worse, `outlineStroke(piece)` then sees `K === 1` (`core.ts:300, 476`) and renders a full-width round `drawDot` protruding `width / 2` back into the region the user just erased, violating `B1a.md` §4 ("non-zero-length pieces").
- **Evidence:**
  ```ts
  const s = makeStroke({ tool: 3, style: { width: 4, stabiliser: 0 }, x: [0, 10], y: [0, 0], t: [0, 80] });
  const pieces = preciseErase(s, [{ x: -0.001, y: 0 }], 8); // erases x <= 9.999
  // Actual: pieces has 1 stroke with x = [9.998999999999993, 10]
  // strokeSpine(pieces[0]) => x = [10, 10], spineLen = 0
  // decodeStroke(encodeStroke(pieces[0])) => x = [10, 10], decLen = 0
  // outlineStroke(pieces[0]) => 13-gon dot centered at (10, 0), minOutlineX = 8.0036 pt (inside erased zone!)
  ```
- **Suggested fix:** Measure `pieceLength` on grid-snapped positions (`snapPos(clampPosition(x[i]))`, `snapPos(clampPosition(y[i]))`), or snap the cut endpoints of `preciseErase` pieces to the `1/64 pt` grid before filtering out zero-length pieces. Add a unit test cutting within `0.001 pt` of an endpoint and asserting `preciseErase` returns `[]` and never produces a piece whose `decodeStroke(encodeStroke(piece))` has zero spine length.

---

### Issue 2 — **major** — `src/ink/builder.ts:122-124` and `src/ink/core.ts:503`
- **What is wrong:** `dirtyBounds()` misses changed `traceOutline` quadratic Bezier segments adjacent to `startCap` when `committedLeft === 1` or `committedRight === 1`. `traceOutline` (`outline.ts:84-88`) traces closed midpoint quadratics `Q(p_i, mid(p_i, p_{i+1}))`. When `left[1]` (`p[1]`) or `right[1]` (`p[L + endCap + R - 2]`) moves, the curves centered at `left[0]` (`p[0]`) and `right[0]` (`p[L + endCap + R - 1]`) move across their full parameter range `t ∈ (0, 1)`, reaching `mid(p[N - 1], left[0])` (`startCap[last]`) and `mid(right[0], startCap[0])`. However, `coreRender` (`core.ts:503`) marks `full = false` as soon as `committedLeft === 1 && committedRight === 1`, and `volatileRange` (`builder.ts:123`) clamps `Math.max(0, fromLeft - 2)` and `r.left + r.endCap + r.right - Math.max(0, fromRight - 2)` instead of wrapping into `startCap`. When a stroke starts in one direction (e.g. `+x`), `startCap` extends to `-radius` (`x < 0`), so changed curve points lie outside `dirtyBounds()` (up to `~0.23 pt` at `width = 16`, which at `4×–8×` zoom is `1–2` device px beyond B1b's `+1` device px pad), leaving wet-ink ghost artifacts near the start cap.
- **Evidence:**
  ```ts
  const b = createOutlineBuilder({ tool: 3, style: style({ width: 4, stabiliser: 0 }), pointerType: 'pen', twistSeen: false });
  b.push([reading(0, 0, 0), reading(5, 0, 8)]); b.current(); b.dirtyBounds();
  b.push([reading(10, 4, 16)]); b.current();
  const dirty = b.dirtyBounds();
  // Actual: dirty = { x: 0, y: -2, w: 11.9978, h: 7.9978 } (x >= 0),
  // while the `right[0] -> startCap[0]` quadratic curve at t = 0.8 moved from
  // (-0.0532, 1.9814) to (-0.0586, 1.9795), outside dirtyBounds!
  ```
  (Note: `builder.test.ts:39,58` wrote `mustCover` with cyclic wrap `p - 2`, confirming the intended invariant, but `gestureArb` did not hit the 2-sample commit → bend case in 200 runs.)
- **Suggested fix:** In `src/ink/core.ts:503`, keep `full: true` until at least **two** vertices are committed on each side (`full: core.committedK < 1 || committedLeft < 2 || committedRight < 2`). Once `committedLeft >= 2 && committedRight >= 2`, `fromLeft - 2 >= 0` and `fromRight - 2 >= 0` stay strictly inside `left` and `right` and never touch `startCap` or wrap around `0`. Add the 3-reading regression test above.

---

### Issue 3 — **major** — `src/ink/builder.ts:245-248`
- **What is wrong:** `createOutlineBuilder` evaluates `hasAngles = isPen && s.hasAngles` **only on sample 0** (`if (buf.length === 0)` at `builder.ts:245-248`). In `toSample` (`sample.ts:97`), when a caller or browser supplies `tiltX`/`tiltY` without `altitudeAngle`/`azimuthAngle` (or when sample 0 has non-finite angles treated as absent per `B1a.md` §2), `s.hasAngles` is `false` whenever `tiltX === 0 && tiltY === 0` (the pen touches down within `±0.5°` of vertical). Every subsequent tilted sample (`1..N`) then has its `altitude` and `azimuth` zeroed in `quantise` (`builder.ts:216-217`), `finish()` omits `altitude` and `azimuth` planes (`builder.ts:371`), and the automatic fountain nib is locked to the `45°` fallback for the entire stroke instead of following the barrel (`B1a.md` §2: *"Angle planes: altitude and azimuth when the pen reports tilt or angles"*). By contrast, `twistOn` (`builder.ts:225-227`) and `pressureSource` (`builder.ts:266-272`) both upgrade mid-stroke.
- **Evidence:**
  ```ts
  const b = createOutlineBuilder({ tool: 2, style: style({ width: 8, nibAngle: 'auto' }), pointerType: 'pen', twistSeen: false });
  b.push([
    reading(0, 0, 0, { tiltX: 0, tiltY: 0 }),
    reading(4, -4, 8, { tiltX: 35, tiltY: 35 }),
    reading(8, -8, 16, { tiltX: 35, tiltY: 35 }),
  ]);
  const { stroke } = b.finish({ createdAt: HLC });
  // Actual: stroke.samples.altitude === undefined && stroke.samples.azimuth === undefined
  ```
- **Suggested fix:** Store `HALF_PI` (`dequantAltitude(255)`) in `buf.altitude` and `0` in `buf.azimuth` for samples before `hasAngles` turns on. If `isPen && !hasAngles && s.hasAngles` on a later sample, set `hasAngles = true`, set `rebuilt = true`, and rebuild `core = newCore()` over `0..i` (the exact mechanism already used at `builder.ts:266-272` when `pressureSource` resolves from `'pending'` to `'measured'`), preserving bit-exact E1 and `dirtyBounds`.

---

### Issue 4 — **minor** — `src/ink/core.ts:483`, `src/ink/freehand/outline.ts:184`, and `src/ink/transform.test.ts:91-94`
- **What is wrong:** Two threshold discontinuities break the documented rigid-motion equivariance bound `√2/32 + R·π/256 + R·(1 − cos(π/13))` (`docs/notes/B1a.md` §4, `transform.test.ts:91-94`):
  1. **3 pt `endNoise` dot jump:** `stepOutlinePoint` (`freehand/outline.ts:184`) skips `!isLast` points with `totalLength - runningLength < endNoise`, where `endNoise = min(3, 0.2 × width)` (`pens.ts:51`). When a 2-point stroke has total length `< endNoise` (up to **3.0 pt** for `width >= 15 pt`), point `0` (`i = 0`) is skipped, leaving `cur.leftLen === 1`, and `coreRender` (`core.ts:483`) falls back to `dotRender(core)` **centered at `(kx[0], ky[0])`**, discarding up to `3 pt` of drawn stroke length. A tiny rigid rotation across the `endNoise` grid boundary flips the stroke between a dot at `p_0` and a capsule from `p_0` to `p_1`, causing a **3.11 pt** Hausdorff jump (`8.2×` the documented `0.38 pt` bound).
  2. **`minDistance` decimation step:** Even on long thin strokes (`width = 0.25`), `dlx² + dly² > minDistance` (`freehand/outline.ts:256, 266`) can keep an offset vertex before a `1/64 pt` snap and skip it after, reaching `0.0712 pt` vs the `0.0495 pt` bound.
- **Evidence:**
  - `makeStroke({ tool: 3, style: { width: 16, stabiliser: 0 }, x: [0, -191.5000001 / 64], y: [0, 0] })` under a `0.001 rad` rotation: `boundaryHausdorff = 3.1122 pt` vs `equivarianceBound = 0.3814 pt`.
  - `fast-check` with `seed = 0x20261207` on `width = 0.25, stabiliser = 19`: `boundaryHausdorff = 0.0712 pt` vs `0.0495 pt`.
- **Suggested fix:** Never skip `i === 0` as `endNoise` in `stepOutlinePoint` (`if (i > 0 && !isLast && totalLength - runningLength < endNoise) return`)—verify first that none of the 12 `OUTLINE_GOLDEN` strokes change (none have `0 < totalLength < endNoise`; all 12 are ~140 pt S-curves or 1-sample dots)—and add the `minDistance` (`width × smoothing`) chord term to `equivarianceBound` and `docs/notes/B1a.md` §4.

---

### Issue 5 — **minor** — `src/ink/shapes/index.ts:370, 779, 840` (and `src/test/ink/shapeCorpus.ts:138`)
- **What is wrong:**
  1. `fit()` (`shapes/index.ts:370`) rounds parameters with `Math.fround(v)` without checking `Number.isFinite` on the resulting f32 values, and `fitLine` (`shapes/index.ts:298-305`) / `resample` (`shapes/index.ts:72-75`) overflow `dx * dx` or `diag` to `Infinity` on large finite float64 coordinates (`> 3.4e38` or `> 1e154`). Both `recognizeShape` and `straightLine` then return non-`null` `ShapeFit` objects containing `NaN` or `Infinity` (`isValidShape(fit) === false`), which throw inside `encodeStroke` instead of returning `null`.
  2. `recognizeShape` (`shapes/index.ts:779`) uses `Math.max(...xs)` / `Math.min(...xs)` argument spread. While `20,000` samples works, passing an unsplit `PointColumns` (`>= 65,537` points in WebKit JSC on iPad, `150,000` in V8) throws `RangeError: Maximum call stack size exceeded`. Every other file in `src/ink/` uses a scalar loop.
- **Evidence:**
  - `recognizeShape({ x: Float64Array.of(0, 1e155, 2e155), y: Float64Array.of(0, 1e155, 2e155) })` → `{ kind: 1, params: [NaN, NaN, NaN, NaN] }` (`isValidShape === false`).
  - `recognizeShape({ x: Float64Array.of(0, 0.5e39, 1e39), y: Float64Array.of(0, 0, 0) })` → `{ kind: 1, params: [0, 0, Infinity, 0] }` (`isValidShape === false`).
  - `straightLine({ x: Float64Array.of(0, 1e39), y: Float64Array.of(0, 0) }, [0], 0.1)` → `{ kind: 1, params: [0, 0, Infinity, 0] }` (`isValidShape === false`).
  - `recognizeShape` on `150,000` samples throws `RangeError`.
- **Suggested fix:** Replace `Math.max(...xs)` / `Math.min(...xs)` with a scalar bounding-box loop, bail out (`return null`) when `!Number.isFinite(diag)`, and guard the return of `recognizeShape` and `straightLine` with `isValidShape(f) ? f : null`.

---

### Issue 6 — **minor** — `src/ink/detmath.ts:7-8` and `THIRD_PARTY_LICENSES.md` §4
- **What is wrong:** `src/ink/detmath.ts:7-8` states `the fdlibm minimax kernels (FreeBSD k_sin.c / k_cos.c, public domain, Sun Microsystems)` and adapts the constants (`PIO2_1`, `PIO2_1T`, `S1..S6`, `C1..C6`) and Horner evaluation structure of FreeBSD `lib/msun/src/k_sin.c` and `k_cos.c`. Upstream `fdlibm` / FreeBSD `k_sin.c` is **not** public domain; it carries Sun Microsystems' 1993 permissive (`SunPro`) licence requiring preservation of its copyright and permission notice, and `AGENTS.md` requires recording the licence of every third-party addition.
- **Evidence:** Upstream FreeBSD `lib/msun/src/k_sin.c` lines 1–10:
  ```c
  /* Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
   * Developed at SunSoft, a Sun Microsystems, Inc. business.
   * Permission to use, copy, modify, and distribute this
   * software is freely granted, provided that this notice is preserved. */
  ```
- **Suggested fix:** Either (a) preserve Sun Microsystems' 6-line copyright and permission notice in `src/ink/detmath.ts`, add an entry to `THIRD_PARTY_LICENSES.md` §4 ("Vendored Source"), and flag `SunPro` for coordinator confirmation under ADR-0007 §8; or (b) replace `detmath.ts` with a clean-room degree-11/12 Remez/Taylor polynomial on `[-π/4, π/4]` computed from scratch in Python (note: `detSin`/`detCos` only evaluate within ~1 ulp of `sin`/`cos` on `CAP_TABLES` and `nibVector`, well inside `OUTLINE_GOLDEN`'s `1e-9 pt` tolerance, and keep `OUTLINE_GOLDEN` verified).

---

### Issue 7 — **nit** — `src/ink/README.md:17, 27, 29`
- **What is wrong:**
  - Line 17 says `positions 1/32 pt`; actual grid is `1/64 pt` (`POS_SCALE = 64` in `src/ink/quant.ts:13`, ADR-0003 §3, `B1a.md` §6).
  - Line 29 cites `ADR-0003 §6` (Blobs) instead of `ADR-0003 §3` (Stroke codec v1) and lists `B2 storage` as a consumer of `codec/`, contradicting A4 F8 (`B2` handles opaque `Uint8Array`s and imports nothing from `src/ink`; consumers are `B1b, B7, B10, B13`).
  - Line 27 lists only `B1b` as consumer of `erase.ts`, omitting `B3` (precise eraser tool owner).
- **Suggested fix:** Update lines 17, 27, and 29 of `src/ink/README.md` (`1/64 pt`; `B1b, B3`; `ADR-0003 §3` and `B1b, B7, B10, B13`).

---

### Issue 8 — **nit** — `src/ink/shapes/index.ts:2, 208, 281, 590, 759, 818, 837, 919`
- **What is wrong:** Commit `3dac742` (`style(ink): drop the BOM from shapes/index.ts`) double-encoded UTF-8 characters via Windows-1252, leaving mojibake across 8 JSDoc/comment lines (`Â§` for `§`, `â€“` for `–`, `Ï€` for `π`, `â†’` for `→`, `â‰ˆ` for `≈`, `â‰¤` for `≤`).
- **Suggested fix:** Restore clean UTF-8 characters (`§`, `–`, `π`, `→`, `≈`, `≤`) in those 8 comment lines.

---

## 4. Deliverables Audit & Public API Verification

Checked every deliverable (`B1a.md` §1–§8), every allowed path (`B1a.md` lines 31–39), every binding public name, and every listed test:

- **Allowed paths:** All 43 changed files fall strictly inside `src/ink/**` (no `scribble.ts`), `src/test/ink/**`, `src/lib/pure/{geometry.ts,geometry.test.ts,README.md}`, `scripts/ink-adaptive-golden.py`, `THIRD_PARTY_LICENSES.md`, and `docs/notes/B1a.md`. Zero edits to `package.json`, lockfile, root configs, coordinator-owned docs, `design/`, `engine/`, `model/`, `storage/`, `ui/`, or `app/`.
- **Deliverable 1 (Shared geometry & types):** Done (`src/lib/pure/geometry.ts:8-118`, `src/ink/types.ts:7-98`). All geometry types/helpers and stroke types exist, are readonly, and are exported from both `geometry.ts` and `src/ink/index.ts:8-38`.
- **Deliverable 2 (Samples & stabiliser):** Partly done — `PointerReading`, `toSample`, `tiltToSpherical`, `pressureSource`, `createSamplePool`, `stabilizerParams`, `stepStabilizer`, `filterBatch` all exist and pass rotation-commutativity and USB-C Pencil zero-pressure probes (`src/ink/sample.ts`, `src/ink/stabilizer.ts`), **except** `builder.ts` locks `hasAngles` on sample 0 only (**Issue 3**).
- **Deliverable 3 (Pens, vendored `perfect-freehand`, outlines, builder):** Partly done — `freehand/outline.ts`, `pens.ts`, `core.ts`, `outline.ts`, `builder.ts` implement all four P0 pen formulas verbatim, calligraphy-degree nib convention, tilt-weighted doubled-angle auto-nib smoothing, `canRender`, `traceOutline`, `outlineStroke`, `strokeSpine`, and bit-exact E1 streaming/batch parity, **except** `dirtyBounds()` misses start-cap Bezier changes when `committedLeft === 1` or `committedRight === 1` (**Issue 2**) and `detmath.ts` omits Sun's `fdlibm` notice (**Issue 6**).
- **Deliverable 4 (Bounds, hit-testing, lasso, erasers, transforms):** Partly done — `strokeBounds`, `maxFootprintRadius`, `strokeTouches`, `pointInPolygon` (nonzero), `lassoSelectsStroke` (by spine length, `< 5` samples / zero-length fallback), `lassoAreaFraction` (exact vertical-slab nonzero intersection), `sliceStroke`, and `bakeTransform` (including SVD ellipse refit and reflection roll-sense negation) are all implemented (`src/ink/{hit,erase,transform}.ts`), **except** `preciseErase` can emit sub-grid pieces that collapse to zero-length strokes (**Issue 1**) and short strokes under `endNoise` violate the equivariance bound (**Issue 4**).
- **Deliverable 5 (Shapes):** Done with minor edge-case gap (**Issue 5**) — `recognizeShape`, `snapAngle`, `straightLine`, `shapeSamples`, `shapeVertices`, and `SHAPE_CONFIG` (`src/ink/shapes/{config,index}.ts`) recognise all 6 codec shape kinds (including square/circle `> 0.9` rules, `10°` axis snap, 4–8 corner non-rectangular polygons, and `0.6` ellipse tie-breaker) and reproduce the corpus counts in `docs/notes/B1a.md` §3 (`shapes.test.ts:586-653`).
- **Deliverable 6 (Codec v1):** Done (`src/ink/codec/{index,varint}.ts`). Byte-exact against `ADR-0003` §3 and `B1a.md` §6, arithmetic 53-bit varints/zigzag, wrapped `−128..127` angle deltas rejecting non-canonical `+128`, pre-allocation `planes * count - 1` check, total `decodeStroke` covering all 12 `DecodeFailure` reasons, and canonical `encode(decode(b)) = b`.
- **Deliverable 7 (Colour, F11 parity, golden):** Done (`src/ink/color.ts`, `src/test/ink/{designTokens,adaptiveGolden}.ts`, `scripts/ink-adaptive-golden.py`). Zero imports from `@/design` in production `src/ink/**`; exact F11 parity test (`color.test.ts:58-85`); 8,192 golden entries (`117 KB < 200 KB`) with **0 exceptions**; all 7 worked examples exact; `--check` exits 0.
- **Deliverable 8 (Documentation & licences):** Partly done — `THIRD_PARTY_LICENSES.md` §4 lists `perfect-freehand@1.2.3` accurately, and `src/ink/README.md` documents E1, D3, golden regeneration, and benches, **except** `detmath.ts` licence attribution (**Issue 6**) and stale grid/ADR/consumer details in `src/ink/README.md` (**Issue 7**). Also in `docs/notes/B1a.md` §2 (`codec` row), `B10` should be listed alongside `B1b, B7, B13` as a consumer.
- **Missing deliverables:** None. Every binding export in `B1a.md` is present in `src/ink/index.ts` and pinned by `src/ink/index.test.ts`.

---

## 5. Review of Author's Decisions, Deviations & Proposals (`docs/notes/B1a.md` §12–§13)

1. **Deviation 1 (Filter output snapped to `1/64 pt`; filter state unsnapped):** **Approve.** Essential so live wet ink and decoded `outlineStroke` see bit-identical coordinates without quantisation drift inside One Euro's velocity state.
2. **Deviation 2 (Ternary search `ERASE_MIN_STEPS = 60` + bisection `ERASE_CUT_STEPS = 50`):** **Approve** (modulo **Issue 1** grid-length check). `g(u) = dist(p(u), seg) − r − hw(u)` is genuinely convex on each eraser segment because Euclidean distance to a convex segment composed with an affine map minus an affine width is convex.
3. **Deviation 3 (`dirtyBounds` includes the peeked tail):** **Approve** (once **Issue 2** is fixed). Wet ink draws the predicted tail on `canvas.wet` and must clear its previous bounds on the next `pointermove`.
4. **Deviation 4 (`OutlineBuilderOptions.twistSeen: boolean` required):** **Approve.** Prevents B1b from accidentally forgetting to wire `bridge.caps.twistSeen` (ADR-0006 §8).
5. **Deviation 5 (`outlineStroke` throws `invariant` on unsupported `algorithmVersion`):** **Approve.** Matches `B1a.md` §3 (`SUPPORTED_ALGORITHM_VERSIONS = [1]`); `decodeStroke` already rejects unknown `algorithmVersion`s with `{ ok: false, reason: 'unsupported-algorithm' }` (D3), and B1b gates tool codes with `canRender`.
6. **Deviation 6 (`straightLine` returns `null` for zero-length strokes):** **Approve** (add finite f32 check per **Issue 5**). A zero-length hold has no direction to snap.
7. **Deviation 7 (`RecognizeOptions { kinds?, config? }`, rejected rectangle falls back to 4-gon when `polygon` is allowed):** **Approve.** Default behaviour (`options` omitted) strictly satisfies `B1a.md` §5 ("not a rectangle"); optional `kinds`/`config` cleanly supports B3/B12 callers and boundary tests.
8. **Deviation 8 (Extra documented constants in `SHAPE_CONFIG`):** **Approve.** Every constant lives once in `src/ink/shapes/config.ts` with rationale/citation and has two-sided boundary tests in `shapes.test.ts:303-559`.
9. **Deviation 9 (`shapeVertices` optional `spacing = 2` parameter):** **Approve.** Cleanly supports `shapeSamples`'s `MAX_SAMPLES` cap on huge ellipses (`shapes/index.ts:926-930`).
10. **Deviation 10 (`FLAG` exported from barrel as `CODEC_FLAG`):** **Approve.** `B1a.md` did not bind the constant name `FLAG` in §6, and `CODEC_FLAG` is clearer at package root.
11. **Deviation 11 (Local adaptations in vendored `freehand/outline.ts`):** **Approve** (modulo **Issue 4** on `i === 0` `endNoise`). Required by `B1a.md` §3; provenance and 8-item change list verified against upstream `1.2.3`.
12. **Deviation 12 (Chord sagitta term `R·(1 − cos(π/13))` in equivariance bound):** **Approve in principle, incomplete in practice** — needs the `i === 0` `endNoise` fix and `minDistance` decimation term (**Issue 4**).
13. **Deviation 13 (Exact bounding-box quick reject in `lassoSelectsStroke`):** **Approve.** Mathematically sound because `stepStabilizer` clamps each step with `between(..., state.x, x)` and `snapPos` is monotone, so the spine stays inside the snapped raw sample box.
14. **Author §9 / §13 follow-ups (rbush culling + spine/bounds caching in B1b/B3; B3 re-encode measurement):** **Agree.** Brute-force `lassoSelectsStroke` over 3,000 unindexed strokes re-runs `strokeSpine` 3,000 times (`~280–460 ms`); B1b's `Path2D`/bbox cache + rbush (ADR-0002 §6, §8) and B3's transform re-encode budget measurement directly address this. Also note for Q1: in Vitest 5 bench mode, project names gain ` (bench)`, so `--project "node*"` filters to Node only and avoids starting the slower `jsdom (bench)` worker (which timed out starting under heavy machine load after `node (bench)` finished).

---

## 6. Checked and Fine

- **CI & coverage:** All 9 `npm run ci` stages green; `tsconfig.ink.json` (`lib: ["ES2023"]`, `types: []`) compiles cleanly in isolation; coverage in `ci` exceeds the 85/80 bar (`src/ink` 99.43% lines / 83.2% branches, `ink/codec` 99.58% / 89.86%, `ink/freehand` 100% / 100%, `ink/shapes` 97.91% / 86.03%, `src/lib/pure` 100% / 100%).
- **Geometry (`src/lib/pure/geometry.ts`):** `Matrix` `[a,b,c,d,e,f]` order matches Canvas2D/`DOMMatrix`; `multiplyMatrix(a, b)` applies `b` first; `invertMatrix` guards singular, overflowed, and underflowed determinants (`1e-320`, `1e308`); `inflate` preserves center when clamping negative sizes to `0`.
- **Samples & stabiliser (`sample.ts`, `stabilizer.ts`):** W3C Pointer Events Level 3 `tiltToSpherical` verified across axes and `±90°`; `pressureSource` implements the 3-reading zero-pressure `buttons !== 0` USB-C Pencil probe (`'pending'` → `'simulated'` at 3 readings or `finish()`); `SamplePool` reuses SoA `Float64Array`s without cross-stroke aliasing (`finish` slices exact-length columns); builder hot path allocates no per-sample typed arrays (`p50 = 0.021 ms`, `p95 = 0.101 ms` per `pointermove` on loaded desktop).
- **Codec v1 (`codec/index.ts`, `codec/varint.ts`):** Verified header offsets `0..23`, manual base64url ↔ 12-byte `recordingId` bijection (no `atob`/`Buffer`), `u48` HLC `ms` + `u16` `counter`, arithmetic 53-bit LEB128/zigzag, monotone `dt` clamping, wrapped mod-256 angle deltas rejecting `+128` (`r.value > 255`) for canonical `encode(decode(b)) = b`, subarray byteOffset handling, and ADR-0003 §3 error bounds (`<= 1/128 pt`, `<= 1/8 ms`, `<= 1/510` pressure, `<= π/256` azimuth/twist).
- **Pens & nib math (`pens.ts`, `core.ts`):** All four width models match ADR-0002 §7 verbatim; right-handed azimuth (`45°–60°`) places the auto fountain broad edge rising to the right (`45°–30°` calligraphy); causal doubled-angle tilt-weighted smoothing has no fixed prior; `bakeTransform` (`transform.ts`) accurately maps explicit nibs, azimuth planes, twist-only nibs, reflections (negating roll sense), non-uniformly scaled rectangles (→ 4-gon), and sheared ellipses (exact 2×2 SVD).
- **Hit-testing & lasso (`hit.ts`):** `strokeBounds` contains all outlines; `strokeTouches` handles interior starts, crossing segments, and radius thresholds; `lassoSelectsStroke` judges by spine length with `< 5` samples / zero-length fallback; `lassoAreaFraction` exact slab integration matches Monte Carlo / dense grid across self-crossing nonzero lassos.
- **Colour (`color.ts`):** Verified 6,000 random 24-bit `#RRGGBB` pairs against `docs/design/tools/contrast.py` with **zero discrepancies**; Python half-to-even `round`, floored `%`, `abs(v) ** (1/3)`, 24 gamut bisection steps, and `1e-6` epsilon are ported faithfully; all 20 curated + Okabe-Ito pens pass `>= 4.5:1` on all 5 papers, and custom pens reach `>= 4.5:1` outside white-out (`C < 0.035 && L >= 0.96`).
- **Vendored `perfect-freehand` (`src/ink/freehand/outline.ts`):** Verified directly against GitHub `f56f097e0e211fffa1601b93883e4d9f9dccf122` and npm `perfect-freehand@1.2.3` (`sha512-bHZSfqDHGNlPpgH2yxXgPHlQSPpEbo+qg7li0M78J9vNAi2yjwLeA4x79BEQhX44lEWpCLSFCeRZwpw0niiXPA==`). MIT header, provenance, `THIRD_PARTY_LICENSES.md` §4 entry, zero imports, and all 8 change-list items are complete and accurate.
- **Benchmarks (`src/test/ink/ink.bench.ts`, run once on loaded machine):**
  - Builder `push + peek` per `pointermove` (`n = 19,200`): `p50 = 0.0214 ms`, **`p95 = 0.1013 ms`** (ADR-0002 §11 budget `<= 4 ms p95` easily met on desktop).
  - Whole 240-move fountain stroke + `finish`: `min = 6.15 ms`, `mean = 20.64 ms`.
  - `outlineStroke` (120 samples): `min = 0.13–0.18 ms`, `mean = 0.47–0.83 ms` across the 4 pens.
  - `strokeTouches` (1 move vs 3,000 outlines, brute force): `min = 2.22 ms`, `mean = 3.67 ms`.
  - `lassoSelectsStroke` (3,000 strokes, brute force): `min = 279.48 ms`, `mean = 460.83 ms` (B1b/B3 add rbush + cached spines).
  - `decodeStroke + outlineStroke` (1,000 strokes): `min = 423.58 ms`, `mean = 1,052.46 ms` under load + Vitest getter overhead.
  - `bakeTransform + encodeStroke` (1,000 strokes): `min = 110.91 ms`, `mean = 304.87 ms` under load + Vitest getter overhead (ADR-0002 §8 `< 20 ms` re-encode budget is owned/measured by B3 and Q1).

---

## 7. Unverified Items

- **Real-iPad performance budgets (ADR-0002 §11, ADR-0002 §8 `< 20 ms` re-encode):** **unverified** (Windows 11 desktop under parallel load only; owned by Q1/B3 on physical iPad).
- **Apple Pencil Pro barrel roll (`twist`) zero angle and rotation sense on WebKit / WKWebView:** **unverified** (`pens.ts:119`, ADR-0006 §4; owned by H1/B15 on physical Pencil Pro).
- **Apple Pencil (USB-C) real-device `pressure === 0` event stream and WebKit Bug 284852 coalesced-event behavior:** **unverified** on physical iPad hardware (owned by H1/Q1).
