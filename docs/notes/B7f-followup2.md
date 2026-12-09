# B7f follow-up 2: why PDF-2 still misses on Q1's bench fixture

Task `task_785e071a6e37`, dispatch `ctx_3b6ffda33273`, 2026-12-09 11:48 to 12:30 UTC. Investigation only: no product
code changed. I measured train 11 at `29552b9` in a /tmp copy (`git archive` plus `cp -al node_modules`, deleted at the
end). The probe and the patched writer lived only in that copy. This note is the only committed file; the screenshots
are in `.shots/B7f-fu2/` (gitignored).

## Executive summary

- **Variable mix (674.4 against 520 B per stroke): long strokes, not a defect.** Every ballpoint and fountain stroke
  takes the filled outline by design. Q1's strokes carry 105 to 109 pt of ink each, 2.1× the 50.8 pt of my corpus, while
  each point of ink costs less on Q1's fixture (6.5 B against 8.1 B in the file). Bytes follow ink length: in a
  loop-count sweep the ballpoint's deflated path grows from 367 to 1,030 B as loops go from 2 to 7, at a steady 6.2 to
  6.7 B per pt.
- **Uniform mix (452.08 against 360): 71 % of the fineliners fail parity.** 501 of 702 fineliner strokes miss the 0.4 pt
  parity bound and fall back to the outline, which costs 783 B per stroke against 191 B for a centreline. 74 % of the
  misses sit at turns of 60° or more, and 83 % are ink only in the PDF: the stroked centreline's round join bulges past
  the engine outline, which chamfers its corners. Q1's words turn 37° per sample on average (mine 15 to 31°), so they
  meet that geometry far more often.
- **(a) Widening the centreline path: rejected.** Bevel joins, a thinner line or both move at most 30 more of the 702
  strokes to the centreline and save at most 2.9 % on Q1's fixture (6.2 % on my 2 pt fineliner). At 400 % a thinner line
  visibly lightens the stroke, and the corner bulge stays.
- **(b) A smaller outline: refitting it with the existing `fitCentreline` works.** Integer coordinates, `v`/`y`
  operators and coarser simplification save 0 to 4 % after Flate. Refitting each flattened outline contour with cubic
  Béziers (eps 0.3 pt) saves 28 to 36 %, with a smaller maximum deviation from the engine outline (0.256 pt against the
  shipped writer's 0.365 pt). With it Q1's bench passes: 479.49 (0.92×) and 336.38 (0.93×), pencil 270.21, and
  pdfExport.bench counts 0.51× its budget (shipped: 0.72×). A fit tolerance of 0.3 instead of 0.2 saves about 10 % more
  (426.46 and 303.86) at a maximum deviation of 0.323 pt.
- **(c) Corpus:** neither generator is real handwriting. Pin PDF-2 to a named corpus with a stated measure (wording in
  section 6).
- **Recommendation:** build (b) at eps 0.3 with the fitter's tolerance 0.2 for outlines (0.3 held in reserve), keep the
  centreline rule as it is, and adopt (c). Expect 479.5 and 336.4 B per stroke on Q1's mixes and 105 to 286 B per stroke
  per pen on mine. Effort: about 1 to 1.5 days plus a speed pass. The main risk is export time: the patched export took
  25 % longer in pdfExport.bench at load about 22 (median wall 4,694 ms against the 5,000 ms budget).

## 1. Harness and validation

- **Generator.** My copy of Q1's generator gives byte-identical strokes to `generateStrokeData`
  (src/test/bench/fixtures.ts:159) for all three mixes × 4 pages × 250 strokes, seed 0x5101. My probe measures 674.55,
  452.25 and 445.49 B per stroke (file minus the blank file, ÷ 1,000) against the bench's 674.4, 452.08 and 445.34; the
  small gap comes from the blank baseline. My own run of pdf.bench on the copy reproduced Q1's figures exactly.
- **Per-path bytes.** Each per-path row is its own export of only those strokes on the same 4 pages: (file − blank) ÷
  count. The probe classifies each stroke as the writer does (tool, then the parity check) and records where each
  parity miss falls: the worst point, its turn angle along the spine (or an end cap), and which side is outside.
- **The coordinator's reading is correct.** "Q1's words have 2 to 7 loops, 20 to 89 samples and widths 1.5 to 3.5 pt
  (fineliner mean 2.5 pt); yours have 48 samples and 2 to 4 loops, with the fineliner at 1.5 and 2 pt, and at 2 pt only
  45 of 100 fineliner strokes export as centrelines." Measured details:

| Measure                             | Q1's fixture (`generateStrokeData`)                                                                                                                          | My corpus (B7f fix 1's 48-sample guards)                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Samples per stroke                  | writing 20 to 89 (mean 55), highlighter 12 to 41, pencil 30 to 149                                                                                           | 48 (letters rows: 16)                                                                            |
| Shape                               | word loops in an 8–60 × 6–20 pt box, 2 to 7 loops (continuous); highlighter a wavy band 60 to 300 pt long; pencil a smooth diagonal line (largest turn 4.7°) | word loops, 2 to 4 loops; highlighter a wavy 115 pt swipe                                        |
| Widths                              | writing 1.5 to 3.5 pt (fineliner mean 2.52), highlighter 12 to 18, pencil 2 to 8                                                                             | ballpoint 2, fountain 2.5, fineliner 1.5 and 2 (2.5 to 3.5 added here), highlighter 16, pencil 2 |
| Mean turn per sample                | 35 to 37°                                                                                                                                                    | 15 to 31°                                                                                        |
| Spacing of kept points              | about 2.3 pt                                                                                                                                                 | 1.08 pt                                                                                          |
| Ink per stroke                      | ballpoint 105.5, fountain 109.0, fineliner 108.9, highlighter 177.0, pencil 118.8 pt                                                                         | 50.8 pt (highlighter 115 pt)                                                                     |
| Fineliner strokes on the centreline | 201 of 702                                                                                                                                                   | 1.5 pt: 90 of 100; 2 pt: 45 of 100                                                               |

