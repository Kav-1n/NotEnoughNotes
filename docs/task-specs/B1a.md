# B1a — Ink math (pure `src/ink/`)

- **Agent / model:** Antigravity `claude-opus-5-5` (high) · **Worktree:** new child branch `b1a-ink-math` of
  `Kav1n/feat-notenoughnotes-ipad-app` · **Reviewer:** `gemini-4-carbon` (high) (`reviews/B1a-review.md`)
- **Date:** 2026-12-06 · **Depends on:** B0 merged (incl. the A4 F6 tsconfig fix)
- **Blocks:** B1b engine core (wet ink, tiles, tools), and through it B3 tools, B7 export (same pure outlines), B10
  recognition (samples/outlines), B13 Welcome strokes (codec)

Read `docs/task-specs/_build-common.md` first. Its rules apply in full. The A4 rulings in `docs/task-specs/A4x.md` are
accepted amendments to the ADRs and the PRD; cite them like "ADR-0002 §7 as amended (A4 F11)". The coordinator's
B1a review rulings (nib angle, stabiliser equivariance, lasso by length, polygons 4–8 corners) are in this spec and in
ADR-0002 §7–§8, PRD SEL-1 and SHP-1 and ARCHITECTURE §6 (amendment logs dated 2026-12-06, "B1a review").

## Goal
All pure ink math behind one typed, DOM-free, worker-safe API (samples, the stabiliser, the four P0 pens on a vendored
perfect-freehand, wet-ink outlines, bounds and hit-testing, lasso, both erasers, baked transforms, shapes, codec v1 and
dark-paper colour) that B1b, B3, B7, B10 and B13 build on without editing. Wet and committed ink are identical (E1); a
record the codec cannot read is never lost or rewritten (D3). B1a runs in parallel with B2 and U1 and imports neither.

## Read (stop when you have what you need)
- **ADR-0002** §2 imports (`ink` → `lib/pure` only, no packages); §5; §6 (path cache, highlighter blend, wet ink,
  dirty rect); **§7 in full, as amended (A4 F11)**; §8 lasso, transforms; §11 budgets; Consequences (A4 F8).
- **ADR-0003** §1 ids (12 bytes ↔ 16 base64url characters), HLC; §2 strokes map, precise erase; **§3 in full**; §11.3.
  **ADR-0005** §1 (perfect-freehand 1.2.3, MIT, vendored), §3, §6. **ADR-0006** §1, §4 (barrel roll, hold), §8
  (`caps.twistSeen`), §11. **ADR-0007** §2 as amended (A4 F6), §4 (property tests, coverage), §9.
- **ARCHITECTURE** §2 owners; §6 intro and §6.5 (`tone`, `hitTest`, `transform`); §7.1; §7.8; §9 D3, E1; §11; §12.
- **PRD** §5.3 INK-1–INK-5 (INK-4 math only); SEL-1; SHP-1, SHP-2. **A4:** the B1a wave-1 row in `docs/notes/A4.md`;
  `A4x.md` F6, F7 (SHP-1 snap), F8, F11. **Design:** `tokens.md` §2.1–§2.5; `tools/contrast.py`
  (`adapt_custom_ink`, the reference); `screens/03-tool-options.md` (stabiliser, nib angle, eraser modes, Shape tool).

## Allowed paths
- `src/ink/**` (incl. the existing `index.ts`, `index.test.ts`, `README.md`; owners line "B1a; B12 adds `scribble.ts`")
  except `src/ink/scribble.ts` (B12); `src/test/ink/**`; `docs/notes/B1a.md`.
- `src/lib/pure/geometry.ts`, its test, and the owners line of `src/lib/pure/README.md`.
- `scripts/ink-adaptive-golden.py` (new; standard-library Python; not run by `ci`).
- `THIRD_PARTY_LICENSES.md`: the perfect-freehand half of the intro ("by task B1") and a new "Vendored source" section.
- **Not yours:** `src/engine/**`, `src/harness/**` (B1b, B3, B12); `src/model/**`, `src/storage/**`, other `src/lib/**`
  (B2); `src/design/**`, `scripts/tokens.ts`, `src/test/recordingContext.ts`, root configs, `package.json`, lockfile
  (B0); `docs/design/**` (D1, D2f); `src/ui/**`, `src/app/**`, `src/platform/**` (U1). Install nothing.

