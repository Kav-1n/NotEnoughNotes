# B7g: outline contours refit as closed cubic paths

Task `task_c5a261496cae`, dispatch `ctx_00514ebc92a2`, 2026-12-09 12:28 to 15:35 UTC. This was a build on branch
`Kav-1n/b7g-pdf-refit`, cut from train 12 (`5dc42c6`), in worktree `workspaces/NotEnoughNotes/b7g-pdf`, port 5898. I
applied the coordinator's decisions: option (b) is built here, option (a) is rejected, and option (c) is the
coordinator's own PRD §5.8 amendment, so I did not edit the PRD. The centreline rule is unchanged.

## Executive summary

- **Outcome: built.** `writeOutlinePath` now refits every outline contour as a closed cubic path, and the fill rule
  stays nonzero. Each contour is flattened within 0.05 pt and refit with `fitCentreline` in a new closed mode. That mode
  has no flat ends, keeps a shared tangent across the start and keeps corners sharp. The tolerance is 0.2 pt; I did not
  need the 0.3 pt reserve. Some contours keep the shipped (B7f) writer:
  - contours of four vertices or fewer (the pencil's grain holes, which keep their winding);
  - contours the fitter cannot write, or whose written area moves;
  - small contours where the shipped writer's bytes are fewer.
- **Size: both targets met with room to spare.** These are bytes per stroke, the same as KB per 1,000 strokes.
  - Q1's mixes in `budget.test.ts`: variable 463.3 (target 520, shipped 674.5) and uniform 329.1 (target 360, shipped
    452.3).
  - pdf.bench in queued run 2: 463.13 and 328.94 (shipped 674.4 and 452.08).
  - pdfExport.bench's 20-page notebook counts 0.51× its budget (shipped 0.72×).
  - The pencil sits outside the budget: on my corpus it goes from 407.1 to 282.3 B per stroke.
- **Fidelity: closer to the engine than the shipped writer.**
  - By construction, a refit contour lies within 0.37 pt of the engine's outline (0.3 + 0.05 + 0.02). That is inside
    the 0.4 pt parity bound, and the tests check it for every refit contour with `regionDistance`.
  - On 24 words per pen, the farthest stray is 0.248 to 0.305 pt. The shipped writer's is 0.341 to 0.365 pt.
  - The pdf.js renders at 400 % on light and dark paper are in `.shots/B7g/`, and I looked at them.
- **Speed: inside the target with a wide margin, and no slower than the shipped writer.**
  - pdfExport.bench in queued run 2 (final sources, ABBA order in one run): median walls of 2,543 and 3,205 ms for the
    new writer against 2,556 and 3,393 ms for the shipped one. The ratio is 0.966 (mean of medians; 0.980 pooled over
    the 10 exports). The target is 4,500 ms at most.
  - Run 2 ran under a heavy, falling load, and its CPU ratio is 1.01 (0.98 pooled). Run 1, quieter and before rule X,
    gave 0.90 on wall and 0.88 on CPU.
  - pdf.bench's 20-page export took 0.88 of the shipped writer's wall and CPU time in run 2.
  - In process, writing an outline takes 1.35× the shipped writer's time. The export still comes out no slower, likely
    because the variable-width pens' content streams are about a third smaller before Flate (unverified).
- **A defect the shots showed is fixed: the lens.** In the first build, the straight sides of thin dashes bowed by up
  to 0.19 pt. That was inside the tolerance, but a dash read as a lens at 400 %. A new rule (rule X) writes the straight
  runs of a closed contour as exact lines, and dashes are now straight bars. It costs 4 to 5 % on the word rows and
  nothing on Q1's mixes.