At 240 Hz the sample spacing implies a pen speed of about 19.5 cm/s for Q1's fixture and 9.1 cm/s for mine; handwriting
moves at a few cm/s (unverified).

## 2. Answer 1: strokes per path and bytes per path

Q1's fixture. Bytes are file B per stroke over the blank pages, then decoded content B per stroke; "refit" is option
(b) at eps 0.3, tolerance 0.2.

| Mix: pen             | Strokes | Centreline | Outline | Centreline bytes | Outline bytes   | All pen         | All pen with refit              |
| -------------------- | ------- | ---------- | ------- | ---------------- | --------------- | --------------- | ------------------------------- |
| Variable: ballpoint  | 699     | 0          | 699     | none             | 688.5 / 2,021.9 | 688.5           | 494.3 / 1,373.8                 |
| Variable: fountain   | 301     | 0          | 301     | none             | 646.8 / 1,861.8 | 646.8           | 452.9 / 1,244.1                 |
| Uniform: fineliner   | 702     | 201        | 501     | 191.2 / 482.9    | 783.1 / 2,306.1 | 613.7 / 1,784.0 | 448.8 (outline 554.8 / 1,541.8) |
| Uniform: highlighter | 298     | 298        | 0       | 72.1 / 165.6     | none            | 72.1            | 72.1 (unchanged)                |
| Pencil               | 1,000   | 0          | 1,000   | none             | 445.5 / 1,198.7 | 445.5           | 270.4 / 706.6                   |
| **Variable mix**     | 1,000   |            |         |                  |                 | **674.55**      | **479.64**                      |
| **Uniform mix**      | 1,000   |            |         |                  |                 | **452.25**      | **336.56**                      |

My corpus, 100 strokes per row, file / content B per stroke:

| Row                     | Centreline / outline | Centreline bytes | Outline bytes   | All             | All with refit |
| ----------------------- | -------------------- | ---------------- | --------------- | --------------- | -------------- |
| Ballpoint 2 pt          | 0 / 100              | none             | 409.0 / 1,277.0 | 409.0 / 1,277.0 | 277.5 / 812.1  |
| Fountain 2.5 pt         | 0 / 100              | none             | 372.3 / 1,148.0 | 372.3 / 1,148.0 | 235.3 / 687.2  |
| Fineliner 1.5 pt        | 90 / 10              | 96.1 / 261.9     | 504.3 / 1,477.1 | 135.7 / 383.3   | 120.6 / 332.9  |
| Fineliner 2 pt          | 45 / 55              | 100.0 / 261.3    | 433.2 / 1,339.8 | 279.9 / 854.3   | 201.8 / 576.1  |
| Fineliner 2.5 pt        | 29 / 71              | 105.3 / 270.2    | 441.0 / 1,375.4 | 341.5 / 1,054.8 | 241.7 / 697.4  |
| Fineliner 3 pt          | 23 / 77              | 117.2 / 295.7    | 439.6 / 1,368.7 | 363.2 / 1,121.8 | 244.2 / 702.7  |
| Fineliner 3.5 pt        | 7 / 93               | 127.0 / 285.1    | 455.0 / 1,426.8 | 430.3 / 1,346.7 | 285.6 / 824.2  |
| Highlighter 16 pt, wavy | 94 / 6               | 102.6 / 265.4    | 289.5 / 612.8   | 110.4 / 285.8   | 105.0 / 270.0  |
| Pencil 2 pt             | 0 / 100              | none             | 407.1 / 1,271.6 | 407.1 / 1,271.6 | 274.3 / 805.0  |