## Deliverables
File names are free except the ADR paths (`sample.ts`, `stabilizer.ts`, `color.ts`, `shapes/`, `codec/`, `freehand/`).
Every public name below is binding (later specs cite it) and is exported from `src/ink/index.ts`.

### 1. Shared types and public data
```ts
// src/lib/pure/geometry.ts (A4 wave-1 table): the shared home of these types for ink, model and engine
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
export type Unsubscribe = () => void;
// src/ink
type ToolCode = 1 | 2 | 3 | 4 | 5 | 6;               // ADR-0003 §3; 5 pencil and 6 tape are P1
interface StrokeStyle {
  color: string;                                    // '#RRGGBBAA', the canonical light-paper colour
  width: number;                                    // pt, finite, > 0 (f32 in the codec)
  stabiliser: number; dashed: boolean;              // integer 0–100; dashed is P1 and renders solid in P0
  nibAngle: number | 'auto';                        // calligraphy degrees (§3), 0 ≤ a < 180, 0.01° steps
}
interface StrokeData {
  tool: ToolCode; style: StrokeStyle; algorithmVersion: number;
  createdAt: { ms: number; counter: number };       // the HLC fields the codec stores
  audio?: { recordingId: string; offsetMs: number };
  shape?: ShapeFit;                                 // { kind: ShapeKind; params: readonly number[] }
  pressureMode: 'measured' | 'simulated' | 'none';  // flag bit 0 | bit 3 | neither (constant 0.5)
  samples: SampleColumns;                           // exact-length Float64Arrays x, y, t (+ flagged planes)
}
```
`Matrix` maps x' = a·x + c·y + e, y' = b·x + d·y + f. Tested geometry helpers: `IDENTITY`, `applyMatrix`,
`multiplyMatrix(a, b)` (applies `b` first, like `DOMMatrix.multiply`), `invertMatrix` (`null` if singular),
`determinant`, rect `union`, `inflate`, `intersects`, `containsPoint`, `fromPoints`. Data is plain and readonly. No
module-level mutable state (the node test project runs `isolate: false`): pools come from `createSamplePool()`. Ink
mints no ids and reads no clock; callers pass them in.

### 2. Samples and stabiliser (`sample.ts`, `stabilizer.ts`)
- `PointerReading` (built by B1b): `x`, `y` (page pt), `t` (ms), `pressure`, `tiltX`, `tiltY`, `twist` (degrees),
  optional `altitudeAngle`, `azimuthAngle`, plus `buttons`, `pointerType`. `toSample` clamps pressure to 0–1, derives
  missing angles from tilt (the Pointer Events Level 3 conversion), converts twist to radians, drops readings with a
  non-finite `x`, `y` or `t`, and treats other non-finite values as absent.
- **Quantise on ingest:** samples snap to the codec grid (§6) before filtering (`t` relative to the first sample,
  clamped to its running maximum); this makes E1 exact. Pooled SoA typed arrays; no per-sample allocation (ADR-0006 §1).
- `pressureSource(pointerType, firstReadings)`: a pen whose first 3 readings all have pressure 0 with `buttons` ≠ 0 is
  `'simulated'` (USB-C Pencil), `'pending'` until then (`finish` resolves it to `'simulated'`), else `'measured'`;
  touch and mouse are `'simulated'`. One simulated model (flag bit 3): causal, around 0.5, thinner when faster.
- Angle planes: altitude and azimuth when the pen reports tilt or angles; twist only when this stroke reports a
  non-zero twist or the caller passes `twistSeen` (B1b forwards `PlatformBridge.caps.twistSeen`, ADR-0006 §8).
- Stabiliser: `stabilizerParams(0–100)` maps monotonically to One Euro `minCutoff`, `beta`, `dCutoff`; 0 is the
  identity; `dt ≤ 0` counts as 1/4 ms. Each sample gets one cutoff from the speed magnitude, applied to both axes, so
  the filter commutes with rotation (per-axis cutoffs would not). The streaming filter is the only implementation
  (`filterBatch` runs it), so streaming = batch bit for bit; output stays inside the raw samples' bounding box.

