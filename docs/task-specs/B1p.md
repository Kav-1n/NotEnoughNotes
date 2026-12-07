# B1p — Pencil pen model (pure ink)

- **Agent/model:** `claude-opus-5-5` (high)
- **Worktree:** `..\b1p-pencil`, new child branch `Kav1n/b1p-pencil` of `Kav1n/feat-notenoughnotes-ipad-app`
- **Reviewer:** `gemini-4-carbon` (high), review file `reviews/B1p-review.md`
- **E2E port:** 5886 (reserved; B1p has no UI and runs no E2E)
- **Date:** 2026-12-07
- **Depends on:** B1a merged (and B0); builds as soon as B1a merges
- **Blocks:** B3x (pencil and tape tools), B7 (PDF export of pencil and tape strokes), Q1 (iPad benches)

Read `docs/task-specs/_build-common.md` and `docs/task-specs/_feature-common.md` first. Their rules apply in full.
B1p is pure `src/ink/` work, so the `_feature-common.md` UI, strings and E2E rules do not apply; its data-safety,
performance and dependency rules do.

## Goal
Make codec tool 5 (**pencil**, ADR-0002 §7: "pressure + tilt shading, round cap, grain texture") render, with the
same guarantees B1a gives tools 1–4: wet = committed (E1), deterministic, bounded, NaN-free, D3-safe. Also give
codec tool 6 (**tape**, ADR-0003 §3) its plain strip geometry, so B3x needs no `src/ink` edit. This is the B1a
follow-up named in B3.md item 1 and ruling B3-1, and in KNOWN_ISSUES "(B3) Pencil tool". The design needs **no
renderer change in B1b**: shading and grain are outline geometry that B1b fills with one nonzero fill (Seams).

## Read
- B1a code at its merged head: `src/ink/README.md` (E1, D3, golden rule), `pens.ts`, `core.ts`, `outline.ts`,
  `builder.ts`, `hit.ts`, `erase.ts`, `transform.ts`, `detmath.ts`, `sample.ts`, `types.ts`; `src/test/ink/`
  (`fixtures.ts`, `outlineGolden.ts`, `raster.ts`, `ink.bench.ts`). `docs/notes/B1a.md` §3, §4, §7–§9, §12, §13.
- ADR-0002 §6 (tiles, `Path2D` cache, thumbnails, dirty rects), §7 (pens, pressure quirks, stabiliser, dark
  paper), §11 (budgets). ADR-0003 §2 (precise-erase pieces keep `createdAt`), §3 (codec v1, tool codes).
- B1b.md items 5 and 6 (renderer, wet ink, E1 proof by recording context) and item 23 (`renderPageToCanvas`).
- PRD §5.3 INK-1, INK-2, INK-4; §7.1. ARCHITECTURE §9 (E1, D3) and §11 (`ink` row).
- `reviews/B1a-fix.md` C1 (no-vanish table); tokens.md §2.2 (`ink.pen.*`), §1.4 (papers). `docs/notes/A4x.md`:
  B7's outline export (ε 0.15 pt, 0.1 pt rounding) consumes B1p outlines; `D3-recheck.md`: nothing for B1p.

## Allowed paths
- `src/ink/**` except `src/ink/scribble.ts` (B12), and B1a's tests next to the files B1p changes.
- `src/test/ink/**` (new goldens, raster helpers, bench rows); `src/ink/README.md`; `docs/notes/B1p.md`.
- **Not yours:** `src/engine/**` (B1b; B3 tools; B3s selection), `src/model/**` (B2), `src/features/export/**`
  (B7), `docs/design/**`, every coordinator-owned doc. No new packages: `src/ink` imports only `src/lib/pure`.