A centreline costs 72 to 191 B per stroke in the file, and an outline 2.8 to 5.2 times as much as the centreline of
the same pen.

## 3. Answer 2: what drives the miss

### Sweeps, one parameter at a time

150 of Q1's words per value, one generator parameter pinned and the others drawn as Q1 draws them. "Deflated" is the
stroke's path through zlib level 6, which tracks file bytes; "per pt" divides by the ink length.

| Pinned parameter | Values                           | Fineliner on the centreline      | Fineliner deflated B | Ballpoint deflated B | Ballpoint B per pt                |
| ---------------- | -------------------------------- | -------------------------------- | -------------------- | -------------------- | --------------------------------- |
| Width (pt)       | 1.5 / 2 / 2.5 / 3 / 3.5          | 69 / 43 / 23 / 14 / 9 %          | 392 → 692            | 651 → 713            | 6.00 → 6.58                       |
| Loops            | 2 / 3 / 4 / 5 / 6 / 7            | 58 / 41 / 35 / 26 / 21 / 10 %    | 220 → 1,001          | 367 → 1,030          | 6.69 → 6.54 (ink 54.9 → 157.5 pt) |
| Samples          | 20 / 35 / 50 / 70 / 89           | 5 / 14 / 25 / 40 / 49 %          | 837 → 428            | 828 → 637            | 8.39 → 5.77                       |
| Turn per sample  | 5 / 10 / 20 / 30 / 45 / 60 / 90° | 73 / 67 / 53 / 42 / 16 / 8 / 1 % | 342 → 855            | 657 → 830            | 5.92 → 8.26                       |
| Box width (pt)   | 8 / 20 / 40 / 60                 | 51 / 31 / 28 / 29 %              | 447 → 626            | 627 → 730            | 6.04 → 6.28                       |
| Box height (pt)  | 6 / 10 / 14 / 20                 | 29 / 32 / 20 / 27 %              | 431 → 719            | 498 → 845            | 8.63 → 5.24 (ink 57.7 → 161.3 pt) |

- **Ink length drives the variable mix.** Loops and box height set the ink length, and the ballpoint's bytes follow it
  at a steady 6.2 to 6.7 B per pt across the loop sweep. A rough two-point fit gives about 150 B + 5.1 B per pt of ink
  with the shipped writer and 76 B + 4.0 B per pt with the refit.
- **Width barely moves the outline** (+10 % from 1.5 to 3.5 pt) but cuts the fineliner's centreline share at every
  step.
- **Sparse samples cost more per pt.** For the same shape, fewer samples mean sharper turns between them: at turns over
  90° the engine adds a 14-point half circle on each side (src/ink/freehand/outline.ts:212–225), so the outline grows
  (8.4 B per pt at 20 samples against 5.8 at 89), and fewer strokes pass parity (5 % against 49 %).

### Where the uniform mix's parity misses fall

The worst point of each of the 501 failing fineliner strokes on Q1's fixture:

| Worst point at | Strokes | Mean distance (pt)   | Ink only in the PDF / only in the engine |
| -------------- | ------- | -------------------- | ---------------------------------------- |
| Turn ≥ 90°     | 109     | 1.027                | 109 / 0                                  |
| Turn 60–90°    | 264     | 0.654                | 246 / 18                                 |
| Turn 30–60°    | 73      | 0.517                | 37 / 36                                  |
| Turn < 30°     | 37      | 0.495                | 5 / 32                                   |
| End cap        | 18      | 0.624                | 17 / 1                                   |
| All            | 501     | p50 0.607, p90 1.082 | 414 / 87                                 |

Centreline share by width: 87 of 159 (1.5 to 2 pt), 55 of 178, 38 of 179, 21 of 186 (3 to 3.5 pt). By mean turn per
sample: 39 of 66 (under 15°), 120 of 272 (15 to 30°), 36 of 184 (30 to 45°), 5 of 81 (45 to 60°), 1 of 76 (60 to
90°), 0 of 23 (90° or more). On my 2 pt row the 55 misses are smaller (p50 0.452 pt, maximum 0.635) and split 32 PDF
outside, 23 engine outside.