### 3. Pens and outlines (`pens.ts`, `freehand/`, `outline.ts`)
- Vendor perfect-freehand 1.2.3 from its TypeScript source at gitHead `f56f097e0e211fffa1601b93883e4d9f9dccf122`
  (github.com/steveruizok/perfect-freehand; npm ships built JS only) into `src/ink/freehand/`, keeping the MIT
  header and adding the version, the gitHead, a dated change list and the npm integrity
  `sha512-bHZSfqDHGNlPpgH2yxXgPHlQSPpEbo+qg7li0M78J9vNAi2yjwLeA4x79BEQhX44lEWpCLSFCeRZwpw0niiXPA==`. Adapt it: fixed
  operation order, typed arrays (no per-point objects), per-point half-widths from `pens.ts`, and causal forms
  (bounded windows replace the first-10-points pressure average and the total-length end taper; drop `streamline`).
  Trim unused code (coverage counts it). Lint and Prettier ignore the folder; the reviewer checks it imports nothing.
- Pens (ADR-0002 §7, formulas verbatim): ballpoint `base × (0.6 + 0.4p)`, round caps, light smoothing; fountain
  `base × (0.35 + 0.65·|sin(θstroke − θnib)|) × (0.7 + 0.3p)`, tapered; fineliner constant and round; highlighter a
  constant chisel, long side = width, short side = width / 3, flat caps. Per-pen freehand constants live in `pens.ts`.
- **Nib angle** (ADR-0002 §7 as amended, B1a review). `nibAngle` (stored, and the tool-options slider) is in
  calligraphy degrees: counter-clockwise from the page horizontal as seen on screen; 45° is a broad edge rising to the
  right (classic italic). Ink converts to y-down page coordinates internally. `nibAngleFor`:
  - Fountain: an explicit `nibAngle` wins. Otherwise auto: the broad edge is perpendicular to the barrel's on-screen
    direction (`azimuthAngle` points at the cap, so the edge is at azimuth + 90° in y-down page angles, which is
    90° − azimuth in calligraphy degrees; a right-handed grip gives about 30–60°, centred on italic), plus the barrel
    roll when the stroke has a twist plane (the edge turns with the barrel; H1 verifies the sense and zero on a
    Pencil Pro, so mark it unverified). With no angle planes, 45°. Never use azimuth mod π: it mirrors italic for
    right-handers.
  - Auto is smoothed causally in doubled-angle (mod 180°) space, weighted by tilt (cos altitude), with no fixed
    prior, so rotated input rotates the result exactly; if the weights are still zero (a vertical pen), use the latest
    raw value. The smoothing is part of the builder core, so E1 holds.
  - Highlighter: explicit (only transforms set one) > 90° + barrel roll > 90° (long side vertical).
