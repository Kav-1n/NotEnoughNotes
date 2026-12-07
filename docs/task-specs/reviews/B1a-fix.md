# B1a-fix — coordinator rulings on the B1a review (2026-12-07)

Source: `docs/notes/B1a-review.md` (commit `c563088` on `Kav1n/b1a-ink-math`). Verdict: FIX NEEDED, with 0 blockers,
3 major, 3 minor and 2 nits. **I accept every finding** except where a ruling below changes it, and I add one major
finding of my own (C1). Fix everything in the B1a worktree, on branch `Kav1n/b1a-ink-math`, inside B1a's allowed
paths. First merge `Kav1n/feat-notenoughnotes-ipad-app` into your branch (docs-only changes; this file arrives with
it). Handwriting feel comes first: when a fix trades accuracy against how ink looks, the look wins and the note says
why.

## Required fixes

1. **C1 (coordinator finding, major): fountain taps and short strokes vanish.**
   - My probe at `d7732c9` (straight 5-sample strokes, pressure 0.5, vertex-polygon area in pt²):

     | Fountain width | L = 0 (dot) | L = 0.5 pt | L = 1 pt | L = 2 pt | L = 3 pt | L = 6 pt |
     |---|---|---|---|---|---|---|
     | 2 | 2.19 | 0.01 | 0.09 | 0.59 | 1.47 | 4.79 |
     | 4 | 8.74 | 8.74 | 0.02 | 0.35 | 0.77 | 5.87 |
     | 8 | 34.97 | 34.97 | 34.97 | 0.04 | 0.79 | 3.01 |

   - Cause: once a stroke is longer than `endNoise` and keeps two offset points per side, the bounded start and end
     tapers (2–16 pt) both act on the whole short stroke, so the radius stays near `MIN_RADIUS`. An i-dot or a full
     stop written with the fountain pen and 0.5–3 pt of movement all but disappears. Ballpoint, fineliner and
     highlighter keep their width.
   - Required: one short-stroke rule, documented in `src/ink/README.md` and the note, that meets all of these:
     - (a) **Visible.** For straight strokes with constant pressure (0.2, 0.5 and 1.0), every pen, widths 0.5, 1, 2,
       4, 8 and 16 (highlighter also 24), and 2–8 samples, the filled area never falls below 0.7 × the area at
       L = 0. Sweep L from 0 to 40 pt, in 1/64 pt steps up to 4 pt and 0.25 pt steps after. Measure the filled area
       under `OUTLINE_FILL_RULE` by rasterising the traced path in a test helper; the vertex shoelace double-counts
       overlapping caps.
     - (b) **Continuous.** Between neighbouring lengths in that sweep, the Hausdorff distance between the outlines is
       at most the step plus the equivariance bound of fix 5. This also removes the 3 pt `endNoise` dot jump
       (Issue 4 part 1).
     - (c) **Stable.** `OUTLINE_GOLDEN` stays unchanged, and E1 (streaming = batch, bit for bit), prefix stability and
       the `dirtyBounds` property all still hold. If the rule depends on the total length, keep the affected points
       volatile (`full: true`) until the stroke is past the rule's range; redrawing a short wet stroke whole is
       cheap.
     - (d) **Taps unchanged.** At L = 0 every pen renders exactly as today.
   - This replaces the reviewer's Issue 4 part 1 fix ("never skip `i === 0`"). On its own, that change sends every
     fountain tap through the tapered path, so all of them would vanish.
   - If `freehand/outline.ts` changes, add the change to its header change list, and to `THIRD_PARTY_LICENSES.md` §4
     if the list is mirrored there.
   - No ADR change: ADR-0002 §7 makes the fountain tapered, not taps invisible.
2. **Issue 1 (major): zero-length erase pieces.**
   - Snap each interpolated cut sample's position to the 1/64 pt grid when you create it, with the helper
     `encodeStroke` uses (one snapping rule, no copy). Every returned piece's positions then survive
     `decodeStroke(encodeStroke(piece))` unchanged.
   - Drop any piece whose snapped spine has zero length, including a sliver between two cuts closer than 1/64 pt.
     `null` for an untouched stroke is unchanged, and a fully erased stroke returns `[]`.
   - Tests:
     - the reviewer's 0.001 pt case returns `[]`;
     - two cuts within 1/64 pt leave no sliver;
     - a property test over random strokes and erasers: every piece has a non-zero spine length after the codec
       round trip, and its positions are equal before and after it.
   - Keep the ≤ 1/128 pt kept-ink property.