### Why: the engine's corners against the PDF's round join

The parity check compares the stroked centreline (the pen's width, round caps and joins) with the engine's filled
outline. They differ at turns, and the difference sits in the engine's corner geometry:

- At a regular point the engine offsets by `per(lerp(next, v, nextDpr)) × r` without normalising the lerped vector
  (src/ink/freehand/outline.ts:246–250). That is one vertex per side, pulled in to about 0.87 r at a 60° turn, so the
  outer side of a corner is chamfered while the PDF's round join draws the full arc. A round join bulges past the chord
  by r(1 − cos(θ/2)), about 0.37 pt at an 85° turn with r = 1.4 pt, and `traceOutline`'s midpoint quadratics cut the
  corner a little more.
- At turns over 90° the engine draws a half-circle cap oriented by the previous direction (`prevVX`/`prevVY`, lines
  209–233), which is updated only at regular points (line 272). After two sharp corners in a row the cap faces a stale
  direction and the engine notches the stem, where the PDF's round join covers it.
- Offset points closer than `minDistance` are dropped (lines 256 and 266), which flattens tight inner curves.
- The fitter splits the spine at 60° corners (src/features/export/pdf/fit.ts:7–9; `CORNER_COS` and `CORNER_REACH_PT` at
  lines 42–45), and the round join draws them. That is where the difference shows: 74 % of the misses are at 60° or
  more, by 0.65 to 1.03 pt on average.

The shipped outline path is not the problem for fidelity: it stays within 0.365 pt of the engine outline on every
stroke I measured (section 5). Changing the
engine's corners would change the ink in the app and need an `INK_ALGORITHM_VERSION` bump, which is outside this task.
I did not trace the 37 misses below 30°, which are mostly ink only in the engine.

## 4. Option (a): a wider centreline path

Variants of the parity check on the fineliner rows: strokes that pass, then deflated B per stroke of the chosen paths.

| Corpus                    | Shipped (round join) | Bevel join | 0.2 pt thinner | 0.4 pt thinner | Bevel + 0.2 pt thinner | Deflated, shipped → 0.2 pt thinner | Deflated if all were lines |
| ------------------------- | -------------------- | ---------- | -------------- | -------------- | ---------------------- | ---------------------------------- | -------------------------- |
| Q1 fineliner (702)        | 201                  | 164        | 231            | 194            | 178                    | 592.6 → 575.4 (−2.9 %)             | 206.4                      |
| My fineliner 2 pt (100)   | 45                   | 23         | 51             | 31             | 20                     | 271.3 → 254.6 (−6.2 %)             | 92.6                       |
| My fineliner 2.5 pt (100) | 29                   | 15         | 33             | 30             | 14                     | 330.5 → 314.1 (−5.0 %)             | 92.5                       |
| My fineliner 3 pt (100)   | 23                   | 8          | 28             | 22             | 9                      | 351.2 → 330.9 (−5.8 %)             | 92.2                       |

- Bevel joins pass fewer strokes: the engine's corners are not bevels either, and at turns over 90° it draws caps.
- A line 0.2 pt thinner than the pen passes 30 more of Q1's strokes and saves 2.9 %; 0.4 pt thinner passes fewer,
  because the line then falls inside the engine's stems.
- The "all lines" column is a floor no variant reaches; reaching it would take a change to the engine's corners.

Shots: pdf.js at 400 % beside the engine canvas, with a diff (magenta: ink only in the PDF; cyan: ink only in the
engine), in `.shots/B7f-fu2/`. Diff areas in pt², ink only in the PDF / only in the engine:

| Shot                      | Stroke                                                       | Shipped outline | Centreline, round join | Centreline 0.2 pt thinner (a) | Refit outline (b) |
| ------------------------- | ------------------------------------------------------------ | --------------- | ---------------------- | ----------------------------- | ----------------- |
| `fineliner-turn60-90.png` | fineliner #58, 2.79 pt, 89 samples, misses by 0.58 pt at 85° | 5.6 / 10.3      | 5.8 / 4.7              | 1.9 / 18.1                    | 5.4 / 4.4         |
| `fineliner-turn90.png`    | fineliner #9, 2.50 pt, 30 samples, misses by 0.98 pt at 109° | 2.0 / 6.1       | 20.8 / 1.3             | 13.3 / 3.3                    | 4.1 / 2.7         |
| `fineliner-accepted.png`  | fineliner #7, 2.08 pt, 60 samples, passes (0.27 pt)          | 3.4 / 10.1      | 4.8 / 2.5              | 0.8 / 12.8                    | 4.9 / 4.0         |
| `ballpoint.png`           | ballpoint #1, 1.85 pt, 33 samples                            | 3.6 / 8.4       | not a centreline pen   | not a centreline pen          | 4.0 / 5.7         |

At #9's sharp corners the round join puts magenta bands at every corner, where the engine notches the stems. The
thinner line lightens the whole stroke (cyan along every stem) and the bulges stay. At #58 the round join leaves a blob
at the bottom of the last stem. Verdict: (a) costs visible weight and fidelity for under 3 % of bytes on Q1's fixture;
no.

## 5. Option (b): a smaller outline

Variants of the outline writer: content bytes, then the path through zlib level 6, as change against the shipped
writer (RDP eps 0.3 pt, `traceOutline`'s quadratics written as `c`, 0.1 pt coordinates).

| Variant                    | Q1 ballpoint (300)    | Q1 fountain (300)     | Q1 fineliner (300)    | My ballpoint (100)    | My fountain (100)     |
| -------------------------- | --------------------- | --------------------- | --------------------- | --------------------- | --------------------- |
| Shipped (B)                | 2,025 / 675           | 1,845 / 626           | 2,169 / 720           | 1,275 / 396           | 1,146 / 361           |
| Integer 0.1 pt units       | −12.6 % / +0.1 %      | −12.7 % / −0.2 %      | −12.5 % / +0.2 %      | −12.7 % / −0.6 %      | −12.1 % / −0.3 %      |
| `v`/`y` shorthand          | −0.1 % / 0.0 %        | −1.5 % / −0.4 %       | −0.1 % / 0.0 %        | −0.1 % / 0.0 %        | −1.3 % / −0.5 %       |
| RDP eps 0.4                | −3.0 % / −1.4 %       | −0.6 % / +0.4 %       | −2.9 % / −1.5 %       | −4.5 % / −2.9 %       | −4.9 % / −4.0 %       |
| **Refit, eps 0.3**         | **−31.8 % / −27.7 %** | **−31.8 % / −28.7 %** | **−33.1 % / −28.7 %** | **−35.7 % / −31.9 %** | **−39.1 % / −36.2 %** |
| Refit + integers + `v`/`y` | −40.9 % / −28.1 %     | −41.0 % / −29.2 %     | −42.0 % / −29.2 %     | −44.2 % / −32.6 %     | −46.8 % / −36.3 %     |

The refit flattens each contour of the engine outline (the path `traceOutline` draws) within 0.05 pt, fits it with
`fitCentreline` at eps 0.3 as a closed path, and fills it with the same rule. It writes long cubic runs instead of one
curve per outline vertex: pdfExport.bench's ballpoint words fall from 61.0 to 22.9 path segments per stroke. Integer
coordinates and shorthand operators shrink the raw stream but not the deflated one.

Fidelity and time, 200 of Q1's words and 100 of mine. Deviation is the distance between the PDF path and the engine
outline, both flattened; cells are ms per stroke / deviation mean and maximum (pt) / deflated B.

| Writer                                 | Q1 ballpoint                   | Q1 fineliner                   | My ballpoint                   |
| -------------------------------------- | ------------------------------ | ------------------------------ | ------------------------------ |
| Shipped                                | 0.232 / 0.291, 0.365 / 678     | 0.143 / 0.287, 0.347 / 717     | 0.108 / 0.286, 0.338 / 396     |
| Refit eps 0.3, flattened at 0.01       | 0.602 / 0.192, 0.242 / 490     | 0.544 / 0.193, 0.240 / 510     | 0.379 / 0.182, 0.227 / 270     |
| **Refit eps 0.3, flattened at 0.05**   | **0.480 / 0.198, 0.256 / 485** | **0.573 / 0.198, 0.243 / 504** | **0.264 / 0.190, 0.224 / 267** |
| Refit eps 0.25, flattened at 0.05      | 0.543 / 0.196, 0.256 / 485     | 0.672 / 0.197, 0.241 / 505     | 0.275 / 0.190, 0.224 / 267     |
| Refit eps 0.3, tolerance 0.3 (reserve) | 0.561 / 0.268, 0.323 / 430     | 0.576 / 0.266, 0.321 / 448     | 0.323 / 0.264, 0.304 / 226     |
| Refit eps 0.35, tolerance 0.3          | 0.490 / 0.280, 0.357 / 424     | 0.588 / 0.278, 0.331 / 441     | 0.268 / 0.271, 0.320 / 224     |

No stroke went over 0.4 pt in any variant. The fitter's least-squares tolerance is min(0.2, eps) (fit.ts:229), so eps
0.25 and 0.3 write nearly the same bytes: the tolerance, not eps, sets the size. The last two rows raise
`FIT_TOLERANCE_PT` to 0.3 in the copy (second run, 12:18 UTC).

Benches with the refit patched in (eps 0.3, flattened at 0.05, tolerance 0.2):

| Bench row                                      | Shipped                                                                                                                      | Refit                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| pdf.bench variable (≤ 520 KB per 1,000)        | 674.4 (fails)                                                                                                                | 479.49 (passes, 0.92×)                                      |
| pdf.bench uniform (≤ 360 KB per 1,000)         | 452.08 (fails)                                                                                                               | 336.38 (passes, 0.93×)                                      |
| pdf.bench pencil (recorded only)               | 445.34                                                                                                                       | 270.21                                                      |
| pdf.bench 20-page export, wall p50 / p95       | 1,590.9 / 1,639.4 ms                                                                                                         | 2,041.9 / 2,068.9 ms                                        |
| pdfExport.bench median wall / CPU (≤ 5,000 ms) | 3,762 / 4,337 ms                                                                                                             | 4,694 / 4,977 ms                                            |
| pdfExport.bench file / counted                 | 3,961.9 / 2,083.6 KiB (0.72× budget)                                                                                         | 3,296.6 / 1,463.4 KiB (0.51× budget)                        |
| pdfExport.bench per pen, long / short (B)      | ballpoint 415 / 178, fountain 382 / 138, fineliner 129 / 36, highlighter 97 / 149, pencil 416 / 177, fineliner 2 pt 268 / 47 | 284 / 137, 246 / 81, 116 / 35, 95 / 93, 282 / 134, 197 / 42 |

Long and short are the 48- and 16-sample words (highlighter: 115 pt and 40 pt swipes). The time rows ran at different
loads: generateSyntheticPdf(100), which the patch does not touch, took 18.6 ms p50 in the shipped run and 30.91 ms in
the refit run, so part of the +25 to 28 % wall time is load. The refit itself costs 0.26 to 0.57 ms per stroke against
0.11 to 0.23 ms for the shipped writer.

The `src/features/export/pdf` unit tests pass with and without the patch (11 files, 120 tests passed, 5 skipped, the
probe file skipped); no unit test pins the outline bytes.

Visual check: in the shots of section 4 the refit's total diff area is no larger than the shipped writer's on all four
strokes, and at 400 % its curves are smooth with no facets.

**Tolerance 0.3 (the reserve).** With `FIT_TOLERANCE_PT` 0.3 for every fit: variable mix 426.46, uniform mix 303.86,
pencil 248.44. The looser fit also moves the centrelines, so 6 fewer of Q1's fineliners pass parity (195) and the
highlighter line falls to 68.7 B. Applied to the outline refit only, the per-path rows put the uniform mix at about 309
(the same estimate gives 337.9 against the measured 336.56 at 0.2). My corpus at 0.3: ballpoint 235.1, fountain
197.1, fineliner 2 pt 180.9, fineliner 3.5 pt 248.2, highlighter 82.7, pencil 237.5. Shots in `.shots/B7f-fu2/tol03/`:
the refit's diff areas are 4.4 / 4.0 (#9), 6.8 / 5.5 (#7) and 5.4 / 6.0 (ballpoint #1, a 922 B path against the
shipped writer's 1,574 B). The first shot picked another stroke because the parity results moved (#24, 3.36 pt, misses
by 0.66 pt at 82°: refit 3.4 / 1.9 against shipped 1.4 / 6.8). Only #9's total (8.4) is above the shipped writer's
(8.1).

## 6. Option (c): a reference corpus

Neither generator is real handwriting, and each is closer on different measures:

- **Sampling:** Apple Pencil reports at 240 Hz (120 Hz on 60 Hz iPads; docs/research/web-pencil-platform.md, citing
  WWDC17), and handwriting moves at a few cm/s (unverified), so consecutive samples sit well under 1 pt apart and turn
  a few degrees except at cusps (unverified). Mine (1.08 pt, 15 to 31° per sample, 9.1 cm/s implied) is closer than
  Q1's (2.3 pt, 37° per sample, 19.5 cm/s implied).
- **Length:** a cursive word is closer to Q1's 105 to 109 pt of ink than to my 50.8 pt (unverified); print letters are
  shorter than both.
- **Shape:** both draw loops of sinusoids, with no real letterforms and no realistic pressure or speed changes.

Sparse, sharply turning samples are what fail parity and swell outlines, so Q1's fixture is a pessimistic corpus (a
worst case) and mine is optimistic on ink length.

