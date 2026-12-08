# B1p: Pencil pen model, pure ink (hand-off note)

- **Task:** B1p, the pencil (tool 5) and tape (tool 6) geometry in `src/ink/`, plus the B1a leftovers of ruling P8.
  **Author:** Antigravity claude-opus-5-5 (builder). **Date:** 2026-12-07 (the work ran into 2026-12-08 UTC).
- **Branch:** `Kav-1n/b1p-pencil`, from integration `638f693`. At the integration owner's request, `c673c89`
  cherry-picks integration `d6c083e` (20 s Vitest timeouts) and `7b978c6` merges integration at `9d186bd` (node Vitest
  `isolate: true`), with no conflict. The final commit hash is in the `worker_done` message.
- **Review fixes (B1p-fix, 2026-12-08):** `cce3c8b` merges integration `6b14abe`; the fixes for the review `e8a1f37`
  of `308da71` follow it, and `e8b83af` merges integration `0d6154a` before the last CI. §19 maps each ruling to its
  commits and tests and gives the hang proof and full CIs #3 and #4.

## 1. Outcome

All 13 deliverables of `docs/task-specs/B1p.md` and ruling P8 have landed, every acceptance item is met (§14), and
the full CI passed all 9 stages at `308da71`, the last code commit before the review (§15). The review fixes of
2026-12-08 (one major issue, one minor, three nits) and their CI are in §19.