3. **Issue 2 (major): `dirtyBounds` and the start-cap curves.**
   - Take the reviewer's fix (`full` until two vertices are committed on each side) or wrap the volatile range
     cyclically into the start cap. Pick one and say why in the note.
   - Make the property test check the real invariant on traced curves. Between two `dirtyBounds()` calls, every
     quadratic segment (start, control, end) of the previous or the current traced path that is not present bit
     for bit in the other must lie inside the returned rectangle. A quadratic lies in its control hull, so the three
     points are enough. Include the peeked tail (Deviation 3).
   - Add targeted generators: 2–4 readings with a direction change right after the first commit, all four pens,
     widths up to 24, pen and touch. Add the reviewer's 3-reading repro as a unit test.
   - The invariant must hold without B1b's 1 device px pad.
4. **Issue 3 (major): angle planes turn on mid-stroke.**
   - For pen input, angles turn on at the first sample that reports them. Earlier samples store the vertical
     reading (altitude π/2, azimuth 0). It carries zero tilt weight, so the auto nib follows the first tilted
     sample.
   - Rebuild the core over `0..i` the way the pressure-source upgrade does. E1 stays bit-exact.
   - A pen that never reports angles still omits both planes. Touch and mouse never get them.
   - Tests:
     - the reviewer's repro;
     - a property test with angles absent for the first k samples (0/0 tilt, or non-finite angles), then present:
       streaming = batch bit for bit, both planes present, early samples vertical, codec round trip exact.
5. **Issue 4 part 2 (minor): the decimation term.** Derive the term from the vendored check
   (`dlx² + dly² > minDistance`; verify that `minDistance = (width × smoothing)²`). Add it to `equivarianceBound` and
   to the note §4. Add the reviewer's seed `0x20261207`, width 0.25 case as a regression test. C1 covers part 1.
6. **Issue 5 (minor): shapes on extreme input.**
   - Use scalar min/max loops. No argument spread over sample arrays anywhere in `src/ink`.
   - Return `null` as soon as an intermediate is not finite: the diagonal, squared distances, and fitted params
     after `Math.fround`.
   - Guard the returns of `recognizeShape` and `straightLine` with `isValidShape`.
   - Property test with arbitrary finite coordinates (±1e300, 1e-300, mixed scales) and a 70,000-sample stroke:
     every exported shapes function returns `null` or a valid result and never throws.
7. **Issue 6 (minor): the fdlibm notice.**
   - Take option (a). Keep Sun's copyright and permission notice verbatim at the top of `detmath.ts`, with the
     FreeBSD source URLs and commit, and list what you adapted.
   - Add a `THIRD_PARTY_LICENSES.md` §4 entry: name, source URL and commit, licence `SunPro (fdlibm notice)`, files,
     changes.
   - I amended ADR-0007 §8 today: vendored source may use SunPro with the notice kept verbatim.
8. **Issues 7 and 8 (nits).**
   - README: positions are `1/64 pt`; `erase.ts` consumers are B1b and B3; the codec row cites ADR-0003 §3 and lists
     B1b, B7, B10 and B13 (B2 imports nothing from `src/ink`).
   - The note's §2 codec row adds B10.
   - Restore the UTF-8 characters in `shapes/index.ts`. Prove it with a search for `Â`, `â€` and `Ï` across
     `src/ink` that returns nothing.

## Not required now

- Real-iPad budgets, Pencil Pro twist and USB-C Pencil pressure stay unverified until Q1 and H1.
- rbush culling and spine caching are B1b's and B3's (already in their specs).
- The reviewer's bench tip (`--project "node*"`) goes to Q1; I record it.
- Deviations 1–13 are approved, as the reviewer recommends.

## Proof required

Add a `## Review fixes` section to `docs/notes/B1a.md` with all of the following:

- A table: issue → fix → files → test → result.
- The reviewer's repros for Issues 1–5 re-run, each now passing.
- My C1 table re-run before and after, for all four pens at widths 2, 4 and 8 and L = 0, 0.5, 1, 2, 3 and 6 pt,
  using the filled-area helper.
- Confirmation that `OUTLINE_GOLDEN`, the codec golden vectors and the adaptive golden are unchanged, or why not.
- The builder push + peek and `outlineStroke` benches re-run, with no regression beyond noise.
- A full, clean `npm run ci` at the final commit (all 9 stages; `E2E_WORKERS=2`, `E2E_PORT=5870`), tail pasted.

Commit on `Kav1n/b1a-ink-math` with clear messages, then send `worker_done` with the final commit hash. The reviewer
re-checks the fixes afterwards.