Proposed PRD wording, a new amendment to §5.8 (for the coordinator and the owner to decide):

> Amended `<date>` (B7f follow-up 2): `PDF-2`'s stroke budget is measured on a named reference corpus as (file bytes −
> the bytes of the same pages without strokes) ÷ strokes, over 1,000 strokes on 4 blank pages per mix: variable width
> is ballpoint 70 % and fountain pen 30 % (≤ 520 KB per 1,000 strokes), uniform width is fineliner 70 % and highlighter
> 30 % (≤ 360 KB per 1,000 strokes). The budget applies to each mix, not to each pen. The reference corpus is
> `generateStrokeData` (seed 0x5101, 4 pages × 250 strokes per mix, as in `src/test/bench/pdf.bench.ts`) until a
> recorded corpus replaces it: Apple Pencil on iPad at 240 Hz, at least 1,000 strokes per pen of print and cursive,
> committed under 1 MB, with its statistics (samples per stroke, ink length, turn per sample) documented. B7f's
> per-pen rows stay as regression guards.

## 7. Recommendation

Build (b), keep the centreline rule, adopt (c):

1. In `writeOutlinePath` (src/features/export/pdf/paths.ts:379), flatten each contour of the engine outline within
   0.05 pt and write it with `fitCentreline` at eps 0.3 as a closed path, keeping the fill rule. Use it for every filled
   outline: ballpoint, fountain, pencil, and the fineliner and highlighter fallbacks. If a contour cannot be fitted or
   misses the 0.4 pt parity bound against the engine outline, write it with the shipped writer.