- **Failure proofs:** I ran 38 mutations. 37 make at least one test fail. One (M15, an internal shortcut in the
  fitter's check) survives, for a reason given in section 6. Two of the 38 (M31, M32) come from the review: a looser
  refit tolerance passed every test until the fix round pinned it at 0.2 pt (section 11).
- **Left open:** the PRD §5.8 amendment (the coordinator's) and the small items in section 10.

## 1. What changed

### 1.1 The pipeline (`paths.ts`)

`writeOutlinePath` handles each contour of an outline (only the body contours when `bodyOnly` is set) as follows:

1. **Fewer than 5 vertices:** the shipped writer, which writes it exactly. A pencil grain hole is a 4-vertex quad a
   few tenths of a point wide, and its winding must stay opposite to the body's.
2. **Vertex box diagonal of 14 pt or more:** refit. If the refit fails, the shipped writer.
3. **Smaller contours:** written both ways, keeping the fewer bytes (the refit wins a tie). A short contour's fixed
   costs (the corners, and the tangents measured about 1 pt along) can outweigh its long cubics. For example, a 1 pt
   ballpoint dash 8 pt long takes 491 B refit and 259 B with the shipped writer. This applies to none of the 5,440
   outlines pdfExport.bench draws and to 1 of the 1,738 in pdf.bench's 20 pages.

The refit itself:

- `flattenContour` flattens the contour's canonical path (`traceOutline`: one quadratic per vertex, between edge
  midpoints) within 0.05 pt. Each quadratic gets the fewest equal steps that keep within that.
- `fitCentreline(spine, { eps: 0.3, closed: true, tolerance: 0.2 })` runs inside `try/catch`.
- The result falls back if it is `null`, if the fitter threw, or if `keepsArea` fails. `keepsArea` checks that the
  written polygon's signed area differs from the spine's by at most ε times the perimeter. It is a cheap guard against
  a path turned inside out or collapsed, not the fidelity bound.
- Otherwise the parts are written, followed by `h`.

`writeOutlinePath(outline, parts, { refit: false })` still writes the shipped path. Tests and benches use it for
comparisons, and nothing in the app passes it.

### 1.2 The fitter's closed mode (`fit.ts`)

- **Closing:** the spine's last point joins its first. A last point that repeats the first is dropped. Fewer than three
  distinct points returns `null`, and the caller falls back.
- **Start and seam:** corners (a turn of more than 60° measured about 1 pt either side) are found going round the
  contour, and the path starts at the first one. A contour without corners starts at its first point, and the first
  and last segments share the spine's direction there (G1), so a filled contour has no seam. Flat caps are ignored.
- **Tiny pieces:** a piece whose ends are less than 1 pt apart (such as a thin stroke's round cap) is written as a line
  when its points lie within the tolerance of its chord and the line passes the check. A radius-0.4 pt cap becomes a
  two-line wedge, which cuts its arc by at most 0.08 pt.
- **Merged lines:** a line that follows a line becomes one line when that line passes the check.
- **Straight runs (rule X, section 5):** a run is three or more spine points whose inner points lie within 0.02 pt of
  the chord between the outer two, with a chord of at least 3 pt. A run is written as one line. The curves on either
  side leave and join it along its direction (G1), and no other line merges with it, in either direction. The run's
  end is found by doubling the span and then halving back (a binary search), so a long side costs O(n log n), not
  O(n²).
- **Unchanged from B7f:** each segment is checked as written (rounded to 0.1 pt and flattened within 0.02 pt). It must
  lie within ε of the spine, and the spine within ε of it, exactly. A miss is split again. The output is deterministic:
  only +, −, ×, ÷, √, rounding and comparisons decide anything.

### 1.3 Constants

| Constant                     | Value                    | Where    |
| ---------------------------- | ------------------------ | -------- |
| `OUTLINE_EPSILON_PT`         | 0.3 (unchanged)          | paths.ts |
| `OUTLINE_REFIT_FLATNESS_PT`  | 0.05                     | paths.ts |
| `OUTLINE_REFIT_TOLERANCE_PT` | 0.2 (0.3 reserve unused) | paths.ts |
| `OUTLINE_REFIT_PARITY_PT`    | 0.4                      | paths.ts |
| `OUTLINE_REFIT_BOUND_PT`     | 0.3 + 0.05 + 0.02 = 0.37 | paths.ts |
| `OUTLINE_REFIT_MIN_VERTICES` | 5                        | paths.ts |
| `OUTLINE_REFIT_SMALL_PT`     | 14                       | paths.ts |
| `RUN_SLACK_PT`               | 0.02                     | fit.ts   |
| `RUN_MIN_PT`                 | 3                        | fit.ts   |

The fitter's other constants are unchanged from B7f: tolerance 0.2, flatness 0.02, corner cosine 0.5, corner and
tangent reach 1 pt, split reach 0.5 pt, line slack 0.05 pt.

## 2. Size

### 2.1 Q1's mixes

These are bytes per stroke in the file (and in the decoded content streams where shown).

| Row                                             | Shipped (`5dc42c6`) | B7g            | Target | B7g / shipped |
| ----------------------------------------------- | ------------------- | -------------- | ------ | ------------- |
| variable mix, `budget.test.ts` (file / decoded) | 674.5 / 1973.0      | 463.3 / 1276.7 | 520    | 0.69          |
| uniform mix, `budget.test.ts` (file / decoded)  | 452.3 / 1301.7      | 329.1 / 892.0  | 360    | 0.73          |
| pdf.bench size-variable, run 1 (no rule X)      | 674.4               | 463.2          | 520    | 0.69          |
| pdf.bench size-uniform, run 1 (no rule X)       | 452.08              | 328.88         | 360    | 0.73          |
| pdf.bench size-variable, run 2 (final)          | 674.4               | 463.13         | 520    | 0.69          |
| pdf.bench size-uniform, run 2 (final)           | 452.08              | 328.94         | 360    | 0.73          |
| pdf.bench size-pencil (outside budget), run 2   | 445.34              | 286.19         | none   | 0.64          |

The two mix rows in `budget.test.ts` (new in B7g) use pdf.bench's mixes and guard them at 110 %, like the per-pen rows.

### 2.2 My corpus, per pen (`budget.test.ts`)

These are bytes per stroke, file / decoded. "Before rule X" is `36a8c52`. The shipped column was measured on
`5dc42c6` with the same corpus and matches the B7f values the test held.

| Pen                         | Shipped        | B7g before rule X | B7g final     | Final / shipped |
| --------------------------- | -------------- | ----------------- | ------------- | --------------- |
| ballpoint 2 pt words        | 409.0 / 1277.1 | 271.2 / 788.7     | 284.2 / 822.9 | 0.69            |
| fountain 2.5 pt words       | 372.3 / 1148.0 | 231.1 / 665.7     | 241.6 / 697.2 | 0.65            |
| fineliner 1.5 pt words      | 135.7 / 383.3  | 119.2 / 328.6     | 120.8 / 333.3 | 0.89            |
| fineliner 2 pt words        | 279.9 / 854.3  | 196.6 / 554.8     | 204.9 / 579.5 | 0.73            |
| highlighter straight swipes | 16.2 / 61.2    | 16.2 / 61.2       | 16.2 / 61.2   | 1.00            |
| highlighter wavy swipes     | 110.4 / 285.8  | 106.2 / 272.9     | 106.1 / 273.0 | 0.96            |
| pencil 2 pt words           | 407.1 / 1271.6 | 270.3 / 787.1     | 282.3 / 819.5 | 0.69            |

The fineliner and highlighter rows move less because most of their strokes are stroked centrelines (B7f), and only
the strokes that fall back take an outline. A straight highlighter swipe is all centreline.

### 2.3 pdfExport.bench, per pen (queued run 2)

These are bytes per stroke in the file, shipped → B7g. The figures in brackets are raw content bytes (before Flate)
and path segments. Every stroke is one subpath on both sides.

| Pen (budget)                | Words (48 samples), shipped → B7g  | Letters (16 samples), shipped → B7g |
| --------------------------- | ---------------------------------- | ----------------------------------- |
| ballpoint (520 B)           | 415 (1302, 61.0) → 286 (835, 25.9) | 178 (569, 28.3) → 135 (396, 11.9)   |
| fountain (520 B)            | 382 (1189, 53.1) → 251 (736, 23.6) | 138 (421, 18.7) → 85 (246, 8.3)     |
| fineliner (360 B)           | 129 (371, 12.2) → 116 (327, 9.2)   | 36 (98, 2.5) → 35 (96, 2.4)         |
| fineliner 2 pt (360 B)      | 268 (818, 36.1) → 198 (567, 17.2)  | 47 (132, 4.3) → 43 (116, 3.0)       |
| highlighter (360 B)         | 97 (268, 7.9) → 95 (262, 8.0)      | 149 (435, 13.2) → 87 (235, 11.0)    |
| pencil (outside the budget) | 416 (1306, 61.1) → 285 (834, 25.7) | 177 (564, 27.9) → 135 (397, 11.9)   |

The highlighter's columns are its 115 pt swipes (48 samples) and 40 pt swipes (16 samples). Against run 1 (before rule
X), the word rows grew by 3 to 5 % (ballpoint 273 → 286, fountain 240 → 251, pencil 273 → 285), and the 40 pt
highlighter swipes shrank from 100 to 87 B, because their long straight sides became single lines.

The 20-page notebook in run 2: PDF 3,303.8 KiB (shipped 3,961.9), counted 1,470.0 KiB (shipped 2,083.6), which is
0.51× the 2,892.9 KiB budget (shipped 0.72×), and pencil 94.7 KiB (shipped 139.2). Run 1 counted 1,416.6 KiB (0.49×).

### 2.4 Word corpus ratios (`refit.test.ts`)

These are the refit's bytes over the shipped writer's, on the same 24 outlines per pen, body only.

| Pen            | Before rule X | Final | Test limit |
| -------------- | ------------- | ----- | ---------- |
| ballpoint 2    | 0.621         | 0.646 | 0.67       |
| fountain 2.5   | 0.558         | 0.593 | 0.62       |
| pencil 2 body  | 0.625         | 0.652 | 0.68       |
| fineliner 16   | 0.633         | 0.582 | 0.61       |
| highlighter 16 | 0.644         | 0.619 | 0.65       |

## 3. Fidelity

**The bound, by construction.** The fitter keeps the written path (flattened within 0.02 pt) within 0.3 pt of the
spine, both ways and exactly. The spine lies within 0.05 pt of the engine's curves. So a refit contour lies within
0.37 pt of the engine's outline, which is inside the 0.4 pt parity bound. A test holds `OUTLINE_REFIT_BOUND_PT` to that
sum and below 0.4.

**What the tests check.** `refit.test.ts`'s `written()` measures each contour with `regionDistance` (Hausdorff
distance, samples 0.02 pt apart):

