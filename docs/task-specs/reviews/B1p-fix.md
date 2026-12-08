# B1p-fix — coordinator rulings on the B1p review (2026-12-08)

Review: `docs/notes/B1p-review.md` on `Kav-1n/b1p-pencil` (`e8a1f37`), by gemini-4-carbon, of the code at `308da71`
(head `aa7d261`). Verdict FIX NEEDED: 0 blocker, 1 major, 1 minor, 3 nits. The coordinator accepts every finding and
agrees with the reviewer on every proposal in the builder's note (`spineCore`, the two grain caps, the tonal range,
the monotonicity test, the golden storage, the 120 s property-test timeout).

The fixer is the builder, claude-opus-5-5, on `Kav-1n/b1p-pencil` (port 5886); gemini-4-carbon re-checks. Paths: B1p's
allowed paths (`src/ink/**` and its tests, `docs/notes/B1p.md`). First run
`git merge --no-ff Kav1n/feat-notenoughnotes-ipad-app` (B9-fix3 and docs since your last merge; nothing in `src/ink`).

## Rulings

1. **Issue 1, major: every record `decodeStroke` accepts outlines in bounded time.**
   - Requirement: for any finite positive f32 width and any coordinates a valid `StrokeData` may hold, `outlineStroke`
     and `createOutlineBuilder` finish in bounded time with finite output, and E1 holds (streaming equals batch, bit for
     bit). No grain loop may iterate without spending budget.
   - Approach (yours to refine): decide once per stroke from `Math.fround(width)` that a stroke wider than a new named
     constant (for example `PENCIL_GRAIN_MAX_WIDTH_PT`, documented beside `PENCIL_GRAIN_MAX_CELLS` and
     `PENCIL_GRAIN_MAX_VISITS`) has no grain: solid body, zero holes, the existing hostile-record fallback. Also guard
     the lattice loops in `decideSegment` and `dotGrain`: when a loop bound is not a safe integer, or one segment's
     column or row span exceeds the visit budget, take the same fallback, so huge coordinates are covered too.
     Choose the constant so that every golden, fixture and existing test output stays bit-identical (the reviewer
     computed that the lattice stays safe up to about 2.2e11 pt; anything far above the widest preset is fine).
   - The algorithm version stays 1: only widths and coordinates that hung or burned the whole budget before change,
     and no UI can produce them. Say so in `docs/notes/B1p.md` and `src/ink/README.md` § Pencil.
   - Tests in `pencil.test.ts` ('hostile records give finite outlines with a bounded hole count'): codec-round-tripped
     strokes of width `1e36` and `3.4e38`, horizontal (`x: [10, 20], y: [0, 0]`), vertical (`x: [10, 10], y: [0, 20]`)
     and a tap (`x: [5], y: [5]`), each through `outlineStroke` and the streaming builder, plus one stroke of normal
     width at a huge coordinate if `StrokeData` allows it. Show in the note that the new tests hang (time out) on
     `308da71` and pass at your head, and give the old and new run time of the existing `width: 1e30` case.
2. **Issue 2, minor: `assertValidStroke` checks the width as f32.** Use the reviewer's fix (`Math.fround(st.width)`
   finite and `> 0`), so `outlineStroke`, `strokeSpine` and `strokeBounds` agree with `createOutlineBuilder`,
   `encodeStroke` and P8's `bakeTransform` guard. Test: `width: 1e40` is rejected by all three.
3. **Nit 3: `grainCell(width)` rounds and clamps.** Apply `Math.fround` inside and return the floor cell for `NaN`,
   zero or negative input, like its sibling helpers; it must stay idempotent for positive finite f32 widths (no golden
   changes). Mention the rounding in the README line that documents it.
4. **Nit 4:** add the two empty-body assertions (`pencil.current()` and `pencil.peek([])` before the first `push`) in
   `builder.test.ts`.
5. **Nit 5:** correct the `short.test.ts:211` comment and `B1p.md:405`: at 1 pt upright holes can fit; the short
   0° and −45° samples simply hit no hole cell.

## Done means

- The focused checks pass: `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`, the `src/ink`
  tests, `scripts/ink-adaptive-golden.py --check` and the bench, with every golden unchanged.
- One full CI through the queue on the merged head:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5886 -r "$PWD" -c 'timeout 2700 npm run ci'`
- `docs/notes/B1p.md` gains a section "Review fixes (2026-12-08)" mapping each ruling to commits and tests, with the
  hang proof, the timings and the CI log path and result.
- worker_done with the head, the CI result and anything left open.