2. Give `fitCentreline` a closed-contour mode (no flat end segments, tangent continuity across the start) rather than
   reusing the open-spine mode: the probe's closed contours start and end with the open mode's flat-cap segments
   (straight, with 0.01 pt coordinates), a C0 seam that stays within the bound but costs bytes.
3. Keep the fitter's tolerance at 0.2 for outlines, with 0.3 (maximum deviation 0.32 pt, measured above) in reserve.
   The bench sizes are deterministic (the same bytes on every run), so the 7 to 8 % headroom cannot flake; it moves
   only when the code or the corpus changes.
4. Keep the centreline rule (constant-width pens, 0.4 pt parity, round joins) as it is.

Expected bytes per stroke, measured in the /tmp copy with tolerance 0.2:

| Corpus                        | Ballpoint | Fountain | Fineliner                              | Highlighter | Pencil | Variable mix (≤ 520) | Uniform mix (≤ 360) |
| ----------------------------- | --------- | -------- | -------------------------------------- | ----------- | ------ | -------------------- | ------------------- |
| Q1's fixture (pdf.bench)      | 494       | 453      | 449                                    | 72          | 270    | 479.5                | 336.4               |
| My corpus (100 per row)       | 278       | 235      | 121 (1.5 pt), 202 (2 pt), 286 (3.5 pt) | 105         | 274    | not a mix            | not a mix           |
| pdfExport.bench per pen, long | 284       | 246      | 116 (2 pt: 197)                        | 95          | 282    | not a mix            | not a mix           |