- A refit contour must lie within ε + 0.02 + the spacing of its spine.
- It must also lie within 0.37 + 0.01 + the spacing of the engine's outline, flattened within 0.01 pt, and within 0.4.
- A contour the shipped writer kept must stay within that writer's own bound, 0.45 pt.

These checks run on 15 shapes and pens, the two wide fallback pens, the pencil with its grain, a self-crossing stroke
and the two dashes.

**Measured on the word corpus** (24 words per pen, every contour refit, Hausdorff distance in pt from the engine's
outline):

| Pen            | B7g max | B7g p95 | B7g median | Shipped max | Shipped p95 | Shipped median |
| -------------- | ------- | ------- | ---------- | ----------- | ----------- | -------------- |
| ballpoint 2    | 0.248   | 0.239   | 0.213      | 0.342       | 0.337       | 0.310          |
| fountain 2.5   | 0.288   | 0.262   | 0.212      | 0.365       | 0.353       | 0.304          |
| pencil 2 body  | 0.260   | 0.253   | 0.212      | 0.359       | 0.339       | 0.303          |
| fineliner 16   | 0.253   | 0.245   | 0.208      | 0.355       | 0.322       | 0.278          |
| highlighter 16 | 0.305   | 0.281   | 0.216      | 0.341       | 0.339       | 0.284          |

