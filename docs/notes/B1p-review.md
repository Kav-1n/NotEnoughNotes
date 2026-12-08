VERDICT: FIX NEEDED

# B1p review: Pencil pen model & tape geometry (independent reviewer)

- **Commit reviewed:** `aa7d261` on `Kav-1n/b1p-pencil` (last code commit `308da71`; `git diff --stat 308da71 aa7d261` touches only `docs/notes/B1p.md`, +871 lines). Merge-base with `Kav1n/feat-notenoughnotes-ipad-app` is `9d186bd`. Total branch diff (`9d186bd...aa7d261`): 26 files, +5,887 / −97 lines.
- **Reviewer:** Gemini 4 Carbon (independent model family from the builder, Claude Opus 5.5). Review date: 2026-12-08.
- **Scope:** all 13 deliverables of [B1p.md](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/docs/task-specs/B1p.md), coordinator rulings P1–P8, the coordinator's single-test exception for [strokeIndex.test.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/engine/spatial/strokeIndex.test.ts), and the builder's additions (`spineCore` grain skip and split cell/visit bounds).
- **Method:** Read every changed production and test file line by line, verified the queued full-CI log for `308da71`, ran `npm run build`, `check:dist`, `check:bundle`, `ink-adaptive-golden.py --check`, and `npx vitest bench --run src/test/ink/ink.bench.ts`, and ran independent temporary Vitest and `tsx` probes (`src/test/ink/__probe__*.test.ts`, deleted afterwards).

**Summary:** the pencil and tape geometry, E1 streaming/batch equivalence, `holeFits` traced-body containment, vertex budget, C1 visibility, and tape contrast math are clean, deterministic, and well-engineered.
- Across 250 random multi-batch E1 splits (including mid-stroke angle activation and USB-C 0-pressure probes) and 75 adversarial tight U-turns, swallowtails, decimated wide circles, and figure-8s (18,438 holes), zero holes escaped the body polygon or `strokeBounds`, zero stray ink pixels appeared outside the body, and streaming matched batch bit for bit.
- **One major defect requires a fix before merge (Issue 1):** a valid 32-byte codec v1 pencil record with a large `f32` width (`1.7e31 <= width <= 3.4e38`, accepted by both `decodeStroke` and `assertValidStroke`) causes `ixFirst` in `decideSegment` to exceed `Number.MAX_SAFE_INTEGER` (`2^53 - 1`) while `if (ta > tb) continue;` fires before `g.visits++`, hanging `outlineStroke` and `createOutlineBuilder` in an infinite loop (`ixFirst + 1 === ixFirst`).

**Counts:** 0 blockers · 1 major · 1 minor · 3 nits.

---

## Queued `npm run ci` verification (builder's run on `308da71`)

Per server CPU rules, full CI was not re-run; I verified the builder's queued CI run both in [B1p.md](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/docs/notes/B1p.md#L695-L717) and directly in `~/.local/state/NotEnoughNotes/ci-logs/b1p-pencil-20261208-024746.log`:
- **Head match:** `308da71` was committed at `2026-12-08 02:51:49 UTC`; ticket 67 entered slot 1 at `2026-12-08 03:18:53 UTC` and finished at `03:33:35 UTC` (**881.54 s**). `aa7d261` (`03:37:08 UTC`) differs from `308da71` strictly in `docs/notes/B1p.md` (`git diff --stat 308da71 aa7d261` -> `1 file changed, 871 insertions(+)`), so the passing CI covers the exact code under review.
- **Stages (9/9 PASS, 881.54 s):** `format:check` 13.38 s · `lint` 53.71 s · `typecheck` 19.20 s · `tokens:check` 0.91 s (294/294 PASS) · `test:coverage` 231.41 s (`node`: 752 passed, 0 skipped; `jsdom`: 134 passed, 0 skipped; `ink` coverage 98.56 % stmts / 81.22 % branches / 100 % funcs / 98.86 % lines vs 85/80 bar) · `build` 4.32 s · `e2e` 554.29 s (264 passed, 6 pre-existing WebKit capability skips) · `check:deps` 2.18 s · `audit` 2.14 s (0 production vulnerabilities; 4 pre-existing dev-only `glob`/`minimatch` moderate advisories).
- **Reviewer local build & hygiene checks at `aa7d261`:** `npm run build` (1.14 s, exit 0), `npm run check:dist` (225 files, CSP verified), `npm run check:bundle` (initial JS `182.8 KB` <= `200.0 KB`, editor chunk `53.2 KB` <= `250.0 KB`, precache `4.63 MB` <= `12.00 MB`), and `python3 scripts/ink-adaptive-golden.py --check` (`up to date`).

---

## Probe table