Effort: about 1 to 1.5 days for the writer, the closed-contour mode and the tests, plus a speed pass.

Risk: time. The refit costs 2 to 4 times the shipped writer per stroke, and pdfExport.bench's median wall rose from
3,762 to 4,694 ms at load about 22, against its 5,000 ms desktop budget (8.0 s on iPad). Mitigations to try: fit the
outline's own vertices instead of the flattened quadratics, flatten more coarsely, skip the refit for short outlines,
and measure through the queue.

Tests a build task needs:

- Refit within eps and within the 0.4 pt parity bound (`regionDistance`) for a dot, two points, coincident points, a
  sharp V, a cusp or backtrack, small loops, a closed loop, a long wavy line, the ballpoint's swell, the fountain nib,
  the pencil body, pencil grain holes (kept, winding intact) if the grain option is on, and the fineliner and
  highlighter fallbacks.
- Determinism: the same stroke gives the same bytes.
- The fill rule on self-intersecting outlines (loops).
- A forced fallback to the shipped writer.
- Q1-corpus mix rows in budget.test.ts (variable ≤ 520, uniform ≤ 360) beside the per-pen guards.
- Both benches through the queue, the E2E export specs, and a pdf.js 400 % comparison against the engine canvas.

## 8. Checks run

All in `/tmp/b7f-fu2` after `. scripts/env.sh`, one at a time, on the 16-vCPU server. Load is the 1-minute figure from
`/proc/loadavg` before and after.