The shots (section 7) show the same thing as coverage: the B7g render differs from the engine's canvas in fewer
pixels than the shipped render on every shot except the two fallback swipes, where both are within a pixel row.

## 4. Speed

Each queued run benched pdfExport.bench four times in ABBA order (shipped, new, new, shipped), each a warm-up plus 5
timed exports, and then pdf.bench for both trees. The shipped tree was a `/tmp` copy of `5dc42c6`, and the new tree was
the worktree.

| Run                      | Shipped-1 | New-1 | New-2 | Shipped-2 | Wall ratio (mean of medians / pooled) | CPU ratio     |
| ------------------------ | --------- | ----- | ----- | --------- | ------------------------------------- | ------------- |
| 1 (`36a8c52`, no rule X) | 2707      | 2430  | 2331  | 2561      | 0.904 / 0.885                         | 0.882 / 0.876 |
| 2 (`538bbfa`, final)     | 2556      | 2543  | 3205  | 3393      | 0.966 / 0.980                         | 1.013 / 0.981 |

These are median walls in ms. "Pooled" is the median of the 10 timed exports on each side.

- Run 1: heavy ticket 46, 14:01 to 14:03 UTC. The load average went from 3.93 / 5.15 / 6.66 at the start to 3.23 /
  4.67 / 6.32 at the end, on 16 CPUs.
- Run 2: heavy ticket 56, 15:22:34 to 15:25:20 UTC. The load average went from 22.64 / 13.89 / 8.80 at the start
  (another worker's Playwright run had just left the slot) to 10.01 / 11.22 / 8.55 at the end. Another project's heavy
  run started in the other slot at 15:23:23, during new-1, so the second half of the ABBA ran under more contention:
  new-1 against shipped-1 is 2,543 against 2,556 ms, and new-2 against shipped-2 is 3,205 against 3,393 ms.
- Run 2's exports, wall in ms: shipped-1 2593 2560 2463 2556 2493; new-1 2659 2397 2423 2643 2543; new-2 2793 2987
  3615 3342 3205; shipped-2 2968 3850 3430 3217 3393.
- pdf.bench export-20 (2,000 strokes on 20 pages), wall p50: run 1 1,029.5 → 930.0 ms, run 2 1,413.8 → 1,248.0 ms
  (0.88). CPU p50 in run 2: 1,504.7 → 1,318.9 ms (0.88). Its file: 1,100.7 → 758.5 KB.

The new writer's slowest median, 3,205 ms, is well inside the 4,500 ms target. Within each run the new writer is no
slower than the shipped one; run 2's noise is too large to tell whether rule X costs anything at the export level.

**Why it is not slower although the fitter costs more.** In process, writing the outlines takes 1.35× the shipped
writer's time. I brought that down from 2.0× with a speed pass: scratch arrays reused across fits, a spatial hint in
the coverage test, and the galloping run search. The variable-width pens' content streams, though, are 36 to 38 %
smaller before Flate (section 2.3), and Flate's time grows with its input. That is the likely reason the whole export
is no slower (unverified: I did not profile the deflate step on its own).

## 5. The lens and rule X

**What I saw.** In the first shots, a thin ballpoint dash (0.8 pt wide) came out as a lens: its straight sides bowed
outward by up to 0.19 pt. That was inside the 0.2 pt tolerance, but plainly visible at 400 %.

**Cause.** A cap of radius 0.4 pt is smaller than the 1 pt reach at which corners are measured, so `cyclicCorners`
marked only one end of each cap. The fitter then split the stretch inside the cap. The tangent at that split (the
chord between points about 0.5 pt either side) was 31° off the side's direction, and the cubic from the split onto the
side dipped about 0.19 pt.

**Variants I tried and dropped:**

| Variant                     | Result                                                        |
| --------------------------- | ------------------------------------------------------------- |
| Chord tangent at corners    | variable mix 486.9 B (+5 %), 1 pt dash unchanged              |
| Half tolerance near corners | variable mix 507.6 B (+10 %)                                  |
| Extra corners at cap ends   | wrong cap tangents and a tilted side                          |
| Split reach × 0.4           | dip only 0.19 → 0.12 pt                                       |
| Run slack 0.005 pt          | fragile: depends on the engine's sampling noise               |
| Shortest run 4 pt           | 4 pt dashes stay lensed                                       |
| Greedy run scan             | O(n²); the galloping search gives the same bytes within 0.3 B |

**Rule X** writes straight runs as exact lines (section 1.2). With it:

- **The lens is gone.** The dash shot's engine-only area goes from 0.31 to 0.06 pt² (shipped: 1.94 pt²). The dash's
  raw content grows from 136 B to 167 B (shipped: 230 B).
- **Bytes:** the word rows rise 4 to 5 % (ballpoint 271.2 → 284.2, fountain 231.1 → 241.6, pencil 270.3 → 282.3), and
  Q1's mixes are unchanged (463.3 and 329.1). The wide fineliner and highlighter improve (ratios 0.633 → 0.582 and 0.644
  → 0.619), because their long straight sides become single lines. The rule also finds runs where a curve turns from
  one side to the other (an inflection), so a synthetic wavy ring costs about 29 % more bytes.