- `canRender(stroke)`: tools 1–4. Tools 5 (pencil) and 6 (tape, INK-7) decode and are kept but are not drawn yet.
- `Outline` = `{ points: Float64Array /* x, y pairs */; contours: Uint32Array /* start offsets */ }`, filled with
  `OUTLINE_FILL_RULE = 'nonzero'`. `traceOutline(outline, sink)` emits the canonical path (midpoint quadratics, like
  upstream's SVG helper) into `PathSink { moveTo, lineTo, quadraticCurveTo, closePath }`, so a `Path2D` is a sink
  (B1b's cache, ADR-0002 §6); B7 writes PDF operators and B10 rasterises the same geometry.
- `createOutlineBuilder({ tool, style, pointerType, twistSeen, pool? })` → `push(readings)`; `peek(predicted)` (the
  outline with a predicted tail; mutates nothing; predicted samples are never stored, INK-2); `current()`;
  `dirtyBounds()` (the union of outline changes since the last call, or `null`; the engine adds 1 device px); and
  `finish({ createdAt, audio? })` → `{ stroke, outline }`. Geometry older than a documented tail window never changes.
- `outlineStroke(stroke)` shares the builder core: `finish().outline` equals `outlineStroke(decode(encode(stroke)))`
  bit for bit (E1). It dispatches on `algorithmVersion` (`SUPPORTED_ALGORITHM_VERSIONS = [1]`; `INK_ALGORITHM_VERSION`
  stays 1). `strokeSpine(stroke)` returns the filtered centreline with each sample's effective pressure and half-width.

### 4. Bounds, hit-testing, lasso, erasers, transforms (`hit.ts`, `erase.ts`, `transform.ts`, `stroke.ts`)
- `strokeBounds(stroke)` = the spine's bounding box inflated by `maxFootprintRadius(stroke)`. Stroke eraser:
  `strokeTouches(outline, eraserPath, radius)` is true when the eraser's capsule path meets the filled outline.
- Lasso: `pointInPolygon(p, polygon)` uses the nonzero rule (a lasso drawn twice round still selects).
  `lassoSelectsStroke(lasso, stroke)` measures length along the filtered spine: each segment counts as inside when its
  midpoint is inside, and the stroke is selected when ≥ 60% of its length is inside; a stroke under 5 samples or of
  zero length is selected when any spine point is inside (ADR-0002 §8 and PRD SEL-1 as amended, B1a review: dense
  samples must not outvote sparse ones).
  `lassoAreaFraction(lasso, quad)` is the inside fraction of an item's quad (same rule); B3 applies the 50% rule.
- Precise eraser: `preciseErase(stroke, eraserPath, radius)` → `null` if untouched, else the non-zero-length pieces
  (maybe none). A spine point within `radius` + its half-width of the capsule path is erased; cuts fall at the exact
  crossings (interpolated samples). Pieces keep tool, style and `createdAt` (ADR-0003 §2), drop shape params, restart
  `t` at 0, advance `audio.offsetMs` by the cut time (whole ms) and store the filtered spine (`stabiliser` 0) with the
  effective pressure as a measured plane, so kept ink moves ≤ 1/128 pt outside a documented window at the new ends.
- `sliceStroke(stroke, ranges)` is the shared primitive for precise erase and B1b's split above 20,000 samples.
- `bakeTransform(stroke, m, { scaleWidth = true })`: samples map exactly; width × √|det|; the azimuth plane follows
  the matrix's rotation (and reflection). The nib direction rotates through the term that carries it: an explicit
  `nibAngle` always; otherwise, for the fountain, the azimuth plane (twist unchanged), else the twist plane, else the
  45° default; for the highlighter, the twist plane, else the 90° default. A default becomes explicit. Reflection
  reflects azimuths and nib angles and flips the roll sense (derive the exact maps; the equivariance test covers
  them). A similarity keeps the shape kind; otherwise vertex kinds map their vertices, a rectangle becomes
  a polygon and an ellipse is refitted through the 2×2 SVD. `createdAt` is unchanged.

### 5. Shapes (`shapes/`)
- `recognizeShape(samples, options)` → `ShapeFit | null`, by ShortStraw corners and least squares (ADR-0002 §7):
  line; polyline; triangle; rectangle (axis snap within 10°; a square when the side ratio is > 0.9, by analogy with the
  circle rule, as no doc gives one); ellipse (a circle when the axis ratio is > 0.9); polygon, closed, 4–8 corners
  (non-rectangular quadrilaterals included), not a rectangle (ADR-0002 §7 and PRD SHP-1 as amended, B1a review).
  Noisy circles and ellipses must not read as polygons: near ties go to the ellipse, and the note reports the corpus's
  false-positive rate.
- `snapAngle(angle, targets, tolerance)`; `straightLine(samples, lockAngles, tolerance)` for the highlighter hold.
  ADR-0006 numbers (450 ms, 4 pt drift, lock angles, ±5°) are parameters owned by the engine config (ADR-0006 §11);
  recogniser constants live once in `shapes/config.ts`, each with its source or rationale.
- `shapeSamples(fit, raw)` regenerates the stroke: exact corners, spacing ≤ 2 pt, `t` spread over the raw duration,
  the raw median effective pressure as a constant measured plane, `stabiliser` 0, and the raw tool, style and
  `createdAt`. B3 stores it under the raw stroke's id (ADR-0006 §4 as amended (A4 F7)), edits the fit and regenerates.

### 6. Codec v1 (`codec/`; ADR-0003 §3 plus A4's wave-1 rules; these byte rules are binding)
- Header exactly as ADR-0003 §3 (little-endian); then, if flagged, the audio ref (the 12 bytes behind the base64url
  `recordingId`, converted by hand, then `offsetMs` u32) and the shape; then `count` and the planes.
- Varints: minimal unsigned LEB128, ≤ `Number.MAX_SAFE_INTEGER`. Zigzag is arithmetic (`n ≥ 0 ? 2n : −2n − 1`).
- Planes, in the order x, y, dt, [pressure], [altitude, azimuth], [twist]:
  - x, y: `q = Math.round(v × 64)`; sample 0 absolute as a zigzag varint, then `count − 1` zigzag-varint deltas.
  - dt: `count − 1` varuints of `q_i − q_{i−1}`, with `q_0 = 0` and `q_i = max(q_{i−1}, Math.round((t_i − t_0) × 4))`;
    decoded `t_i = q_i / 4`.
  - pressure `Math.round(p × 255)` and altitude `Math.round(alt / (π/2) × 255)`, clamped to 0–255; azimuth and twist
    `Math.round(a × 256 / 2π)` mod 256 (non-negative), decoded `q × 2π / 256`. Sample 0 as a `u8`, then `count − 1`
    zigzag-varint deltas: plain signed for pressure and altitude, wrapped to −128…127 for azimuth and twist (A4).
- Shape parameters (`n` × f32, page pt and radians), in order: 1 line, `n = 4`, [x0, y0, x1, y1]; 2 polyline,
  `n = 2k`, 3 ≤ k ≤ 127, [x0, y0, …]; 3 triangle, `n = 6`; 4 rectangle, `n = 5`, [cx, cy, w, h, θ]; 5 ellipse,
  `n = 5`, [cx, cy, rx, ry, θ]; 6 polygon, `n = 2k`, 4 ≤ k ≤ 8, closed, in drawing order. Sizes are ≥ 0.
- A valid record is canonical: reserved flag bits 0; bits 0 and 3 not both set; tool 1–6; a supported
  `algorithmVersion`; `stabiliser` ≤ 100; `nibAngle` ≤ 17999 or `0xFFFF`; finite `width` > 0; a known shape kind with
  its `n` and finite values; `count` 1–20,000; minimal varints; every plane value in range; no trailing bytes.
  `encode(decode(b)) = b` holds for every valid record.
- `decodeStroke` is total, with no repair API (D3): it never throws, bounds-checks before allocating (rejecting a
  `count` the bytes cannot hold), never mutates or aliases its input, and returns `{ ok: true, stroke }` or
  `{ ok: false, reason }`, `DecodeFailure` being `'truncated' | 'unknown-version' | 'unknown-tool' | 'unknown-flags' |
  'bad-flags' | 'unsupported-algorithm' | 'bad-header' | 'bad-shape' | 'bad-count' | 'bad-varint' | 'out-of-range' |
  'trailing-bytes'`.
- `encodeStroke` clamps pressure, angles and negative dt; it asserts (`invariant`) `count` 1–20,000 (`MAX_SAMPLES`;
  callers split first), finite values, |x|, |y| ≤ 2⁴⁴ pt (safe zigzag deltas), a valid id and the HLC/offset ranges.

### 7. Colour (`color.ts`; ADR-0002 §7 as amended (A4 F11); `tokens.md` §2)
- Constants (never importing `@/design/**`): `PEN_PALETTE` (12 × `{ id, light, dark }`), `OKABE_ITO_PALETTE`
  (8 × `{ id, canonical, light, dark }`), `HIGHLIGHTER_PALETTE` (6 × `{ id, light, dark }`), `HIGHLIGHTER_COMPOSITE`
  (light: multiply, α 0.48; dark: screen, α 0.42), `ADAPTIVE_RULE` (the nine `adaptiveRule` values), named §2.5
  numbers (1.07, 0.55, 0.015, 0.004, 290°, 0.12, 0.72, the 0.015 loop step) and `DEFAULT_DARK_PAPER = '#222129'`.
- `resolvePenInk(storedHex, paperMode, darkPaperHex = DEFAULT_DARK_PAPER)` is §2.5 exactly (LUT for pens and
  Okabe-Ito, white-out, neutral and chromatic branches, gamut clamp, contrast loop); `adaptCustomInk` is the rule
  without the LUT; `resolveHighlighterInk` uses the 6-entry LUT, else §2.5's custom highlighter rule;
  `resolveInkColor(storedHex, paperMode, role, darkPaperHex?)` (§2.1's name) dispatches on `'pen' | 'highlighter'`
  (light paper: identity); `highlighterComposite(tone: 'light' | 'dark')`.
- Output hex is uppercase `#RRGGBB`; the LUT is keyed on RGB and alpha passes through (`#RRGGBBAA` helpers). Port
  `contrast.py` faithfully: Python's half-to-even `round`, floored `%`, its bisection iteration count, gamut epsilon.
- **Parity (F11).** `src/test/ink/designTokens.ts` re-exports `INK_TOKENS` and `PAPER_TOKENS` from `@/design/tokens`;
  `color.test.ts` asserts every constant equals them exactly (every highlighter entry's alpha and blend equal
  `HIGHLIGHTER_COMPOSITE`); `ci`'s `tokens:check` keeps `tokens.ts` equal to `tokens.json`, so parity is exact and
  transitive (direct JSON reads fail typecheck and lint). B0's boundary table lets ink tests import `@/test/**` and
  `src/test/**` import `@/design/**` (`PAPER_TOKENS`, `INK_TOKENS`); verify this on the merged B0 and report any gap
  in the note instead of editing B0's files.
- **Golden.** `scripts/ink-adaptive-golden.py` imports `docs/design/tools/contrast.py`, reads `adaptiveRule` from
  `tokens.json` and writes `src/test/ink/adaptiveGolden.ts` (Prettier-clean, < 200 KB): `adapt_custom_ink` of all
  4,096 `#RGB` inputs on `#222129` and `#000000`; `--check` exits 1 when stale. Hex must match exactly; listed
  exceptions (input, reason) differ by ≤ 1 in one channel; the §2.5 worked examples have none.

### 8. Documentation and licences
- `THIRD_PARTY_LICENSES.md`, Vendored source: perfect-freehand 1.2.3, MIT, source URL, gitHead, `src/ink/freehand/`.
- `src/ink/README.md`: the module map, the E1 and D3 guarantees, and how to regenerate the golden fixture.

## Seams with parallel and later tasks
- **B2** stores stroke bytes as opaque `Uint8Array`s, imports nothing from `src/ink` (A4 F8) and leaves
  `src/lib/pure/**` to B1a. Until B1a merges, B2 (`lib/emitter`) and U1 (ADR-0006 §8 `types.ts`) each declare a
  structurally equal local `Unsubscribe`; the coordinator moves both onto `geometry.ts` after wave 1 (ARCHITECTURE §6
  as amended). B1a does not edit their files.
- **B1b** builds `PointerReading`s in page pt, caps the predicted tail (2 samples / 16 ms), forwards `caps.twistSeen`,
  draws wet ink and `dirtyBounds`, caches `Path2D`s from `traceOutline`, indexes `strokeBounds` + 1 device px in
  rbush, encodes inside `history.run`, assigns and clips pages, splits at 20,000 samples with `sliceStroke`
  (documenting how joins render), maps `tone` and PDF pages to a paper mode, skips `canRender` failures, counts D3.
- **B3** builds erasers (one `history.run` per gesture), lasso thresholds, transforms (it measures the re-encode
  budget, ADR-0002 §8 as amended (A4 F8)), hold detection, the shape morph, handles, the two-step commit (A4 F7),
  the palette UI (INK-4), the P0 end-to-end tests for INK-1/2/3/5 and, later, tape (INK-7, P1).
- **B7** exports via `decodeStroke` → `outlineStroke` → `traceOutline` (nonzero) with `resolveInkColor` and
  `highlighterComposite`, and owns simplification (ADR-0005 §3 as amended (A4 F9)). **B10** renders the same
  outlines black on white. **B13** authors Welcome strokes as `StrokeData` and encodes them (origin `seed`, B2).
- **B12** adds `src/ink/scribble.ts` (it may import B1a's modules, not edit them) and owns input thresholds. **Q1**
  adds `npm run bench` and judges budgets on hardware. **D2f** may still change `docs/design/`: the parity test
  catches token drift; regenerate the golden if `contrast.py` changes.

## Tests
Colocate `src/ink/**/*.test.ts`; shared fast-check arbitraries and fixtures go in `src/test/ink/**` (typechecked under
the ink project through ink tests: no DOM, no Node). Seeded runs; titles start with PRD or invariant ids (`[E1] …`).
- **E1:** streaming = batch for random settings and chunkings; `finish()` with random `peek` calls between pushes
  equals `outlineStroke(decode(encode(stroke)))` bit for bit; prefix stability; `dirtyBounds` covers every change.
- **D3:** versions 0 and 2–255, reserved or conflicting flags, tools 0 and 7–255, a bad shape kind or `n`, an unknown
  `algorithmVersion`, overlong varints, out-of-range planes, truncation at every byte, trailing and random bytes all
  return `{ ok: false }` without throwing, and the input is unchanged.
- **Codec (ADR-0003 §3):** ≤ 1/128 pt, ≤ 1/8 ms, pressure ≤ 1/510, angles ≤ half a step; `encode(decode(b)) = b` for
  every valid record; monotone timestamps; golden byte vectors per flag combination and shape kind.
- **Invariants (ADR-0007 §4):** no NaN or infinity in any outline for arbitrary finite input (dots, zero-length and
  duplicate samples, extreme pressure and angles); outline ⊆ `strokeBounds`; filtered spine ⊆ raw bounding box.
- **Equivariance:** for random strokes of every pen and random rigid motions (reflections included),
  `outlineStroke(bakeTransform(s, m))` matches `outlineStroke(s)` moved by `m` within a Hausdorff bound derived from
  the codec steps (the position half-step plus the angle half-step's effect on width; document the bound); the
  stabiliser commutes with rotation.
- **INK-1:** distinct width profiles; pen pressure 0 → simulated 0.5 + speed width (also GEST-2). **INK-2:** lateral
  variance of a seeded jittery line falls across 0/25/50/75/100; predicted samples never reach `finish()`. **INK-3:**
  twist rotates the chisel by exactly the twist angle; the auto fountain nib follows the barrel (a right-handed grip
  gives a rising italic edge); composite per tone. **INK-4:** deterministic, identity on light
  paper, stored colour untouched. **INK-5:** pieces keep style, `createdAt` and audio offsets; kept ink never moves.
  **SEL-1:** both sides of 60% and of 5 samples; a stroke with dense samples outside and sparse samples inside is
  judged by length; area fraction against a dense grid. **SHP-1/2:** every kind on a
  seeded corpus (accuracy per kind and the polygon false-positive rate in the note); scribbles return `null`; each
  tolerance on both sides.
- **Colour:** parity; 8,192 golden entries; worked examples; ≥ 4.5:1 on `#222129`/`#000000` for arbitrary inputs
  outside the white-out domain (paper colour); hue within a documented tolerance. Report (don't fix) LUT pairs < 4.5:1.
- Golden outlines lock `algorithmVersion` 1 (fixed strokes per pen, within 1e-9 pt). Coverage ≥ 85/80 on `src/ink/**`
  (freehand included) and `src/lib/**`; `tsc --noEmit -p tsconfig.ink.json` passes (A4 F6: no composite projects).
- **Benches** (not in `ci`; Q1 owns the gates): `src/test/ink/*.bench.ts` for builder push per pointermove, outline
  per stroke, eraser and lasso tests on 3,000 strokes, decode + outline and bake + encode of 1,000 strokes, run with
  `vitest bench` (verify the command); record command, machine and results against ADR-0002 §11.

## Out of scope
- Everything the seams above assign to other tasks, and P1 pencil, tape and dashed rendering.
- Changing design values or docs: report gaps in the note.

## Acceptance checklist
- [ ] Every public name in this spec exists, is typed and is exported from `src/ink/index.ts` or `geometry.ts`.
- [ ] Non-test `src/ink/**` files import only `ink` and `lib/pure` (ESLint); the ink project typechecks on its own.
- [ ] E1, D3, equivariance and the codec, ink and colour property tests pass with fixed seeds; the codec matches §6
  byte for byte.
- [ ] The F11 parity test, all 8,192 golden entries and the worked examples pass; the generator's `--check` passes.
- [ ] The INK-1/2/3/4/5, SEL-1 and SHP-1/2 math tests pass; the shape corpus results are in the note.
- [ ] `freehand/` carries the MIT header, provenance and change list; `THIRD_PARTY_LICENSES.md` lists it.
- [ ] Coverage ≥ 85/80 on `src/ink/**` and `src/lib/**`; `npm run ci` is green; the bench results are in the note.

## Hand-off extras
- A public API table (module, export, purpose, consumer: B1b, B3, B7, B10, B12, B13); the constants you chose and why
  (stabiliser mapping, simulated pressure, tail window, per-pen freehand, recogniser) with shape accuracy per kind.
- The freehand change list and its coverage; the codec layout, golden vectors and bytes per sample on realistic input
  (ADR-0003 §3 expects 5–8); outline points per stroke per pen (input to B7's PDF-2 size budget); the golden
  fixture's command, Python version and exceptions; the bench table.