- Probe: `FU2_STAGE=<n> nice -n 10 timeout 900 npx vitest run src/features/export/pdf/fu2probe.test.ts --project node --maxWorkers=1`
- Benches: `NEN_BENCH_OUT=<file> nice -n 10 timeout 1200 npx vitest bench --run <bench> --project "node*" --maxWorkers=1`
- Unit tests: `FU2_STAGE=none nice -n 10 timeout 900 npx vitest run src/features/export/pdf --maxWorkers=1`
- Shots: `node fu2-render.mjs <probe shots> .shots/B7f-fu2` (engine canvas replay, pdf.js at 4 px per pt).
- The refit runs add `FU2_REFIT='0.3@0.05'`; the tolerance runs add `FU2_FITTOL=0.3`.

| #   | Check                                         | UTC               | Load          | Result                                                              |
| --- | --------------------------------------------- | ----------------- | ------------- | ------------------------------------------------------------------- |
| 1   | Probe stage 1: classify, bytes per path       | 11:56:41–11:56:54 | 16.35 → 13.87 | passed                                                              |
| 2   | Probe stage 2: sweeps                         | 12:01:59–12:02:10 | 9.43 → 12.36  | passed                                                              |
| 3   | Probe stage 3: option (a), outline variants   | 12:02:32–12:02:41 | 13.87 → 12.96 | passed                                                              |
| 4   | Probe stage 4: deviation and time             | 12:03:43–12:03:48 | 18.56 → 17.95 | passed                                                              |
| 5   | pdf.bench, shipped                            | 12:06:55–12:07:20 | 16.86 → 17.58 | exit 0, 3 of 3 passed; sizes fail budget                            |
| 6   | pdf.bench, refit                              | 12:07:33–12:08:03 | 18.18 → 23.93 | exit 0, 3 of 3 passed; sizes pass                                   |
| 7   | pdfExport.bench, shipped                      | 12:08:30–12:09:13 | 31.01 → 23.72 | exit 0                                                              |
| 8   | pdfExport.bench, refit                        | 12:09:22–12:10:06 | 21.14 → 22.35 | exit 0                                                              |
| 9   | Probe stage 5 and shots                       | 12:10:27–12:11    | 23.04 → 21.67 | 4 PNGs                                                              |
| 10  | `src/features/export/pdf` unit tests, shipped | 12:11:32–12:11:45 | 19.64 → 20.14 | 11 files passed, 1 skipped (the probe); 120 tests passed, 5 skipped |
| 11  | The same, refit                               | 12:12:00–12:12:14 | 22.46 → 24.49 | 120 passed, 5 skipped                                               |
| 12  | Probe stage 1, refit                          | 12:12:47–12:13:05 | 21.78 → 20.32 | passed                                                              |
| 13  | Probe stage 4, tolerance 0.3                  | 12:18:39–12:18:45 | 19.19 → 18.37 | passed                                                              |
| 14  | Probe stage 1, refit, tolerance 0.3           | 12:18:56–12:19:17 | 19.07 → 21.61 | passed                                                              |
| 15  | Probe stage 5 and shots, tolerance 0.3        | 12:19:46–12:19:51 | 27.14 → 30.09 | 4 PNGs                                                              |

No queued run, no E2E, no change in train11 or any other worktree.

## 9. Files and scope

- Committed: `docs/notes/B7f-followup2.md` (this note) only.
- Scratch, never committed and deleted with the /tmp copy: the probe `src/features/export/pdf/fu2probe.test.ts`, the
  patched `paths.ts` (`FU2_REFIT`), `parity.ts` (`fu2Polygons`) and `fit.ts` (`FU2_FITTOL`), `fu2-render.mjs` and
  `fu2-analyse.mjs`.
- Screenshots: `.shots/B7f-fu2/*.png` and `.shots/B7f-fu2/tol03/*.png`, gitignored and not added.

## 10. Open issues

- Export time with the refit needs a measurement through the queue (section 7, risk).
- The C0 seam at each contour start until `fitCentreline` gets a closed-contour mode.
- The engine's corner geometry (chamfered corners, the stale cap direction) is the root of the fineliner parity misses.
  A change belongs to the ink owner and would need an `INK_ALGORITHM_VERSION` bump; it is outside this task.
- The handwriting statistics marked unverified need a recorded corpus from the owner's iPad.
- Per pen against per mix: Q1's fineliner alone is 448.8 B per stroke with the refit (403.7 at tolerance 0.3), over
  360; it passes only as part of the uniform mix. The proposed wording settles this as per mix.
- The 37 misses below 30° (mostly ink only in the engine) are not traced.
