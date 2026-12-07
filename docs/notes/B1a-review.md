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


---

## Re-check (2026-12-07)

RE-CHECK: FIX NEEDED

- **Reviewed commit:** `b05e76b` on `Kav1n/b1a-ink-math` (diff from `d7732c9`: 19 files in `src/`, `THIRD_PARTY_LICENSES.md`, and `docs/notes/B1a.md`; zero edits outside B1a's allowed paths)
- **Rulings (`docs/task-specs/reviews/B1a-fix.md`):** 7 met (`C1`, Rulings 2, 3, 4, 5, 7, 8) · **1 not met** (Ruling 6 / Issue 5)
- **New / remaining issues:** 0 blockers · 0 major · 1 minor · 2 nits

### 1. Rulings Verification Table

| Issue | Ruling (`B1a-fix.md`) | Fix evidence (`file:line`) | Test (`file:line`) | Mutation probe (`d7732c9` source → test) | Status |
|---|---|---|---|---|---|
| **C1** (fountain taps & short strokes vanish) | Ruling 1: short-stroke rule documented in README + note; (a) area `>= 0.7 × tap` across sweep under `OUTLINE_FILL_RULE`; (b) continuous within `step + equivarianceBound`; (c) `OUTLINE_GOLDEN` & E1/prefix/`dirtyBounds` hold; (d) `L = 0` taps bit-exact | `src/ink/pens.ts:38-41, 61-85, 126-138`; `src/ink/core.ts:366-435, 442-450, 541-656, 671-820`; `src/ink/README.md:52-76`; `docs/notes/B1a.md:354, 376-416, 451-470` | `src/ink/short.test.ts:104-164`; `src/test/ink/raster.ts:12-110` | `core.ts → d7732c9`: `[C1a]` failed (`exit 1`), `[C1b]` failed (`exit 1`); `b05e76b`: both passed (`exit 0`); independent unpadded Hausdorff sweep (`max d/limit = 0.685`) and `L = 0` digest (`35098e35` on both `d7732c9` and `b05e76b`) passed | **OK** |
| **Issue 1** (zero-length erase pieces) | Ruling 2: snap interpolated cuts to `1/64 pt` grid via `snapPos(clampPosition(...))`; drop zero-length snapped pieces; `null` untouched, `[]` fully erased; repro + `< 1/64 pt` double-cut + codec round-trip property | `src/ink/erase.ts:80-83, 139-146, 284` | `src/ink/erase.test.ts:226-294` (300 runs: 222 hits, 34 fractional-cut pieces) | `erase.ts → d7732c9`: unit repro failed (`exit 1`) and property failed (`exit 1`); `b05e76b`: both passed (`exit 0`) | **OK** |
| **Issue 2** (`dirtyBounds` & start-cap curves) | Ruling 3: `full` until 2 committed vertices per side + `span(lo, hi)` 1-ulp rounding guard; check every changed traced segment `(start, control, end)` including peeked tail with zero pad; targeted turn generator + 3-reading repro | `src/ink/core.ts:650`; `src/ink/outline.ts:111`; `src/lib/pure/geometry.ts:78-100, 135`; `docs/notes/B1a.md:356, 466-467` | `src/ink/builder.test.ts:66-106, 150-191, 361-386`; `src/lib/pure/geometry.test.ts:86-124` | `core.ts → d7732c9`: 3-reading repro failed (`exit 1`) and `turnGestureArb` property failed (`exit 1`); `b05e76b`: both passed (`exit 0`), plus 300-run independent control-hull probe (`eps = 0`) | **OK** |
| **Issue 3** (angle planes turn on mid-stroke) | Ruling 4: pen turns angles on at first reporting sample; earlier samples stored vertical (`π/2, 0`, zero tilt weight); core rebuilt over `0..i`; touch/mouse/no-angle pen omit planes | `src/ink/builder.ts:168, 250-258, 276-282` | `src/ink/builder.test.ts:388-488` | `builder.ts → d7732c9`: repro failed (`exit 1`) and first-`k` property failed (`exit 1`); `b05e76b`: all 3 tests passed (`exit 0`) | **OK** |
| **Issue 4** (`minDistance` decimation term) | Ruling 5: derive `width × smoothing` from `dlx² + dly² > minDistance` (`(width × smoothing)²`), add to `equivarianceBound` and note §4, add `seed = 0x20261207`, `width = 0.25` test | `src/test/ink/fixtures.ts:439-450`; `docs/notes/B1a.md:123-129, 358` | `src/ink/transform.test.ts:93-145` | `0x20261207` `thin` property passes against `d7732c9`'s bound on both `b05e76b` (`max 0.448×`) and `d7732c9` (`0.501×`), and `endNoise` test passes on `d7732c9` (`8.38 pt` bound `> 3.11 pt` jump); see Coordinator Open Points & Nit R2 for the deterministic `3.79 pt` (`9.94×` old bound) decimation case | **OK** |
| **Issue 5** (shapes on extreme input) | Ruling 6: scalar min/max loops (no call spread in `src/ink`); `null` on non-finite intermediates/f32 params; `isValidShape` guard; property (`±1e300`, `1e-300`, mixed scales) + `70,000`-sample test over **every exported shapes function** | `src/ink/shapes/index.ts:787-803, 828-836, 880, 889` (`recognizeShape` & `straightLine` guarded; `shapeVertices` & `shapeSamples` unguarded at extreme scales) | `src/ink/shapes/shapes.test.ts:304-347` (tests only `recognizeShape` & `straightLine`; omits `snapAngle`, `shapeVertices`, `shapeSamples`) | `shapes/index.ts → d7732c9`: repros (`exit 1`) and property (`exit 1`) failed (`70k` passed in Node V8 since V8's stack limit is ~125k vs WebKit's 65k); **however**, `shapeVertices` hangs (`3.14e20` steps) on a `1e20` circle fit and `shapeSamples` returns 0-sample invalid strokes or unencodable `> 2^44 pt` strokes (Issue R1) | **NOT MET** |
| **Issue 6** (`fdlibm` notice) | Ruling 7: verbatim Sun 1993 notice at top of `detmath.ts` with FreeBSD URLs, commit, and adaptations; `THIRD_PARTY_LICENSES.md` §4 entry (`SunPro`) | `src/ink/detmath.ts:1-25`; `THIRD_PARTY_LICENSES.md:74` | Inspected against upstream FreeBSD `k_sin.c` / `k_cos.c` | n/a (documentation/licence; Sun notice is verbatim; commit marked `unverified` offline — verified SHA in Nit R3) | **OK** |
| **Issues 7 & 8** (README, note §2, UTF-8 mojibake) | Ruling 8: `README.md` `1/64 pt`, `erase.ts` `B1b, B3`, `codec/` `ADR-0003 §3` & `B1b, B7, B10, B13`; note §2 `B10`; clean UTF-8 in `shapes/index.ts` | `src/ink/README.md:17, 26, 29`; `docs/notes/B1a.md:47`; `src/ink/shapes/index.ts:2-5, 212, 245, 556, 598, 767, 844, 862, 945` | Scripted scan across `src/ink/**` for `Â`, `â€`, `Ï`, `Ã`, and BOM → `0` hits | n/a (documentation/comments) | **OK** |

**Coordinator open points:**
1. **`algorithmVersion` stays `1`:** Confirmed `src/test/ink/outlineGolden.ts`, `src/ink/codec/codec.test.ts`, `src/test/ink/adaptiveGolden.ts`, and `src/ink/freehand/outline.ts` have **zero diff** from `d7732c9`, `python scripts/ink-adaptive-golden.py --check` exits `0`, and no test pins the old short-stroke shapes.
2. **Issue 4 `seed = 0x20261207` property vs `d7732c9` bound:** Running `transform.test.ts:93-135`'s `thin` property (`1,000` runs) against `d7732c9`'s bound formula (`√2/32 + R·π/256 + R·(1 − cos(π/13))`) passes all 1,000 runs on both `b05e76b` (`max d/oldBound = 0.448`) and `d7732c9` (`0.501`), because its custom `thin` generator omits `simulated` pressure, `angles`, `twist`, and explicit `nibAngle` — it would **not** have caught the original defect. A deterministic gentle-bend case that **does** exceed the `d7732c9` bound on `b05e76b` purely via `dlx² + dly² > minDistance` decimation (`50` vs `51` vertices, no `90°` corner) is `makeStroke({ tool: 3, style: { width: 16, stabiliser: 0 }, x: [0, 20, 24.75, 45, 65], y: [0, 0, 3, 0, 0] })` under `[cos 0.19, sin 0.19, −sin 0.19, cos 0.19, 0.1, −0.1]`: `boundaryHausdorff = 3.7904 pt` (`9.94×` the old `0.3814 pt` bound, within the new `8.3814 pt` bound).

---

### 2. Independent C1 Table & Visual Judgement

Measured with an independent reviewer Bezier flattener (32 subdivisions per quadratic) and 512-scanline nonzero rasteriser (`pressure = 0.5`, `5` evenly spaced horizontal samples; cell format `area pt² (ratio to L = 0)`), comparing `d7732c9` (`core.ts`) against `b05e76b`:

| Pen | Width | Version | L = 0 | L = 0.5 pt | L = 1 pt | L = 2 pt | L = 3 pt | L = 6 pt |
|---|---|---|---|---|---|---|---|---|
| ballpoint | 2 | `d7732c9` | 1.90 (1.00) | 2.78 (1.46) | 3.58 (1.88) | 5.17 (2.72) | 6.78 (3.57) | 11.58 (6.09) |
| | | `b05e76b` | 1.90 (1.00) | 2.78 (1.46) | 3.58 (1.88) | 5.17 (2.72) | 6.78 (3.57) | 11.58 (6.09) |
| ballpoint | 4 | `d7732c9` | 7.60 (1.00) | 7.60 (1.00) | 11.10 (1.46) | 14.30 (1.88) | 17.50 (2.30) | 27.11 (3.57) |
| | | `b05e76b` | 7.60 (1.00) | 9.50 (1.25) | 11.10 (1.46) | 14.30 (1.88) | 17.50 (2.30) | 27.11 (3.57) |
| ballpoint | 8 | `d7732c9` | 30.40 (1.00) | 30.40 (1.00) | 30.40 (1.00) | 44.41 (1.46) | 50.81 (1.67) | 70.00 (2.30) |
| | | `b05e76b` | 30.40 (1.00) | 34.82 (1.15) | 38.02 (1.25) | 44.41 (1.46) | 50.81 (1.67) | 70.00 (2.30) |
| fountain | 2 | `d7732c9` | 2.14 (1.00) | **0.01 (0.00)** | **0.09 (0.04)** | **0.56 (0.26)** | **1.44 (0.67)** | 4.67 (2.18) |
| | | `b05e76b` | 2.14 (1.00) | 2.70 (1.26) | 3.09 (1.44) | 3.73 (1.74) | 4.33 (2.02) | 5.98 (2.79) |
| fountain | 4 | `d7732c9` | 8.57 (1.00) | 8.57 (1.00) | **0.02 (0.00)** | **0.33 (0.04)** | **0.71 (0.08)** | **5.73 (0.67)** |
| | | `b05e76b` | 8.57 (1.00) | 9.91 (1.16) | 10.80 (1.26) | 12.36 (1.44) | 13.61 (1.59) | 17.31 (2.02) |
| fountain | 8 | `d7732c9` | 34.30 (1.00) | 34.30 (1.00) | 34.30 (1.00) | **0.03 (0.00)** | **0.72 (0.02)** | **2.77 (0.08)** |
| | | `b05e76b` | 34.30 (1.00) | 37.70 (1.10) | 39.62 (1.16) | 43.19 (1.26) | 46.49 (1.36) | 54.46 (1.59) |
| fineliner | 2 | `d7732c9` | 2.96 (1.00) | 4.08 (1.38) | 5.08 (1.71) | 7.08 (2.39) | 9.08 (3.06) | 15.07 (5.09) |
| | | `b05e76b` | 2.96 (1.00) | 4.08 (1.38) | 5.08 (1.71) | 7.08 (2.39) | 9.08 (3.06) | 15.07 (5.09) |
| fineliner | 4 | `d7732c9` | 11.85 (1.00) | 11.85 (1.00) | 16.32 (1.38) | 20.32 (1.71) | 24.31 (2.05) | 36.31 (3.06) |
| | | `b05e76b` | 11.85 (1.00) | 14.32 (1.21) | 16.32 (1.38) | 20.32 (1.71) | 24.31 (2.05) | 36.31 (3.06) |
| fineliner | 8 | `d7732c9` | 47.41 (1.00) | 47.41 (1.00) | 47.41 (1.00) | 65.28 (1.38) | 73.28 (1.55) | 97.24 (2.05) |
| | | `b05e76b` | 47.41 (1.00) | 53.31 (1.12) | 57.30 (1.21) | 65.28 (1.38) | 73.28 (1.55) | 97.24 (2.05) |
| highlighter | 2 | `d7732c9` | 1.33 (1.00) | 1.00 (0.75) | 2.00 (1.50) | 3.99 (2.99) | 5.99 (4.49) | 11.98 (8.98) |
| | | `b05e76b` | 1.33 (1.00) | 2.00 (1.50) | 2.67 (2.00) | 3.99 (2.99) | 5.99 (4.49) | 11.98 (8.98) |
| highlighter | 4 | `d7732c9` | 5.33 (1.00) | 5.33 (1.00) | 3.99 (0.75) | 7.99 (1.50) | 11.98 (2.25) | 23.96 (4.49) |
| | | `b05e76b` | 5.33 (1.00) | 6.67 (1.25) | 8.00 (1.50) | 10.67 (2.00) | 13.33 (2.50) | 23.96 (4.49) |
| highlighter | 8 | `d7732c9` | 21.33 (1.00) | 21.33 (1.00) | 21.33 (1.00) | 15.97 (0.75) | 23.96 (1.12) | 47.91 (2.25) |
| | | `b05e76b` | 21.33 (1.00) | 24.00 (1.13) | 26.67 (1.25) | 32.00 (1.50) | 37.33 (1.75) | 53.33 (2.50) |

Across our independent multi-direction sweep (`pressures = 0.2, 0.5, 1.0`; `widths = 0.5–16` plus `24` for highlighter; `2–8` samples; `0–40 pt`; `0°, −45°, +45°, 90°`), minimum area ratios were **ballpoint `1.000`**, **fineliner `1.000`**, **highlighter `0.969`** (at `90°`, `w = 2, p = 0.2, n = 3, L = 63/64`), and **fountain `0.873`** (at `−45°` hairline axis, `w = 8, p = 1, n = 3, L = 31.98 pt`), all comfortably above `0.70`, and exact unpadded Hausdorff stayed within `0.685 × (step + equivarianceBound)`.

**Visual judgement (`$env:TEMP\nen-b1ar\fountain_short_strokes.png`, 4×4 supersampled at 10 px/pt):** Short fountain marks look like natural, confident pen ink across widths 2, 4, 6, and 8 pt. Stationary taps (`L = 0`) and slightly drifted i-dots (`0.5–1 pt`) render as clean round/oval drops without pinching; 2–6 pt commas, apostrophes, and acute accents form smooth capsules and teardrops with rounded heads and gentle tapers; and as strokes approach `shortRange` (`4 × width`), the rounded ends narrow seamlessly into the classic double-tapered italic profile with no blobs, notches, or sudden width jumps (sharp >90° corners near `shortRange`, such as a tight check-mark vertex transitioning from broad downstroke to hairline upstroke, show upstream `perfect-freehand`'s standard semicircular corner cap, unchanged from `d7732c9`). Short highlighter marks keep crisp chisel ends throughout `0 < L < width`.

---

### 3. `npm run ci` Result & Benchmark Comparison (`b05e76b`)

Ran `. .\scripts\env.ps1; $env:E2E_WORKERS = '2'; $env:E2E_PORT = '5870'; npm run ci` once at `b05e76b`. All 9 stages passed in **789.22s** (`13m13s` wall-clock).

```text
==================================================================================
NotEnoughNotes CI Summary
==================================================================================
  [1/9] format:check   PASS    20.13s  Prettier format check
  [2/9] lint           PASS   185.52s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    25.45s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     3.13s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   344.31s  Vitest unit tests & coverage thresholds
         projects: node: 283 ran, 0 skipped · jsdom: 3 ran, 0 skipped
  [6/9] build          PASS    70.05s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS   129.06s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 6 ran, 2 skipped · webkit-portrait: 6 ran, 2 skipped · chromium-landscape: 8 ran, 0 skipped · webkit-pro13: 1 ran, 0 skipped · webkit-1024: 1 ran, 0 skipped · webkit-split: 1 ran, 0 skipped · webkit-slim: 1 ran, 0 skipped · chromium-desktop: 1 ran, 0 skipped
  [8/9] check:deps     PASS     7.80s  Licences, singletons & exclusions
  [9/9] audit          PASS     3.77s  Security vulnerability audit
----------------------------------------------------------------------------------
  Result: ALL STAGES PASSED · Total duration: 789.22s
==================================================================================
```

- **Coverage (`b05e76b`, thresholds 85% statements/lines/functions, 80% branches):**
  - All files: `98.42%` stmts · `83.70%` branches · `100%` funcs · `98.69%` lines
  - `src/ink`: `98.32%` stmts · `80.90%` branches · `100%` funcs · `98.76%` lines
  - `src/ink/codec`: `99.65%` stmts · `89.86%` branches · `100%` funcs · `99.58%` lines
  - `src/ink/freehand`: `100%` · `100%` · `100%` · `100%`
  - `src/ink/shapes`: `97.52%` · `85.84%` · `100%` · `97.63%`
  - `src/lib/pure`: `100%` · `100%` · `100%` · `100%`

- **Benchmark comparison (`npx vitest bench --run src/test/ink/ink.bench.ts --project "node*"`, run once):**

| Benchmark | Review (`d7732c9`) | Re-check (`b05e76b`) | Assessment |
|---|---|---|---|
| Builder `push + peek` per `pointermove` (`p50` / `p95`) | `0.0214 ms` / `0.1013 ms` | `0.0220 ms` / **`0.0682 ms`** | No regression (`<< 4 ms` ADR-0002 §11 budget) |
| Whole 240-move fountain stroke + `finish` (`min` / `mean`) | `6.15 ms` / `20.64 ms` | `4.33 ms` / `9.16 ms` | Faster (lighter machine load; zero regression) |
| `outlineStroke` 120 samples `mean`: ballpoint / fineliner / fountain / highlighter | `0.47–0.83 ms` (`min 0.13–0.18 ms`) | `0.237 / 0.247 / 0.330 / 0.331 ms` (`min 0.088–0.121 ms`) | No regression |
| `strokeTouches` (3,000 outlines) `mean` | `3.67 ms` | `2.50 ms` | Unchanged code, faster under lower load |
| `lassoSelectsStroke` (3,000 strokes) `mean` | `460.83 ms` | `208.29 ms` | Unchanged code, faster under lower load |
| `bakeTransform + encodeStroke` (1,000 strokes) `mean` | `304.87 ms` | `58.61 ms` | Unchanged code, faster under lower load |
| `decodeStroke + outlineStroke` (1,000 strokes) `mean` | `1,052.46 ms` | `183.30 ms` | Faster under lower load |

---

### 4. New & Remaining Issues (Most Severe First)

#### Issue R1 — **minor** — `src/ink/shapes/index.ts:801, 880, 931, 954-989`, `src/ink/stroke.ts:100-109`, and `src/ink/shapes/shapes.test.ts:311-346` (Ruling 6 NOT MET)
- **What is wrong:** Ruling 6 required a property test over arbitrary finite coordinates (`±1e300`, `1e-300`, mixed scales) and a `70,000`-sample stroke verifying that **every exported shapes function** (`recognizeShape`, `snapAngle`, `straightLine`, `shapeVertices`, `shapeSamples`) returns `null` or a valid result and never throws. `shapes.test.ts:311-346` tests only `recognizeShape` and `straightLine`, omitting `snapAngle`, `shapeVertices`, and `shapeSamples`. When the omitted functions are called on extreme finite inputs:
  1. **Unbounded loop / unencodable output on `recognizeShape` fits above `2^44 pt`:** `recognizeShape` and `straightLine` accept coordinates up to `FLT_MAX` (`3.4e38 pt`), far above `MAX_ABS_POSITION` (`2^44 ≈ 1.76e13 pt`). On a 64-point circle of radius `1e20`, `recognizeShape` returns `{ kind: 5, params: [3.71e17, -7.06e15, 9.98e19, 9.98e19, 0] }` (`isValidShape === true`), for which `shapeVertices(fit)` (`shapes/index.ts:931`, default `spacing = 2`) attempts `steps = Math.ceil(2π · rx / 2) ≈ 3.14 × 10²⁰` loop iterations (hang / OOM), and `encodeStroke(shapeSamples(fit, raw))` throws `Invariant failed: |x|, |y| must be ≤ 2^44 pt`.
  2. **Overflow to `NaN` steps and invalid 0- or 1-sample `StrokeData` in `shapeSamples`:** `isValidShape` (`stroke.ts:100-109`) checks `Number.isFinite(v)` rather than finite `f32` or `MAX_ABS_POSITION` bounds, so `isValidShape({ kind: 5, params: [0, 0, 1e308, 1e308, 0] })` is `true`. Passing that fit to `shapeSamples` (`shapes/index.ts:954-956`) overflows `2 * Math.PI * 1e308` to `Infinity`, computes `steps = Math.max(8, Math.ceil(Infinity / Infinity)) = NaN` in `shapeVertices`, and returns an invalid **0-sample** `StrokeData` (`assertValidStroke` throws `'a stroke needs at least one sample'`). Similarly, `shapeSamples({ kind: 1, params: [-1e308, 0, 1e308, 0] }, raw)` overflows `perimeter = Math.hypot(2e308, 0)` to `Infinity` (`steps = NaN`) and drops the second endpoint (`samples.x = [-1e308]`).
- **Evidence:**
  ```ts
  const circle1e20 = {
    x: Array.from({ length: 64 }, (_, i) => 1e20 * Math.cos((2 * Math.PI * i) / 64)),
    y: Array.from({ length: 64 }, (_, i) => 1e20 * Math.sin((2 * Math.PI * i) / 64)),
  };
  const fit = recognizeShape(circle1e20); // => { kind: 5, params: [..., 9.98e19, 9.98e19, 0] }
  // shapeVertices(fit) => steps = 3.1358e20 (hangs / OOMs)
  // encodeStroke(shapeSamples(fit, raw)) => throws "Invariant failed: |x|, |y| must be ≤ 2^44 pt"

  const s0 = shapeSamples({ kind: 5, params: [0, 0, 1e308, 1e308, 0] }, raw);
  // isValidShape(...) === true, s0.samples.x.length === 0 => assertValidStroke(s0) throws!
  ```
- **Suggested fix:** Reject inputs whose bounding box exceeds `±MAX_ABS_POSITION` (`2^44 pt`) in `recognizeShape` and `straightLine` (or enforce finite `f32` and `<= MAX_ABS_POSITION` vertex bounds in `isValidShape` so every valid `ShapeFit` can be outlined, sampled, and encoded); cap `shapeVertices`'s ellipse `steps` (e.g. `invariant(spacing > 0 && Number.isFinite(spacing))` and cap steps at `MAX_SAMPLES` unless overridden, or validate `isValidShape(f)` up front) and guard non-finite `perimeter`/`steps` in `shapeSamples`; and exercise all 5 exported functions (`recognizeShape`, `snapAngle`, `straightLine`, `shapeVertices`, `shapeSamples`) in both the `70,000`-sample test and the `±1e300` property test in `src/ink/shapes/shapes.test.ts:311-346`.

---

#### Issue R2 — **nit** — `src/ink/transform.test.ts:93-145`
- **What is wrong:** `[Issue 4] a 2-point stroke crossing the old endNoise length no longer jumps to a dot` (`transform.test.ts:137-145`) passes even against `d7732c9` `core.ts` (`exit 0`), because at `width = 16` the new `equivarianceBound(s)` is `8.3814 pt` (`> 3.11 pt` dot jump), and `[Issue 4] the bound covers decimation` (`transform.test.ts:93-135`) never exceeds `d7732c9`'s old bound (`max 0.448×`).
- **Suggested fix:** In `transform.test.ts:137-145`, also assert `baked.length > 26` and `moved.length > 26` (proving neither collapsed to a 13-gon dot) or test at `width = 4` (`equivarianceBound = 2.10 pt < 3 pt`), and add the deterministic 5-sample gentle-bend decimation stroke (`tool: 3, width: 16, x: [0, 20, 24.75, 45, 65], y: [0, 0, 3, 0, 0]`, rotated `0.19 rad`, `d = 3.7904 pt > 0.3814 pt`) so removing `width × smoothing` fails the test.

---

#### Issue R3 — **nit** — `src/ink/detmath.ts:14` and `THIRD_PARTY_LICENSES.md:74`
- **What is wrong:** Both files note `(the exact commit is unverified)` for FreeBSD `lib/msun/src/k_sin.c` and `k_cos.c` (understandable in an offline worker sandbox under `AGENTS.md` rule 5, whereas Ruling 7 asked for the commit hash).
- **Evidence:** Verified against `https://api.github.com/repos/freebsd/freebsd-src/commits?path=lib/msun/src/k_sin.c` and `k_cos.c`: both files on `main` are at commit `0dd5a5603e7a33d976f8e6015620bbc79839c609` (`2024-01-28T15:00:23Z`).
- **Suggested fix:** Record commit `0dd5a5603e7a33d976f8e6015620bbc79839c609` in `src/ink/detmath.ts:14` and `THIRD_PARTY_LICENSES.md:74`.

---

### 5. Unverified Items

- **Real-iPad performance budgets (ADR-0002 §11 `<= 4 ms p95` per `pointermove`, ADR-0002 §8 `< 20 ms` transform re-encode) and WebKit JSC 65,536-argument stack limit on physical iPadOS:** **unverified** (measured on Windows 11 desktop Node/WebKit only; owned by Q1/B3).
- **Apple Pencil Pro barrel roll (`twist`) zero angle and rotation sense, and Apple Pencil (USB-C) `pressure === 0` stream on physical iPad hardware:** **unverified** (owned by H1/B15/Q1).


---

## Second re-check (2026-12-07)

RE-CHECK 2: PASS

- **Reviewed commit:** `28cd986` on `Kav1n/b1a-ink-math` (author changes over merge `a7564b2`: 11 files in `src/ink/`, `THIRD_PARTY_LICENSES.md`, and `docs/notes/B1a.md`; `131ed2a..28cd986` changes only `docs/notes/B1a.md`)
- **Second-round items (`docs/task-specs/reviews/B1a-fix.md` § Re-check rulings):** **9 met, 0 not met** (`R1.1`–`R1.7`, `R2`, `R3`)
- **Issues found:** 0 blockers · 0 major · 1 minor (the pre-existing `bakeTransform` extreme-matrix open point, non-blocking for B1a merge; B3 follow-up below) · 1 nit

### 1. Item Verification Table

| Item | Fix evidence (`file:line`) | Test (`file:line`) | Mutation probe (`b05e76b` / `d7732c9` → test) | Status |
|---|---|---|---|---|
| **R1.1** (`isValidShape` f32 + trig-free `±2^44` bounds, no import cycle) | `src/ink/stroke.ts:6, 108-135` (`MAX_ABS_POSITION` imported from leaf `src/ink/quant.ts:18`; DFS over 22 non-test `.ts` modules found `0` cycles) | `src/ink/shapes/shapes.test.ts:529-593, 624-657` | `stroke.ts → b05e76b`: repros failed (`exit 1`, `1.76s`), bound cases failed (`exit 1`, `1.88s`), arbitrary-fits property failed (`exit 1`, `1.77s`); `28cd986`: all passed | **OK** |
| **R1.2** (codec encoder & decoder both gate on `isValidShape`; v1 & vectors kept) | `src/ink/codec/index.ts:46, 121, 285` | `src/ink/codec/codec.test.ts:481-522` (9 past-bound fits fail both ways, 8 at-bound fits round-trip) | `codec/index.ts → b05e76b`: failed (`exit 1`, `1.60s`); `stroke.ts → b05e76b`: failed (`exit 1`, `1.64s`); `28cd986`: passed (`1.33s`) | **OK** |
| **R1.3** (`recognizeShape` & `straightLine` reject `> MAX_ABS_POSITION` and keep `valid(...)`) | `src/ink/shapes/index.ts:783-786, 835-843, 887-905` | `src/ink/shapes/shapes.test.ts:321-338, 587-592` (plus reviewer probe of `(2^44, 2^44)` snapped to `30°` → `null`) | `shapes/index.ts → b05e76b`: `70,000`-sample test failed (`exit 1`, `2.92s`), scale property failed (`exit 1`, `2.07s`); `28cd986`: both passed | **OK** |
| **R1.4** (`shapeVertices` invalid fit → `[]`, bad spacing → default, steps `<= MAX_SAMPLES - 2`, JSDoc) | `src/ink/shapes/index.ts:908-968` | `src/ink/shapes/shapes.test.ts:520-522, 529-552, 595-622` | `shapes/index.ts → b05e76b`: spacing test failed (`exit 1`, `1.73s`), repros failed fast via `expectStepCap` (`exit 1`, `1.94s`, no hang); `28cd986`: passed | **OK** |
| **R1.5** (`shapeSamples` → `StrokeData \| null`, `clampPosition` per sample, JSDoc + `README.md` + note) | `src/ink/shapes/index.ts:970-1051`; `src/ink/README.md:28, 51-57`; `docs/notes/B1a.md:548-559` | `src/ink/shapes/shapes.test.ts:479-503, 529-593, 624-657` (plus reviewer bit-exact parity probe on 10 in-range fits across kinds 1–6 vs `b05e76b`: 10/10 bit-identical, and 127-vertex `±2^44` zigzag polyline → `19,999` samples) | `shapes/index.ts → b05e76b`: bound cases failed fast (`exit 1`, `2.47s`, no hang), arbitrary-fits property failed fast (`exit 1`, `1.95s`); `28cd986`: passed | **OK** |
| **R1.6** (`bakeTransform` drops invalid baked shapes & clamps positions to `±MAX_ABS_POSITION`) | `src/ink/transform.ts:153-154, 190, 201` | `src/ink/transform.test.ts:404-418` | `transform.ts → b05e76b`: `1e30` bake test failed (`exit 1`, `1.61s`); `28cd986`: passed (`1.70s`) | **OK** |
| **R1.7** (full fast-failing test suite across all 5 shapes functions, codec, and bake) | `src/ink/shapes/shapes.test.ts:321-658`; `src/ink/codec/codec.test.ts:481-522`; `src/ink/transform.test.ts:404-418` | All 8 `[R1]` tests above (`STRADDLE`, `figures` + `scattered` 500 runs, arbitrary fits 400 runs, 70k stroke, `snapAngle` finite + non-finite) | Every single-file revert failed in `1.60s–2.92s` with zero hangs; all pass at `28cd986` | **OK** |
| **R2** (`Issue 4` `endNoise` vertex check + deterministic `3.7904 pt` gentle-bend decimation test) | `src/ink/transform.test.ts:140-175` | `src/ink/transform.test.ts:140-152` (`> 26` vertices), `154-175` (`[R2] a gentle bend needs the decimation term`) | `core.ts → d7732c9`: `endNoise` failed (`exit 1`, `1.56s`, `13 <= 26`); `+ decimation` removed in `fixtures.ts`: bend test failed (`exit 1`, `2.28s`, `3.7904 > 0.3814`); `28cd986`: both passed | **OK** |
| **R3** (FreeBSD commit `0dd5a5603e7a33d976f8e6015620bbc79839c609` recorded) | `src/ink/detmath.ts:14-16`; `THIRD_PARTY_LICENSES.md:74` | Direct inspection against upstream FreeBSD `main` | n/a (documentation/licence) | **OK** |

---

### 2. Author's Open Point: `bakeTransform` on Extreme Finite Matrices

- **Confirmation:** Confirmed, and extended with two sister cases on the same save path:
  1. **`Infinity − Infinity = NaN` position:** On an in-range stroke `s = makeStroke({ x: [0, 1e9], y: [0, -1e9] })` (`1e9 <= 2^44`) and `m = [1e300, 0, 1e300, 1e-300, 0, 0]` (`det = 1`), `m[0] * 1e9 + m[2] * (-1e9) = Infinity + (-Infinity) = NaN`, `clampPosition(NaN)` is `NaN`, and `encodeStroke` throws `Invariant failed: samples must be finite`.
  2. **Scaled `width` f32 overflow / underflow (`src/ink/transform.ts:195`):** On `s = makeStroke({ x: [0, 10], y: [0, 5], style: { width: 4 } })`, `m = [1e40, 0, 0, 1e40, 0, 0]` (`det = 1e80`, finite) and `m = [1e-46, 0, 0, 1e-46, 0, 0]` (`det = 1e-92`, finite) keep sample positions clamped in range, **but** `Math.fround(style.width)` becomes `Infinity` (`4e40`) or `0` (`4e-46`), causing `encodeStroke` to throw `Invariant failed: width must stay finite and > 0 as f32` (`src/ink/codec/index.ts:119`).
  3. **`isSimilarity` overflow (`src/ink/transform.ts:47-53`):** On `m = [1e200, 0, 0, 1e-100, 0, 0]` (`det = 1e100`), `p = a² + b² = Infinity`, so `Math.abs(p - q) <= SIMILARITY_TOLERANCE * scale` evaluates `Infinity <= Infinity` (`true`) on a `10^300 : 1` non-uniform stretch.
- **Severity:** **minor** (pre-existing from `d7732c9`, non-blocking for merging `B1a`; UI pinch/drag/rotate gestures in B3 cannot produce `1e40`–`1e300` or `1e-46` matrices, so user data is not at risk in practice, though hardening `bakeTransform` in B3 makes the save-path guarantee total for every finite invertible matrix).
- **Recommended smallest fix (refining the coordinator's default ruling so `width`, `isSimilarity`, and R1.6 all compose cleanly):**
  - Add `Number.isFinite(scale) &&` to `isSimilarity` (`transform.ts:50`).
  - In `bakeTransform` (`transform.ts:147-204`), compute the raw mapped sample coordinates `rx, ry` before `clampPosition`, the scaled `width` (`f32` checked), and `shape = stroke.shape ? bakeShape(stroke.shape, m) : undefined`: if any `rx` or `ry` is not finite, or `!(Math.fround(width) > 0 && Number.isFinite(Math.fround(width)))`, or `shape !== undefined && !shape.params.every(Number.isFinite)`, **return `stroke` unchanged** (and document it). Note that when `shape.params` are finite f64 values that merely exceed `±2^44` or `f32` (as in `[R1]`'s `1e30` scale test, where `10 * 1e30 = 1e31` is finite), `shape.params.every(Number.isFinite)` is `true` and `isValidShape(shape)` still drops `shape` while keeping the clamped samples, preserving R1.6.
  - **Suggested test (for B3):**
    ```ts
    const s = makeStroke({ x: [0, 1e9], y: [0, -1e9], style: { width: 4 }, shape: { kind: 1, params: [0, 0, 10, -10] } });
    for (const m of [
      [1e300, 0, 1e300, 1e-300, 0, 0],
      [1e40, 0, 0, 1e40, 0, 0],
      [1e-46, 0, 0, 1e-46, 0, 0],
    ] as const) {
      const out = bakeTransform(s, m);
      expect(out).toBe(s);
      expect(decodeStroke(encodeStroke(out)).ok).toBe(true);
    }
    expect(isSimilarity([1e200, 0, 0, 1e-100, 0, 0])).toBe(false);
    ```

---

### 3. CI Log Verification & Targeted Runs (`28cd986`)

- **Queued CI log check (`C:\Users\kav1n\AppData\Local\NotEnoughNotes\ci-logs\b1a-ink-math-20261207-115357.log`):**
  - Header verified: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b1a-ink-math @ 131ed2a (Kav1n/b1a-ink-math, 1 dirty) E2E_PORT=5870 E2E_WORKERS=2`.
  - All 9 stages passed in `633.43s` (`format:check` `8.46s`, `lint` `67.85s`, `typecheck` `11.96s`, `tokens:check` `1.06s`, `test:coverage` `141.87s` [`node: 328`, `jsdom: 52`], `build` `35.45s`, `e2e` `359.35s` [`84 passed, 4 skipped`], `check:deps` `5.23s`, `audit` `2.18s`; exit `0`).
  - `git diff --name-only 131ed2a..28cd986` verified: `docs/notes/B1a.md` only.
- **Reviewer targeted runs at `28cd986` (all passed, exit `0`):**
  - `npx vitest run src/ink --project node --coverage --coverage.include="src/ink/**"`: **11 test files, 232 tests passed** (`71.29s`). `src/ink/**` coverage: **`98.35%` statements · `84.02%` branches · `100%` functions · `98.61%` lines** (`ink` `98.34 / 81.38 / 100 / 98.78`, `ink/codec` `99.64 / 90.76 / 100 / 99.57`, `ink/freehand` `100 / 100 / 100 / 100`, `ink/shapes` `97.41 / 86.68 / 100 / 97.50`; thresholds `85 / 80`).
  - `npm run typecheck`: all 4 isolated TypeScript projects (`tsconfig.ink.json`, `tsconfig.worker.json`, `tsconfig.app.json`, `tsconfig.node.json`) passed.
  - `npx eslint src/ink --max-warnings 0`: passed (`0` errors, `0` warnings).
  - `python scripts/ink-adaptive-golden.py --check`: passed (`src\test\ink\adaptiveGolden.ts is up to date`); `src/test/ink/outlineGolden.ts` and codec golden vectors unchanged.

---

### 4. New Issues

#### Issue R2-1 — **minor** (pre-existing open point, see §2 above) — `src/ink/transform.ts:47-53, 153-154, 195`
- **Summary:** Extreme finite invertible matrices can produce `NaN` sample positions (`[1e300, 0, 1e300, 1e-300, 0, 0]` on `(1e9, -1e9)`), `f32`-overflowed/underflowed `style.width` (`[1e40, 0, 0, 1e40, 0, 0]` or `[1e-46, 0, 0, 1e-46, 0, 0]`), or false-positive `isSimilarity` (`[1e200, 0, 0, 1e-100, 0, 0]`). Non-blocking for B1a merge; fold the §2 guard into B3.

#### Issue R2-2 — **nit** — `src/ink/shapes/index.ts:1029, 1034`
- **What is wrong:** In `shapeSamples(f, raw)`, `const duration = Math.max(0, (rt[rt.length - 1] ?? 0) - (rt[0] ?? 0))` can overflow to `Infinity` on a synthetic unencodable `raw` stroke with `t = [-1e308, 1e308]`, making `(duration * acc) / perimeter` evaluate to `NaN` (when `acc === 0` on a zero-length edge) or `Infinity`. Real builder/decoded strokes always start at `t[0] = 0` with `duration <= MAX_SAFE_INTEGER / 4`, so this is unreachable in practice.
- **Suggested fix:** Return `null` (or treat `duration` as `0`) when `!Number.isFinite(duration)`, and compute `(acc / perimeter) * duration` instead of `(duration * acc) / perimeter`.

---

### 5. Unverified Items

- **Full `npm run ci` on the final merged feature branch:** **unverified** in this worker session per dispatch instructions (verified via the queued `131ed2a` CI log; coordinator runs full CI on merge).
- **Real-iPad performance budgets (ADR-0002 §11, ADR-0002 §8) and Apple Pencil Pro `twist` / Apple Pencil (USB-C) `pressure === 0` hardware streams:** **unverified** (owned by Q1/H1/B15).