- **Two tests guard it:** the 30 pt and 8 pt ballpoint dashes in `refit.test.ts` must write each side as lines that
  span the side and stay within 0.05 pt of the engine's edge, and a fitter test keeps the run's line exact when a short
  line follows it.

**Limits of rule X:**

- A dash shorter than 3 pt has no run, so its sides can still bow, within the tolerance and the 0.4 pt bound.
- The engine's ballpoint dash outline goes once round a full dot (radius 0.39 pt) at its end and crosses back. Where
  that side meets the start cap, a corner splits the side's line in two (130.1 → 100.4, then 100.4 → 100), at about 12 B
  per such dash.
- A polygon whose straight sides meet at vertices that turn by less than 60° is written as its exact polygon, with a
  kink at each vertex. Engine contours are smooth, so only synthetic tests (the 12-gon of radius 20 pt) show this.

## 6. Tests and failure proofs

**New and changed tests** (`vitest run src/features/export/pdf`: 13 files and 177 tests, all passing at `538bbfa`, and
178 with the fix round's tolerance pin; the 13 include `src/features/export/pdfExport.test.ts`, which the filter also
matches):

- `fit.test.ts`, 17 new closed-mode tests:
  - too few points, or a path written at one point;
  - a circle (seam tangent shared, and a repeated last point changes nothing), and a sparsely sampled circle;
  - a square from its first corner, and a square started halfway along a side;
  - a straight side followed by a short bend, which stays its own line (it caught R2b);
  - a teardrop's sharp apex, and a cusp with straight sides;
  - small loops round a ring, and a wavy ring;
  - 12-gons of radius 5 and 20 pt, and a circle of radius 50 pt with no lines;
  - thin caps as lines, a thin stadium as six lines, and a wide stadium with straight sides within 0.05 pt;
  - flat caps ignored, the tolerance option, and determinism after other fits.
- `refit.test.ts` (new, 31 tests):
  - the bound's sum;
  - the refit's tolerance pinned at 0.2 pt (added in the fix round, section 11);
  - 15 shapes and pens within ε of the spine and the parity bound, each in fewer bytes than the shipped writer;
  - the two wide fallback pens;
  - the pencil's grain holes byte for byte, wound against the body;
  - the nonzero fill of a self-crossing stroke;
  - the 30 pt and 8 pt dashes;
  - determinism;
  - a contour the fitter cannot take;
  - the small-contour rule;
  - five word-corpus ratios.
- `refitFallback.test.ts` (new, 8 tests):
  - four forced faults in the fitter (it returns `null`, it throws, it writes the contour turned inside out, it
    collapses the contour to a point), each of which gives the shipped writer's bytes;
  - a fault on one contour that leaves the next one refit;
  - a fault on a small contour;
  - `keepsArea`, accepting and refusing.
- `budget.test.ts`: the per-pen rows re-measured, and Q1's two mixes added.

**Failure proofs.** Each mutation was applied alone to a `/tmp` copy of the final sources, and the same 177 tests were
run with the same filter. A mutation is caught when at least one test fails. M31 and M32 were run in the fix round,
on a copy with the tolerance pin (178 tests).