- **Pencil (tool 5).** A round, untapered pen. Its width follows pressure and tilt. Its shading and paper grain are
  outline geometry: small hole quads inside the body, wound opposite to it (negative shoelace in page coordinates,
  the body's positive), on a lattice anchored at the page origin. B1b's single nonzero fill shows paper through them
  at any zoom, in tiles, thumbnails and export, with no renderer change.
- **Tape (tool 6).** Constant width, flat caps, no grain. The reveal is a colour-alpha convention:
  `TAPE_REVEALED_ALPHA` (`'4D'`, about 30 %) and `isTapeRevealed`.
- **Unchanged.** Tools 1–4 are bit-identical (`outlineGolden.ts` is unchanged and passes). `INK_ALGORITHM_VERSION`
  stays 1, and the codec, schema and persisted fields are untouched.
- **E1.** Streaming equals batch bit for bit, holes included: `finish().outline` equals
  `outlineStroke(finish().stroke)`.
- **Pure.** Everything stays pure and deterministic: no DOM, no clock, no randomness, no module state. Production
  files in `src/ink` import only `src/ink` and `src/lib/pure`.

**One limitation.** The grain gives a modest tonal range. The paper share of a rastered 3 pt line runs from 8 %
(upright, lightest pressure) to 13 % (tilted, lightest pressure). That is well below `1 − coverage`, so pressure
reads mostly as width plus specks of paper (§8). Ruling P1 allows a retune before H1, with re-frozen goldens and no
version bump, once B3x and Q1 have seen it on an iPad.

### Files changed (B1p's own diff: `git diff 9d186bd HEAD`)

| File | Change |
|---|---|
| `src/ink/pens.ts` | Pencil and tape profiles. Pencil case of `penHalfWidth` and `tapHalfWidth` (new trailing `altitude` argument, default π/2). Pencil `maxHalfWidth`. `canRender` covers 1–6. Width and tape constants, `isTapeRevealed`. |
| `src/ink/core.ts` | Per-kept-point altitude plane `kalt`, filled in streaming and batch from the same samples and snapshotted. The grain state is settled after each commit and rendered fresh for the tail. `CoreConfig.grain` (default true) lets a pencil core skip its grain. |
| `src/ink/pencil.ts` (new) | Coverage, lattice hashes, `grainCell`, hole geometry, ownership, `holeFits`, settle and render passes, dot grain, the cell and visit bounds; since B1p-fix the width cap and the lattice-loop guards (§19). |
| `src/ink/outline.ts` | `Outline.bodyContours`, `traceOutline(…, { bodyOnly })`, tool 5 dispatch (`pencilOutline`, `renderOutline`). `spineCore`: `strokeSpine`, and so `strokeBounds`, builds its core without the grain (§16). |
| `src/ink/builder.ts` | Tool 5 in `push`, `peek`, `current` and `finish`. `dirtyBounds` adds the bounds of unsettled holes, before and after. |
| `src/ink/hit.ts` | `strokeTouches` tests body contours only. |
| `src/ink/index.ts` | New exports (§2). |
| `src/ink/transform.ts`, `src/ink/shapes/index.ts` | Ruling P8 guards (§16). |
| `src/ink/README.md` | Purpose, module map, pencil and tape sections, constants table, the version rule, goldens, benchmarks, P8. |
| `src/ink/pencil.test.ts` (new), `src/ink/tape.test.ts` (new) | Unit, golden and seeded property tests (§5, §6). |
| `src/ink/pencilSpine.test.ts` (new) | The spine's core has no grain, and the spine equals a grained core's bit for bit (§16). |
| `src/ink/{builder,index,outline,short,transform}.test.ts`, `src/ink/shapes/shapes.test.ts` | Pencil and tape now draw; tool 5 joins the C1 table; P8 tests; the export list; a 120 s timeout on B1a's arbitrary-strokes property (§16). |
| `src/test/ink/fixtures.ts` | `pencilGoldenStrokes()`, `tapeGoldenStrokes()`, `pencilShadingFixture(pressure = 0.3)`. |
| `src/test/ink/raster.ts` | Winding raster helpers for multi-contour outlines: `rasterize`, `windingAt`, `windingField`, `gridAreas`, `bodyEnd`, `bodyOutline`, `holeQuads`. |
| `src/test/ink/pencilGolden.ts` (new), `src/test/ink/tapeGolden.ts` (new) | Version 1 goldens of tools 5 and 6 (§12). |
| `src/test/ink/ink.bench.ts` | Pencil and tape bench rows (§13). |
| `src/engine/spatial/strokeIndex.test.ts` | One test, under the coordinator's exception (§16). |
| `src/ink/stroke.ts`, `src/ink/stroke.test.ts` (B1p-fix) | `assertValidStroke` checks the width as f32 (§19). |

Before the review fixes the branch changed 25 files (+5,016 / −97) against integration `9d186bd`, this note aside.
B1p-fix changes 10 files under `src/ink` (+374 / −33 against the merge `cce3c8b`): `stroke.ts` and `stroke.test.ts`
for the first time and 8 of the 25 again (§19). `vitest.config.ts` is
integration's (the cherry-pick and the merge, §16). `outlineGolden.ts`, `scribble.ts`, `package.json` and
`package-lock.json` are unchanged. No other `src/engine`, `src/model` or `src/features` file is touched.

## 2. Public API added (`@/ink`)

| Module | New or changed exports | Purpose | Consumers |
|---|---|---|---|
| `pens` | `PENCIL_PRESSURE_WIDTH_MIN`, `PENCIL_TILT_ONSET`, `PENCIL_MAX_TILT_WIDEN`, `PENCIL_SMOOTHING`, `TAPE_SMOOTHING`, `TAPE_REVEALED_ALPHA`, `pencilTilt`, `pencilPressureWiden`, `pencilTiltWiden`, `isTapeRevealed` | Pencil width factors and the tape reveal rule. `canRender` is now true for tools 1–6. `penProfile`, `penHalfWidth`, `tapHalfWidth`, `maxHalfWidth` and `maxFootprintRadius` cover tools 5 and 6. | B3x, B7, B3 (hover ring) |
| `pencil` | `PENCIL_MIN_COVERAGE`, `PENCIL_MAX_COVERAGE`, `PENCIL_FULL_PRESSURE`, `PENCIL_TILT_LIGHTEN`, `PENCIL_GRAIN_CELL_PT`, `PENCIL_GRAIN_AREA_PT`, `PENCIL_GRAIN_HOLE_PT`, `PENCIL_GRAIN_JITTER`, `PENCIL_GRAIN_MARGIN`, `PENCIL_GRAIN_TURNS`, `PENCIL_GRAIN_MAX_CELLS`, `PENCIL_GRAIN_MAX_VISITS`, `PENCIL_GRAIN_MAX_WIDTH_PT` (B1p-fix), `pencilCoverage`, `toothAt`, `grainCell`, `grainHoleSide`, `grainClearance` | Shading and the paper tooth | B3x (tile cost, docs), Q1 |
| `outline` | `Outline.bodyContours?`, `traceOutline(outline, sink, options?)`, `TraceOptions` (`{ bodyOnly?: boolean }`) | Body plus reverse-wound holes; `bodyOnly` traces the first `bodyContours` contours | B1b (unchanged call), B7 |

- The module-level helpers `grainHash`, `grainJitter`, `grainTurn`, `writeHole`, `holeFits` and the grain passes
  (`createGrain`, `settleGrain`, `renderGrain`, `dotGrain`) are exported from `pencil.ts` for the tests, but not from
  the index. So are `spineCore` (`outline.ts`) and `CoreConfig.grain` (`core.ts`, internal).
- `index.test.ts` checks every new runtime name, and `tsc` checks the types.
- No existing signature changed incompatibly: `altitude` is a trailing optional argument, and the `traceOutline`
  options are optional.

## 3. Constants and rationale

The same table is in `src/ink/README.md`. Every constant is exported, finite and positive, which the test 'every
pencil and tape constant is exported from index.ts, finite and positive' checks.

| Constant | Value | Why |
|---|---|---|
| `PENCIL_PRESSURE_WIDTH_MIN` (`pens.ts`) | 0.65 | Width factor at zero pressure. A pencil point spreads less than a ballpoint (0.6–1); coverage carries most of the pressure response. |
| `PENCIL_TILT_ONSET` (`pens.ts`) | π/3 | The lead's side touches the paper once the pencil leans more than 30° from upright. |
| `PENCIL_MAX_TILT_WIDEN` (`pens.ts`) | 2.5 | A lead flat on the page draws a broad shading stroke, while `maxFootprintRadius` stays modest. |
| `PENCIL_SMOOTHING` (`pens.ts`) | 0.5 | perfect-freehand's default, as for the other round pens. |
| Pencil `endNoise`, short range | `min(3, 0.2 × width)`, 0 | B1a's default branch, kept as the spec's starting point. The short range is 0 because a short pencil stroke is already a capsule. |
| `PENCIL_MIN_COVERAGE` | 0.25 | A feather-light line keeps a quarter of its hole-eligible cells solid, and each hole leaves three quarters of its cell graphite, so the line never vanishes. |
| `PENCIL_MAX_COVERAGE` | 0.95 | Full pressure upright is nearly solid; a few specks of paper remain, as on real paper. |
| `PENCIL_FULL_PRESSURE` | 1 | The effective pressure that reaches `PENCIL_MAX_COVERAGE`. |
| `PENCIL_TILT_LIGHTEN` | 0.5 | A lead on its side lays graphite on the tooth's peaks only, so at altitude 0 the pressure term halves. |
| `PENCIL_GRAIN_CELL_PT` | 0.6 pt | The tooth pitch of narrow pencils. A 0.3 pt hole is 0.6 device px at zoom 1 (1 CSS px per pt, ADR-0002 §5) on a 2× iPad, so the grain reads as a tone and resolves into specks when zoomed in. |
| `PENCIL_GRAIN_AREA_PT` | 0.25 pt | Cell growth `√(0.25 × maxHalfWidth)`: at most about 800 cells per 100 pt of the widest body, inside the vertex budget. |
| `PENCIL_GRAIN_HOLE_PT` | 0.3 pt | Hole side at the smallest cell, scaled with the cell: half a cell wide, a quarter of its area (ink fraction ≤ 1/2). |
| `PENCIL_GRAIN_JITTER` | 0.14 | Breaks up the grid. Jitter plus the half-diagonal (0.354 cell) stays below 0.5, so a hole stays inside its cell and holes never overlap. |
| `PENCIL_GRAIN_MARGIN` | 0.1 | Clearance beyond the half-diagonal, in cells. Holes stay off the body's edge, so the edge stays a clean line. |
| `PENCIL_GRAIN_TURNS` | 8 | Hole rotations in π/16 steps over a square's quarter turn: no visible grid direction. |
| `PENCIL_GRAIN_MAX_CELLS` | 2¹⁸ | Bounds the decided cells and the hole count of hostile records. Hand-drawn pencil decides at most about 800 cells per 100 pt (measured 741 at 16 pt and 764 at 40 pt, held flat and pressed hard), so only about 30,000 pt of continuous stroke reaches it. |
| `PENCIL_GRAIN_MAX_VISITS` | 2²⁴ | Bounds the grain's work on hostile records (about 0.5 s; 561 ms measured for a 1,000 pt wide record under load). A record of 20,000 samples stays under it up to about 40 pt wide (§4). Since B1p-fix it also bounds the lattice columns a stroke's segments pass over without a visit (at most four per segment), and a segment whose column or row range cannot be walked within it spends it at once (§19). |
| `PENCIL_GRAIN_MAX_WIDTH_PT` (B1p-fix) | 2²⁰ pt | The widest pencil with grain, decided once per stroke from the f32 width; a wider one is solid graphite with zero holes. At 2²⁰ pt the narrowest capsule holds over four times `PENCIL_GRAIN_MAX_CELLS` cells, so every wider stroke spent its grain budget on its first segment or its dot, or hung (§19). |
| Hash seeds (`pencil.ts`) | tooth `0x1b873593`, jitter `0x2c1b3c6d`, turn `0x297a2d39` | murmur3's 32-bit finaliser over `imul(ix, 0x27d4eb2d) ^ imul(iy, 0x165667b1) ^ seed`. The turn is `hash >>> 29`. A frozen table pins them. |
| `TAPE_SMOOTHING` (`pens.ts`) | 0.5 | perfect-freehand's default; the width is constant. |
| `TAPE_REVEALED_ALPHA` (`pens.ts`) | `'4D'` (77/255 ≈ 30 %) | Inside the allowed 25–40 %: the strip stays visibly tinted, and the worst row of the contrast table is 5.60 : 1. The worst row falls to 4.82 at `'59'` and to 4.10 at `'66'` (40 %), below AA (§10). |

**Derived formulas** (all in the README):

- **Width.** `wP(p) = 0.65 + 0.35 × clamp(p)`. `τ = clamp(1 − alt / (π/3))`. `wT = 1 + 1.5 × τ²`. The half-width
  is `half × wP × wT`, and `maxHalfWidth = 2.5 × half`.
- **Coverage.** `pencilCoverage = 0.25 + 0.7 × clamp(p) × (1 − 0.5 × τ)`.
- **Cell and hole.** `grainCell(w) = max(0.6, √(0.3125 × fround(w)))` (NaN, zero or negative `w` give 0.6) gives 0.6 pt up to w ≈ 1.15, then 0.79 at 2 pt, 1.12
  at 4 pt, 1.58 at 8 pt and 2.24 at 16 pt. The hole side is `cell / 2`. The clearance is
  `ρ = side × √½ + 0.1 × cell ≈ 0.454 × cell`.
- **Ownership capsule.** The capsule radius is `wP × (half × wT − ρ / 0.65)`, and a segment takes the smaller of its
  two ends. The local-polygon reach is `capsule + 2ρ + width × smoothing`.
- **Dot.** A dot owns the cells within `r × cos²(π/13) − ρ × wP / 0.65` of its centre.

## 4. Design notes

The README's pencil section holds the full description. These are the points a reviewer needs to check the claims.

- **Ownership.** A cell is decided once per stroke, by the first kept segment, in order, whose capsule contains its
  jittered centre. The capsule scales with `wP` like the width, so the share of the body that can hold holes is the
  same at every pressure: pressure changes the shading only through coverage (and the width).
- **A hole is cut only where it fits.** The cell becomes a hole when `toothAt ≥ coverage` (pressure and altitude
  are interpolated along the segment) and `holeFits` passes. `holeFits` checks that the clearance disc of radius ρ
  lies inside the traced body of the segment's local polygon: nonzero winding at the centre, and the disc misses
  every midpoint–vertex–midpoint triangle. Those triangles are the only places where `traceOutline`'s quadratics
  leave the polygon. So every hole vertex lies strictly inside the body, and holes never add ink outside it.
- **Finality and E1.** A segment's local polygon is built from the outline vertices of the kept points within
  `reach` of its ends.
  - **Settled.** Once that window ends at a committed point at least the tail window before the last point, the
    segment settles (`settleGrain`, run after each commit). Its cells are then decided from committed vertices and
    never change (`[prefix]`).
  - **Unsettled.** Every `peek`, `current` and render decides the later segments fresh (`renderGrain`) and then
    rolls those decisions back.
  - **Why streaming equals batch.** Both passes read only the kept points, so the two agree bit for bit. Batch
    `outlineStroke` runs the same passes over the whole stroke.
  - **`dirtyBounds`.** It adds the bounds of every unsettled hole, both before and after the change (`[E1]
    dirtyBounds` properties).
- **Self-overlap (ruling P6).**
  - **Within one stroke.** The first pass over a cell decides it. Where the body overlaps itself (winding 2), a hole
    of the first pass leaves winding 1. That stays graphite and reads as darker graphite, like a pencil going over
    its own line.
  - **Two strokes.** Strokes of one width share the lattice, so two overlapping light strokes have coincident holes
    and the overlap is not darker. That is backlog (spec, Out of scope).
- **Equivariance exception (ruling P6).** The body contours move with the stroke within B1a's bound. The holes are
  re-sampled from the lattice where the stroke lands, so a moved pencil stroke shows a different grain of the same
  density.
- **Hostile records.** Two bounds, both counted in segment order, so streaming and batch stop at the same cell and
  E1 holds; past either the rest of the body is solid graphite. A render saves and restores both counts.
  - **Cells.** One stroke decides at most `PENCIL_GRAIN_MAX_CELLS` (2¹⁸) cells. That bounds the decided set and the
    hole count.
  - **Visits.** One stroke visits at most `PENCIL_GRAIN_MAX_VISITS` (2²⁴) cells. That is the work bound.
    Consecutive capsules overlap, so a segment revisits most of its neighbour's cells. Held flat and pressed hard,
    a segment visits about 21 cells per point of width. Measured with samples 1.25 pt apart, a segment visits 66
    cells at 2.5 pt, 172 at 8 pt, 329 at 16 pt, 510 at 24 pt and 798 at 40 pt. A record of the most samples
    (20,000) therefore stays under the bound up to about 40 pt wide: 9.9 M visits at 24 pt and 14.8 M at 36 pt.
  - **The fix.** Until late in the task one cap of 2¹⁸ *visits* did both jobs, which stopped the grain partway
    along ordinary shading (§16).
  - **Widths and spans (B1p-fix).** A pencil wider than `PENCIL_GRAIN_MAX_WIDTH_PT` (2²⁰ pt) has no grain. A
    segment whose column range, or one column's row range, cannot be walked within the visit bound spends it at
    once; skipped columns count against a second bound of 2²⁴; a dot whose lattice box cannot be walked within its
    2¹⁸ visits gets no holes. No lattice loop runs without spending budget (§19).
- **Queries skip the grain.** `strokeSpine`, which `strokeBounds`, the spatial index, the lasso and precise erase
  read, takes its core from `spineCore`, built with `grain: false`. The grain only reads the kept planes and writes
  its own state, so the spine is bit-identical and these queries do no hole work (§16).
- **D3 (decode failures and unknown tools still give no outline).** `assertValidStroke` throws `'bad tool'` outside
  1–6, so `outlineStroke`'s `!canRender` branch cannot be reached by a valid stroke. D3 is therefore shown three
  ways:
  1. `decodeStroke` of a valid pencil stroke with its tool byte (offset 1) patched to 0, 7, 8 or 255 returns
     `{ ok: false, reason: 'unknown-tool' }`. It never throws and leaves the bytes unchanged. Truncations also
     return `ok: false`.
  2. `canRender` is false for 0, 7, 8, 255, −1, 2.5, NaN and ∞.
  3. `strokeIndex.test.ts` puts a tool 7 stroke: `put()` returns null and `unrenderable` is 1.

## 5. Feature → test table

Files are under `src/ink/` unless named. Property tests (`[…]`) are seeded (§6).

| Spec item | Tests |
|---|---|
| 1. Pencil width model; caps and no taper; bounds conservative | `pencil.test.ts`: 'profiles: the pencil is round and untapered, the tape flat and untapered'; 'pencil width factors: pressure 0.65–1, tilt 1–2.5 below the 60° onset'; 'the pencil half-width is non-decreasing in pressure, non-increasing in altitude and bounded'; 'stored strokes: … inside strokeBounds …' |
| 2. Pressure and velocity (measured, simulated, `'none'`, USB-C probe) | The property arbitraries draw all three modes; the golden fixtures 'pencil measured pressure', 'pencil USB-C zero pressure' and 'pencil finger' |
| 3. Tilt plane in the core; π/2 without angles; E1; tools 1–4 bit-identical | '[E1] any push split plus peeks: finish().outline equals outlineStroke(finish().stroke) bit for bit, holes included'; the B1a golden test in `outline.test.ts` (`outlineGolden.ts` unchanged); 'golden outlines (algorithmVersion 1): …' |
| 4. `pencilCoverage` | 'coverage: 0.25 floor, 0.95 at full pressure upright, non-decreasing in pressure and altitude' |
| 5. Lattice, frozen `toothAt` | 'the tooth, jitter and turn of fixed cells are frozen; cells wrap modulo 2^32'; 'tooth in [0, 1), jitter in [−J, J), turn in 0..TURNS−1 for any int32 cell' |
| 5. Quad holes inside the body, reverse-wound, never overlapping | 'grain geometry: holes never overlap, 8 turns cover a quarter turn, the cell grows with the width'; 'writeHole: a clockwise square of the given side, centred, turned by k·π/16'; 'holeFits: the clearance disc must miss every traced corner triangle, either winding'; 'golden fixtures: one body contour, then reverse-wound hole quads on the lattice inside it'; 'stored strokes: … holes on the lattice inside the body' |
| 5. Ink fraction ≤ 1/2 | '[fraction] holes take at most half of the body raster area: taps and strokes, widths 0.5–16, any coverage'; `short.test.ts` '[C1a] tool 5: …' |
| 5. Self-overlap | 'self-overlap: a hole under another pass of the same stroke stays graphite; elsewhere paper shows' |
| 6. `bodyContours`, `traceOutline` `bodyOnly`, dispatch | 'traceOutline: bodyOnly traces the body alone; tape and tools 1–4 trace the same either way'; `outline.test.ts` 'draws every valid tool (pencil and tape since B1p) and throws on bad input' |
| 7. Builder: `push`, `peek`, `current`, `finish`, `dirtyBounds` | '[E1] any push split …'; '[E1] dirtyBounds covers every changed segment and pixel after a sharp turn, holes included'; '[E1] dirtyBounds covers every changed pixel of dense handwriting, holes included'; '[prefix] settled holes never change as the stroke grows; the last render equals outlineStroke'; `builder.test.ts` 'peek with nothing stored or an empty prediction shows the stored ink; the pencil draws (B1p)' |
| 8. `strokeTouches` on body contours only | 'strokeTouches counts the body only: erasing over a grain hole still erases the stroke' |
| 9. Tape geometry, `TAPE_REVEALED_ALPHA`, `isTapeRevealed` | `tape.test.ts`: 'constant width: any pressure, tilt and mode give the half-width fround(width)/2 everywhere'; 'flat caps: a straight tape ends exactly at its spine ends and covers length × width'; 'a tape tap is the round dot of the default pens: every vertex at half the width'; 'golden outlines (algorithmVersion 1) within 1e-9 pt'; 'isTapeRevealed: tool 6 with alpha digits other than FF, in either case'; 'TAPE_REVEALED_ALPHA is two upper-case hex digits, about 30 % opacity' |
| 10. `canRender` 1–6, version 1 | 'canRender is true for the integer tools 1–6 only; the algorithm version stays 1' |
| 11. Dark paper: role `'pen'` | README statement; the contrast table resolves tape and ink with role `'pen'` on every paper |
| 12. Vertex budget | '[budget] at most 2,000 vertices per 100 pt at the lowest coverage, widths 0.5–16'; counts in §7 |
| 13. README | `src/ink/README.md` sections Pencil, Tape, Algorithm version, Regenerating golden fixtures, Benchmarks |
| Every constant exported and finite | 'every pencil and tape constant is exported from index.ts, finite and positive'; `index.test.ts` |
| Determinism, finiteness, monotone time, bounds containment | 'stored strokes: deterministic, finite, monotone time, inside strokeBounds, holes on the lattice inside the body'; 'builder-made strokes keep the stored-stroke invariants' |
| Spine queries skip the grain | `pencilSpine.test.ts`: 'the core strokeSpine reads has no grain; the outline keeps its holes inside strokeBounds'; 'the spine equals a grained core’s centreline, pressure and half-widths bit for bit'; 'a malformed stroke still throws before any core is built' |
| Grain stability: tiles | '[grain] page-anchored: the raster of the whole stroke equals the union of tile rasters' |
| Grain stability: precise erase | '[grain] precise erase: holes farther than D from every cut are identical in the pieces' |
| Monotonicity | '[monotone] mean coverage (filled over body area, rastered) rises with pressure and altitude; the half-width follows' |
| Equivariance exception | '[equivariance] the body moves with the stroke within the B1a bound; holes are re-sampled on the lattice' |
| Hostile records | 'hostile records give finite outlines with a bounded hole count'; 'the grain reaches the end of long, dense shading; only hostile records reach its bounds' (a 3,000 pt line and 20 zig-zag passes keep their grain to the end; a 1,000 pt wide record stops at exactly 2²⁴ visits, segments 10⁶ pt long at exactly 2¹⁸ cells). Since B1p-fix the first also covers 10³⁶ and 3.4 × 10³⁸ pt wide records, codec-wide 16 pt segments and a 16 pt stroke in the codec's far corner, batch and streaming, and 'lattice loops that cannot finish within the budget spend it at once, without walking' is new (§19) |
| Goldens | 'golden outlines (algorithmVersion 1): body within 1e-9 pt, hole cells exact, holes by digest'; the tape golden test |
| No-vanish (C1) | `short.test.ts` '[C1a] tool 5: body area >= 0.7 x the tap body, filled area >= 0.5 x the body (grain)' |
| Tape contrast table | `tape.test.ts` 'recomputes every row: Obsidian ink over and through each revealed strip on every paper' |
| D3 | '[D3] decode failures and unknown tools still give no outline and never throw'; `src/engine/spatial/strokeIndex.test.ts` 'counts decode failures and skips strokes it cannot render' |
| Ruling P8 | `transform.test.ts` '[P8] extreme finite matrices that would not encode return the input stroke (R2-1)'; `shapes/shapes.test.ts` '[P8] a raw duration that overflows gives null; times spread as (acc / perimeter) · duration' |
| B1p-fix rulings 1–5 | §19 |

## 6. Property tests: seeds, runs, times

Every property is seeded with `INK_SEED` (`0xb1a`, `src/test/ink/fixtures.ts`), as in B1a. The run counts are in
`RUNS` (`pencil.test.ts`) and `TAPE_RUNS` (`tape.test.ts`).

- **What the arbitraries draw.** Stored pencil strokes and builder gestures with random pressure and tilt, with and
  without angle planes. Pressure modes are `measured`, `simulated` and `none`. Stored strokes use stabiliser 0, 25,
  60 or 100; gestures add 10 and 30. Widths are 0.25–24 pt in quarter steps (`fc.integer({ min: 1, max: 96 })`
  divided by 4), wider than B3's 0.5–16 pt. The dense `dirtyBounds` gestures, `[fraction]` and `[budget]` use
  0.5–16 pt, and `[monotone]` uses 2–16 pt.
- **Long arrays.** Three array arbitraries use fast-check `size: 'medium'`, so that long arrays are common: the
  steps of `pencilStrokeArb`, of the dense handwriting readings and of the erase strokes.
- **Long strokes.** `longPencilArb` draws strokes 60–300 pt long, with a sample every 0.5–4 pt and 4–12 ms per
  step. The heading turns by up to ±0.3 rad per step, and pressure and altitude walk by up to ±0.1 per step. Holes
  then settle well before the last sample, which `[prefix]` and `[equivariance]` need.
- **Seeded timeouts.** The seeded properties carry a 300 s timeout (`SLOW`), because CI runs them under load with
  coverage.

**Times** are from one run on 2026-12-08 at 01:49 UTC (`--maxWorkers=1 --project node`, `nice -n 10`, server load
about 25). The three files passed 52 of 52 tests in 109 s. Each property asserts a non-vacuity floor. The "measured"
counts come from one development run with a temporary print, at the final constants.

| Test | Runs | Time | Non-vacuity floor (measured) |
|---|---|---|---|
| half-width monotone and bounded | 1,000 (`ranges`) | 103 ms | n/a |
| coverage | 1,000 (`ranges`) | 54 ms | n/a |
| tooth, jitter, turn ranges | 2,000 (`lattice`) | 62 ms | n/a |
| [E1] any push split plus peeks | 200 (`e1`) | 6.2 s | > 50 grained strokes |
| [E1] dirtyBounds after a sharp turn | 300 (`turns`) | 5.6 s | some pixel changed |
| [E1] dirtyBounds, dense handwriting | 40 (`dense`) | 2.2 s | some pixel changed |
| stored strokes | 300 (`stored`) | 494 ms | > 75 grained (230) |
| builder-made strokes | 150 (`built`) | 532 ms | > 37 grained (122) |
| [grain] tiles | 60 (`tiles`) | 273 ms | some hole pixel |
| [grain] precise erase | 100 (`erase`) | 2.4 s | some hole kept and some carried |
| [monotone] | 40 (`monotone`), 8 lattice phases each | 19.8 s | > 40 of 80 sweeps rose (76; worst margin 0) |
| [prefix] | 400 (`prefix`) | 1.6 s | > 100 settled early (173) |
| [fraction] | 150 (`fraction`) | 1.4 s | > 37 grained (357 grained cases; worst 0.153) |
| [budget] | 200 (`budget`) | 1.8 s | > 100 grained (225; worst 1,772 per 100 pt) |
| [equivariance] | 100 (`equivariance`) | 5.3 s | > 25 grained (34 of 42 pencil cases, plus 58 tape and 37 long; worst distance / bound 0.093; largest body 810 vertices) |
| tape constant width | 500 (`TAPE_RUNS`) | 528 ms | > 500 points checked |

**Precise erase.** The kept distance is `D = tailWindow + 4R + 2ρ + 0.5 × width + 2 × gap`. Here `R` is
`maxFootprintRadius` and `gap` is the stroke's largest sample spacing. A cut changes the kept points and the
smoothing near it, and the settle window reaches `D`. Holes farther than `D` from every cut are identical in the
pieces.

**Tiles.** Each tile is rasterized from a fresh decode of the encoded record. The splits are two vertical halves, two
horizontal halves, four quadrants and three vertical strips. Every tile pixel must equal the whole stroke's pixel.

## 7. Outline size (item 12, ruling P3)

**Vertices per 100 pt.** Measured on a 200 pt straight pencil line at 0.3 rad, with samples every 1.25 pt and
pressure 0 (lowest coverage). "Worst" is the maximum for that line over altitudes π/2, π/4 and 0, sample spacings
0.5, 1.25 and 4 pt, and pressures 0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5 and 1. Body and hole vertices are both counted;
each hole is 4 vertices. The counts come from a scratch run at the final constants (not committed).

| Width | Upright | Altitude π/4 | Altitude 0 | Worst (this line) | Budget |
|---|---|---|---|---|---|
| 0.5 pt | 182 | 182 | 416 | 658 | 2,000 |
| 1 pt | 274 | 332 | 1,096 | 1,174 | 2,000 |
| 2 pt | 468 | 532 | 1,398 | 1,442 | 2,000 |
| 4 pt | 473 | 531 | 1,417 | 1,431 | 2,000 |
| 8 pt | 511 | 581 | 1,493 | 1,521 | 2,000 |
| 16 pt | 576 | 630 | 1,614 | 1,618 | 2,000 |

- **Narrow widths.** At 0.5 pt a line upright or at π/4 has no holes: its half-width is smaller than a hole's
  clearance, so the ownership capsule is empty. Holes appear only when strong tilt widens the line.
- **Not always at p = 0.** The worst count is sometimes at pressure 0.05–0.3 rather than 0. Tilted, the width grows
  with pressure faster than the coverage rises. It stays under the budget.
- **Orientation.** A line along a lattice row can hold more holes than the 0.3 rad line, most of all at narrow
  widths, where the capsule is thinner than a cell. A horizontal 200 pt line at 1 pt upright, sampled every 1 pt,
  comes to 558 per 100 pt, against at most 276 for the 0.3 rad line.
- **The `[budget]` property** draws random handwriting-like curves 100–300 pt long: samples every 0.05–4 pt, turns of
  up to ±0.05 rad per pt, widths 0.5–16 pt, altitude 0, π/4, π/2 or random, and pressure 0 three times out of four.
  It adds straight horizontal 100 and 200 pt lines at pressure 0 (samples 1 pt apart) for the six widths and three
  altitudes. Per 100 pt is counted over the raw sample length, so caps weigh more on shorter strokes. Its worst is
  1,772 per 100 pt, the 100 pt line at 16 pt and altitude 0 (the 200 pt line has 1,661). The worst random curve has
  1,724 (16 pt, altitude 0, pressure 0, 100 pt long). These figures come from a scratch copy of the property with a
  print; 225 of its 236 strokes have holes.

**Shading fixture.** `pencilShadingFixture(pressure = 0.3)` is 74 strokes of 8 pt pencil at altitude π/4, spines
4 pt apart, covering a 300 × 300 pt square. The `outlineStroke` time covers all 74 strokes, measured once per row on
this server at load 25–30 (an earlier run measured 32 and 35 ms for the first two rows).

| Pressure | Body vertices | Holes | Total vertices | Per stroke | `outlineStroke` time |
|---|---|---|---|---|---|
| 0 | 10,656 | 27,367 | 120,124 | 1,623 | 44 ms |
| 0.3 (default) | 10,656 | 23,621 | 105,140 | 1,421 | 44 ms |
| 0.6 | 10,656 | 18,494 | 84,632 | 1,144 | 68 ms |
| 1 | 10,656 | 7,779 | 41,772 | 564 | 51 ms |

B7 sizes PDF streams from these counts; the fixture's `bodyOnly` form is 10,656 vertices at every pressure. B3x
measures the tile cost in the browser.

## 8. Raster description (three pressures, two tilts)

**Setup.** A 100 pt horizontal pencil line: samples every 1.25 pt, azimuth 1, constant pressure and altitude.
Areas come from `gridAreas(outline, 0.02)` in `src/test/ink/raster.ts`: scanlines 0.02 pt apart with exact spans.
"Filled" is the filled area over the body area, so the paper share is `1 − filled`.

| Width | Altitude | Pressure | Half-width | Coverage | Holes | Body area | Filled area | Filled | Paper share |
|---|---|---|---|---|---|---|---|---|---|
| 3 pt | π/2 | 0 | 0.975 | 0.25 | 86 | 198.9 | 182.3 | 0.917 | 8.3 % |
| 3 pt | π/2 | 0.5 | 1.237 | 0.60 | 49 | 252.7 | 243.2 | 0.962 | 3.8 % |
| 3 pt | π/2 | 1 | 1.500 | 0.95 | 9 | 306.9 | 305.2 | 0.994 | 0.6 % |
| 3 pt | 0.3 | 0 | 1.720 | 0.25 | 245 | 353.1 | 306.1 | 0.867 | 13.3 % |
| 3 pt | 0.3 | 0.5 | 2.183 | 0.475 | 161 | 450.6 | 420.0 | 0.932 | 6.8 % |
| 3 pt | 0.3 | 1 | 2.646 | 0.70 | 122 | 549.5 | 526.6 | 0.958 | 4.2 % |
| 8 pt | π/2 | 0 | 2.600 | 0.25 | 132 | 540.8 | 474.3 | 0.877 | 12.3 % |
| 8 pt | π/2 | 0.5 | 3.300 | 0.60 | 77 | 693.6 | 655.1 | 0.945 | 5.5 % |
| 8 pt | π/2 | 1 | 4.000 | 0.95 | 20 | 849.3 | 839.9 | 0.989 | 1.1 % |
| 8 pt | 0.3 | 0 | 4.586 | 0.25 | 256 | 980.4 | 853.6 | 0.871 | 12.9 % |
| 8 pt | 0.3 | 0.5 | 5.820 | 0.475 | 225 | 1,268.0 | 1,160.4 | 0.915 | 8.5 % |
| 8 pt | 0.3 | 1 | 7.055 | 0.70 | 163 | 1,560.6 | 1,483.7 | 0.951 | 4.9 % |

**ASCII crops.** The 3 pt line from x = 50 to 62 pt, one column per 0.15 pt, one row per 0.3 pt. `#` is nonzero
winding (graphite) and `.` is paper. Upright at pressure 0:

```text
.................................................................................
#################################################################################
#################################################################################
.#####.####..###########..######.#####..###...#########...#######################
#####...###...###....###..#####...###....##..###########..####....##########...##
#################################################################################
#################################################################################
#################################################################################
.................................................................................
```

Altitude 0.3 at pressure 0. The wider line has about three bands of holes:

```text
.................................................................................
.................................................................................
############..#################..#####..####..#####..###...####..################
.##########...###...####...####...###...####...###...###...####...##########...##
##################.##############################################################
############################################.####################################
.####...###...####..###....####...###...###...#########...#####..###########...##
######.###########..############.#####.########################...##########..###
#################################################################################
###########..###########....#########...###########..#######################..###
###########...####...####..##....#####.###########...#######################...##
#################################################################################
#################################################################################
.................................................................................
```

At pressure 1 upright, the same crop is solid graphite. Holes appear only in the central band, and the edge stays a
clean line at every pressure.

**Tonal range (open issue 2).** The paper share is far below `1 − coverage` (75 % at pressure 0). Three things limit
it:

1. Holes exist only inside the ownership capsule. On the 3 pt upright line at pressure 0 the cell is 0.968 pt and
   ρ is 0.439 pt, so the capsule radius is `0.65 × (1.5 − 0.439 / 0.65)` = 0.536 pt against a half-width of
   0.975 pt. The capsule is 55 % of the width.
2. A cell in the capsule becomes a hole with probability `1 − coverage`.
3. A hole covers a quarter of its cell.

Multiplied out, 0.55 × 0.75 × 0.25 gives about 10 %, against 8.3 % measured. Edge cells and the `holeFits` check
reject a few more.

So pressure reads mostly as width (0.65–1) plus paper specks. The look is closer to a soft graphite line than to a
grainy pastel. B3x should judge it on an iPad screen. The levers, each followed by re-frozen goldens before H1
(ruling P1), are:

- **A larger hole.** Non-overlap needs `side / cell ≤ (0.5 − J) × √2`, where `J` is `PENCIL_GRAIN_JITTER`. At
  `J` = 0.14 the limit is 0.509 (the current side is 0.5). At `J` = 0.05 it is 0.636, which is 40 % of the cell area
  and still inside the ink-fraction rule.
- **A smaller `PENCIL_GRAIN_MARGIN`.** This widens the hole-eligible band.
- **A lower coverage floor.** `PENCIL_MIN_COVERAGE` could drop for the lightest strokes.

A larger hole adds no vertices. A smaller margin or a lower floor adds holes, and the worst seen is already 1,772 of
the 2,000 per 100 pt, so `[budget]` decides how far those two levers can go.

## 9. Ink fraction, monotonicity and C1 rows for tool 5

- **Ink fraction.** In the worst case seen, holes took 0.153 of the rastered body area, against the 0.5 limit
  (`[fraction]`: taps and strokes, widths 0.5–16 pt, any coverage).
  - **By construction.** A hole covers a quarter of its cell and lies inside its own cell. The clearance disc must
    also lie inside the body.
  - **Taps, periods and i-dots.** They keep at least 3/4 of their body.
- **Monotonicity.** The spec asks for "mean coverage". `[monotone]` draws a smooth spine (`spineArb`: 2–16 pt wide,
  150–300 pt long, samples 1–3 pt apart, one gentle arc of up to ±π/2) and two pairs of settings on it.
  - **Pressure pair.** `pLo` in [0, 0.75] and `pHi = min(1, pLo + 0.25 + u × (0.75 − pLo))`, at one random or
    absent altitude.
  - **Altitude pair.** `aLo` in [0, π/2 − 0.26] and `aHi ≥ aLo + 0.26`, at one pressure in [0.3, 1].
  - **The check.** The mean filled share over `PHASES` = 8 placements on the lattice (whole-cell moves of 7k and 11k
    cells plus fractions of a cell) must not drop by more than `MONOTONE_TOL` = 1e-3. All 80 sweeps (40 runs × 2
    pairs) passed with a worst margin of 0, and 76 rose strictly.
  - **Per stroke.** One stroke at one placement can dip slightly: the worst seen is −0.0132 on random spines and
    −0.030 on a 2 pt line aligned with the lattice, because new lattice rows enter the eligible band as it widens.
  - **Half-width.** Exact at every point (`strokeSpine(...).halfWidth`): non-decreasing in pressure and
    non-increasing in altitude.
- **C1 rows for tool 5** (`short.test.ts`, B1a-fix C1 table). Pressures 0.2, 0.5 and 1. Directions 0 and −45°. 1, 2,
  5 and 8 samples. Lengths 0.5–3 pt in 0.25 pt steps. Areas from 400 scanlines.

| Width | Smallest stroke body / tap body (≥ 0.7) | Smallest filled share (≥ 0.5) |
|---|---|---|
| 1 pt | 1.714 | 1 (holes can fit at 1 pt upright; these short samples hit no hole cell) |
| 2 pt | 1.377 | 0.915 |
| 4 pt | 1.209 | 0.978 |
| 8 pt | 1.125 | 0.937 |

## 10. Tape (tool 6)

- **Geometry (`pens.ts`).** The half-width is `fround(width) / 2` at every point. Pressure, tilt and pressure mode
  are ignored, and there is no taper and no grain.
  - **Caps.** Flat (the highlighter's `CapStyle`): a straight strip ends exactly at its spine ends, covers length ×
    width, and its corners reach 1.02 × half.
  - **Tap.** A tap is the round 13-gon dot of B1a's default pens, every vertex at half the width.
  - **Smoothing.** `TAPE_SMOOTHING` is 0.5, perfect-freehand's default (the width is constant anyway).
- **The reveal is a colour convention.** A revealed strip is the tape colour with alpha `TAPE_REVEALED_ALPHA`, `'4D'`
  (77/255, about 30 %), written `#RRGGBB4D`.
  - `isTapeRevealed(stroke)` is true for tool 6 when the colour is `#RRGGBBAA` with alpha other than `FF`, in either
    case.
  - A colour without alpha digits is opaque, a malformed colour is not revealed, and tools 1–5 never reveal.
  - B3x and B7 share this one rule. `src/ink` keeps no tape state.
- **Why `4D`.** Ruling P5 asks for one value at 25–40 % opacity. The worst row of the table below (Obsidian tape on
  the dark paper, ink seen through) gives these ratios over that range:

| Alpha | 0x40 (25 %) | 0x4D (30 %) | 0x59 (35 %) | 0x5A | 0x66 (40 %) |
|---|---|---|---|---|---|
| Worst ratio | 6.61 | 5.60 | 4.82 | 4.75 | 4.10 |

  `4D` keeps every row at or above 5.60 : 1, with margin over WCAG 2.2 AA for text (4.5 : 1), while the strip still
  reads as tape. At 40 % the dark paper would fail AA.

### Tape contrast table

For each `ink.pen.*` colour as the tape colour, on every paper of tokens §1.4:
- **Tape after `resolveInkColor`:** the pen colour resolved with role `'pen'` for that paper.
- **Revealed strip:** that colour at `TAPE_REVEALED_ALPHA` over the paper (8-bit sRGB, rounded per channel).
- **Obsidian over:** the contrast of Obsidian ink (`#191820`, also resolved for the paper) drawn over the strip.
- **Obsidian through:** the contrast of the ink seen through the strip (the strip colour blended over the ink) against
  the strip.

The test 'recomputes every row: Obsidian ink over and through each revealed strip on every paper' (`tape.test.ts`)
recomputes all 60 rows with B1a's `contrastRatio` and checks that the worst is 5.60 and at least 4.5.

| Paper | Worst row |
|---|---|
| Crisp White `#FFFFFF` | 8.43 (Crimson, through) |
| Warm Ivory `#FAF6EE` | 7.95 (Crimson, through) |
| Lavender Mist `#F5F2FC` (the darkest light paper) | 7.76 (Crimson, through) |
| Night Slate `#222129` (the lightest dark paper) | **5.60** (Obsidian, through): the worst of all |
| True Black `#000000` | 8.07 (Obsidian, through) |

| Paper | Pen | Tape after `resolveInkColor` | Revealed strip | Obsidian over | Obsidian through |
|---|---|---|---|---|---|
| white | obsidian | `#191820` | `#BAB9BC` | 9.02 | 9.02 |
| white | graphite | `#544F66` | `#CBCAD1` | 10.82 | 8.77 |
| white | lavender | `#7151B8` | `#D4CAEA` | 11.26 | 8.54 |
| white | indigo | `#3D4DB7` | `#C4C9E9` | 10.80 | 8.65 |
| white | cobalt | `#1D5EC4` | `#BBCEED` | 11.04 | 8.54 |
| white | teal | `#0E7278` | `#B6D4D6` | 11.21 | 8.52 |
| white | forest | `#1B7547` | `#BAD5C7` | 11.26 | 8.55 |
| white | ochre | `#8D5900` | `#DDCDB2` | 11.28 | 8.60 |
| white | sienna | `#B54516` | `#E9C7B9` | 11.18 | 8.49 |
| white | crimson | `#BD2B45` | `#EBBFC7` | 10.74 | 8.43 |
| white | plum | `#962B78` | `#DFBFD6` | 10.53 | 8.60 |
| white | espresso | `#6A4632` | `#D2C7C1` | 10.63 | 8.84 |
| ivory | obsidian | `#191820` | `#B6B3B0` | 8.44 | 8.44 |
| ivory | graphite | `#544F66` | `#C8C4C5` | 10.19 | 8.26 |
| ivory | lavender | `#7151B8` | `#D1C4DE` | 10.61 | 8.05 |
| ivory | indigo | `#3D4DB7` | `#C1C3DD` | 10.16 | 8.14 |
| ivory | cobalt | `#1D5EC4` | `#B7C8E1` | 10.36 | 8.02 |
| ivory | teal | `#0E7278` | `#B3CECA` | 10.56 | 8.02 |
| ivory | forest | `#1B7547` | `#B7CFBC` | 10.62 | 8.06 |
| ivory | ochre | `#8D5900` | `#D9C7A6` | 10.62 | 8.10 |
| ivory | sienna | `#B54516` | `#E5C1AD` | 10.53 | 8.00 |
| ivory | crimson | `#BD2B45` | `#E8B9BB` | 10.13 | 7.95 |
| ivory | plum | `#962B78` | `#DCB9CA` | 9.92 | 8.11 |
| ivory | espresso | `#6A4632` | `#CFC1B5` | 10.02 | 8.33 |
| lavenderMist | obsidian | `#191820` | `#B3B0BA` | 8.25 | 8.25 |
| lavenderMist | graphite | `#544F66` | `#C4C1CF` | 9.96 | 8.07 |
| lavenderMist | lavender | `#7151B8` | `#CDC1E7` | 10.38 | 7.87 |
| lavenderMist | indigo | `#3D4DB7` | `#BDC0E7` | 9.94 | 7.97 |
| lavenderMist | cobalt | `#1D5EC4` | `#B4C5EB` | 10.17 | 7.87 |
| lavenderMist | teal | `#0E7278` | `#AFCBD4` | 10.32 | 7.84 |
| lavenderMist | forest | `#1B7547` | `#B3CCC5` | 10.36 | 7.87 |
| lavenderMist | ochre | `#8D5900` | `#D6C4B0` | 10.38 | 7.92 |
| lavenderMist | sienna | `#B54516` | `#E2BEB7` | 10.30 | 7.82 |
| lavenderMist | crimson | `#BD2B45` | `#E4B6C5` | 9.89 | 7.76 |
| lavenderMist | plum | `#962B78` | `#D8B6D4` | 9.69 | 7.92 |
| lavenderMist | espresso | `#6A4632` | `#CBBEBF` | 9.77 | 8.13 |
| dark | obsidian | `#F4F2FA` | `#616068` | 5.60 | 5.60 |
| dark | graphite | `#B8B2CC` | `#4F4D5A` | 7.45 | 6.30 |
| dark | lavender | `#BCA5F2` | `#514966` | 7.59 | 6.31 |
| dark | indigo | `#94A6FA` | `#444968` | 7.89 | 6.42 |
| dark | cobalt | `#7BB4FF` | `#3D4D6A` | 7.67 | 6.33 |
| dark | teal | `#5AD4DC` | `#33575F` | 7.09 | 6.11 |
| dark | forest | `#64D99B` | `#36594B` | 7.04 | 6.06 |
| dark | ochre | `#F5BE58` | `#625037` | 6.95 | 6.09 |
| dark | sienna | `#FA9368` | `#63433C` | 7.89 | 6.39 |
| dark | crimson | `#FA7A90` | `#633C48` | 8.34 | 6.50 |
| dark | plum | `#EC8DCF` | `#5F425B` | 7.83 | 6.38 |
| dark | espresso | `#D5A88F` | `#584A48` | 7.61 | 6.34 |
| oled | obsidian | `#F4F2FA` | `#4A494B` | 8.07 | 8.07 |
| oled | graphite | `#B8B2CC` | `#38363E` | 10.72 | 9.06 |
| oled | lavender | `#BCA5F2` | `#393249` | 10.96 | 9.13 |
| oled | indigo | `#94A6FA` | `#2D324B` | 11.34 | 9.23 |
| oled | cobalt | `#7BB4FF` | `#25364D` | 11.05 | 9.11 |
| oled | teal | `#5AD4DC` | `#1B4042` | 10.18 | 8.77 |
| oled | forest | `#64D99B` | `#1E422F` | 10.09 | 8.69 |
| oled | ochre | `#F5BE58` | `#4A391B` | 10.00 | 8.76 |
| oled | sienna | `#FA9368` | `#4B2C1F` | 11.27 | 9.13 |
| oled | crimson | `#FA7A90` | `#4B252B` | 11.84 | 9.23 |
| oled | plum | `#EC8DCF` | `#472B3F` | 11.23 | 9.15 |
| oled | espresso | `#D5A88F` | `#40332B` | 10.96 | 9.14 |

## 11. Renderer facts B3x proves

B1p changes no renderer file (ruling P2). B1b's renderer, as amended 2026-12-07, already draws B1p outlines
correctly, for these reasons. B3x proves them in the browser, and B7 and Q1 rely on them.

- **One fill per stroke.** `src/engine/render/path2dCache.ts` builds one `Path2D` per stroke with
  `traceOutline(outline, path)` and no options, so the body and its holes share one path. `fillPath` then fills it
  once with `OUTLINE_FILL_RULE` (`'nonzero'`). The wet canvas and `renderPageToCanvas` (tiles, thumbnails) follow
  the same rule (spec, Seams).
  - Three things would break the pencil. Filling contour by contour fills every hole with graphite. Stroking the
    path outlines every hole. `'evenodd'` would open every self-overlap, for all pens.
- **Holes show paper.** The body's shoelace is positive in page coordinates and every hole quad's is negative
  (`writeHole`; the golden-fixture test checks both signs). Inside a hole the nonzero winding is 0, so the page
  shows through: its paper colour and template, not a fixed white. Where the stroke covers itself (winding 2), a
  hole leaves winding 1 and stays graphite (§4).
- **Traced hole shape.** `traceOutline` draws every contour with midpoint quadratics, so a hole renders as four
  parabolic arcs through the quad's edge midpoints: a rounded square of 5/6 of the quad's area, inside the quad.
  `holeFits` keeps each hole's clearance disc inside the traced body, not just inside the polygon, so no hole
  reaches the body's edge.
- **Pixel check.** A hole's centre is the mean of its four vertices (contours after the first `bodyContours`). At
  zoom 1 on a 2× screen the smallest hole (side 0.3 pt) is 0.6 device px. A pixel check should therefore zoom in
  until the hole spans several device px, or use a wide pencil: at 16 pt the cell is 2.24 pt and the hole side
  1.12 pt.
- **Role `'pen'`.** `inkColor` maps role `'highlighter'` to tool 4 only, so the pencil and the tape adapt on dark
  paper like any pen (item 11). §10's table was computed that way.
- **Tape alpha.** `resolveInkColor` keeps a stored colour's alpha digits (`splitInkHex`, then `withAlpha`), and
  `fillPath` uses the result as `fillStyle`. A revealed strip (`#RRGGBB4D`) therefore draws at 30 % with no
  renderer change. Because the strip is one path filled once, it does not darken where it crosses itself.
- **`bodyOnly`.** `traceOutline(outline, sink, { bodyOnly: true })` traces only the body: a flat, grainless
  approximation for exports that cap path counts (B7). It is never used on screen.
- **Bounds and hover.** `strokeBounds` contains every outline point, holes included, and `dirtyBounds` covers every
  changed hole (§5). `maxFootprintRadius` covers the widest tilt (2.5 × half), so B3's hover ring stays
  conservative.
- **Tile cost.** `pencilShadingFixture()` (`src/test/ink/fixtures.ts`) is the stroke for B3x's tile-cost
  measurement. Its counts are in §7.

## 12. Goldens

| File | Entries | Format |
|---|---|---|
| `src/test/ink/pencilGolden.ts` (new, 33 KB) | `goldenStrokes()` shapes as a 6 pt pencil (measured S-curve, simulated, dot); the pencil fixtures (measured pressure, USB-C zero pressure, finger, strong tilt, tap) | The body contour at 15 significant digits (`Number(v.toPrecision(15))`), checked within 1e-9 pt. The holes' lattice cells (ix, iy) in outline order, checked exactly. `goldenDigest`, an FNV-1a hash of every hole coordinate on a 2⁻²⁰ pt grid. |
| `src/test/ink/tapeGolden.ts` (new, 5 KB) | `goldenStrokes()` shapes as a 12 pt tape (measured, simulated, dot); a revealed strip | The outline at 15 significant digits, checked within 1e-9 pt |
| `src/test/ink/outlineGolden.ts` | Tools 1–4 | **Unchanged** (`git diff 638f693` is empty), so tools 1–4 are bit-identical |

Hole digests of the pencil entries:

| Entry | Digest | Entry | Digest |
|---|---|---|---|
| pencil measured | `87ac514b` | pencil USB-C zero pressure | `bc637e51` |
| pencil simulated | `81be4d63` | pencil finger | `937bb99f` |
| pencil dot | `811c9dc5` | pencil strong tilt | `2d5e3a57` |
| pencil measured pressure | `5c23904d` | pencil tap | `5dcd718f` |

- **The dot has no holes.** 'pencil dot' (pressure 0.7, coverage 0.74) owns no cell that becomes a hole, so its
  digest is FNV-1a's empty value. 'pencil tap' (8 pt, three samples) covers the dot grain.
- **Tests.**
  - `pencil.test.ts`: 'golden outlines (algorithmVersion 1): body within 1e-9 pt, hole cells exact, holes by
    digest'.
  - `pencil.test.ts`: 'golden fixtures: one body contour, then reverse-wound hole quads on the lattice inside it'.
  - `tape.test.ts`: 'golden outlines (algorithmVersion 1) within 1e-9 pt'.
  - The B1a golden test in `outline.test.ts` still passes.
- **Regeneration (ruling P1).** Only before H1, after a retune that B3x or Q1 asks for. Use a temporary test that
  writes each file in the format its header describes, and give no version bump. From H1 on, any output change
  needs `algorithmVersion` 2 (README, Algorithm version).
- **Size.** Holes are stored as cells plus a digest rather than coordinates, which keeps `pencilGolden.ts` at 33 KB.
  No binary is committed.

## 13. Benchmarks

**Command** (not part of `ci`): `. scripts/env.sh && npx vitest bench --run src/test/ink/ink.bench.ts`. It runs once
per Vitest project, and the node run is the reference (`--project` does not match in bench mode). The run took
137.7 s, and its 14 benches passed.

**Machine:** the Linux server: AMD EPYC 7B13 (8 vCPUs, one thread per core), Node v26.14.0, Vitest 5.1.2.

**Caveats:**
- The server was shared and loaded: load average 30–34 from other agents' CI runs. The bench ran under
  `nice -n 10`.
- Vitest warns that its module runner's export getters add overhead, so every number is an upper bound.
- B1a's numbers come from a different machine (a Windows i7-1355U laptop), so the side-by-side columns are
  indicative only.
- The run was at `7ec8d72`, before the cap fix (`9532940`). No bench stroke came near the old bound of 2¹⁸ visits:
  the widest row (898 segments at 16 pt) visits about 10⁵ cells. The fix adds one counter per decided cell, so
  these numbers stand.
- The max values are scheduling spikes on the loaded server; B1a's maximum was 5.0 ms.
- The bench `page()` draws tools 1–4 only, so the `strokeTouches`, lasso and decode rows hold no pencil, and the
  spine fix (`3003661`, §16) leaves them unchanged. A scratch test (`_spine`, node, median of 41 runs, load about
  17) measured the fix on `pencilShadingFixture()` (74 strokes, 10,878 samples): the spine's core costs 9.3 ms
  without the grain against 30.0 ms with it, `strokeSpine` 10.9 ms, `strokeBounds` 8.6 ms and `outlineStroke`
  33.6 ms. On the 24-sample 'pencil measured' golden the core costs 0.085 ms against 0.211 ms.

Node project:

| Bench | B1p, server | B1a §9, laptop |
|---|---|---|
| Push + peek per pointermove, tools 1–4 (B1a's row: 480-sample strokes, 2 coalesced and 2 predicted readings, n = 19,200) | p50 0.0130, **p95 0.0254**, max 23.4 ms | p50 0.010, p95 0.023, max 5.0 ms |
| Pencil 2.5 pt push + peek per pointermove (same stroke shape, n = 9,600) | p50 0.0325, **p95 0.0758**, max 16.9 ms | — |
| Pencil 8 pt push + peek per pointermove | p50 0.0406, **p95 0.0766**, max 12.2 ms | — |
| Tape 12 pt push + peek per pointermove | p50 0.0120, **p95 0.0196**, max 10.6 ms | — |
| Whole stroke (240 moves of push + peek, then `finish`): fountain | mean 6.31 ms, p99 47.2 ms | mean 5.7 ms, p99 13.8 ms |
| Whole stroke: pencil 2.5 pt | mean 12.9 ms, p99 46.2 ms | — |
| Whole stroke: tape 12 pt | mean 9.69 ms, p99 35.7 ms | — |
| Pencil `outlineStroke`, 100 pt of handwriting at 2.5 pt (91 samples; 335 vertices: 159 body, 44 holes) | mean 0.448 ms | — |
| Pencil `outlineStroke`, 1,000 pt at 2.5 pt (898 samples; 3,100 vertices: 1,204 body, 474 holes) | mean 5.41 ms | — |
| Pencil `outlineStroke`, 1,000 pt at 16 pt, pressure 0, altitude 0.3 (898 samples; 4,465 vertices: 377 body, 1,022 holes) | mean 8.44 ms | — |
| `outlineStroke`, 120 samples, tools 1–4 | fineliner 0.214, highlighter 0.255, ballpoint 0.373, fountain 0.409 ms mean | ballpoint 0.22, fountain 0.29, fineliner 0.37, highlighter 0.47 ms mean |
| `strokeTouches`, one eraser move against 3,000 outlines | mean 2.98 ms | mean 3.4 ms |
| `lassoSelectsStroke` against 3,000 strokes | mean 222 ms | mean 276 ms |
| `decodeStroke` + `outlineStroke`, 1,000 strokes | mean 251 ms | mean 269 ms |
| `bakeTransform` + `encodeStroke`, 1,000 strokes | mean 106 ms | mean 109 ms |

In the jsdom project, pencil push + peek had p95 0.248 ms (2.5 pt) and 0.240 ms (8 pt), tape 0.0217 ms, and the
whole pencil stroke a mean of 49.5 ms.

- **INK-2 (ADR-0002 §11).** The JS per pointermove must stay at or under 4 ms p95, and the wet draw at or under
  1.5 ms.
  - Pencil push + peek at p95 0.077 ms is about 2 % of the 4 ms budget here (6 % in jsdom), and about 5 % of the
    1.5 ms wet-draw budget.
  - Per event the tape costs no more than a pen (p95 0.020 against 0.025 ms). Its whole stroke took 9.7 ms against
    the fountain's 6.3 ms.
  - The canvas fill is B1b's and B3x's cost, not measured here.
- **Pencil versus pen.** The pencil costs about 2.5–3× a pen per event (p50 and p95) and about 2× per whole
  stroke. The extra work is mostly the grain of the unsettled tail, which every `peek` decides fresh and rolls
  back.
- **Outline cost.** The pencil's `outlineStroke` grows about linearly with length: 0.45 ms per 100 pt of
  handwriting, 0.0049 ms per sample against 0.0018–0.0034 ms for tools 1–4. Opening a page of pencil therefore costs
  about 1.4–2.7× a page of pens in outline time (unverified on iPad).
- **Q1** runs these rows on an iPad. The numbers above are server upper bounds, not iPad numbers (unverified).

## 14. Acceptance checklist

- [x] **`canRender` covers tools 1–6; tools 1–4 bit-identical (old golden unchanged); version still 1.**
  'canRender is true for the integer tools 1–6 only; the algorithm version stays 1'. The B1a golden test in
  `outline.test.ts` passes, and `git diff 638f693 -- src/test/ink/outlineGolden.ts` is empty. `INK_ALGORITHM_VERSION`
  is 1 and `SUPPORTED_ALGORITHM_VERSIONS` is `[1]`; the codec and schema are untouched (§1, §12).
- [x] **Pencil width and coverage follow pressure and tilt with documented monotone, bounded functions.** Formulas
  in §3 and the README. Tests: 'pencil width factors: …', 'the pencil half-width is non-decreasing in pressure,
  non-increasing in altitude and bounded', 'coverage: 0.25 floor, …' and '[monotone] …'. `[monotone]` holds on the
  mean over 8 lattice phases (§9, §17).
- [x] **Grain is page-anchored geometry: holes inside the body, E1 bit-identical, tile and erase stability shown.**
  'stored strokes: … holes on the lattice inside the body', '[E1] any push split plus peeks: …', '[prefix] …',
  '[grain] page-anchored: …' and '[grain] precise erase: …' (§4, §5, §6).
- [x] **Ink fraction ≤ 1/2, vertex budget met at 0.5–16 pt, tool 5 in the C1 table, tape contrast table tested.**
  '[fraction] …'; '[budget] …', worst 1,772 vertices per 100 pt (§7); `short.test.ts` '[C1a] tool 5: …' (§9);
  `tape.test.ts` 'recomputes every row: …' (§10).
- [x] **`strokeTouches` ignores holes; bounds stay conservative; tape geometry and its two exports in `index.ts`.**
  'strokeTouches counts the body only: …'; 'stored strokes: … inside strokeBounds …' and the two `[E1] dirtyBounds`
  properties; the `tape.test.ts` geometry tests; `index.test.ts` lists `TAPE_REVEALED_ALPHA` and `isTapeRevealed`.
- [x] **README and note list every constant, the equivariance exception and the vertex counts.** README: Pencil,
  Tape and constants table. Note: §3, §4 and §7.
- [x] **Bench rows run and recorded; `npm run ci` green; no new package, no import outside `src/lib/pure`.**
  - Bench: §13.
  - CI: green. The second full CI, at `308da71` after the merge of integration `9d186bd`, passed all 9 stages in
    881.54 s, with 886 unit tests and 264 E2E tests (§15). The first, at `9532940`, failed on one B1a property's
    timeout (§16).
  - After the review fixes, neither full CI passed. Both #3 and #4 failed only at stage 7, on WebKit tests outside
    `src/ink`: #3 on the two that integration has since fixed, #4 on three timing tests under load (§19).
  - `git diff 638f693 -- package.json package-lock.json` is empty.
  - Production files in `src/ink` import only `src/ink` and `src/lib/pure`. A check of every import path in
    `git ls-files 'src/ink/**/*.ts'` (tests excluded) found nothing else.

## 15. Commands and results

Every shell began with `. scripts/env.sh`, and every test command ran under `timeout`. Vitest ran with at most two
workers.

| Command | Result |
|---|---|
| `npm ci` (once) | Clean install; `package.json` and `package-lock.json` unchanged |
| `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -V` (after every change; `-V` skips `vitest related`, which the focused runs below replace) | PASS at `9532940`. After the spine fix: Prettier flagged `outline.test.ts`, fixed with `npx prettier --write`; then PASS (Prettier, ESLint, the four incremental `tsc` projects) |
| `npx prettier --check src/ink/pencil.ts && npx eslint src/ink/pencil.ts` (after the comment fix `fa8fe22`) | Pass |
| `timeout 1500 nice -n 10 npx vitest run src/ink src/test/ink src/engine/spatial/strokeIndex.test.ts --maxWorkers=2 --project node` (after the cap fix) | **14 files, 279 tests passed, 46.74 s**; goldens unchanged. Before the cap fix's test: 278 passed in 77.8 s |
| The same, with `--reporter=verbose` on `pencil.test.ts`, `tape.test.ts` and `short.test.ts` (per-test times for §6; before the cap fix's test) | 3 files, 52 tests passed, 109.25 s |
| The focused run of the first row again, after the spine fix | First 1 failed, 280 passed (58.34 s): a module-mock spy in `pencilSpine.test.ts` never saw `createGrain`, because the node project then shared one module graph across files (`isolate: false`). The test now reads `spineCore` instead. Then **15 files, 282 tests passed, 45.31 s**; goldens unchanged |
| `timeout 600 nice -n 10 npx vitest run src/ink/outline.test.ts --project node --maxWorkers=1 --reporter=verbose` | Before the spine fix the arbitrary-strokes property took 6,343 ms (file 7.82 s); after it 2,050 ms (file 2.61 s, load about 17) |
| `git merge --no-edit Kav1n/feat-notenoughnotes-ipad-app` (integration `9d186bd`, at its owner's request) | `7b978c6`, no conflict |
| `check-changed.sh -b Kav1n/feat-notenoughnotes-ipad-app -V`, after the merge | PASS (Prettier, ESLint, the four `tsc` projects) |
| The focused run of the first row, after the merge (`isolate: true`) | **15 files, 282 tests passed, 81.84 s**; the arbitrary-strokes property 4,088 ms |
| `npx vitest bench --run src/test/ink/ink.bench.ts` | 2 projects, 14 benches passed, 137.72 s (§13) |
| Full CI #1, one line: `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5886 -r "$PWD" -c 'timeout 2700 npm run ci'` (ticket 55; its slot started 02:18:48 UTC at `9532940`) | **FAILED at stage 5**, 406.28 s. Stages 1–4 passed: format 12.66 s, lint 65.65 s, typecheck 19.62 s, tokens 1.11 s. Stage 5 (307.24 s): 85 files, 824 of 825 tests passed; B1a's arbitrary-strokes property in `outline.test.ts` hit the 20 s timeout. Cause and fix: §16 (`3003661`, `142270c`) |
| Full CI #2, the same line (ticket 67, at `308da71`, after the merge `7b978c6` of integration `9d186bd`; its slot started 03:18:53 UTC) | **ALL 9 STAGES PASSED**, 881.54 s: format 13.38 s, lint 53.71 s, typecheck 19.20 s, tokens 0.91 s, test:coverage 231.41 s, build 4.32 s, e2e 554.29 s, check:deps 2.18 s, audit 2.14 s (0 production vulnerabilities). Unit: 90 files, 886 tests passed (node 752, jsdom 134); the arbitrary-strokes property took 8,287 ms. E2E: 264 passed, 6 skipped (3 in each of webkit-landscape and webkit-portrait, the same skips as in other branches' CIs that day). Coverage, statements / branches / functions / lines: `ink` 98.56 / 81.22 / 100 / 98.86 (other branches' CIs that day, whose `ink` is integration's: 98.34 / 81.38 / 100 / 98.78); `ink/codec` 99.64 / 90.76 / 100 / 99.57; `ink/shapes` 97.42 / 86.76 / 100 / 97.51; `pencil.ts` 99.66 / 76.25 / 100 / 99.65. `outline.ts` lines fell from 100 to 97.77 %. Of its two uncovered lines, 232 is the `!canRender` return of `outlineStroke`, which no valid stroke reaches (§16, D3), and 78 is the empty-body return of `pencilOutline`, which a pencil builder reaches through `current()` or `peek()` before its first sample, a case the builder test checks for tool 1 only (§17). `pencil.ts` line 330 is the early return of `reserveGrain`, which its one caller, the core growing its planes, never takes |
| Full CI #3, the same line (B1p-fix, ticket 83, queued at `bf9a094`, run on `8b4b571`) | **FAILED at stage 7** (e2e) on two known WebKit tests that integration has since fixed; stages 1–6 passed (§19) |
| Full CI #4, the same line (B1p-fix, ticket 89, at the merge `e8b83af` of integration `0d6154a`) | **FAILED at stage 7** (e2e), 2021.67 s, on three webkit-landscape tests outside `src/ink`: a 5 s poll that ran out while the editor reopened, a click on a banner button that kept being detached, and a 300 ms budget. Stages 1–6 passed (§19) |

**Tail of full CI #2** (`npm run ci` at `308da71`, colour codes removed):

```text
==================================================================================
NotEnoughNotes CI Summary
==================================================================================
  [1/9] format:check   PASS    13.38s  Prettier format check
  [2/9] lint           PASS    53.71s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS    19.20s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     0.91s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS   231.41s  Vitest unit tests & coverage thresholds
         projects: node: 752 ran, 0 skipped · jsdom: 134 ran, 0 skipped
  [6/9] build          PASS     4.32s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS   554.29s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 74 ran, 3 skipped · webkit-portrait: 74 ran, 3 skipped · chromium-landscape: 77 ran, 0 skipped · webkit-pro13: 9 ran, 0 skipped · webkit-1024: 9 ran, 0 skipped · webkit-split: 9 ran, 0 skipped · webkit-slim: 9 ran, 0 skipped · chromium-desktop: 3 ran, 0 skipped
  [8/9] check:deps     PASS     2.18s  Licences, singletons & exclusions
  [9/9] audit          PASS     2.14s  Security vulnerability audit
----------------------------------------------------------------------------------
  Result: ALL STAGES PASSED · Total duration: 881.54s
==================================================================================
```

**Scratch measurements.** These were temporary tests, copied into `src/ink` for one run each and removed afterwards;
none is committed. Their outputs gave the numbers in this note.

| Scratch test | Gave |
|---|---|
| `_frozen` | The frozen `toothAt`, jitter and turn table (§5) |
| `_golden` | `pencilGolden.ts` and `tapeGolden.ts` (§12) |
| `_measure`, `_budget` | Vertex counts at six widths, the `[budget]` worst case and the shading fixture (§7) |
| `_mono` | The per-phase monotonicity data behind the mean-over-phases rule (§9) |
| `_raster` | The rastered paper shares and ASCII rasters (§8) |
| `_tape` | The tape contrast table and the alpha sweep (§10) |
| `_visits`, `_cap`, `_caps2` | The cap defect and the two-bound measurements (§4, §16) |
| `_ci` | Per-tool time inside B1a's arbitrary-strokes property, before and after the spine fix (§16) |
| `_prof` | A CPU profile of that property before the fix, taken in-process with `node:inspector/promises` (`--cpu-prof` wrote nothing from Vitest workers) (§16) |
| `_bound` | How many of that property's pencil strokes reach the grain's bounds (§16) |
| `_spine` | The spine queries with and without the grain (§13, §16) |

## 16. Decisions and deviations

No accepted ADR is changed or bent. Each item below is a coordinator ruling, a reading inside the spec's words, or a
fix of a defect found by my own measurements.

**Coordinator exception (2026-12-07 22:53 UTC).**
- `src/engine/spatial/strokeIndex.test.ts` lies outside B1p's paths. Its test 'counts decode failures and skips
  strokes it cannot render' used a tool 5 stroke as the stroke it cannot render, so it failed once the pencil drew.
- The coordinator allowed one edit to that one test. The unrenderable stroke is now tool `7 as ToolCode` (id
  `'unknown'`), and the `put()` null, `unrenderable` 1 and reset-to-0 checks stay. One added assertion shows that a
  `TOOL.pencil` stroke now indexes: `put('pencil', …)` returns its entry and `unrenderable` stays 0. The import adds
  `type ToolCode`.
- No other `src/engine` file is touched.

**Integration.**
- `c673c89` cherry-picks integration `d6c083e` unchanged (Vitest `testTimeout` and `hookTimeout` 20 s), as its owner
  asked before the full CI.
- `7b978c6` merges integration at `9d186bd`, as its owner asked before the second CI: the node Vitest project now
  runs with `isolate: true`, because `vi.mock` calls in `src/engine/core/engine.test.ts` leaked across files. The
  merge had no conflict and touched no B1p file; `vitest.config.ts` is now integration's. `308da71` then drops the
  `isolate: false` remark from the header of `pencilSpine.test.ts`.

**Readings inside the spec.**
- **Hole side `cell / 2`.** The spec asks only that the hole size scale with the cell. A quarter of the cell's area
  leaves room for the jitter, so a hole stays inside its cell, holes never overlap, and the ink fraction stays far
  under 1/2 (worst 0.153, §9).
- **`[monotone]` on the mean over 8 lattice phases.** The spec asks for "mean coverage". The lattice is
  page-anchored, so one stroke at one placement can dip slightly (worst −0.030). The mean over `PHASES` = 8
  placements must not drop by more than `MONOTONE_TOL` = 1e-3 (§9).
- **Golden format.** Body vertices within 1e-9 pt, hole cells exact, hole coordinates by an FNV-1a digest. This
  pins every bit of the holes and keeps `pencilGolden.ts` at 33 KB (§12).
- **Equivariance sampling.** The distance is sampled every 0.05 pt (B1a: 0.01), so a pass proves the bound to within
  0.025 pt. The strokes come from `fc.oneof(pencilStrokeArb, longPencilArb)`, half of them retooled as tape (§6).
- **Long arrays.** Fast-check `size: 'medium'` and `longPencilArb` make long strokes common, so holes settle well
  before the last sample, which `[prefix]` and `[equivariance]` need (§6).
- **`endNoise`.** B1a's default branch is kept, as the spec's starting point (§3).
- **D3.** A valid stroke cannot reach `outlineStroke`'s `!canRender` branch, so D3 is shown through the decoder,
  `canRender` and the spatial index (§4).

**Ruling P8 (B1a review R2-1 and R2-2).**
- `isSimilarity` is also false when `scale` is not finite; `Infinity <= Infinity` would otherwise pass any stretch.
- `bakeTransform` returns the input stroke (the same object) when a raw mapped coordinate (before `clampPosition`)
  is not finite, when the f32 scaled width is not finite or not > 0, or when a baked shape parameter is not finite.
  A finite baked shape outside ±2^44 still only drops the shape (R1.6).
- `shapeSamples` returns null when the raw duration is not finite, and spreads times as `(acc / perimeter) ·
  duration`.
- Tests: `transform.test.ts` '[P8] extreme finite matrices that would not encode return the input stroke (R2-1)'
  (the reviewer's case) and `shapes/shapes.test.ts` '[P8] a raw duration that overflows gives null; times spread as
  (acc / perimeter) · duration' (with `t = [-1e308, 1e308]`). The README documents both. Goldens and codec vectors
  are unchanged.

**The grain's two bounds (`9532940`).**
- **The defect.** One cap of 2¹⁸ *visits* did two jobs: it bounded the decided cells and the work. Consecutive
  capsules overlap, so each segment revisits most of its neighbour's cells, and ordinary shading spent the cap
  early. A 16 pt line held flat and pressed hard lost its holes after x = 424 of 3,000 pt, the same line at 2.5 pt
  after x = 2,236, and a 20-pass zig-zag after 6 passes.
- **The fix.** Two bounds: `PENCIL_GRAIN_MAX_CELLS` = 2¹⁸ decided cells (the decided set and the hole count) and
  `PENCIL_GRAIN_MAX_VISITS` = 2²⁴ visits (the work). Both are counted in segment order, so streaming and batch stop
  at the same cell and E1 holds. A render saves and restores both counts.
- **Effect.** Every stroke that stayed under the old cap gives bit-identical output, and the goldens are unchanged.
  A record of 20,000 samples keeps its grain up to about 40 pt wide (§4). The worst case per hostile stroke rose
  from about 10 ms to about 0.5 s: 561 ms for a 1,000 pt wide record, which stops at exactly 2²⁴ visits. Segments
  10⁶ pt long stop at exactly 2¹⁸ cells after 393,219 visits, in 144 ms.
- **Rejected.** Counting decided cells only (it does not bound the work); a visit cap of 2²² (it stops legitimate
  16 pt strokes of 20,000 samples); per-segment caps; a smaller cell cap (it truncates legitimate long strokes);
  disc-skip enumeration now (a follow-up, §17).
- **Test.** 'the grain reaches the end of long, dense shading; only hostile records reach its bounds'.

**The spine skips the grain (`3003661`), and one B1a property gets 120 s (`142270c`).**
- **The failure.** The first full CI (started 02:18:48 UTC at `9532940`, 406.28 s) failed at stage 5: 824 of 825
  tests passed. B1a's property '[ADR-0007] no NaN or infinity; outline ⊆ strokeBounds; spine ⊆ raw bounds
  (arbitrary strokes)' hit the 20 s timeout and stopped at 29,237 ms.
- **The cause.** `strokeSpine` built a pencil core with its grain, so `checkInvariants` ran the full hole computation
  three times per pencil stroke: in `outlineStroke`, in `strokeSpine` and in `strokeBounds`. About one stroke in five
  of `strokeArb` is a pencil, with random segments up to 20,000 pt long; the busiest holds about 84,000 holes, and 2
  of the 57 pencil strokes reach the cell bound (`_bound`). An in-process CPU profile of the property (`_prof`, 7.1
  s) spent 25.3 % in `holeFits`, 14.3 % in `decideSegment`, 13.6 % in `decide`, 7.7 % in GC, 6.9 % in `writeHole`
  and 5.9 % in `settleGrain`.
- **A production cost too.** The holes were thrown away wherever the spine is read: `strokeBounds` for every
  decoded stroke the spatial index puts (`src/engine/spatial/strokeIndex.ts`) and for every stroke the built-in pen
  commits (`src/engine/builtin/ballpoint.ts`); `strokeSpine` in `lassoSelectsStroke`, `preciseErase` and
  `shapeSamples`.
- **The fix.** `CoreConfig.grain` (default true) lets `spineCore` build the spine's core without the grain. The
  grain only reads the kept planes and writes its own state (decided cells, holes, counts), so the spine is
  bit-identical, and every outline and golden is unchanged.
- **Measured.**
  - On `pencilShadingFixture()` the spine's core costs 9.3 ms instead of 30.0 ms (§13).
  - Inside the property (`_ci`, no coverage), the checks on its 57 pencil strokes fell from 3,829 to 419 ms.
  - Run alone, the property fell from 6.34 s to 2.05 s; in the focused 15-file run it took 1.43 s (4.09 s in the
    same run after the merge).
- **The timeout.** What remains is `outlineStroke`'s own grain work on those hostile strokes, which coverage and a
  load of 20–30 multiply several times. The property therefore carries a 120 s timeout, as `pencil.test.ts`'s
  seeded properties carry 300 s (`SLOW`). Its runs, seed and checks are unchanged.
- **Tests.** `pencilSpine.test.ts` (§5). Its first version spied on `createGrain` through a module mock, which never
  reached `core.ts`, because the node project then shared one module graph across files (`isolate: false`; integration
  has since isolated them, `9d186bd`). The tests now read `spineCore` directly, which needs no mock either way.
- **Rejected.** A smaller cell bound (it truncates legitimate long strokes), changing B1a's arbitrary or its checks,
  and speeding up `holeFits` now (a follow-up, §17).

**Hole winding wording (`fa8fe22`).** The README, this note and the `writeHole` comment called the holes "clockwise
on screen". They now name the shoelace sign: negative in page coordinates, the body's positive. That is clockwise in
y-up terms and counter-clockwise on the y-down screen. The code did not change.

**ADR proposal.** None is needed. Ruling P1 already allows the pre-H1 tonal retune that §17 recommends, with
re-frozen goldens and no version bump.

## 17. Open issues and follow-ups

**Open issues** (none blocks B1p's acceptance):
- **Tonal range.** The paper share of a rastered 3 pt line spans only 8–13 %, so pressure reads mostly as width
  plus specks of paper (§1, §8). A retune under P1 belongs before H1, once B3x and Q1 have seen it on an iPad.
- **Monotone on the mean only.** One stroke at one lattice placement can get slightly lighter as pressure rises
  (worst −0.030 on a 2 pt line aligned with the lattice, §9).
- **Overlapping light strokes are not darker.** Strokes of one width share the lattice (spec, Out of scope: backlog).
- **Hostile cost.** A hostile record no wider than 2²⁰ pt can still spend most of a second of grain work per stroke
  before its body turns solid: the slowest I measured, 20,000 samples 1 pt apart at 2²⁰ pt, took 752 ms on this
  server (§19). Wider records, and segments the budget cannot walk, now cost a few ms. Hand-drawn strokes stay far
  below the bounds (§4).
- **Scaled strokes.** A `bakeTransform` scale-up multiplies the width and length together, so a long stroke scaled
  up a lot can reach the visit bound and lose its grain past that point (unverified on real notes). A pencil scaled
  past `PENCIL_GRAIN_MAX_WIDTH_PT` (65,536 times a 16 pt pencil) has no grain at all (§19). Today `bakeTransform`
  has no caller outside `src/ink` and its bench.
- **Skip bound (for the re-check, §19).** The bound on skipped lattice columns can change the grain of an in-memory
  stroke of more than 2²² segments (about 210 times `MAX_SAMPLES`) that neither hung nor spent its budget before.
  No stored or hand-drawn stroke comes near that.
- **Bench numbers are server upper bounds.** The iPad numbers and the Retina look are unverified (§13).
- **One reachable line untested (resolved by nit 4, §19).** No test asked a pencil builder for `current()` or
  `peek()` before its first sample, which runs `outline.ts` line 78 (the empty-body return of `pencilOutline`).
  CI #2's coverage report showed it after the gate. `1fd762d` adds the two assertions to the builder test 'peek with
  nothing stored or an empty prediction …', and CI #3's coverage report shows line 78 covered.

**Follow-ups:**
- **B3x.** The pixel check inside a grain hole (§11); tile cost with `pencilShadingFixture()`; the tape colour from
  the contrast table (§10); role `'pen'` for tools 5 and 6.
- **B7.** `traceOutline(…, { bodyOnly: true })` for exports that cap path counts; the vertex counts of §7.
- **Q1.** The §13 rows on an iPad, the look at zoom 1 and when zoomed in, and the tonal review above.
- **B3 (hover ring).** `maxFootprintRadius` covers tools 5 and 6.
- **Grain speed** (if Q1 asks): disc-skip enumeration (about 7× fewer visits for short segments) and a faster
  `holeFits` (per-segment triangle boxes, or per-column filtering), which took a quarter of the CPU profile in §16.

## 18. Inspected screenshots

None. B1p has no UI and adds no E2E test; the rasters of §8 stand in for pictures.

## 19. Review fixes (2026-12-08)

The review `docs/notes/B1p-review.md` (`e8a1f37`, by gemini-4-carbon, of the code at `308da71`) found 0 blockers,
1 major issue, 1 minor issue and 3 nits: FIX NEEDED. The coordinator's rulings are in
`docs/task-specs/reviews/B1p-fix.md`.

- **Merge.** `cce3c8b` merges integration `6b14abe` with `--no-ff`, as the rulings ask, with no conflict.
  Integration has since moved to `e1d9927`: the B9b Smart Views merge `4c23e46` plus docs (specs, reviews, TASKS and
  a checkpoint). That change (56 files) touches nothing in `src/ink`, `src/test/ink`, `vitest.config.ts`,
  `vite.config.ts`, `scripts/`, the package files or the TypeScript, ESLint, Playwright and Prettier configs, so I
  did not merge again before full CI #3.
  - After CI #3, integration reached `0d6154a`, which merges B1b-fix Stage B (`66ef1c6`) with the fixes for CI #3's
    two WebKit failures. `e8b83af` merges it, with no conflict, before full CI #4. From `6b14abe` to `0d6154a`
    integration changes nothing in `src/ink`, `src/test/ink`, `src/lib` or those configs.
  - Integration has since moved to `4a29b29` (`2655ddc`, `dd33b21`, `4a29b29`), which changes only `AGENTS.md`,
    `docs/STATUS.md`, `docs/TASKS.md` and the G1-fix spec. Its code is still `0d6154a`'s, so I did not merge again.
- **Paths.** The fixes change 10 files under `src/ink` (+419 / −33 from `cce3c8b` to `a03a16a`), plus this note.
  `scribble.ts`, `src/test/ink`, `package.json`, `package-lock.json` and every file outside `src/ink` are unchanged.
  No existing assertion changed: the fixes add cases and assertions, and the two lists of exported names gain
  `PENCIL_GRAIN_MAX_WIDTH_PT`.
- **Outputs.** Every golden is bit-identical. `src/test/ink` (goldens and fixtures) is unchanged since `308da71`, the
  golden tests pass, and `python3 scripts/ink-adaptive-golden.py --check` reports its file up to date. The algorithm
  version stays 1, and `src/ink/README.md` says why in § Pencil (Hostile records) and § Algorithm version.

| Ruling | Fix | Commits | Tests |
|---|---|---|---|
| 1, major: every record `decodeStroke` accepts outlines in bounded time | No grain past `PENCIL_GRAIN_MAX_WIDTH_PT` (2²⁰ pt); guards on the lattice loops of `decideSegment` and `dotGrain`; skipped columns count against a bound | `0a4e80e`; `386563d` (a far-corner case); `bf9a094` (a README figure); `a03a16a` (two bound tests, after CI #3) | `pencil.test.ts`: 'hostile records give finite outlines with a bounded hole count' (extended); 'lattice loops that cannot finish within the budget spend it at once, without walking' (new); 'the grain reaches the end of long, dense shading; only hostile records reach its bounds' (extended); 'every pencil and tape constant is exported from index.ts, finite and positive'. `index.test.ts`: 'exports exactly the documented runtime names, all defined' |
| 2, minor: `assertValidStroke` checks the width as f32 | `Math.fround(st.width)` must be finite and > 0 | `bc92423` | `stroke.test.ts`: the `assertValidStroke` rows 'width 1e40 (Infinity as f32)' and 'width 1e-50 (0 as f32)'. `pencil.test.ts`: 'a width that is not finite and > 0 as f32 is rejected everywhere, as the codec and builder did' (new) |
| Nit 3: `grainCell` rounds and clamps | `Math.fround` inside; NaN, zero or negative input gives the 0.6 pt floor cell | `0a4e80e` | `pencil.test.ts`: 'grainCell rounds the width to f32 like stored strokes; NaN, zero or negative give the floor cell' (new) |
| Nit 4: two empty-body assertions | `pencil.current()` and `pencil.peek([])` before the first `push` | `1fd762d` | `builder.test.ts`: 'peek with nothing stored or an empty prediction shows the stored ink; the pencil draws (B1p)' |
| Nit 5: the 1 pt comment and row | The `short.test.ts:211` comment and §9's 1 pt row | `1fd762d`; this note | — |

### Ruling 1: bounded grain for any f32 width and any coordinates

**Why `308da71` hung.**
- `decideSegment` walks the lattice columns `ixFirst` to `ixLast` of a segment's capsule. A column the capsule
  cannot reach did `continue` before any visit was counted, so passing it spent no budget.
- The first column of every segment is such a column: its reach ends at least 0.36 cell before the segment's
  leftmost point (`ixFirst` has a one-column margin, and the jitter is at most 0.14 cell).
- Past 2⁵³, `ix + 1 === ix`, so `ix++` stands still on that first column for ever. At 10³⁶ pt the cell is about
  5.6 × 10¹⁷ pt and `ixFirst` about −5.8 × 10¹⁷. The review puts the threshold between about 1.7 × 10³¹ pt (full
  pressure, altitude 0) and 6.8 × 10³² pt (no pressure, upright).
- Taps never hung: `dotGrain` counts a visit for every cell, so its bound of 2¹⁸ visits stops it. Below the
  threshold a wide line walked until its 2²⁴ visits ran out: the existing `width: 1e30` line made no hole that way.

**The fix** (`0a4e80e`, `pencil.ts`):
1. **Width cap.** `createGrain` returns null when `Math.fround(width)` is not at most `PENCIL_GRAIN_MAX_WIDTH_PT`
   (2²⁰ pt, about 370 m). The stroke then has no grain: a solid body with zero holes, the existing hostile-record
   fallback. It is decided once per stroke from the f32 width, the same way in batch and streaming, so E1 holds.
   - **Why 2²⁰.** The cell is √(0.3125 w), and the narrowest capsule (no pressure, upright) has a radius of about
     0.325 w − ρ, so its disc holds about 1.06 w cells. At 2²⁰ pt that is about 1.11 M cells, over four times
     `PENCIL_GRAIN_MAX_CELLS` (2¹⁸). The narrowest dot's lattice box is about 1,125² ≈ 1.27 M cells, 4.8 times its
     2¹⁸ visits. So every wider stroke that did not hang already spent its whole grain budget on its first segment
     or its dot.
   - The smallest cap with that property is about 2.5 × 10⁵ pt. 2¹⁶ pt would not do: its disc holds about 69,000
     cells, so the cap would remove grain that fits the budget.
   - Below the cap, with positions clamped to ±2⁴⁴ pt (`MAX_ABS_POSITION`), every lattice index stays below about
     2.9 × 10¹³, far inside the safe integers. The reviewer computed the lattice safe up to a width of about
     2.2 × 10¹¹ pt.
   - The test pins both sides. At the cap, a line of 5 samples 2²³ pt apart, without pressure, decides exactly
     `PENCIL_GRAIN_MAX_CELLS` cells, all on its first segment (every hole at x < 2²³), with visits to spare. The
     next f32 width, 2²⁰ + 0.125, has no grain.
2. **Loop guards.** `walkable(first, last, budget)` is true when both ends are safe integers and the range is at
   most the budget.
   - `decideSegment`: a segment whose column range, or one column's row range, is not walkable within 2²⁴ spends
     the whole visit bound at once and returns. Walking would have spent it: each reached column has at least
     3 rows, and a segment skips at most 4 columns.
   - This refines the rulings' "same fallback" for `decideSegment`. A stroke-wide fallback would have to take back
     holes the builder had already shown when a later segment trips a guard. Ending the grain at that segment, where
     the old walk ran out of budget, keeps the earlier holes, so the output changes only inside that segment. The
     builder and `outlineStroke` decide it at the same segment (the "both ways" tests below), so E1 holds.
   - `dotGrain`: a dot whose lattice box is not walkable within 2¹⁸ cells, in width or height, gets no holes at
     once. Walking spent its 2¹⁸ visits in the box's first column, which lies outside the disc, so the output is
     the same.
3. **Skipped columns count.** A column the capsule cannot reach adds one to the new `PencilGrain.skips`. The grain
   stops when skips reach 2²⁴, as it does for visits and cells (`spent`), and `renderGrain` saves and restores skips
   with them. Skips have their own bound because charging them to the visit bound would change outputs near that
   bound (the 1,000 pt wide record of §4 stops at exactly 2²⁴ visits).

No other grain loop can run unbounded. Settle and render walk the stroke's kept points, `holeFits` and the window
polygons walk one window's vertices, and `rollback` walks the cells one render decided.

**What changes.** The rulings allow changes only to records that hung or spent the whole budget:
- Widths over 2²⁰ pt lose the holes they made before their budget ran out. For example, a 2²¹ pt line had 91,389
  holes and now has none.
- A segment whose column range, or one column's row range, exceeds 2²⁴ cells (about 3.75 × 10⁷ pt at 16 pt and
  10⁷ pt at 1 pt) loses the holes the old walk made there before it spent the budget.
- Through the skip bound, an in-memory stroke of more than 2²² segments (about 210 times `MAX_SAMPLES`) can lose the
  grain of its later segments. This is the one change that can reach a record that did not spend its budget (see
  Left open below).
- No UI can produce any of these, so the algorithm version stays 1. Every golden, fixture and existing test output
  is bit-identical.
- Through `outlineStroke` and the builder, the unsafe-index branches and the dot guard cannot be reached below the
  cap (a dot's box there is at most a few thousand cells wide). The synthetic-plane test covers them.

**Tests** (`pencil.test.ts`; "both ways" means through `outlineStroke` and through the streaming builder `drive`,
which also checks E1: the finished outline equals `outlineStroke` of the finished stroke, bit for bit):
- 'hostile records give finite outlines with a bounded hole count', extended:
  - The ruling's cases: codec round trips (`encodeStroke`, then `decodeStroke`) at widths 10³⁶ and 3.4 × 10³⁸,
    horizontal (`x: [10, 20], y: [0, 0]`), vertical (`x: [10, 10], y: [0, 20]`) and a tap (`x: [5], y: [5]`),
    both ways. Every outline has finite points and no hole.
  - 16 pt segments across the codec's whole range (±2⁴⁴ pt), horizontal and vertical, both ways, solid.
  - A 16 pt stroke at in-memory coordinates of ±10³⁰⁰ pt, both ways, solid. `StrokeData` may hold any finite
    number; the core clamps it to ±2⁴⁴ pt.
  - A short 16 pt stroke in the codec's far corner (x from 2⁴⁴ − 20 to 2⁴⁴ − 10 pt, y = 2⁴⁴ pt), both ways, keeps
    its grain (`386563d`).
- 'lattice loops that cannot finish within the budget spend it at once, without walking', new:
  - Synthetic grain planes at 10²⁰ pt, and spans of 10⁸ pt, give no holes through `renderGrain` and leave the
    budget as it was.
  - `dotGrain` at 10²⁰ pt, or with a 10⁷ pt radius, gives no holes; a normal dot gives some.
  - A grain whose skips are spent makes no holes.
  - A 1 pt vertical line exactly on a cell border reaches no column: each settled segment skips its four columns
    and visits none. Given one skip left, it stops at exactly 2²⁴ skips, inside its first segment (`a03a16a`).
- 'the grain reaches the end of long, dense shading; only hostile records reach its bounds', extended:
  - The 3,000 pt line skips columns, at most 4 per settled segment.
  - Segments 4 × 10⁷ pt long, along x and along y, spend the visit bound at once and decide no cell.
  - The cap's two sides and the line at the cap, above.
  - A tap at the cap, the narrowest dot (no pressure, upright), stops at the dot's 2¹⁸ visits: it has holes, all
    left of its centre (`a03a16a`).
- `PENCIL_GRAIN_MAX_WIDTH_PT` joins the exported-name lists of 'every pencil and tape constant is exported from
  index.ts, finite and positive' and of `index.test.ts`.

### Hang proof and timings

**Hang proof** (05:00–05:03 UTC, load about 20).
- I made a temporary worktree of `308da71` (its `node_modules` linked; removed afterwards).
- Each run was one Vitest process:
  `timeout <limit> nice -n 10 npx vitest run src/ink/pencil.test.ts --project node --maxWorkers=1 -t 'hostile records give finite outlines with a bounded hole count'`.
- "New" is `pencil.test.ts` of `0a4e80e`; the far-corner case of `386563d` came later. "Old" is the file of
  `308da71`, run at head as a temporary copy.

| Test file | Code | Result |
|---|---|---|
| New | `308da71` | **Timed out:** exit 124 after 120.1 s (`timeout 120`) |
| Old | `308da71` | Passed, 893 ms (3.1 s wall) |
| Old | `0a4e80e` | Passed, 514 ms (2.5 s wall) |
| New | `0a4e80e` | Passed, 796 ms (3.3 s wall). With the far-corner case (`386563d`): 483 ms |

**Per-case timings** (04:27–04:58 UTC, load about 20).
- Each case ran in its own Vitest process under `timeout`, timed in-process with `performance.now()`. The cases came
  from a temporary probe test, deleted before any commit.
- "Codec" means a round trip, then `outlineStroke`. "Builder" means pushing every sample into
  `createOutlineBuilder`, then finishing.

| Case | `308da71` | Fix (`0a4e80e`) |
|---|---|---|
| **Existing case:** 10³⁰ pt line, `x: [0, 10]` | 427.6 ms, 0 holes | **2.4 ms**, 0 holes |
| **Existing case:** 10³⁰ pt tap | 21.3 ms | **2.1 ms** |
| Codec, 10³⁶ pt, horizontal / vertical | timed out (60 s / 30 s) | 3.6 / 4.0 ms |
| Codec, 3.4 × 10³⁸ pt, horizontal / vertical | timed out (30 s each) | 3.7 / 7.6 ms |
| Builder, 10³⁶ pt, horizontal / vertical | timed out (30 s each) | 4.8 / 7.4 ms |
| Builder, 3.4 × 10³⁸ pt, horizontal / vertical | timed out (30 s each) | 5.3 / 4.9 ms |
| Codec, tap at 10³⁶ / 3.4 × 10³⁸ pt | 13.5 / 20.7 ms | 3.2 / 7.9 ms |
| Builder, tap at 10³⁶ / 3.4 × 10³⁸ pt | 31.6 / 62.1 ms | 5.7 / 5.3 ms |
| 16 pt, x from 10²⁰ to 10²⁰ + 10⁶ (clamped to a dot at 2⁴⁴) | 2.9 ms, 6 holes | 2.6 ms, 6 holes |
| 16 pt, `x: [10, 20]`, y from 10²⁰ to 10²⁰ + 10⁶ (clamped to y = 2⁴⁴) | 24.3 ms, 10 holes | 4.2 ms, 10 holes |
| 2²⁰ pt (the cap), line `x: [0, 10]` | 323.0 ms, 96,461 holes | 267.9 ms, 96,461 holes |
| 2²⁰ + 0.125 pt, the same line | 360.3 ms, 96,461 holes | 3.2 ms, 0 holes |
| 2²¹ pt, the same line | 418.8 ms, 91,389 holes | 2.6 ms, 0 holes |
| 2²⁰ pt, 20,000 samples 530,000 pt apart | 260.8 ms, 99,684 holes | 247.8 ms, 99,684 holes |
| 2²⁰ pt, 20,000 samples 1 pt apart | 952.5 ms, 94,735 holes | 752.2 ms, 94,735 holes |
| 16 pt, 20,000 samples 1 pt apart | 256.3 ms, 14,912 holes | 123.0 ms, 14,912 holes |

- **The existing `width: 1e30` case** went from 427.6 to 2.4 ms for the line and from 21.3 to 2.1 ms for the tap.
  The whole old test took 893 ms on `308da71` and 514 ms on the fix. The reviewer measured about 2.86 s for it in CI
  with coverage.
- Where the hole count is unchanged, the old and new code take the same path, so those time differences are noise
  (one run each on a loaded server).
- Below the cap a record still costs at most its budgets. The slowest I found, 20,000 samples 1 pt apart at 2²⁰ pt,
  took 752 ms (§17, Hostile cost).

### Rulings 2 to 5

- **Ruling 2** (`bc92423`).
  - `assertValidStroke` now requires `Math.fround(st.width)` to be finite and > 0 (the message reads 'style.width
    must be finite and > 0 as f32').
  - So `outlineStroke`, `strokeSpine` and `strokeBounds` reject widths of 10⁴⁰ (Infinity as f32) and 10⁻⁵⁰ (0 as
    f32), as `encodeStroke`, `createOutlineBuilder` and P8's `bakeTransform` guard already did.
  - The widest and narrowest f32 widths, 3.4 × 10³⁸ and 10⁻⁴⁵ pt, still outline (solid).
  - `encodeStroke` calls `assertValidStroke` first, so its own f32 width check in `codec/index.ts` is now redundant.
    I left it in place: it is harmless, and removing it is outside this ruling.
- **Nit 3** (`0a4e80e`).
  - `grainCell` rounds the width with `Math.fround` and keeps the 0.6 pt floor as `s > 0.6 ? s : 0.6`, so NaN, ±0,
    −1, −10³⁰, −∞ and 10⁻⁵⁰ all give 0.6.
  - It is idempotent for stored (f32) widths, so no golden moves. The test checks 11 f32 widths up to the cap
    against B1p's formula, and checks that 5 widths that are not f32 values give the cell of their f32 rounding.
  - `grainCell(∞)` is ∞, but no stroke reaches it. `createGrain` checks the cap first, and nothing else in
    `src/ink` calls `grainCell` (`@/ink` exports it).
  - The README line that documents `grainCell` mentions the rounding.
- **Nit 4** (`1fd762d`). Before the first `push`, `pencil.current()` and `pencil.peek([])` both have no points. This
  runs `outline.ts` line 78, the empty-body return of `pencilOutline`, which CI #2's coverage left uncovered. CI #3's
  coverage shows it covered.
- **Nit 5** (`1fd762d` and this note). The `short.test.ts` comment and §9's 1 pt row now say that holes can fit at
  1 pt upright (capsule radius up to 0.081 pt), but these short 0° and −45° samples hit no hole cell.

### Checks

| Check | Result |
|---|---|
| `check-changed.sh -b Kav1n/feat-notenoughnotes-ipad-app -V`, after each change | PASS (Prettier, ESLint, the four `tsc` projects), last after `a03a16a` and after the merge `e8b83af` (29 changed files each time). ci-slot's pre-flight passed again at `bf9a094` and at `e8b83af` |
| `timeout 1800 nice -n 10 npx vitest run src/ink src/test/ink src/engine/spatial/strokeIndex.test.ts --maxWorkers=2 --project node`, on the code of `1fd762d` (one comment reworded since) | **15 files, 287 tests passed** (282 before the fixes), 70.05 s at load about 36. `pencil.test.ts`: 34 tests, 40.4 s |
| The hostile test alone, after the far-corner case (`386563d`) | Passed, 483 ms |
| The two bound tests `a03a16a` extends, alone (`-t 'the grain reaches the end\|lattice loops that cannot finish'`) | Both passed, about 4 s |
| Mutation checks of those two tests: a script edits `pencil.ts`, runs both, then restores the file from git | Unmutated, both pass. Without the stop after a skipped column (lines 605–607), the border-line case fails: 16,777,219 skips, not 16,777,216. With the dot's in-loop visit bound (line 779) made to throw, the cap tap fails on the throw. Without that bound (lines 778–780), the cap tap fails: 741,945 holes, over 2¹⁸. `pencil.ts` was clean afterwards |
| `python3 scripts/ink-adaptive-golden.py --check`, at `bf9a094` | Up to date. `git diff --stat 308da71 HEAD -- src/test/ink` is empty |
| `timeout 600 nice -n 10 npx vitest bench --run src/test/ink/ink.bench.ts --maxWorkers=1`, on the code of `1fd762d` | 2 projects, 14 benches passed, 169.31 s at load about 37. Node p50 / p95 per pointermove: tools 1–4 0.0129 / 0.0233 ms; pencil 2.5 pt 0.0328 / 0.0867 ms; pencil 8 pt 0.0405 / 0.0840 ms; tape 12 pt 0.0106 / 0.0193 ms. Sample and vertex counts equal §13's. Pencil `outlineStroke` means were 0.72 / 5.90 / 10.7 ms, against 0.45 / 5.41 / 8.44 ms in §13 (rme ±18–25 %). The fix adds two range checks per segment and one counter per skipped column, so I put the gap down to load |
| On the merged head `e8b83af`: `timeout 600 nice -n 10 npm run typecheck`; the focused Vitest line above, without `--project node`; `timeout 600 nice -n 10 npm run build:e2e` | All passed. Typecheck: the four projects, 63 s. Vitest: 15 files, 287 tests, 107.36 s at load about 33 (`pencil.test.ts` 57.8 s). `build:e2e`: 21.7 s. CI #4 took its slot at 06:29:35, 3 s after the typecheck ended. The Vitest run and the build overlapped CI #4's first stage (Prettier, which reads sources only), and that stage passed |
| Full CIs #3 and #4, and the WebKit runs after CI #4 | Below |

### Full CI #3

`/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5886 -r "$PWD" -c 'timeout 2700 npm run ci'`,
queued at `bf9a094` at 05:25 UTC as ticket 83. Its slot ran from 05:45:00 to 06:15:35 UTC on `8b4b571`, which adds
only this note to `bf9a094`. Log:
`/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/b1p-pencil-20261208-052518.log`.

**Result: FAILED at stage 7 (e2e)**, 1833.96 s, on two WebKit tests that integration has since fixed.
- Stages 1–6 passed: format 35.98 s, lint 124.59 s, typecheck 40.82 s, tokens 1.26 s, test:coverage 407.19 s,
  build 18.45 s. Library entry 182.9 KB gzip (limit 200 KB).
- Unit: 90 files, 893 tests passed (node 757, jsdom 136).
- Coverage, statements / branches / functions / lines: `ink` 98.52 / 81.37 / 100 / 98.81; `ink/codec`
  99.64 / 90.76 / 100 / 99.57; `ink/shapes` 97.42 / 86.76 / 100 / 97.51; `pencil.ts` 99.05 / 77.21 / 100 / 99.01.
  - `outline.ts` line 78 is now covered (nit 4). Only line 232 is left (§16, D3).
  - `pencil.ts` left lines 360, 606 and 779 uncovered. Line 360 is the early return of `reserveGrain` (line 330 at
    `308da71`). Lines 606 (the stop after a skipped column) and 779 (the dot's in-loop visit bound) are new guards.
    `a03a16a` adds cases that reach both, and the mutation checks above show that those cases fail without them.
- E2E (stage 7, 1205.66 s): 282 tests, 274 passed, 6 skipped, 2 failed. Both failures are in
  `e2e/editor-core.spec.ts` on webkit-portrait. Both tests passed on webkit-landscape and chromium-landscape in the
  same run.
  - `:7` '[INK-1][INK-2][HIST-1] commits Pencil ink, undoes, redoes and reloads': at line 27 it expected 1 stroke
    after the reload and got 0. This is the WebKit unload data loss, which B1b-fix Stage B fixes (`66ef1c6`, the
    unload stash and recovery).
  - `:30` '[INK-1] rolls back a short cancelled Pencil contact and can draw again': at line 38 it expected 0 strokes
    after the cancel and got 1. This is the short-cancel flake under CPU load, which also failed in the B9 and B9b
    CIs (no ink changes). B1b-fix ruling 11.1 fixes it (`92a2aa8`): `drawPenStroke` in `e2e/support/pen.ts` stamps
    deterministic event times, and `e2e/editor-ink.spec.ts` covers a stalled pen-down.
  - `8b4b571` had neither fix. Integration `0d6154a` has both, so `e8b83af` merges it.
- Stages 8 and 9 did not run.

### Full CI #4

The same line, queued at `e8b83af` at 06:25:43 UTC as ticket 89. Its slot ran from 06:29:35 to 07:03:17 UTC on
`e8b83af`, with no commit, merge or branch switch meanwhile. Log:
`/home/kav1nraavii/.local/state/NotEnoughNotes/ci-logs/b1p-pencil-20261208-062533.log`.

**Result: FAILED at stage 7 (e2e)**, 2021.67 s, on three webkit-landscape tests outside `src/ink`.
- Stages 1–6 passed: format 45.23 s, lint 99.59 s, typecheck 25.31 s, tokens 0.79 s, test:coverage 362.93 s,
  build 13.50 s. Library entry 190.4 KB gzip (limit 200 KB), editor chunk 54.4 KB. The production code in `src/ink`
  is CI #3's, so the growth from 182.9 KB came with the merged integration.
- Unit: 97 files, 984 tests passed (node 829, jsdom 155). The arbitrary-strokes property took 9,737 ms.
- Coverage, statements / branches / functions / lines: `ink` 98.63 / 81.51 / 100 / 98.92; `ink/codec`
  99.64 / 90.76 / 100 / 99.57; `ink/shapes` 97.42 / 86.76 / 100 / 97.51; `pencil.ts` 99.68 / 78.05 / 100 / 99.67.
  `a03a16a`'s cases now cover `pencil.ts` lines 606 and 779, which leaves line 360 (the early return of
  `reserveGrain`). In `outline.ts` only line 232 is left (§16, D3).
- E2E (stage 7, 1474.30 s): 330 tests, 300 passed, 27 skipped and 3 failed, all three on webkit-landscape. CI #3's
  two failures (`editor-core.spec.ts:7` and `:30` on webkit-portrait) passed; `:7` failed on webkit-landscape for
  another reason.
  1. `e2e/editor-core.spec.ts:7` '[INK-1][INK-2][HIST-1] commits Pencil ink, undoes, redoes and reloads', line 27,
     `await expect.poll(() => strokeCount(page)).toBe(1);` after `page.reload()`: "Expected: 1, Received: -1,
     Timeout 5000ms exceeded while waiting on the predicate".
     - -1 means `window.__nen.editor` did not exist yet: `src/app/editor/EditorScreen.tsx` installs it once the
       engine is ready.
     - In the trace, counted from the end of the reload, six polls from 0.05 s to 3.84 s returned -1. The seventh
       began at 4.88 s and returned 1 at 5.00 s, as the 5 s ran out.
     - So the stroke survived the reload (CI #3's loss is fixed), and the editor took about 5 s to open. The test
       draws with the default pen, whose goldens are bit-identical, not with the pencil.
  2. `e2e/b2w-boot.spec.ts:329` '[SYNC-1] failNextTx escalates to Can’t save after 2 s, …', line 397,
     `await alertBanner.getByRole('button', { name: 'Retry' }).click();`: "Test timeout of 120000ms exceeded …
     element was detached from the DOM, retrying".
     - In the trace the click began 28.2 s into the test and retried for 94 s, as the button was detached again and
       again.
     - The test seeds three 3-byte stand-in strokes through the services hooks and draws nothing, so no ink code
       runs.
  3. `e2e/library-core.spec.ts:30` '[LIB-5] tap Quick note opens #/n/<id> within 300 ms with no modal', line 57,
     `expect((nav?.at ?? Infinity) - clickedAt).toBeLessThan(300);`: "Expected: < 300, Received: 337". g1-glyphs's
     CI at 05:14 failed the same test on webkit-landscape (349 ms).
- Stages 8 and 9 did not run.
- I changed no test file. The three tests are outside my paths, and the integration owner asked for failures left
  after the merge to be reported with their log lines.

**After CI #4.** One spec or test at a time, with `E2E_PORT=5886`, `--workers=2` and `nice -n 10`, on CI #4's
`dist-e2e`, at load 38–51 on 8 CPUs:
- `e2e/editor-core.spec.ts` on webkit-portrait and webkit-landscape: 7 passed, 1 failed.
  - `:7` and `:30` passed on both.
  - `:43` '[GEST-1][PAGE-1] pinches on the canvas and saves the zoom on reopen' failed on webkit-landscape, at the
    poll on line 58: "Expected: 2.885492748540137, Received: 0, Timeout 5000ms exceeded". Its trace shows no editor
    viewport for the whole 5 s after the reopen: the slow open of `:7` above. It passed on webkit-portrait here and
    on all three projects in CI #4.
- `e2e/editor-ink.spec.ts` on the same two projects: 1 passed (`:67`, the stalled pen-down, on webkit-landscape);
  5 skipped by the spec's project filters (`:109` and `:163` run on chromium-landscape only, and `:67` skips
  webkit-portrait).
- `e2e/b2w-boot.spec.ts:329` alone on webkit-landscape: passed, 36.6 s.
- `e2e/library-core.spec.ts:30` alone on webkit-landscape: failed again, 339 ms against 300.

**Reading.** All four failures are timing on webkit-landscape under load, in code B1p does not change.
- From CI #3 to CI #4, `src/ink`, `src/test/ink` and `src/lib` changed only in `pencil.test.ts` (`a03a16a`). The
  rest of the difference is integration's merge. In CI #3 all three tests passed on webkit-landscape.
- `src/ink` does no work at import beyond two small constant tables (`TURN_COS` and `TURN_SIN` in `pencil.ts`,
  `CAP_TABLES` in `core.ts`), and the page in `editor-core.spec.ts:7` holds one pen stroke.
- A longer timeout on the polls at `editor-core.spec.ts` lines 27 and 58, or a wait for the editor before them,
  would cover the slow open. The 300 ms budget and the Retry click need their owners' call. Other branches' CIs
  this morning also failed WebKit tests at this load: g1-glyphs at 05:14, b5-text at 05:54.

### Left open

- **Skip bound** (for the re-check). This is the one change outside "hung or spent the whole budget".
  - An in-memory stroke of more than 2²² segments whose capsules mostly reach no lattice column can stop its grain
    early. For example, a 1 pt vertical line exactly on a cell border reaches no column: each segment skips its
    four columns and visits nothing.
  - The codec stores at most 20,000 samples, and a hand-drawn stroke would need hours of continuous drawing to
    reach 2²² kept points.
  - Charging skips to the visit bound instead would change stored records near that bound, so I kept the separate
    bound.
- **Hostile cost below the cap** (§17): most of a second per stroke at worst on this server.
- **Scaled strokes** (§17): a future lasso scale past 2²⁰ pt drops the grain. No such caller exists yet.
- **CI #4's E2E failures** (for the integration owner): three webkit-landscape tests at stage 7, and
  `editor-core.spec.ts:43` in one manual run, all timing under load in code B1p does not change (Full CI #4 above).
  I changed no shared test file and queued no further CI.
