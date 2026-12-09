VERDICT: PASS

# B7f Review — PDF export size follow-up (owner decision 1A + coordinator decision B)

- **Reviewer:** Independent review worker (`task_2337e0b4fc30`)
- **Date:** 2026-12-09 UTC
- **Branch / head reviewed:** `Kav-1n/b7f-pdf-size` at `f41bd2c` (code ends at `af32838`; `85a0abf` and `f41bd2c` are note commits; base `6091088` after CP-19 merge `eaf3a7a`, branch start `3e87139`)
- **Summary:** 0 Critical, 0 High, 1 Medium, 1 Low. All light checks, E2E suites (Chromium + WebKit), benchmark byte counts, visual inspections (34 builder PNGs + 3 new 400 % review PNGs), and composition dry-runs pass. The two open items are non-blocking follow-ups (no CI per-stroke size regression guard; Q1's P-PDF bench on `Kav-1n/train-11` needs its target constants updated when re-run after merge).

---

## 1. Scope, diff & composition checks

- `git status --short`: clean at `f41bd2c`.
- `git diff --name-only 6091088 HEAD`: **18 files**, all strictly within allowed paths:
  - `docs/notes/B7f.md`
  - `e2e/b7-pdf.spec.ts` (only line 13 import + lines 1131–1135 `[PDF-2]` size budget call; `[PDF-1]` dark-theme row untouched)
  - `src/features/export/pdf/{budget,centreline,content,fit,parity,paths,strokes}.ts` + corresponding `.test.ts` files, `build.test.ts`, `inkParity.test.ts`
  - `src/features/export/pdfExport.bench.ts`
- `src/ink/**` and `src/engine/**`: **0 changes**.
- **Composition dry-runs (0 conflicts on both):**
  - `git merge-tree --write-tree --name-only Kav-1n/train-11 HEAD` → clean tree (`dc66e4c...`, 0 conflicts).
  - `git merge-tree --write-tree --name-only Kav1n/feat-notenoughnotes-ipad-app HEAD` → clean tree (`abd5519...`, 0 conflicts).

---

## 2. Light checks run (independent)

All checks ran in the foreground, one at a time, under `nice -n 10` and `timeout`, on port `5944` (`E2E_PORT=5944`, `E2E_WORKERS=2`):

| Check | Result | Key numbers |
|---|---|---|
| `check-changed.sh -b 6091088` | **PASS** | 18 files (17 code): Prettier, ESLint `--cache`, 4× `tsc --incremental`, `vitest related` (11 files) all green |
| `npx vitest run src/features/export --maxWorkers=2` | **PASS** | 31/31 test files, 319/319 tests passed (9.59 s) |
| `npm run build && npm run check:bundle && npm run check:dist` | **PASS** | Initial JS 192.7 KB (≤ 200 KB), Editor 223.4 KB (≤ 250 KB), Precache 9.91 MB (≤ 12 MB); `check:dist` 387 files + CSP OK |
| `npm run build:e2e` | **PASS** | Built in 1.76 s |
| `playwright test e2e/b7-pdf.spec.ts --project chromium-landscape --workers=2` | **PASS** | 21 passed, 1 skipped (43.2 s); `[PDF-2]` counted 4,977 B ≤ budget 10,294 B (source 3,407 B) |
| `playwright test e2e/b7-pdf.spec.ts --project webkit-landscape --workers=2` | **PASS** | 7 passed, 15 skipped (31.4 s) |
| `vitest bench --run src/features/export/pdfExport.bench.ts --project "node*"` | **PASS** | Load 21.58 → 16.36 (16 vCPUs). Median of 5: **CPU 4,251 ms** (plan 18 ms, worker 4,229 ms), **wall 3,826 ms** (≤ 5,000 ms). File **3,961.9 KiB** (counted **2,083.6 KiB** = 0.72 × 2,892.9 KiB budget). Per-pen bytes match `docs/notes/B7f.md` identically: ballpoint 415 / 178 B, fountain 382 / 138 B, fineliner 1.5 pt **129 B** (≤ 262 B) / 36 B, fineliner 2 pt 268 / 47 B, highlighter 97 / 149 B, pencil 416 / 177 B |

---

## 3. Issues found

### Issue 1 — `[PDF-2]` E2E size check has 5,317 B headroom over 6 strokes; doubling one pen's output stays green
- **Severity:** Medium (non-blocking follow-up)
- **Where:** `e2e/b7-pdf.spec.ts:1133-1139` and `src/features/export/pdfExport.bench.ts`
- **What:** Because `[PDF-2]` annotates `links.pdf` (`3,407 B`) with only 6 ballpoint strokes and 1 highlighter swipe, `2 × source` (`6,814 B`) alone exceeds `counted` (`4,977 B`), and `pdfSizeBudget(3407, 6, 1)` gives `10,294 B` (more than 2× `counted`). As a result, a 2× regression in per-stroke size (or even reverting B7f back to base `3e87139` filled outlines at ε = 0.15 pt) still passes `[PDF-2]`. Meanwhile, `pdfExport.bench.ts` measures per-pen bytes on 1,000-stroke blank pages but only prints them and is not part of `ci`.
- **Evidence:** Mutation M9a in `/tmp/nen-b7fr` emitted every filled outline twice with perturbed coordinates (preventing Flate deduplication): `counted` rose from `4,977 B` to `5,924 B`, and `[PDF-2]` still passed (`5,924 <= 10,294`). Only inflating filled output 9× (M9b: `13,026 B`) failed `e2e/b7-pdf.spec.ts:1139`.
- **Fix (follow-up):** Add a fast deterministic unit test in `src/features/export/pdf/budget.test.ts` (or `build.test.ts`) that exports e.g. 100 synthetic words per pen on a blank page (`source = 0`) and asserts per-stroke bytes ≤ `PDF_SIZE_BUDGET` (or tighter regression guards such as ≤ 450 B ballpoint, ≤ 200 B fineliner 1.5 pt, ≤ 160 B highlighter).

### Issue 2 — Q1's `src/test/bench/pdf.bench.ts` on `Kav-1n/train-11` still hardcodes pre-1A 180 B / 60 B targets
- **Severity:** Low (out of B7f's file scope; integration note for train 11)
- **Where:** `Kav-1n/train-11:src/test/bench/pdf.bench.ts:47,54-55`
- **What:** `Kav-1n/train-11` merges cleanly with B7f (0 conflicts), so no merge conflict occurs, but Q1's P-PDF size benchmark still defines `VARIABLE_STROKE_BYTES = 180`, `UNIFORM_STROKE_BYTES = 60`, and `LABELS = ['before B7f']`. Simply re-running `pdf.bench.ts` after merging B7f into train 11 will still mark the P-PDF size row `miss` against the old pre-1A numbers.
- **Evidence:** Inspected `git show Kav-1n/train-11:src/test/bench/pdf.bench.ts` and `Kav-1n/train-11:docs/notes/Q1.md:82,95`.
- **Fix (train 11 follow-up):** After merging B7f into `Kav-1n/train-11`, update `src/test/bench/pdf.bench.ts` to import `PDF_SIZE_BUDGET` (`520 B` / `360 B`), drop the `'before B7f'` label, and re-run P-PDF.

---

## 4. View on the 520 B / 360 B budget and items 12(a)–(g)

- **12(a) Sampling math (`0.4 pt` max on `0.2 pt` boundary samples → `≤ 0.5 pt` true bound):** Sound. Distance to a closed set is 1-Lipschitz, so any boundary point lies within `spacing / 2 = 0.1 pt` of a sample, giving `d_true <= d_sampled + 0.1 <= 0.4 + 0.1 = 0.5 pt`. Verified in `centreline.ts:40-44` and `parity.ts:520-544`.
- **12(b) G1 vs C1 + 3.42° rounding tilt at 400 %:** Sound. Writing coordinates to `0.1 pt` moves control points by at most `0.05√2 pt`, which can tilt a shared tangent by up to ~3.4° on a short arm. At 400 % zoom (`8 px/pt`) on 2 mm (`~5.6 pt`) cursive loops (`.shots/B7f-review/400pct-details.png`), no kink or faceting is visible; C1 or `0.01 pt` interior coordinates would add bytes for zero visible benefit.
- **12(c) Per-stroke fallback weight/shape consistency & determinism:** Sound. Fallbacks keep the exact engine filled outline (simplified within 0.3 pt, verified ≤ 0.45 pt in `inkParity.test.ts`), and `fitCentreline` + `strokeCentreline` are 100 % deterministic (verified identical SHA-256 hash across two runs in one process and across two fresh Node processes: `6611a66ac00545760a48e0ec22c766265cac07392abefe40e1abc487a565693a`). In `.shots/B7f-review/400pct-details.png`, the 4 pt 90° chamfered fineliner (fallback `f`) and wavy highlighter (fallback `f`) sit beside stroked centrelines (`S`) with identical stroke weight and colour.
- **12(d) Pocket limitation in `parity.ts`:** Acceptable. Boundary-only Hausdorff distance cannot detect an internal winding-0 pocket in `PolygonRegion` that `StrokeRegion` covers, and `parity.ts:8-11` documents this honestly. In an independent probe across 80 tight circular loops (`r/w` from `0.25` to `1.5`, widths `0.5–16 pt`) and 32 small cursive "e" loops, **0 strokes** produced a pocket that slipped past `strokeCentreline` (`POCKET_FINDINGS: 0`). Combined with `inkParity.test.ts`'s grid test (`306-335`), this is not a practical defect.
- **12(e) `engineCentre` vs kept points:** Sound. `engineCentre` (`fit.ts:875-929`) accurately models `traceOutline`'s midpoint-to-midpoint quadratic smoothing (and sharp vertex pass-through where consecutive segments have a negative dot product, i.e., turns > 90°). Fitting the smoother engine centre rather than the raw kept polyline is what makes tight loops and waves match the engine canvas within 0.5 pt while keeping segment counts low.
- **12(f) Budget (`520 B` variable / `360 B` uniform) & headroom:** The numbers themselves are well-justified by the 20-page realistic corpus: ballpoint words `415 B` (0.80×), fountain words `382 B` (0.74×), fineliner 1.5 pt words `129 B` (0.36×), fineliner 2 pt words `268 B` (0.74×), highlighter swipes `97–149 B` (0.27–0.41×), and the 20-page mixed notebook `2,083.6 KiB` (0.72× `2,892.9 KiB`). The ~20–26 % headroom on the heaviest pen (ballpoint words 415/520, fineliner 2 pt words 268/360) is reasonable for real-world handwriting variance. The only gap is CI regression enforcement (Issue 1 above).
- **12(g) CPU cost (+9–13 %):** Not merge-blocking. Median CPU in our run was `4,251 ms` (wall `3,826 ms`) on a loaded host (load 21.6 → 16.4), comfortably under the `5,000 ms` desktop budget. The added work is `outlineStroke` + `fitCentreline` + `regionDistance` on uniform-width strokes plus `keepTrace` on filled outlines. If iPad Q1 ever needs trimming, a clean future optimisation is a fast-path check for straight fineliner/highlighter segments without building `PolygonRegion`.

---

## 5. Mutation proof table (run in `/tmp/nen-b7fr`, worktree untouched)

Every mutation was applied as a single edit in `/tmp/nen-b7fr`, tested, and reverted before the next.

| # | Mutation | File:line | Result | First failing test(s) |
|---|---|---|---|---|
| M1a | Butt caps (`'butt'`) instead of round caps for fineliner | `centreline.ts:84` | **FAILED** | `centreline.test.ts` (4 tests, incl. straight & curved fineliner caps) |
| M1b | Butt caps (`w.lineCap(0)`) in writer only | `strokes.ts:134` | **FAILED** | `build.test.ts` (`strokes the centrelines…`), `centreline.test.ts` (2 tests) |
| M2 | Miter join (`w.lineJoin(0)`) instead of round (`1`) | `strokes.ts:135` | **FAILED** | `build.test.ts`, `centreline.test.ts` (3 tests) |
| M3a | `lineWidth` halved in `centrelineCandidate` | `centreline.ts:136` | **FAILED** | `centreline.test.ts` (4+ tests) |
| M3b | `w.lineWidth` halved in writer only | `strokes.ts:133` | **FAILED** | `build.test.ts`, `centreline.test.ts` (3 tests) |
| M4 | `OUTLINE_EPSILON_PT` raised from `0.3` to `1.0` | `paths.ts:13` | **FAILED** | `fit.test.ts`, `inkParity.test.ts` (`filled outline parity`), `paths.test.ts` (2 tests) |
| M5 | Tangent match dropped at split join (`[cy, -cx]`) | `fit.ts:448` | **FAILED** | `fit.test.ts` (4+ tests, incl. small loops & near-coincident points) |
| M6 | Corner test disabled (`CORNER_COS = -2`) | `fit.ts:43` | **FAILED** | `fit.test.ts` (sharp V, curved V, cusp), `centreline.test.ts` |
| M7 | Centreline switched off for fineliner (`return null`) | `centreline.ts:84` | **FAILED** | `centreline.test.ts` (4+ tests) |
| M8 | Runtime parity check skipped (`return 0`) | `centreline.ts:167` | **FAILED** | `centreline.test.ts` (chamfered turn, curved highlighter, empty outline), `inkParity.test.ts` |
| M9a | Filled outline doubled (2× with perturbed coords) | `strokes.ts:141` | **STAYED GREEN** | `[PDF-2]` E2E: `counted 5,924 B <= budget 10,294 B` (**Issue 1**) |
| M9b | Filled outline inflated 9× (exceeds 10,294 B budget) | `strokes.ts:141` | **FAILED** | `e2e/b7-pdf.spec.ts:1139` (`Expected: <= 10294, Received: 13026`) |

---

## 6. Screenshot audit

- **Builder shots (`.shots/B7f/`):** Visually inspected all **34 head PNGs** (`overview-{light,dark}`, `crop-smooth-{loops,wave}-{light,dark}{,-100}`, and `{ballpoint,fountain,fineliner,fineliner-1pt,pencil,highlighter}-{light,dark}{,-100}`).
  - Cubic centrelines completely eliminate the polyline faceting visible in the `06:36` comparison row on both loops and waves (light and dark).
  - Highlighter overlap shows no double-darkening (isolated transparency group in both light Multiply and dark Screen), and the wavy highlighter falls back cleanly to a filled outline with chisel ends.
  - Variable-width pens (ballpoint, fountain, pencil body) match the engine canvas cleanly.
- **Reviewer shots (`.shots/B7f-review/`):** Captured and visually inspected 3 new 400 % (`8 px/pt`, 6 px/pt for rotated page) side-by-side engine-canvas vs `pdf.js 6.5.438` renders:
  - `.shots/B7f-review/400pct-details.png`: 2 mm (`~5.6 pt`) cursive loops at 1.0 pt & 1.5 pt (smooth, zero faceting/kink), sharp V (1.5 pt), cusp (4 pt), 90° chamfered fallback (4 pt), 1-point & 0.03 pt near-coincident dots + 4 pt highlighter tap (all render, no vanishing butt-cap dot), overlapping straight + diagonal highlighters + wavy fallback.
  - `.shots/B7f-review/400pct-lasso-nonuniform.png`: non-uniform lasso resize (`bakeTransform` 2.2× X, 0.45× Y) for fineliner & highlighter — exact parity at 400 %.
  - `.shots/B7f-review/400pct-rotated-cropbox.png`: 90°-rotated CropBox source PDF annotated with fineliner loops, sharp V, and highlighter swipe — exact unskewed widths and placement.

---

## 7. Checked and fine

- **Pen width audit (`src/ink/pens.ts`):** Only fineliner (tool 3, constant width, round cap) and highlighter (tool 4, constant chisel on straight runs, flat cap) take centrelines. Ballpoint, fountain, and pencil all vary width and stay filled outlines; tape (tool 6) stays filled outline.
- **Highlighter operators & ExtGState (`strokes.ts`, `resources.ts`, `build.ts`):** `DocResources.state` sets both `ca` and `CA` (`resources.ts:30-31`). Inside the isolated transparency group (`highlighterGroupContent`), stroked highlighters emit `RG`, `w`, `0 J` (default), `1 j`, path ops, and `S`, composited once via `Do` with `Multiply` (light) or `Screen` (dark).
- **Dots & degenerate strokes (`centreline.ts:105`, `fit.ts:947,972`):** `K < 2` or single-coordinate paths return `null` and fall back to filled outlines, avoiding the ISO 32000-1 §8.5.3.2 vanishing butt-cap dot bug.
- **Dashed / dotted strokes (`src/ink/types.ts:64`, `centreline.test.ts`):** Confirmed engine draws them solid in P0; export matches.
- **Units & transforms (`build.ts:187-190,223`, `src/ink/transform.ts:159`):** Page CTM is `1 0 0 -1 0 H cm` (1:1 pt scale); source PDF pages stay inside `q … Q`; lasso `bakeTransform` bakes coordinates and scales width by `√|det|`, matching `outlineStroke` and `strokeCentreline`.

---

## 8. Unverified

- **Apple Preview (macOS) and iPad Files app / iPadOS PDFKit rendering:** **unverified** (no Mac or iPad in this Linux server environment; all PDF renders were verified in `pdf.js 6.5.438` on Chromium and WebKit).
- **Real iPad hardware export timing (8.0 s iPad budget):** **unverified** (Node desktop median 4.25 s CPU / 3.83 s wall verified; iPad measurement belongs to Q1 on hardware).