| # | Property | Probe (independent) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | Hostile / untrusted codec v1 records stay bounded and finite (`B1p.md` Goal; ADR-0003 §2; `pencil.ts:57-72`) | Encode & decode 32-byte pencil stroke (`width: 1e36`, `x: [10, 20]`, `y: [0, 0]`), run `outlineStroke(dec.stroke)` under `timeout 3`; also test unencoded `width: 1e40` | `decodeStroke` returns `ok: true`; `outlineStroke` finishes in bounded time with finite points (or rejects invalid `f32` width) | `decodeStroke` returns `ok: true`, then **`outlineStroke` hangs in an infinite loop** (`EXIT_CODE=124`: `ixFirst = -5.81e17`, `ixFirst + 1 === ixFirst`, `ta > tb` `continue` skips `g.visits++`). Unencoded `width: 1e40` passes `assertValidStroke` and emits `NaN`/`±Infinity` points & bounds. | **DEFECT** (Issues 1, 2) |
| P2 | E1 (`finish().outline` === `outlineStroke(stroke)` === codec round-trip) under arbitrary splits & `peek` | `fast-check` (seed `0x20261208`, 250 runs): tools 5 & 6, widths 0.5–16, stabiliser 0–100, pen/touch/mouse, USB-C 0-pressure probe, angles turning on mid-stroke (`k = 0..5`), random `push` splits + `current()`/`peek()`/`dirtyBounds()`, plus empty-builder `current()`/`peek([])` | Bit-identical (`Object.is`) outlines, contours, `bodyContours`, and hole quads; `peek` mutates nothing | 250/250 bit-identical across live, batch, and `decodeStroke(encodeStroke(...))` (> 50 grained runs); empty pencil/tape builders return 0-point outlines cleanly | OK |
| P3 | Old goldens & tools 1–4 bit-identical; versions & codec untouched; `canRender` & D3 | `git diff 9d186bd...HEAD -- src/test/ink/outlineGolden.ts src/ink/codec/`; run `goldenStrokes()` against `OUTLINE_GOLDEN`; test `canRender` on `1..6` and `0, 7, -1, 1.5, NaN, ±Infinity`; patch encoded pencil tool byte to `0, 7, 42, 255` | Empty diff; `<= 1e-9` golden match; `INK_ALGORITHM_VERSION === 1`, `SUPPORTED_ALGORITHM_VERSIONS === [1]`; `canRender` true for `1..6` only; patched bytes return `unknown-tool` untouched | Diff empty; all 12 B1a golden entries match; versions `1` / `[1]`; `canRender` exact; `decodeStroke` returns `{ ok: false, reason: 'unknown-tool' }` without mutating input | OK |
| P4 | Holes strictly inside body polygon, traced body, and `strokeBounds` (adversarial geometry) | 75 adversarial pencil strokes (`width = 0.5..16`, `alt = 0..π/2`, `p = 0..1`): tight 180° U-turns with `< 90°` steps (no corner caps -> swallowtail inner loops), circles with `R_spine = 5..25 pt` (`R_spine = halfWidth = 20 pt` inner-offset decimation), rapid `p`/`alt` figure-8, and taps | Every vertex in `strokeBounds`; every hole corner inside `pointInPolygon(body)` and negative body winding; hole centre `wfFull === wfBody + 1`; 0 pixels with `full === 1 && body === 0` at `0.25 pt` raster | Checked 18,438 holes across 75 strokes: **0 defects**, 0 stray ink pixels outside body | OK |
| P5 | Tile-split raster equality across zooms | All 8 `pencilGoldenStrokes()` encoded, decoded, and rasterised whole vs 5 disjoint tiles at `step = 1.0, 0.5, 0.25, 0.125 pt` (1×–8× zoom) | Every tile pixel equals the whole-stroke pixel (> 500 hole pixels sampled) | Exact pixel-for-pixel match across all strokes, tiles, and 4 zoom levels | OK |
| P6 | Erase-piece hole stability & metadata preservation (ADR-0003 §2) | 121-sample 8 pt tilted pencil stroke (`stabiliser: 100`, custom `createdAt`, `audio`) cut twice at `x = 70` and `x = 170` into 3 pieces | Pieces keep `createdAt` and `audio.recordingId` (with advancing `offsetMs`); every hole farther than documented `D` from cuts is bit-identical to original | 3 pieces produced; `createdAt` and `audio` preserved; all far holes (> 20) bit-identical | OK |
| P7 | Monotonicity (`pencilCoverage`, `penHalfWidth`, rastered paper share) | Direct check + §8 scanline (`dy = 0.02`) paper-share sweep across pressures `0, 0.5, 1` and altitudes `0.3, π/2` at widths `3, 8 pt`; check `PENCIL_MAX_TILT_WIDEN` cap | `penHalfWidth` non-decreasing in `p`, non-increasing in `alt`, `<= 2.5 × half`; `pencilCoverage` in `[0.25, 0.95]`, non-decreasing in `p` and `alt`; paper share drops strictly as `p` or `alt` rises | All inequalities hold strictly (`3 pt` upright paper share drops with `p`; `8 pt` `alt = 0.3` drops with `p`) | OK |
| P8 | Ink fraction `<= 1/2` & independent C1 no-vanish table (P4) | Recompute C1 sweep for tool 5 at widths `1, 2, 4, 8 pt`, `p ∈ {0.2, 0.5, 1}`, `dir ∈ {0°, −45°, +90°}`, `n ∈ {2, 5, 8}`, `L = 0..3 pt` (`0.25 pt` steps, 400 scanlines) | `bodyArea / tapBody >= 0.7` and `filledArea / bodyArea >= 0.5` everywhere | Min `body / tapBody`: `1.714` (1 pt), `1.377` (2 pt), `1.209` (4 pt), `1.125` (8 pt); min `fill / body`: `0.955` (1 pt, hits 1 hole at `90°`), `0.915` (2 pt), `0.978` (4 pt), `0.937` (8 pt) — matches author's table (`0°/−45°`) to 3 decimals | OK |
| P9 | Vertex budget (`<= 2,000` / 100 pt) & `pencilShadingFixture()` counts (P3) | Sweep 100 pt lattice-aligned lines over widths `0.5, 1, 2, 4, 8, 16 pt`, `alt ∈ {0, 0.15, π/4, π/2}`, `p ∈ {0, 0.05, 0.1, 0.2, 0.3}`, spacings `0.1, 0.5, 1.25 pt`, and 4 lattice y-phases; recompute `pencilShadingFixture(p)` for `p = 0, 0.3, 0.6, 1` | `<= 2,000` vertices / 100 pt everywhere; fixture has 74 strokes matching `B1p.md` §7 vertex/hole counts | Max across entire adversarial sweep: **`1,818` vertices / 100 pt** (`w = 16, alt = 0, p = 0.1, spacing = 0.1, phase = 0`); all 4 `pencilShadingFixture` rows match `B1p.md` §7 to the exact integer (`10,656` body; `27,367 / 23,621 / 18,494 / 7,779` holes) | OK |
| P10 | `TAPE_REVEALED_ALPHA` contrast table (P5) | Recompute all 60 `(paper, pen)` pairs from `PAPER_TOKENS` × `INK_TOKENS.pen` using `resolveInkColor(..., 'pen')`, 8-bit sRGB blend, and `contrastRatio` across alphas `0x40, 0x4D, 0x59, 0x66` | `TAPE_REVEALED_ALPHA = '4D'` (`30.2%`, inside `40`–`66`); worst contrast `>= 4.5:1` matching `B1p.md` §10 | Worst ratios: `0x40 -> 6.61`, **`0x4D -> 5.60`** (`dark/obsidian`, both over and through), `0x59 -> 4.82`, `0x66 -> 4.10` (fails AA); all 60 rows match `B1p.md` §10 | OK |
| P11 | Grain determinism, hit-testing inside holes, spine queries & Ruling P8 | Mutate `createdAt`, `audio`, `color`, `nibAngle`, `azimuth`, and `twist` on a tilted pencil stroke; call `strokeTouches` with `radius = 0` at every hole centre; test `lassoSelectsStroke` on tools 5 & 6; test `bakeTransform` / `isSimilarity` / `shapeSamples` P8 cases | Bit-identical outline across metadata/angle-irrelevant mutations; `strokeTouches === true` at every hole centre even at `radius = 0`; lasso & P8 guards pass | Outline bit-identical; `strokeTouches` true on every hole centre; `lassoSelectsStroke` true; P8 extreme matrices return input `stroke` by identity and `t = [-1e308, 1e308]` returns `null` | OK |
| P12 | Import & path boundaries | `git diff --stat 9d186bd...HEAD` and `git grep` over non-test `src/ink/**/*.ts` | Only `src/ink/**`, `src/test/ink/**`, `docs/notes/B1p.md`, and the single allowed test in `strokeIndex.test.ts`; production `src/ink` imports only `src/ink` and `@/lib/pure`; `package.json` & `scribble.ts` untouched | Confirmed: 0 forbidden imports, 0 package changes, `scribble.ts` untouched, `strokeIndex.test.ts` has only the 12-line coordinator-approved test edit | OK |