## Deliverables
1. **Pencil width model (`pens.ts`).** `penProfile(TOOL.pencil, width)`: round caps, no taper, a smoothing value
   and `endNoise` the builder chooses and documents (B1a's default branch is the starting point). `penHalfWidth`
   gains a pencil case: `half × wP(p) × wT(alt)`, where `p` is the core's effective pressure and `alt` the kept
   point's altitude. `wP` is non-decreasing in `p`; `wT` is non-increasing in altitude (a tilted lead is wider),
   equals 1 at π/2 and is bounded above by a documented `PENCIL_MAX_TILT_WIDEN`. `tapHalfWidth`, `maxHalfWidth`
   and `maxFootprintRadius` include the pencil, so `strokeBounds` and `dirtyBounds` stay conservative. The
   builder chooses, names, documents (README, note) and property-tests every constant (B1a precedent).
2. **Pressure and velocity.** The pencil uses the core's effective pressure exactly as tools 1–4: measured pressure;
   the simulated, velocity-driven pressure for touch, mouse and a pen whose first `PRESSURE_PROBE_READINGS`
   readings are 0 (INK-1, ADR-0002 §7 USB-C rule, `pressureSource`); 0.5 for `'none'`. Velocity enters only
   through the simulated pressure. No new pressure path.
3. **Tilt in the core (`core.ts`).** Add one per-kept-point altitude plane (or a precomputed tilt term) next to
   `kep`, filled in streaming and batch from the same samples, snapshotted by `coreSnapshot`/`coreRestore`, so
   E1 holds. Samples without angles use π/2 (B1a Issue 3 rule). Trig goes through `detmath.ts`. Tools 1–4 must
   produce bit-identical outlines (the existing `outlineGolden.ts` stays unchanged and passes).
4. **Shading (`pencil.ts`, new).** A pure `pencilCoverage(p, alt): number` in [0, 1]: non-decreasing in pressure,
   non-decreasing in altitude (tilt lightens), with a documented floor `PENCIL_MIN_COVERAGE` > 0 so a light stroke
   never vanishes. Coverage is how much of the lead's footprint is graphite; item 5 turns it into geometry.
5. **Grain as geometry (`pencil.ts`).** Grain and shading are small **reverse-wound hole contours** inside the body,
   so B1b's existing nonzero fill shows paper through them, at any zoom, in tiles, thumbnails and export:
   - **Page-anchored paper tooth:** a square lattice in page pt, anchored at the page origin, cell size
     `grainCell(width)`: `PENCIL_GRAIN_CELL_PT` for narrow strokes, growing with the style width where the vertex
     budget (item 12) needs it; the width is known when the stroke starts (E1 holds) and the lattice is
     page-anchored for a given width. Each cell has a tooth `toothAt(ix, iy)` in [0, 1) from an integer hash
     (`Math.imul` and shifts only) and a jittered hole centre from a second hash. No per-stroke seed: the builder
     learns `createdAt` only at `finish`; a fixed tooth also keeps erase pieces, tile splits and zoom buckets equal.
   - A cell becomes a hole when `toothAt ≥ coverage` at its owning segment. Ownership: the first kept segment, in
     order, whose capsule (half-width minus hole radius minus a documented safety margin) contains the hole
     centre. Each cell is decided once per stroke, in segment order, so streaming = batch.
   - **Holes are quads** unless the bench shows room for more corners; hole size `PENCIL_GRAIN_HOLE_PT` scales with
     the cell. Every hole vertex lies strictly inside the body polygon; holes never add ink outside the body.
   - **Ink fraction:** holes never take more than half of any body's raster area, at any coverage, width or length:
     hole area is at most half the cell area and a hole exists only where its capsule test passes, so taps,
     periods and i-dots stay visible.
   - Holes are wound opposite to the body contour. Where the body overlaps itself (winding 2), a hole does not cut
     through; that reads as darker graphite and is accepted and documented.
6. **Outline shape (`outline.ts`).** `Outline` gains `readonly bodyContours?: number` (absent: every contour is
   body; present: contours after the first `bodyContours` are grain holes). `traceOutline(outline, sink, options?:
   { bodyOnly?: boolean })`; the default traces everything, as today. `outlineStroke` dispatches tool 5 to the
   pencil path and appends holes; `outlineBounds` is unchanged because holes lie inside the body.
7. **Builder (`builder.ts`).** `createOutlineBuilder` for tool 5: `push` finalises holes for segments that leave
   the tail window; `peek` and `current` add tail holes computed fresh; `finish` returns exactly `outlineStroke`
   of the committed record (E1, bit-identical). `dirtyBounds` covers every hole that appears or disappears.
8. **Hit-testing (`hit.ts`).** `strokeTouches` tests body contours only, so an eraser inside a grain hole still
   touches the stroke. `strokeBounds`, `lassoSelectsStroke`, `preciseErase`, `sliceStroke` and `bakeTransform`
   stay spine-based and unchanged.
9. **Tape geometry (tool 6, `pens.ts`).** Constant width (`half` for every point), flat caps (the highlighter's
   `CapStyle`), no grain, pressure or tilt; smoothing chosen by the builder. Reveal is a colour-alpha convention
   (B3x): export `TAPE_REVEALED_ALPHA` (two hex digits for one opacity between 25 % and 40 %, `40`–`66`, chosen
   with the contrast table in Hand-off extras) and a pure `isTapeRevealed(stroke): boolean` (tool 6 and alpha ≠
   `FF`) so B3x and B7 share one rule. B1p writes no tape UI or state.
10. **`canRender` and versions.** `canRender` returns true for tools 1–6. `INK_ALGORITHM_VERSION` stays **1** and
    `SUPPORTED_ALGORITHM_VERSIONS` stays `[1]`: tools 5 and 6 never rendered before (B1a returned an empty
    outline) and the existing golden proves tools 1–4 unchanged. New goldens freeze the pencil and tape outputs.
    Until the first deploy (H1) no user stroke exists, so the pencil and tape constants may still be retuned, with
    re-frozen goldens and no version bump, if B3x's or Q1's measurements ask for it; from H1 on, any output change
    needs version 2. No codec change (tools 5 and 6 are valid codec values, ADR-0003 §3); no persisted field.
11. **Dark paper.** No new colour code: tools 5 and 6 are `'pen'` ink for `resolveInkColor` (INK-4), and holes show
    the paper. The README states that callers pass role `'pen'` for tools 5 and 6.
12. **Vector form for B7.** The full outline (body plus holes) is exact vector output under nonzero fill.
    `traceOutline(…, { bodyOnly: true })` gives a flat-opacity body approximation for exports that cap path
    counts; the README says which is which. **Vertex budget:** a pencil outline (body plus holes) has at most
    2,000 vertices per 100 pt of stroke at the lowest coverage (`PENCIL_MIN_COVERAGE`), for every width B3 allows
    (0.5–16 pt, 03-tool-options §2.1); `grainCell(width)` grows where a fixed cell would break it. The note
    reports vertex counts per 100 pt at 0.5, 1, 2, 4, 8 and 16 pt (B1a note §7 style), and for the dense fixture
    `pencilShadingFixture()` exported from `src/test/ink/fixtures.ts`: a 300 × 300 pt square shaded with 8 pt
    pencil strokes at 50 % overlap (spines 4 pt apart). B7 sizes streams and B3x measures tile cost from these.
13. **README.** Pencil and tape sections: width, coverage, grain lattice, ownership rule, E1 argument, the
    page-anchored grain exception to equivariance (body contours stay equivariant; holes are re-sampled where the
    stroke lands), self-overlap behaviour, the `grainCell` rule, every constant, the bench command, and the
    version rule of item 10 (retune before H1 with re-frozen goldens; version 2 from H1 on).

## Seams with parallel and later tasks
- **B1b as amended 2026-12-07:** `src/engine/render/path2dCache.ts` builds one `Path2D` per stroke with
  `traceOutline` and fills it once with `OUTLINE_FILL_RULE` (`'nonzero'`); role `'highlighter'` maps only to tool
  4 and `'pen'` to every other tool. The wet canvas and `renderPageToCanvas` follow the same rule. B3x proves it
  (recording context plus a pixel check inside a grain hole). B1p does not touch `src/engine`.
- **B3x:** registers `tool.select:pencil` through B3's pen core with code 5, and the tape tool with code 6; uses
  `isTapeRevealed` and `TAPE_REVEALED_ALPHA`; picks its default tape colour from the contrast table; measures
  `pencilShadingFixture()` tile cost in the browser.
- **B7:** exports pencil outlines (full or `bodyOnly`) and tape with its alpha; reads vertex counts from the note.
  **Q1:** runs B1p's bench rows on an iPad. **B2:** none (B2 never imports `src/ink`, A4x ruling 3).
- **B3, B3s, B4:** eraser, lasso and transforms call the unchanged spine-based functions and `strokeTouches`; B3's
  hover reads `maxFootprintRadius` (now covering the widest tilt); thumbnails use `renderPageToCanvas`. No change.

## Tests
- **Unit:** `canRender` 1–6 true, 0 and 7 false; pencil profile caps and no taper; tape flat caps and constant
  width; `isTapeRevealed`; `traceOutline` with and without `bodyOnly`; `strokeTouches` on a point inside a hole;
  every constant exported and finite; `toothAt` reference values (frozen table) so the hash never drifts.
- **fast-check** (seed and run counts recorded, B1a style), over random pencil strokes with random pressure, tilt,
  pressure modes and stabiliser:
  - **E1 / streaming = batch:** any split of the readings into `push` batches, with any `peek` calls between, ends
    with `finish().outline` bit-identical to `outlineStroke(finish().stroke)`.
  - **Determinism:** two runs give identical outlines; no NaN or infinity; time monotone.
  - **Bounds containment:** every outline point, holes included, lies inside `strokeBounds`; every hole vertex lies
    inside the body polygon (B1a `pointInPolygon`).
  - **Grain stability:** a raster of the stroke equals the union of rasters of 2–4 tile rects that split it
    (`src/test/ink/raster.ts`); for `preciseErase` pieces, holes farther than a documented distance from each cut
    are identical to the original's.
  - **Monotonicity:** mean coverage (hole area over body area, rastered) is non-decreasing in constant pressure
    and in altitude; half-width non-decreasing in pressure and non-increasing in altitude.
  - **Prefix stability:** holes of finalised segments never change across later pushes.
  - **Ink fraction:** rastered hole area never exceeds half the body's raster area, at any coverage, for taps and
    strokes at every width 0.5–16 pt.
  - **Vertex budget:** at the lowest coverage, vertices per 100 pt ≤ 2,000 for every width 0.5–16 pt.
  - **dirtyBounds:** covers every pixel that changed between consecutive outlines, holes included.
- **Goldens:** `src/test/ink/pencilGolden.ts` and `tapeGolden.ts` over `goldenStrokes()` plus pencil fixtures
  (measured pressure, USB-C zero pressure, finger, strong tilt, tap); `outlineGolden.ts` unchanged.
- **No-vanish (B1a-fix C1 table):** tool 5 joins the table: a tap and 0.5–3 pt strokes at widths 1, 2, 4 and
  8 pt; body area ≥ 0.7 × the tap's (C1 (a)) and filled area ≥ 0.5 × body area (ink fraction).
- **Tape contrast table:** a unit test recomputes every number of the note's table (B1a `contrastRatio`).
- **Invariant tests:** `E1` (above) and `D3` (decode failures and unknown tools still return empty outlines).
- **Coverage:** `ink` 85 / 80 (ARCHITECTURE §11).
- **Bench:** rows in `src/test/ink/ink.bench.ts` (`npx vitest bench --run src/test/ink/ink.bench.ts`, not in `ci`):
  pencil push + peek per event, pencil `outlineStroke` at 100 and 1,000 pt, tape push + peek; the pencil per-event
  JS stays a small share of INK-2's ≤ 4 ms p95 (wet draw ≤ 1.5 ms, ADR-0002 §11); numbers next to B1a's, machine.

## Out of scope
Pencil and tape tools and UI (B3x); renderer code (B1b); export (B7); scribble (B12); any codec or schema change; a
texture renderer. Extra darkening where two light pencil strokes overlap (one shared tooth): backlog if users ask.

## Acceptance checklist
- [ ] `canRender` covers tools 1–6; tools 1–4 bit-identical (old golden unchanged); version still 1.
- [ ] Pencil width and coverage follow pressure and tilt with the documented monotone, bounded functions.
- [ ] Grain is page-anchored geometry: holes inside the body, E1 bit-identical, tile and erase stability shown.
- [ ] Ink fraction ≤ 1/2, vertex budget met at 0.5–16 pt, tool 5 in the C1 table, tape contrast table tested.
- [ ] `strokeTouches` ignores holes; bounds stay conservative; tape geometry and its two exports in `index.ts`.
- [ ] README and note list every constant, the equivariance exception and the vertex counts.
- [ ] Bench rows run and are recorded; `npm run ci` green; no new package, no import outside `src/lib/pure`.

## Hand-off extras
In `docs/notes/B1p.md`: constants with reasons; property seeds and run counts; bench table next to B1a's; vertex
counts (item 12); C1 rows for tool 5; the renderer facts B3x proves; a raster description of the pencil at three
pressures and two tilts (no binary over 1 MB). **Tape contrast table:** for each `ink.pen.*` colour as the tape
colour, the blended colour of a revealed strip and the contrast of Obsidian ink over it, after `resolveInkColor`,
on every paper of tokens §1.4 (white and OLED black included; the darkest light and lightest dark paper are worst).

## Wave-1/2/3a names used
- B1a code: `pens.ts` `canRender`, `penProfile`, `penHalfWidth`, `maxHalfWidth`, `maxFootprintRadius`, `MIN_RADIUS`,
  `CapStyle`; `core.ts` `CoreConfig`, `coreAdd`, `coreRender`, `coreSnapshot`, `coreRestore`; `outline.ts`
  `Outline`, `outlineStroke`, `traceOutline`, `PathSink`, `OUTLINE_FILL_RULE`, `outlineBounds`, `strokeSpine`,
  `INK_ALGORITHM_VERSION`, `SUPPORTED_ALGORITHM_VERSIONS`; `builder.ts` `createOutlineBuilder` (`push`, `peek`,
  `current`, `dirtyBounds`, `finish`); `hit.ts` `strokeTouches`, `strokeBounds`, `lassoSelectsStroke`,
  `pointInPolygon`; `erase.ts` `preciseErase`, `sliceStroke`; `transform.ts` `bakeTransform`; `types.ts` `TOOL`,
  `StrokeData`; `sample.ts` `pressureSource`, `PRESSURE_PROBE_READINGS`; `color.ts` `resolveInkColor`,
  `contrastRatio`, `splitInkHex`; `src/test/ink/` `goldenStrokes`, `outlineGolden.ts`, `raster.ts`, `ink.bench.ts`.
- B1b.md items 5, 6, 23 and `src/engine/render/path2dCache.ts` (B1b code, as amended 2026-12-07); ARCHITECTURE §9
  E1, D3; ADR-0002 §6, §7, §11; ADR-0003 §2, §3.

## Coordinator rulings (2026-12-07)
1. **Versions (P1):** version stays 1 and `[1]`, no codec change; constants may be retuned before H1 with re-frozen
   pencil and tape goldens and no bump; any output change from H1 on needs version 2 (items 10, 13).
2. **Renderer (P2):** B1b as amended fills one `Path2D` once, `'highlighter'` for tool 4 only; B3x proves it (Seams).
3. **Grain budget (P3):** quad holes; ≤ 2,000 vertices per 100 pt at the lowest coverage for 0.5–16 pt, via
   `grainCell(width)`; counts at six widths and for `pencilShadingFixture()` (items 5, 12, Tests).
4. **Ink fraction (P4):** holes ≤ 1/2 of any body's raster area; tool 5 joins the C1 no-vanish table (item 5, Tests).
5. **Revealed alpha (P5):** one value at 25–40 % opacity; tested contrast table in the note; B3x picks its tape
   colour from it (item 9, Hand-off extras).
6. **Confirmed (P6):** tool 6 geometry; seedless page-anchored lattice and its equivariance exception; self-overlap;
   `bodyContours` / `bodyOnly`; `strokeTouches` on body contours only.
7. **Logistics (P7):** as in the header; port 5886 reserved, no E2E; builds when B1a has merged.
8. **B1a leftovers (added 2026-12-07 at the server move):** B1p also fixes Issues R2-1 (minor) and R2-2 (nit) from
   "Second re-check (2026-12-07)" in `docs/notes/B1a-review.md` (its sections 2 and 4). B3 cannot take them: it
   does not own `src/ink/**`.
   - `isSimilarity` is false when `scale` is not finite.
   - `bakeTransform` returns the input stroke unchanged when any raw mapped coordinate (before `clampPosition`), the
     f32 scaled width (it must stay finite and > 0) or a baked shape parameter is not finite. A finite shape outside
     ±2^44 keeps R1.6: the shape is dropped and the samples are clamped.
   - `shapeSamples` returns null when its duration is not finite, and computes `(acc / perimeter) * duration`.
   - Document both in `src/ink/README.md`. Add the reviewer's test from section 2 and a `shapeSamples` case with
     `t = [-1e308, 1e308]`. Goldens and codec vectors stay unchanged.