| ID   | Mutation                                                    | Tests failed | Caught by                                                                                  |
| ---- | ----------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------ |
| base | none                                                        | 0            | (all 177 pass; 178 with the fix round's pin)                                               |
| M1   | closed contours fitted as open polylines                    | 14           | 13 closed-mode tests; the refit dot                                                        |
| M2   | no corners found on closed contours                         | 10           | square, thin cap, thin stadium; the refit dot; five corpus ratios; the fountain budget row |
| M3   | no shared tangent across the start                          | 2            | sparse circle; 12-gon                                                                      |
| M4   | refit off (the shipped writer everywhere)                   | 33           | five pen budget rows and both mixes; every refit test that measures a contour              |
| M5   | ε 0.45 instead of 0.3                                       | 3            | the refit dot and two points; the small rule                                               |
| M5b  | flatness constant 0.3 instead of 0.05                       | 3            | the bound's sum; fountain and fineliner corpus ratios                                      |
| M5c  | spine flattened within 0.5 pt, constant unchanged           | 5            | both mixes; `inkParity`; fineliner and highlighter corpus ratios                           |
| M6   | contours of four vertices refit too                         | 1            | grain holes byte for byte                                                                  |
| M7   | grain holes written reversed                                | 1            | grain holes byte for byte                                                                  |
| M8   | no `try/catch` round the fitter                             | 3            | the throwing fault; one contour of two; a small contour                                    |
| M9   | no `keepsArea` check                                        | 2            | the inside-out and collapsed faults                                                        |
| M10  | even-odd fill (`f*`)                                        | 15           | the self-crossing stroke; budget, `build` and `centreline` tests                           |
| M11  | refit contours wound the other way                          | 2            | grain holes; the self-crossing stroke                                                      |
| M12  | bound constant 0.1 pt looser than its sum                   | 1            | the bound's sum                                                                            |
| M13  | no small-contour rule                                       | 1            | the small rule                                                                             |
| M14  | the small rule keeps the longer writing                     | 7            | the small rule and its fault; dot, wide dot, coincident points, small loops; 8 pt dash     |
| M15  | neighbour-pair shortcut without its shared-point check      | 0            | **survives** (below)                                                                       |
| M16  | tolerance option ignored                                    | 1            | the tolerance test                                                                         |
| M17  | no tiny-piece rule                                          | 4            | thin cap; the refit dot and two points; 8 pt dash                                          |
| M18  | no line merge on closed contours                            | 2            | thin cap; the refit dot                                                                    |
| M19  | flat caps honoured on closed contours                       | 1            | flat caps                                                                                  |
| M21  | unrolled at its first point, not its first corner           | 5            | square, thin cap, thin stadium; both dashes                                                |
| M22  | `keepsArea` twice as lenient                                | 1            | `keepsArea` refusing                                                                       |
| M25  | `bodyOnly` ignored by the refit                             | 8            | the pencil budget row; two `build` tests; five pencil refit tests                          |
| M26  | refit contour not closed with `h`                           | 22           | every refit test that measures a contour, except the corpus ratios                         |
| M27  | a last point that repeats the first kept                    | 5            | too few points, circle, square, straight side, cusp                                        |
| M28  | a closed contour of two points fitted                       | 1            | too few points                                                                             |
| M29  | unrolled spine one stale point longer                       | 42           | 16 closed-mode tests; `inkParity`; 25 refit tests                                          |
| M30  | tolerance 0.05 instead of 0.2                               | 13           | five pen budget rows and both mixes; the pencil word; five corpus ratios                   |
| M31  | tolerance 0.3 (the unused reserve) instead of 0.2           | 1            | the tolerance pin (fix round; before it, none: the review's issue 1)                       |
| M32  | tolerance 1.0 instead of 0.2 (the review's M3a)             | 1            | the tolerance pin (fix round; before it, none)                                             |
| R1   | no straight runs (as before rule X)                         | 10           | seven closed-mode tests; both dashes; the fineliner corpus ratio                           |
| R2a  | a run's line merges into the line before it                 | 1            | thin cap                                                                                   |
| R2b  | the line after a run merges into the run's line             | 1            | straight side then a short bend (added for it)                                             |
| R3   | curves beside a run take the spine's tangent, not the run's | 2            | both dashes                                                                                |
| R4   | run slack 0.2 instead of 0.02                               | 12           | nine closed-mode tests; both dashes; the fineliner corpus ratio                            |
| R5   | no shortest run (`RUN_MIN_PT` 0)                            | 17           | four pen budget rows; eight closed-mode tests; five refit tests                            |
| R6   | galloping without its binary search                         | 6            | six closed-mode tests                                                                      |

"Closed-mode tests" are the 17 `fit.test.ts` tests under "with closed contours (B7g)". The IDs M20, M23 and M24 are
unused.

**Why M15 survives.** The fitter's coverage check runs both ways (written path against spine, then spine against
written path). A piece wrongly accepted at a vertex in one direction is refused in the other, unless another piece
happens to pass within ε, which no test shape produces. The shortcut is a speed path. Removing its shared-point check
changes no output on any shape I tried. A direct test needs a hook into the private fitter, which I have not added
(section 10).

## 7. Shots

These are in `.shots/B7g/` (gitignored, 9 PNGs and `summary.json`). Each PNG has a light-paper row (`#F8F7FC`) and a
dark-paper row (`#222129`). Each row shows the engine outline filled on a canvas, then pdf.js at 400 % of the B7g PDF
and of the shipped PDF, each with a coverage diff against the engine (magenta = PDF only, cyan = engine only). Zoom rows
at ×5 follow, around each writer's farthest stray. "Raw" is content bytes before Flate. The areas and distances are on
light paper.

| Shot                    | Raw B7g / shipped | PDF-only pt² | Engine-only pt² | Farthest pt |
| ----------------------- | ----------------- | ------------ | --------------- | ----------- |
| ballpoint-word          | 805 / 1292        | 2.50 / 8.63  | 5.38 / 18.19    | 0.25 / 0.35 |
| ballpoint-corpus-word   | 734 / 1025        | 3.00 / 3.38  | 2.19 / 3.69     | 0.35 / 0.60 |
| ballpoint-self-crossing | 474 / 896         | 3.44 / 8.56  | 1.81 / 2.69     | 0.25 / 0.35 |
| ballpoint-dash          | 167 / 230         | 0.19 / 0     | 0.06 / 1.94     | 0.25 / 0.25 |
| fountain-word           | 1067 / 1682       | 6.00 / 10.00 | 5.38 / 16.94    | 0.25 / 0.35 |
| fountain-v              | 274 / 427         | 0.94 / 4.19  | 10.19 / 9.69    | 0.25 / 0.50 |
| fineliner-fallback      | 542 / 1025        | 3.00 / 0.31  | 2.81 / 9.31     | 0.25 / 0.50 |
| highlighter-fallback    | 424 / 633         | 1.31 / 0.44  | 2.25 / 4.25     | 0.25 / 0.25 |
| pencil-word             | 1007 / 1484       | 5.50 / 11.94 | 6.63 / 12.56    | 0.25 / 0.35 |

What I saw:

- The curves are round, with no facets, and the corners of the fountain V are sharp.
- The dash is a straight bar.
- **pencil-word** shows the pencil's body outline only, on both writers, because the export leaves out the grain by
  default (R9). It says nothing about the grain holes. Those are checked by `refit.test.ts:424-457` (the holes keep the
  shipped writer's bytes and wind against the body) and shown at 400 % in the review's
  `.shots/B7g-review/400pct-pencil-grain-holes.png`, written with the grain (`bodyOnly: false`), where pdf.js renders
  the holes as holes, as the engine does.
- **fountain-v on light paper (10.19 pt² engine-only):** one half-covered pixel row along the top edge of the 40 pt
  horizontal leg falls under the diff's coverage threshold. pdf.js shows the same light row. On dark paper the same
  geometry gives 1.44 pt², and the shipped writer has similar rows.
- **ballpoint-corpus-word:** a 4 px magenta row at the top of one arch, within bounds.
- **The fallback swipes' PDF-only areas** (3.00 and 1.31 pt², against 0.31 and 0.44) are pixel rows along their long
  sides. The engine-only areas are smaller than the shipped writer's.

## 8. Commands and results

Every shell first ran `. scripts/env.sh`.

| Command                                                                                         | Result                                                                                                           |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `scripts/check-changed.sh -b HEAD` (absolute path) after each change                            | PASS (last: the `budget.ts` comment; `budget.test.ts` 11/11)                                                     |
| `nice -n 10 npx vitest run src/features/export/pdf --maxWorkers=2`                              | PASS: 13 files, 177 tests, 7.3 s (the filter also matches `src/features/export/pdfExport.test.ts`)               |
| `npm run build`                                                                                 | PASS (exit 0)                                                                                                    |
| `npm run check:bundle`                                                                          | PASS: initial JS 193.6 KB gzip (at most 200), editor chunk 225.8 KB (at most 250), precache 9.93 MB (at most 12) |
| `npm run build:e2e`                                                                             | PASS (exit 0)                                                                                                    |
| `E2E_PORT=5898 npx playwright test e2e/b7-pdf.spec.ts --project=chromium-landscape --workers=2` | 21 passed, 1 skipped (the webkit-split row), 38.8 s                                                              |
| `E2E_PORT=5898 npx playwright test e2e/b7-pdf.spec.ts --project=webkit-landscape --workers=2`   | 7 passed, 15 skipped (the Chromium-only rows and the webkit-split row, as in B7f), 21.8 s                        |
| `ci-slot.sh -p 5898 -r "$PWD" -c 'timeout 2400 bash /tmp/b7g-bench/run.sh run1'`                | ticket 46, exit 0 (section 4)                                                                                    |
| `ci-slot.sh -p 5898 -r "$PWD" -c 'timeout 2400 bash /tmp/b7g-bench/run.sh run2'`                | ticket 56, exit 0 (section 4)                                                                                    |
| Mutation script (36 mutations, `/tmp` copy)                                                     | 35 caught (section 6)                                                                                            |
| Fix round: M31, M32 on a `/tmp` copy, `vitest run src/features/export/pdf --maxWorkers=2`       | each: 1 failed (the pin), 177 passed, of 178                                                                     |
| Fix round: `nice -n 10 npx vitest run src/features/export/pdf/refit.test.ts --maxWorkers=2`     | PASS: 31 tests                                                                                                   |
| Fix round: `scripts/check-changed.sh -V` (absolute path), after the pin and after this note     | PASS (Prettier, ESLint and tsc on the changed files)                                                             |

I used 2 of my 3 queued runs and ran no full CI, as the dispatch said (train 12's CI is the merge gate).

## 9. Files

| File                                            | Change                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| `src/features/export/pdf/fit.ts`                | closed mode, tiny pieces, merged lines, rule X, speed pass          |
| `src/features/export/pdf/paths.ts`              | the refit pipeline, fallbacks, small rule, `keepsArea`, constants   |
| `src/features/export/pdf/fit.test.ts`           | 17 closed-mode tests                                                |
| `src/features/export/pdf/refit.test.ts`         | new: 31 tests of the refit through `writeOutlinePath`               |
| `src/features/export/pdf/refitFallback.test.ts` | new: forced fallbacks and `keepsArea`                               |
| `src/features/export/pdf/budget.test.ts`        | per-pen rows re-measured; Q1's two mixes added                      |
| `src/features/export/pdf/budget.ts`             | doc comment only: the notebook's share after B7g; factors unchanged |
| `src/test/bench/pdf.bench.ts`                   | label "B7g format" and its doc comment; corpora unchanged           |
| `docs/notes/B7g.md`                             | this note                                                           |

Commits:

- `9cf4d0b` feat(export): refit outline contours as closed cubic paths (B7g)
- `36a8c52` test(export): guard the outline refit and Q1's size rows (B7g)
- `2b91f3b` fix(export): write straight runs of outline contours as lines (B7g)
- `b29705b` test(export): keep a straight run's line exact when a short line follows it (B7g)
- `538bbfa` docs(export): budget headroom after the refit (B7g)
- `cc09714` docs(notes): B7g outline refit note
- `786b829` docs(notes): B7g review (the reviewer's commit)
- `25a2034` test(export): pin the outline refit's tolerance at 0.2 pt (B7g review)
- the fix round's note commit (section 11)

Nothing was pushed. No UI, string, token, engine, PRD or `e2e/b7-pdf.spec.ts` change.

## 10. Open issues and follow-ups

1. **PRD §5.8 amendment:** the coordinator's (option c). This note's tables are ready for it.
2. **M15 has no direct test.** A test needs a hook into the private fitter. It is a speed shortcut whose removal
   changes no output I could find.
3. **Guard margins:**
   - The fineliner 1.5 pt row catches a revert of the refit by 0.7 B only (shipped 135.7 against a guard of 135).
   - The highlighter rows cannot catch a revert at all, because their strokes are mostly centrelines.
   - The two mixes, the word-corpus ratios and the dash tests catch it with a wide margin.
4. **The 0.3 pt reserve is unused.** If a later corpus needs it, it saves about 10 % more bytes, at a deviation of at
   most 0.32 pt (B7f follow-up 2). Taking it means changing the tolerance pin in `refit.test.ts` (section 11).
5. **Short dashes:** dashes under 3 pt have no straight run, so they can still bow, within the bounds. The cap-corner
   split costs about 12 B per ballpoint dash (section 5).
6. **The shipped writer's fallback contours keep its 0.45 pt bound**, not 0.4: the B7f writer, unchanged.
7. **Line tilt:** away from runs, a merged line may tilt within ε (0.3 pt) of the spine, as B7f allowed. A run's line
   never merges, so straight sides stay exact.
8. **Tapers:** on fountain tapers, `straight()` lets a line sit up to about 0.22 pt from its points (within the
   tolerance and ε). A tighter line test there would cost bytes.
9. **Lines on 16 pt fallback strokes:** the straight sides of a wide fallback stroke now come out as lines (rule X).
   The fallback shots show no bow, but the corners where those sides meet the caps were not studied beyond the shots.

## 11. Fix round (the review's two lows)

Task `task_7d8c04aff9bb`, dispatch `ctx_ad10e4514622`, 2026-12-09 15:52 to 15:58 UTC, from `786b829`. The review
(`docs/notes/B7g-review.md`) found 0 blockers, 0 majors and 2 lows. This round changed one test file and this note, and
no source.

1. **Issue 1: no test pinned `OUTLINE_REFIT_TOLERANCE_PT`.** The fitter clamps the tolerance to ε (`fit.ts`), and a
   looser fit only saves bytes, so 0.3 (the reserve) or 1.0 passed every test (the review's M3a). A new test in
   `refit.test.ts`, beside the bound's sum, pins the tolerance at 0.2 pt and no looser than ε. On a `/tmp` copy
   (`node_modules` linked with `cp -al`), 0.3 and 1.0 each fail that test and no other: 1 failed and 177 passed of 178
   (M31 and M32 in section 6).
2. **Issue 2: the pencil shot.** Section 7 said the pencil's grain matched the shipped render, but `pencil-word.png`
   shows the body outline only, because the export leaves out the grain (R9). The line now says so and points to the
   grain holes' test (`refit.test.ts:424-457`) and the review's 400 % shot of them.

Checks: `check-changed.sh -V` PASS, and `refit.test.ts` 31 of 31 PASS. Commits: `25a2034` (the test) and the note's
commit that adds this section.