---

## Issues (most severe first)

### 1. [major] `decideSegment` enters an infinite loop on valid codec v1 pencil strokes with large `f32` widths (`1.7e31 <= width <= 3.4e38`)
- **Where:** [pencil.ts:540-567](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L540-L567) (`decideSegment`), alongside the hostile-record width constants/comments at [pencil.ts:56-72](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L56-L72) and test at [pencil.test.ts:1353-1375](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.test.ts#L1353-L1375).
- **What is wrong:**
  - Codec v1 stores `style.width` as an IEEE-754 `f32`, so `encodeStroke`, `decodeStroke`, `assertValidStroke`, and `createOutlineBuilder` accept any finite positive `f32` up to `FLT_MAX ≈ 3.4028e38 pt`. Under ADR-0003 §2 ("Every value read from a doc is untrusted") and B1p's Goal ("deterministic, bounded, NaN-free, D3-safe"), any record accepted by `decodeStroke` must outline in bounded time.
  - `grainCell(width)` grows only as `O(√width)` (`√(0.3125 × width)`), while `capsuleRadius` (`radius`) grows as `O(width)` (`0.325 × width` at `p = 0` upright, `1.25 × width` at `p = 1` flat). Thus `radius / cell` grows as `O(√width)`.
  - Once `radius / cell >= 2^53` (`width >= 1.7e31` at `p = 1, alt = 0`, or `width >= 6.8e32` at `p = 0` upright—just `17×` above the `width: 1e30` case in `pencil.test.ts:1363`), `ixFirst = Math.floor((Math.min(x0, x1) - radius) / cell) - 1` exceeds `Number.MAX_SAFE_INTEGER` (`9.007e15`), so `ixFirst + 1 === ixFirst` in `Float64`.
  - At `ix = ixFirst`, `colHi = (ix + 0.5 + PENCIL_GRAIN_JITTER) * cell + radius < min(x0, x1)` (e.g. `colHi = -3.69e19 < 10 = x0` at `width = 1e36`). Inside `for (let ix = ixFirst; ix <= ixLast; ix++)`, the column skip `if (ta > tb) continue;` (`pencil.ts:553-555`, or `else if (x0 < colLo || x0 > colHi) continue;` at `:556-558` when `dx === 0`) executes **before** `g.visits++` (`:567`), and `ix++` leaves `ix` unchanged—freezing the main thread or PDF export worker permanently.
  - Even just below the stall (`width = 1e30` in `pencil.test.ts:1363-1364`), `|ix| > 2^45` destroys the sub-cell precision of `ix + 0.5 + jitterX(h)` and burns all `2^24` / `2^18` iterations (~2.86 s in CI) scanning empty bounding-box corners outside the circle/capsule.
- **Evidence:**
  ```ts
  const s = makeStroke({ tool: TOOL.pencil, style: { width: 1e36 }, x: [10, 20], y: [0, 0] });
  const bytes = encodeStroke(s);   // 32 bytes
  const dec = decodeStroke(bytes); // { ok: true, stroke: ... }
  outlineStroke(dec.stroke);       // hangs forever (timeout 3s -> exit 124)
  ```
- **Suggested fix:**
  - In `decideSegment` ([pencil.ts:523](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L523)) and `dotGrain` ([pencil.ts:704](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L704)), bail out immediately (solid body, 0 holes—matching the documented hostile-record fallback) when `radius / g.cell > PENCIL_GRAIN_MAX_VISITS` (or when `!Number.isSafeInteger(ixFirst) || !Number.isSafeInteger(ixLast)` / `iyFirst` / `iyLast`; note `radius / cell > 2^20`, i.e. `width > ~2.2e11 pt`, already means one disc spans `> 3e12` cells while every stroke up to `width = 1e11 pt`—including `width = 1,000` in `pencil.test.ts:1451` and all goldens—stays bit-for-bit identical in `visits`, `cells`, and `holes`). Also count or bound outer-loop `ix` steps so no `continue` path can ever spin without advancing a counter.
  - Add codec-round-tripped `width: 1e36` and `width: 3.4e38` horizontal (`x: [10, 20], y: [0, 0]`), vertical (`x: [10, 10], y: [0, 20]`), and tap (`x: [5], y: [5]`) strokes to `'hostile records give finite outlines with a bounded hole count'` in `pencil.test.ts:1353`.

### 2. [minor] Unencoded `StrokeData` with `f64`-finite `style.width > FLT_MAX` (`3.4028e38`) passes `assertValidStroke` and yields `NaN` / `±Infinity` outlines and `strokeBounds`
- **Where:** [stroke.ts:156](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/stroke.ts#L156), [outline.ts:185](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/outline.ts#L185), and [pens.ts:263](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pens.ts#L263).
- **What is wrong:** `createOutlineBuilder` (`builder.ts:164, 176`), `encodeStroke` (`codec/index.ts:119`), and Ruling P8's `bakeTransform` guard (`transform.ts:160-161`) all require `Math.fround(style.width)` to be finite and `> 0`, whereas `assertValidStroke` checks only `Number.isFinite(st.width) && st.width > 0` (`Float64`). Passing an in-memory stroke with `style.width = 1e40` to `outlineStroke`, `strokeSpine`, or `strokeBounds` passes `assertValidStroke`, overflows `Math.fround(1e40)` to `Infinity` in `coreConfigFor` / `maxFootprintRadius`, and returns `NaN` outline points and `{ x: -Infinity, y: -Infinity, w: Infinity, h: Infinity }` bounds.
- **Evidence:**
  ```ts
  const s = makeStroke({ tool: TOOL.pencil, style: { width: 1e40 }, x: [0, 10], y: [0, 0] });
  assertValidStroke(s); // does not throw
  outlineStroke(s).points.some(Number.isNaN); // true
  strokeBounds(s); // { x: -Infinity, y: -Infinity, w: Infinity, h: Infinity }
  ```
- **Suggested fix:** Check `const w32 = Math.fround(st.width); invariant(Number.isFinite(w32) && w32 > 0, 'style.width must stay finite and > 0 as f32');` in `assertValidStroke` (`stroke.ts:156`), aligning `outlineStroke`, `strokeSpine`, and `strokeBounds` with `createOutlineBuilder`, `encodeStroke`, and `bakeTransform` (P8).

### 3. [nit] Public `grainCell(width)` requires callers to pre-round `width` with `Math.fround` and returns `NaN` on negative / `NaN` inputs
- **Where:** [pencil.ts:137-143](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L137-L143) and [README.md:129](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/README.md#L129).
- **What is wrong:** `grainCell` is exported from `@/ink` for B3x, B7, and Q1. Internally, `outlineStroke` and `createOutlineBuilder` pass `Math.fround(stroke.style.width)`, so `outlineStroke` of a `width = 2.4` stroke uses `grainCell(Math.fround(2.4)) = 0.8660254210011257`, whereas `grainCell(2.4)` returns `0.8660254037844386` (and `README.md:129` does not mention `Math.fround`). In addition, `pencilTilt(NaN)`, `pencilPressureWiden(NaN)`, and `pencilCoverage(NaN, 1)` all clamp `NaN` / negative values to safe floors, whereas `grainCell(-1)` and `grainCell(NaN)` return `NaN` via `Math.max(0.6, Math.sqrt(...))`.
- **Suggested fix:** Compute `const s = Math.sqrt(PENCIL_GRAIN_AREA_PT * maxHalfWidth(TOOL.pencil, Math.fround(width))); return s > PENCIL_GRAIN_CELL_PT ? s : PENCIL_GRAIN_CELL_PT;` inside `grainCell` (idempotent when `width` is already a positive finite `f32`).

### 4. [nit] Empty-body branch of `pencilOutline` (`outline.ts:78`) has no unit assertion
- **Where:** [outline.ts:77-79](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/outline.ts#L77-L79) and [builder.test.ts:583-595](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/builder.test.ts#L583-L595).
- **What is wrong:** As noted in `B1p.md:856-858`, `pencil.current()` and `pencil.peek([])` before the first `push` are not asserted in `builder.test.ts`, leaving line 78 uncovered (`outline.ts` line coverage 97.77 %).
- **Suggested fix:** Add `expect(pencil.current().points).toHaveLength(0)` and `expect(pencil.peek([]).points).toHaveLength(0)` before `pencil.push(...)` in `builder.test.ts:586` alongside the Issue 1 fix.

### 5. [nit] `short.test.ts` comment and note §9 slightly overstate 1 pt hole eligibility
- **Where:** [short.test.ts:211](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/short.test.ts#L211) and [B1p.md:405](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/docs/notes/B1p.md#L405).
- **What is wrong:** `short.test.ts:211` says `"The grain shows at every width that has room for it (none at 1 pt)"`, and `B1p.md:405` says `"1 (no hole fits)"`. At `1 pt` upright (`half = 0.5 > ρ / 0.65 = 0.4187`), the capsule radius is `+0.0813 × wP(p) > 0`, so holes *do* fit (as `B1p.md:275` notes for a 200 pt line, and as Probe P8 showed at `(100, 100)` with `dir = +90°`, where `minFillShare = 0.955`); the `0°` and `−45°` 0–3 pt strokes at `(100, 100)` simply missed cells with `toothAt >= coverage`.
- **Suggested fix:** Clarify the comment to say no hole cell was hit in that short `(100, 100)` `0°/−45°` sample (unlike `0.5 pt` upright, where the capsule truly has radius `<= 0`).

---

## Deliverables, rulings, and acceptance check

| Item | Evidence | Status |
|---|---|---|
| **1. Pencil width model (`pens.ts`)** | `penProfile` (`pens.ts:141-150`), `pencilTilt` / `pencilPressureWiden` / `pencilTiltWiden` (`:64-83`), `penHalfWidth` (`:206-207`), `tapHalfWidth` (`:230-243`), `maxHalfWidth` (`:249-255`), `maxFootprintRadius` (`:262-264`) | Done |
| **2. Pressure & velocity** | Uses `core.ts:315-333` `ep` (`measured`, `simulated`, `'none'` = `0.5`, and `sample.ts` 3-reading USB-C zero-pressure probe); no separate pressure path | Done |
| **3. Tilt in core (`core.ts`)** | `kalt` plane (`core.ts:151, 201, 241, 337, 345, 353`), snapshotted in `coreSnapshot`/`coreRestore` (`:929, 951, 974`), `HALF_PI` fallback without angle planes (`:337`), `detCos`/`detSin` (`pencil.ts:131-134`), `outlineGolden.ts` untouched | Done |
| **4. Shading (`pencilCoverage`)** | `pencil.ts:79-84`: `[0.25, 0.95]`, non-decreasing in `p` and `altitude`, floor `PENCIL_MIN_COVERAGE = 0.25` | Done |
| **5. Grain as geometry (`pencil.ts`)** | Lattice `grainCell`, `toothAt` (`Math.imul`/shifts, frozen table at `pencil.test.ts:1088`), `grainJitter`, `grainTurn`, segment-order `decideSegment`, `holeFits` exact traced-body disc test (`:198-253`), reverse-wound quads `writeHole` (`:163-178`), ink fraction `<= 1/2` | **Partly done** (Issue 1 hang at `width >= 1.7e31`) |
| **6. Outline shape (`outline.ts`)** | `Outline.bodyContours?` (`outline.ts:50`), `pencilOutline` / `renderOutline` (`:76-97`), `traceOutline(..., { bodyOnly })` (`:115-145`), `outlineBounds` unchanged | Done |
| **7. Builder (`builder.ts`)** | Tool 5 in `push`/`peek`/`current`/`finish`, `dirtyBounds` unions unsettled holes before & after (`builder.ts:382-389`); E1 verified in P2 | Done |
| **8. Hit-testing (`hit.ts`)** | `strokeTouches` slices to `bodyContours` (`hit.ts:131-132`); spine-based queries unchanged and skip grain via `spineCore` (`outline.ts:254-259`) | Done |
| **9. Tape geometry (`pens.ts`)** | `TOOL.tape` flat caps, constant `half` width, round 13-gon tap, `TAPE_SMOOTHING = 0.5`, `TAPE_REVEALED_ALPHA = '4D'`, `isTapeRevealed` (`pens.ts:51-58, 117-123, 151-160, 219`) | Done |
| **10. `canRender` & versions** | `canRender` true for `1..6` (`pens.ts:106-108`), `INK_ALGORITHM_VERSION = 1`, `SUPPORTED_ALGORITHM_VERSIONS = [1]`, `pencilGolden.ts` & `tapeGolden.ts` frozen, codec unchanged | Done |
| **11. Dark paper** | `README.md:204-206` and `B1p.md` §11 specify role `'pen'` for tools 5 & 6 (verified compatible with `src/engine/render/path2dCache.ts:50`) | Done |
| **12. Vector form & vertex budget** | `bodyOnly` documented & tested; `<= 2,000` vertices / 100 pt across `0.5–16 pt` (P9); 6-width table & `pencilShadingFixture()` (`fixtures.ts:557-576`) reported in `B1p.md` §7 | Done |
| **13. README** | `src/ink/README.md:58-70, 105-293` covers constants, `grainCell`, E1, equivariance exception, self-overlap, `bodyOnly`, role `'pen'`, version rule, goldens, benchmarks, and P8 | Done |
| **Rulings P1–P7** | All reflected in code, tests, README, and hand-off note (verified in P2–P11) | Done |
| **Ruling P8 (B1a R2-1 & R2-2)** | `isSimilarity` finite-scale guard (`transform.ts:55`), `bakeTransform` raw position / `f32` width / non-finite shape guards keeping R1.6 (`:160-183`), `shapeSamples` finite-duration guard & `(acc / perimeter) * duration` (`shapes/index.ts:1030-1041`), tests in `transform.test.ts:420` & `shapes.test.ts:554` | Done |
| **Coordinator exception (`strokeIndex.test.ts`)** | Only `'counts decode failures and skips strokes it cannot render'` edited (`12` lines: `7 as ToolCode` unrenderable + `TOOL.pencil` indexed); zero other `src/engine` edits | Done |
| **Acceptance checklist (7 items)** | All 7 items met except boundedness on `f32`-extreme hostile widths (Issue 1) | 6/7 done, 1 needs Issue 1 fix |

---

## Benchmarks (`src/test/ink/ink.bench.ts`)

Ran `. scripts/env.sh && timeout 360 nice -n 10 npx vitest bench --run src/test/ink/ink.bench.ts --maxWorkers=1` at `aa7d261` on the shared Linux server (AMD EPYC 7B13, 8 vCPUs, Node v26.14.0, load average ~21–26; Vitest module-runner getter overhead applies):

| Benchmark (`node` project) | Author (`B1p.md` §13, load 30–34) | Reviewer (`aa7d261`, load 21–26) | B1a §9 (i7-1355U laptop) |
|---|---|---|---|
| Tools 1–4 `push + peek` / move (`n = 19,200`) | p50 `0.0130`, **p95 `0.0254`**, max `23.4 ms` | p50 `0.0127`, **p95 `0.0307`**, max `36.5 ms` | p50 `0.010`, p95 `0.023`, max `5.0 ms` |
| Pencil 2.5 pt `push + peek` / move (`n = 9,600`) | p50 `0.0325`, **p95 `0.0758`**, max `16.9 ms` | p50 `0.0340`, **p95 `0.0892`**, max `33.5 ms` | — |
| Pencil 8 pt `push + peek` / move (`n = 9,600`) | p50 `0.0406`, **p95 `0.0766`**, max `12.2 ms` | p50 `0.0421`, **p95 `0.0813`**, max `30.3 ms` | — |
| Tape 12 pt `push + peek` / move (`n = 9,600`) | p50 `0.0120`, **p95 `0.0196`**, max `10.6 ms` | p50 `0.0113`, **p95 `0.0218`**, max `20.5 ms` | — |
| Whole stroke (240 moves + `finish`): fountain / pencil 2.5 / tape 12 | `6.31` / `12.9` / `9.69 ms` mean | `7.04` / `20.26` / `6.49 ms` mean | `5.7 ms` (fountain) |
| Pencil `outlineStroke` 100 pt (`91` samples, `335` verts: `159` body, `44` holes) | `0.448 ms` mean | `0.415 ms` mean (`min 0.211 ms`) | — |
| Pencil `outlineStroke` 1,000 pt (`898` samples, `3,100` verts: `1,204` body, `474` holes) | `5.41 ms` mean | `5.206 ms` mean (`min 2.237 ms`) | — |
| Pencil `outlineStroke` 1,000 pt worst (`16 pt, p=0, alt=0.3`, `4,465` verts: `1,022` holes) | `8.44 ms` mean | `6.877 ms` mean (`min 4.330 ms`) | — |
| `outlineStroke` 120 samples, tools 1–4 | `0.214–0.409 ms` mean | `0.199–0.323 ms` mean | `0.22–0.47 ms` mean |

Pencil per-event JS (`~0.08–0.09 ms` p95 on loaded server) is ~2 % of the 4 ms `INK-2` budget and ~6 % of the 1.5 ms wet-draw budget.

---

## Proposals and deviations in the author's note

- **`spineCore` (`CoreConfig.grain = false`, `3003661`):** Strongly agree. `strokeSpine`, `strokeBounds`, `lassoSelectsStroke`, `preciseErase`, and `shapeSamples` never read grain holes, and `pencilSpine.test.ts` proves the spine is bit-identical while cutting `pencilShadingFixture()` spine cost by ~3× (`9.3 ms` vs `30.0 ms`).
- **Two grain caps (`PENCIL_GRAIN_MAX_CELLS = 2^18`, `PENCIL_GRAIN_MAX_VISITS = 2^24`, `9532940`):** Good design—separating decided cells from capsule-overlap revisits prevented wide tilted shading strokes from losing grain partway through while keeping E1 exact. Needs the Issue 1 safe-integer / `radius / cell` guard so `f32`-valid astronomical widths cannot bypass `visits`.
- **Modest tonal range (8–13 % rastered paper share at `p = 0`, `B1p.md` §1, §8, §17):** Agree with keeping the current constants now and deferring any visual retune to B3x/Q1 before H1 under Ruling P1. All spec invariants hold (`PENCIL_MIN_COVERAGE > 0`, monotone mean coverage, ink fraction `<= 1/2`, budget `<= 2,000`), and the note clearly documents the three levers (`PENCIL_GRAIN_HOLE_PT` / `PENCIL_GRAIN_JITTER`, `PENCIL_GRAIN_MARGIN`, `PENCIL_MIN_COVERAGE`) if real-iPad inspection asks for stronger grain.
- **Monotonicity over 8 lattice phases (`MONOTONE_TOL = 1e-3`):** Agree. Because the lattice is page-anchored (`B1p.md` item 5), single-placement coverage has small discretisation steps when a new lattice row enters the capsule; averaging over 8 de-correlated placements accurately tests the spec's "mean coverage".
- **Golden hole storage (exact cell pairs + `2^-20 pt` FNV-1a coordinate digest):** Agree. Keeps `pencilGolden.ts` compact (33 KB) while pinning cell ownership and sub-pixel vertex positions.
- **120 s timeout on `[ADR-0007]` arbitrary-strokes test (`outline.test.ts:106`):** Acceptable given server load + v8 coverage overhead on 20,000 pt random pencil segments (and Issue 1's `radius / cell` bailout will also make extreme-width random strokes faster).

---

## Checked and fine

- **Renderer seam (`src/engine/render/path2dCache.ts`):** Confirmed untouched and directly compatible—`traceOutline(outline, path)` traces body + reverse-wound holes into a single `Path2D` filled once with `OUTLINE_FILL_RULE` (`'nonzero'`), and `inkColor` maps only `TOOL.highlighter` to `'highlighter'` and tools 5 & 6 to `'pen'`, preserving `#RRGGBB4D` alpha for revealed tape.
- **Traced-body hole containment (`holeFits`):** Excluding the midpoint–vertex–midpoint corner triangles (`pencil.ts:225-246`) is mathematically exact for `traceOutline`'s midpoint quadratic splines; verified across 18,438 holes on swallowtails, hairpins, and decimated circles with zero boundary leaks.
- **Incremental settling & `dirtyBounds`:** `settleable` (`pencil.ts:603-605`), `settleGrain`, and `renderGrain` (`undo`/`rollback` + counter restoration) depend solely on kept points, guaranteeing bit-exact E1 and prefix stability. `dirtyBounds` (`builder.ts:382-389`) unions `holeBounds(prev.holes, prev.finalHoles)` and `holeBounds(now.holes, prev.finalHoles)`, covering newly settled, moved, and vanished unsettled holes alike (and falls back to `fullBounds` whenever `rebuilt || prev.full || now.full`).
- **Lattice determinism:** `mix32` / `grainHash` (`pencil.ts:91-104`) use `Math.imul`, `| 0`, `>>>`, and `^` only, wrap cleanly modulo `2^32`, use `detCos`/`detSin` for the 8 hole rotations, and match the frozen table.
- **Pure module hygiene:** Zero DOM/Node globals, zero `Math.random` / `Date.now` / `performance.now` in `src/ink`, zero module-level mutable state (`TURN_COS`, `TURN_SIN`, `NO_GRAIN`, `EMPTY_OUTLINE`, `CAP_TABLES`, `SUPPORTED_ALGORITHM_VERSIONS` are all frozen), and zero dependency changes.

---

## Unverified

- **Visual appearance and tonal feel of the pencil grain and revealed tape on a physical Retina iPad display** at zoom 1 and zoomed in: **unverified** (no iPad/Mac hardware; verified only via scanline/pixel rasters; owned by B3x/Q1/H1).
- **Real-iPad performance budgets (ADR-0002 §11 `<= 4 ms` p95 per `pointermove`, `<= 1.5 ms` wet draw, tile re-render cost on `pencilShadingFixture()`):** **unverified** on iPad hardware (measured on loaded Linux EPYC server in Node/jsdom only; owned by B3x and Q1).
- **Browser Canvas2D / WebKit `Path2D` pixel rendering of grain holes and `#RRGGBB4D` tape strips:** **unverified** in a browser here (B1p has no UI/E2E by spec; B3x owns the recording-context and pixel-in-hole browser tests).
- **Physical Apple Pencil altitude/azimuth curves and Apple Pencil (USB-C) `pressure === 0` hardware event streams:** **unverified** on physical hardware (owned by H1/Q1).

---

## Re-check (2026-12-08)

VERDICT: PASS

- **Commit re-checked:** `d1ecbb0` on `Kav-1n/b1p-pencil` (code head `e8b83af`; `git diff --stat e8b83af d1ecbb0` touches only `docs/notes/B1p.md`, +122 / −12 lines). Fix commits inspected: `bc92423`, `0a4e80e`, `1fd762d`, `386563d`, `bf9a094`, and `a03a16a`.
- **Boundaries & goldens:** Branch-own changes since `308da71` touch only 10 files in `src/ink/` and `docs/notes/B1p.md`. `git diff 308da71..d1ecbb0 -- src/test/ink package.json package-lock.json src/ink/scribble.ts` is empty, `python3 scripts/ink-adaptive-golden.py --check` reports `up to date`, and `INK_ALGORITHM_VERSION` remains `1` (`SUPPORTED_ALGORITHM_VERSIONS = [1]`). Every version-1 golden (`outlineGolden.ts`, `pencilGolden.ts`, `tapeGolden.ts`, `adaptiveGolden.ts`) is bit-identical.
- **Test & CI verification:**
  - Reviewer Vitest run at `d1ecbb0` (`timeout 900 nice -n 10 npx vitest run src/ink --maxWorkers=2`, load ~20–23): **14/14 files, 281/281 tests passed** in 64.75 s.
  - Queued CI #4 at `e8b83af` (`~/.local/state/NotEnoughNotes/ci-logs/b1p-pencil-20261208-062533.log`): stages 1–6 **PASSED** (`format:check` 45.23 s, `lint` 99.59 s, `typecheck` 25.31 s, `tokens:check` 0.79 s, `test:coverage` 362.93 s with 984 unit tests green and `ink` coverage 98.63 % stmts / 81.51 % branches / 100 % funcs / 98.92 % lines, `build` 13.50 s with 190.4 KB gz library entry); stage 7 failed only on the three `webkit-landscape` load flakes outside `src/ink` ruled out of scope by the coordinator.
  - Stages 8–9 at `d1ecbb0` (`~/.local/state/NotEnoughNotes/ci-logs/b1p-pencil-from8-20261208-0718.log`): `check:deps` (6.83 s) and `audit` (4.96 s, 0 production vulnerabilities) **PASSED**.
- **Remaining issues:** 0 blockers · 0 major · 0 minor · 0 nits.

### Rulings verification (`B1p-fix.md` 1–5)

Each mutation probe below edited the working tree in place, ran the targeted Vitest test(s) under `timeout` and `nice -n 10 --maxWorkers=1`, and restored the file cleanly with `git restore`.

| Ruling | Commits & code (`file:line`) | Tests (`file:line`) | Independent mutation probe | Status |
|---|---|---|---|---|
| **1. [major] Bounded time for every valid `StrokeData` / `f32` width & E1** | `0a4e80e`, `386563d`, `bf9a094`, `a03a16a` · [pencil.ts:77](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L77) (`PENCIL_GRAIN_MAX_WIDTH_PT = 2 ** 20`), [:331-333](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L331-L333) (`createGrain` width cap), [:521-538](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L521-L538) (`spent` + `walkable`), [:584-614](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L584-L614) (`decideSegment` `walkable` & `g.skips++`), [:720-738](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L720-L738) (`renderGrain` `skips` restore), [:767-772](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L767-L772) (`dotGrain` `walkable`); [index.ts:129](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/index.ts#L129); [README.md:182-197, 242, 267-269](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/README.md#L182-L197) | [pencil.test.ts:1400-1490](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.test.ts#L1400-L1490) (`1e36` & `3.4e38` horiz/vert/tap codec + builder, `±2^44`, `±1e300`, far-corner `2^44` grain), [:1595-1665](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.test.ts#L1595-L1665) (`4e7` spans, cap boundary, cap tap), [:1669-1741](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.test.ts#L1669-L1741) (synthetic `1e20` planes, `dotGrain`, border skip stop) | **M1a** (remove width cap + `walkable` + `skips`): hostile test **timed out (`exit 124`)**. **M1a'** (remove width cap + `walkable` only): **failed (`exit 1`)**. **M1b** (remove `walkable` in `decideSegment`): `4e7` span test **failed (`exit 1`)**. **M1c** (remove `skips` increment/check): border skip test **failed (`exit 1`)**. **M1d** (remove `dotGrain` `walkable` + visit cap): synthetic dot test **timed out (`exit 124`)**. | **OK** |
| **2. [minor] `assertValidStroke` checks `Math.fround(st.width)`** | `bc92423` · [stroke.ts:157-158](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/stroke.ts#L157-L158) (`Number.isFinite(width32) && width32 > 0`) | [stroke.test.ts:130-131](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/stroke.test.ts#L130-L131) (`1e40`, `1e-50`); [pencil.test.ts:1495-1520](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.test.ts#L1495-L1520) (`outlineStroke`, `strokeSpine`, `strokeBounds`, `encodeStroke`, `createOutlineBuilder`) | **M2** (`git checkout 308da71 -- src/ink/stroke.ts`): `stroke.test.ts` **failed (`exit 1`)** and `pencil.test.ts` **failed (`exit 1`)** | **OK** |
| **3. [nit] `grainCell(width)` rounds to `f32` and clamps `NaN` / `<= 0`** | `0a4e80e` · [pencil.ts:153-156](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.ts#L153-L156); [README.md:129-130](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/README.md#L129-L130) | [pencil.test.ts:1191-1212](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/pencil.test.ts#L1191-L1212) (`f64` vs `f32`, idempotence on 11 `f32` widths, `NaN`/`±0`/`< 0`/`1e-50` floor) | **M3** (revert `grainCell` to `308da71`): `'grainCell rounds the width...'` **failed (`exit 1`)** | **OK** |
| **4. [nit] Empty-body assertions before first `push` (`outline.ts:78`)** | `1fd762d` · [outline.ts:77-79](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/outline.ts#L77-L79) | [builder.test.ts:589-590](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/builder.test.ts#L589-L590) (`pencil.current()` and `pencil.peek([])` before `push`) | **M4** (mutate `outline.ts:78` to throw): new `builder.test.ts` **failed (`exit 1`)**, whereas `308da71`'s `builder.test.ts` **passed (`exit 0`)** without hitting line 78 | **OK** |
| **5. [nit] 1 pt upright hole-eligibility wording** | `1fd762d`, `8b4b571` · [short.test.ts:211-212](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/src/ink/short.test.ts#L211-L212); [B1p.md:418, 1089-1090](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b1p-pencil/docs/notes/B1p.md#L418) | Comment/documentation only | Verified by direct inspection | **OK** |

*Design note on `walkable` at extreme safe integers:* because `Number.MAX_SAFE_INTEGER` is `2^53 − 1` (`9007199254740991`), `(2^53 − 1) + 1 === 2^53` is still distinct in IEEE-754 `Float64`, so `for (let ix = ixFirst; ix <= ixLast; ix++)` terminates cleanly even when `ixLast === Number.MAX_SAFE_INTEGER`, while `2^53` itself fails `Number.isSafeInteger` and bails out up front. Below `PENCIL_GRAIN_MAX_WIDTH_PT = 2^20 pt` with clamped positions `±2^44 pt`, `|ix|, |iy| < 2^45`, leaving at least 8 fractional bits (`ULP <= 1/256` cell `<< 0.1` cell margin), so sub-cell hole jitter stays inside its cell everywhere on the codec grid.

### Verdict on the fixer's open items (`B1p.md` §17, §19)

1. **Skip-bound caveat (`g.skips >= PENCIL_GRAIN_MAX_VISITS` past `2^22` segments, §19):** **Accepted — not a finding.**
   - A segment skips at most 4 unreachable columns, so exhausting `2^24` skips without exhausting `2^24` visits requires `>= 2^22` (`4,194,304`) kept segments (`~210 × MAX_SAMPLES`).
   - No stored or synced codec v1 record can ever reach it (`MAX_SAMPLES = 20,000` -> at most `79,996` skips, `0.48 %` of the cap), and live strokes split at `20,000` samples (reaching `4.2M` kept points in one unsplit in-memory builder would take ~4.8 hours of continuous pen contact). Even there, `renderGrain` snapshots and restores `skips`, so E1 still holds bit for bit. Keeping a separate `skips` counter avoids perturbing `visits` on existing wide strokes while satisfying Ruling 1's no-free-iteration invariant.
2. **Hostile records below `2^20 pt` costing up to ~0.75 s per stroke (§17, §19):** **Accepted for B1p merge (Ruling 1 met) — not a finding; optional Q1 optimisation note.**
   - *Acceptability for synced records:* Ruling 1 required a deterministic finite time bound with E1 and version-1 goldens intact, which is met (`0.75 s` worst case on the loaded server vs `O(∞)` hang before). Under ADR-0004, Drive syncs the user's own private `appDataFolder` across their own devices (no untrusted public rooms in v1), `Path2DCache` builds each stroke's `Path2D` once per page mount on `lib/scheduler` lanes (never per frame), and PDF export runs in `workers/export.ts`. One crafted stroke causes at most a one-time mount hiccup rather than a freeze, crash, or data loss (though an adversarial `.nen` import packing dozens of such strokes onto one page would stall opening that page linearly).
   - *What it would cost to lower it (if coordinator or Q1 wants a tighter ceiling later):*
     - **Zero-output-change speedup (~2× on the `752 ms` `2^20 pt` case, ~5 lines, safe even post-H1 without a version bump):** ~250–350 ms of the `752 ms` run (`width = 2^20 pt`, `20,000` samples `1 pt` apart) is not lattice visits at all, but `O(K²)` scans in `windowEnd` / `windowStart` (`reach ≈ 8.65e5 pt >> totalLength = 20,000 pt`, while `core.window = 3 pt`, so `settleGrain` scans `1..i` on all `19,996` commits and `renderGrain` scans all `19,999` segments even after `spent(g)` turns `true`). Returning `-1` immediately in `windowEnd` when `(planes.krun[planes.K - 1] ?? 0) < limit` and breaking out of `settleGrain` / `renderGrain` once `spent(g)` is true eliminates that `O(K²)` term with **zero** change to any stroke's output, leaving only the ~350–450 ms `2^24`-visit loop. Pairing that with disc-skip row bounds and per-segment triangle boxes (§17 follow-up) would cut the inner loop ~3–5× further (~100 ms).
     - **Lowering the constants (free pre-H1 under Ruling P1, version 2 post-H1):** lowering `PENCIL_GRAIN_MAX_WIDTH_PT` alone (e.g. to `1,024 pt`) does *not* lower the ~500 ms ceiling because a `500 pt`-wide 20,000-sample stroke still hits `2^24` visits. Lowering `PENCIL_GRAIN_MAX_VISITS` from `2^24` to `2^23` (~250 ms) still fits a full `20,000`-sample `16 pt` flat-tilt shading stroke (`~6.6M` visits), whereas lowering to `2^21` (~60 ms) would truncate legitimate long `16 pt` flat-tilt shading strokes partway through.
3. **Scaled strokes past `2^20 pt` losing their grain (§17, §19):** **Accepted — not a finding.**
   - Pushing a `16 pt` pencil past `PENCIL_GRAIN_MAX_WIDTH_PT` (`2^20 pt ≈ 370 m`, `> 1,000×` an iPad page width) requires scaling by `> 65,536×`, which UI selection transforms cannot plausibly produce and which already exhausted `PENCIL_GRAIN_MAX_CELLS` (`2^18`) on its first segment prior to `B1p-fix`.

### Unverified

Same hardware and browser limits as the initial review: real-iPad Retina visual/tonal appearance of the grain and revealed tape, physical iPad frame/tile budgets (`pencilShadingFixture()`), Canvas2D/WebKit `Path2D` pixel checks inside grain holes (owned by B3x), and physical Apple Pencil Pro / USB-C Pencil event streams (owned by Q1/H1).
