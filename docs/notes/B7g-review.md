VERDICT: PASS

# B7g Review — Refit of filled outlines in the PDF export

- **Reviewer:** Independent review worker (`task_471d26c14780`)
- **Date:** 2026-12-09 UTC
- **Branch / head reviewed:** `Kav-1n/b7g-pdf-refit` at `cc09714` (code ends at `538bbfa`; `cc09714` adds `docs/notes/B7g.md`; base `5dc42c6` on `Kav-1n/train-12`, which is now at `8cbdda0`)
- **Summary:** 0 Critical, 0 High, 0 Medium, 2 Low. All light checks, E2E suites (Chromium + WebKit), deterministic `pdf.bench.ts` byte counts, visual inspections (9 builder PNGs + 3 new 400 % review PNGs), cross-process determinism, and `train-12` merge-tree dry-run pass cleanly. Both open items are Low non-blocking polish items.

---

## 1. Scope & composition checks

- `git status --short`: clean at `cc09714`.
- `git diff --name-only 5dc42c6 HEAD`: **9 files**, all strictly within allowed paths:
  - `docs/notes/B7g.md`
  - `src/features/export/pdf/{budget,budget.test,fit,fit.test,paths,refit.test,refitFallback.test}.ts`
  - `src/test/bench/pdf.bench.ts` (label `'B7g format'` and doc comment only; corpus untouched)
- `src/ink/**`, `src/engine/**`, `docs/PRD.md`, `e2e/b7-pdf.spec.ts`, UI/strings/tokens: **0 changes**.
- **Composition dry-run:** `git merge-tree --write-tree --name-only Kav-1n/train-12 HEAD` → clean tree (`959dd1c...`, **0 conflicts**).

---

## 2. Light checks run (independent)

All checks ran in the foreground, one at a time, under `nice -n 10` and `timeout`, on port `5944` (`E2E_PORT=5944`, `E2E_WORKERS=2`):

| Check | Result | Key numbers |
|---|---|---|
| `check-changed.sh -b 5dc42c6` | **PASS** | 9 files (8 code): Prettier, ESLint `--cache`, 4× `tsc --incremental`, `vitest related` (9 files, 147/147 tests) |
| `npx vitest run src/features/export --maxWorkers=2` | **PASS** | 33/33 test files, 383/383 tests passed (17.77 s) |
| `npm run build && npm run check:bundle && npm run check:dist` | **PASS** | Initial JS 193.6 KB (≤ 200 KB), Editor chunk 225.8 KB (≤ 250 KB), Precache 9.93 MB (≤ 12 MB); export worker chunks `worker--ehkAowC.js` (8.10 KB gz) + `pdf-DeIfjctq.js` (11.36 KB gz); `check:dist` 389 files + CSP OK |
| `npm run build:e2e` | **PASS** | Built in 2.19 s |
| `playwright test e2e/b7-pdf.spec.ts --project chromium-landscape --workers=2` | **PASS** | 21 passed, 1 skipped (43.9 s); `[PDF-2]` counted 4,664 B ≤ budget 10,294 B (source 3,407 B) |
| `playwright test e2e/b7-pdf.spec.ts --project webkit-landscape --workers=2` | **PASS** | 7 passed, 15 skipped (27.4 s) |
| `vitest bench --run src/test/bench/pdf.bench.ts --project "node*" --maxWorkers=1` | **PASS** | Exact byte match to `B7g.md`: `size-variable` **463.13 KB** (≤ 520, pass), `size-uniform` **328.94 KB** (≤ 360, pass), `size-pencil` **286.19 KB** (recorded), `export-20` file **758.5 KB** (wall p50 1,379.4 ms, CPU p50 1,458.6 ms at load 20.5) |

---

## 3. Issues found

### Issue 1 — `OUTLINE_REFIT_TOLERANCE_PT` is not pinned by a test; raising it to `0.3` or `1.0` stays green
- **Severity:** Low (non-blocking)
- **Where:** `src/features/export/pdf/paths.ts:37`, `src/features/export/pdf/refit.test.ts:379-385`
- **What:** `fit.ts:332` clamps `options.tolerance` to `Math.min(options.tolerance, options.eps)` (`0.3`), so raising `OUTLINE_REFIT_TOLERANCE_PT` from `0.2` to `0.3` (the unused reserve) or `1.0` shrinks output bytes (keeping all `<=` size guards green) while `check()` still holds the written path within `0.37 pt < 0.4 pt`. Because no test pins `OUTLINE_REFIT_TOLERANCE_PT` to `0.2`, silently switching to the `0.3` reserve is uncaught.
- **Evidence:** Mutation M3a in `/tmp/nen-b7gr` (`OUTLINE_REFIT_TOLERANCE_PT = 1.0`) stayed green across `refit.test.ts`, `budget.test.ts`, and `fit.test.ts`.
- **Fix (optional follow-up):** Add `expect(OUTLINE_REFIT_TOLERANCE_PT).toBe(0.2)` in `refit.test.ts:379` alongside the `OUTLINE_REFIT_BOUND_PT` assertion.

### Issue 2 — Minor wording inaccuracy in `docs/notes/B7g.md:395` regarding pencil grain in `.shots/B7g/pencil-word.png`
- **Severity:** Low (documentation only)
- **Where:** `docs/notes/B7g.md:395` and `.shots/B7g/pencil-word.png`
- **What:** Line 395 states "The pencil's grain matches the shipped render", whereas `.shots/B7g/pencil-word.png` renders the pencil body outline only (`bodyOnly: true`, "the export leaves out the grain, R9"). Grain holes with opposite winding are still verified in unit tests (`refit.test.ts:417-449`) and visually verified in `.shots/B7g-review/400pct-pencil-grain-holes.png`.
- **Evidence:** Visual inspection of `.shots/B7g/pencil-word.png` (no grain holes rendered; subtitle explicitly says `body outline (the export leaves out the grain, R9)`).
- **Fix (optional):** Note in follow-up or treat `.shots/B7g-review/400pct-pencil-grain-holes.png` as the visual record for `bodyOnly: false`.

---

## 4. View on the builder's choices (items 9a–9i)

- **9(a) Rule X (exact lines for straight runs ≥ 3 pt within 0.02 pt slack):** **Accept.** It cleanly removes the 400 % lens artifact on thin dashes (`ballpoint-dash.png` engine-only area drops from `1.94 pt²` shipped / `0.31 pt²` pre-rule-X to `0.06 pt²`) with zero cost on Q1's mixes (`463.3` / `329.1`). It is safe on tapers and caps: a 3 pt chord strays 0.02 pt from a radius-56 pt arc, so round caps and tight curves never trigger a run; fountain tapers stay within 0.22 pt (inside ε = 0.3 pt) and look crisp in `fountain-v.png` and `.shots/B7g-review/400pct-small-loops-wave.png`; wide 16 pt fallback cap-to-side joins in `fineliner-fallback.png` and `highlighter-fallback.png` show no bow or kink.
- **9(b) Per-contour fallback rules (`< 5` vertices, fitter fault/`keepsArea`, small contours `< 14 pt` taking fewer bytes):** **Accept.** Keeping `< 5`-vertex contours exact preserves 4-vertex pencil grain holes byte-for-byte with opposite winding; `try/catch` + `keepsArea` is a cheap, clean safety net against inversion/collapse; the `< 14 pt` byte-comparison avoids inflating short marks while costing virtually zero time on normal pages (0 of 5,440 outlines in `pdfExport.bench`, 1 of 1,738 in `pdf.bench`).
- **9(c) Fallback contours keep B7f's 0.45 pt bound (not 0.4 pt):** **Accept.** The fallback *is* the shipped B7f writer, which already passed B7f review and only triggers on `< 5`-vertex quads (exact), tiny `< 14 pt` contours where B7f is shorter, or rare fitter faults (none on the real corpora). Tightening B7f's fallback to 0.4 pt would mean rewriting a fallback path that almost never runs for large strokes.
- **9(d) By-construction bound `0.37 pt` (`0.3 + 0.05 + 0.02`) with `0.2 pt` tolerance:** **Sound.** The `0.3` term is the right one: `tolerance = 0.2` only stops Schneider's least-squares Newton loop, whereas `fit.ts`'s `check()` enforces `eps = 0.3` two-way Hausdorff distance on the rounded, flattened segment (every segment goes through `check()`, or `appendChord` on neighbouring spine points which rounds by ≤ 0.071 pt). Adding `0.05` (`flattenContour`) and `0.02` (`FIT_FLATNESS_PT`) gives a watertight `0.37 pt < 0.40 pt` upper bound by triangle inequality without needing an expensive runtime `regionDistance` call per contour; `refit.test.ts` then independently verifies every contour with `regionDistance`.
- **9(e) Tolerance `0.2` with `0.3` reserve unused:** **Accept.** Both Q1 mixes pass with comfortable headroom (`463.13 ≤ 520` and `328.94 ≤ 360`), and keeping `0.2` gives visibly tighter fidelity (`0.248–0.305 pt` max vs `0.341–0.365 pt` shipped). Recommend pinning `OUTLINE_REFIT_TOLERANCE_PT` to `0.2` in a unit test (Issue 1).
- **9(f) M15 surviving mutation (neighbour-pair shortcut in `covered`):** **Accept as-is.** The two-way coverage check already guards correctness, and adding a private test hook just to exercise a pure speed shortcut in `fit.ts:1082` is not worth the API surface.
- **9(g) Guard margins (fineliner 1.5 pt 0.7 B margin; highlighter rows don't catch outline revert):** **Accept.** Because fineliner 1.5 pt and highlighter are overwhelmingly stroked centrelines (90 % and 94–100 %), their per-pen rows are primarily centreline guards; Q1's two mix rows (`variable` and `uniform`), the five word-corpus ratio tests in `refit.test.ts`, and the dash tests already catch an outline-refit revert with huge margins (M0, M8).
- **9(h) Speed A/B (queued run 2 under heavy falling load, CPU ratio 1.01, in-process outline writing 1.35×):** **Accept.** Even under contention (load 22.6 → 10.0), both new-writer medians (`2,543` and `3,205 ms`) sit well under the `4,500 ms` target (and our standalone `pdf.bench` 20-page export ran in `1,379 ms` wall / `1,459 ms` CPU at load 20.5). The smaller content streams (~36–38 % smaller before Flate) offset the 1.35× outline-writing cost so whole-export time is at parity with or faster than shipped. No extra queued bench run is needed.
- **9(i) PRD §5.8 amendment (`e5c11fe` on `Kav-1n/train-12`, lines 266–275):** **Fits cleanly; no further amendment needed.** The wording matches `budget.test.ts` and `pdf.bench.ts` exactly (`generateStrokeData`, seed `0x5101`, 4 pages × 250 strokes, variable 70/30 ≤ 520 KB, uniform 70/30 ≤ 360 KB, per-pen rows kept as guards), and B7g's measured `463.13` / `328.94 KB` satisfy it with 11 % and 9 % headroom.

---

## 5. Mutation proof table (run in `/tmp/nen-b7gr`, worktree untouched)

Every mutation was applied alone in `/tmp/nen-b7gr`, tested, and reverted before the next.

| # | Mutation | File:line | Result | First failing test(s) |
|---|---|---|---|---|
| M0 | Shipped writer (`refit: false` forced) | `paths.ts:613` | **FAILED** | `budget.test.ts`: **both** Q1 mix rows (`variable mix`, `uniform mix`) + per-pen rows |
| M1 | Closed mode switched off (`closed: false`) | `paths.ts:590` | **FAILED** | `refit.test.ts` (dot, two points, 30 pt & 8 pt dashes) |
| M2 | Tangent match at start point dropped | `fit.ts:374` | **FAILED** | `fit.test.ts` (sparsely sampled circle, 12-gon) |
| M3a | `OUTLINE_REFIT_TOLERANCE_PT` raised to `1.0` | `paths.ts:37` | **STAYED GREEN** | Clamped to `eps = 0.3` by `fit.ts:332`; no test pins `0.2` (**Issue 1**) |
| M3b | `OUTLINE_EPSILON_PT` raised to `1.0` | `paths.ts:27` | **FAILED** | `paths.test.ts` (2 tests), `refit.test.ts` (bound sum, dot, …) |
| M4a | Fitter runtime `check()` skipped | `fit.ts:939` | **FAILED** | `fit.test.ts` (`keeps to the spine…`), `refit.test.ts` (ballpoint swell) |
| M4b | `keepsArea` runtime guard skipped | `paths.ts:597` | **FAILED** | `refitFallback.test.ts` (inside-out & collapsed faults) |
| M5 | Fallback disabled when refit fails | `paths.ts:630` | **FAILED** | `refitFallback.test.ts` (all 4 fault cases) |
| M6 | Fill rule flipped (`f` → `f*`) | `strokes.ts:142` | **FAILED** | `refit.test.ts` (self-crossing nonzero fill), `build.test.ts` (3 tests) |
| M7 | Grain hole winding reversed | `paths.ts:628` | **FAILED** | `refit.test.ts` (`keeps the pencil's grain holes byte for byte, wound against the body`) |
| M8 | Ballpoint excluded from refit | `strokes.ts:122` | **FAILED** | `budget.test.ts` (`ballpoint 2 pt words` + `variable mix`) |
| M9 | Filled outline doubled (perturbed coords) | `strokes.ts:141` | **FAILED** | `budget.test.ts` (per-pen rows + Q1 mix rows) |

---

## 6. Screenshot audit

- **Builder shots (`.shots/B7g/`):** Visually inspected all **9 PNGs** (`ballpoint-word`, `ballpoint-corpus-word`, `ballpoint-self-crossing`, `ballpoint-dash`, `fountain-word`, `fountain-v`, `fineliner-fallback`, `highlighter-fallback`, `pencil-word`). Every pair matches on both light (`#F8F7FC`) and dark (`#222129`) paper, and B7g's diff area is smaller than the shipped B7f writer's on every stroke. `ballpoint-dash.png` confirms the lens defect is gone (flat straight bar); `fountain-v.png` confirms sharp nib corners; `ballpoint-self-crossing.png` confirms nonzero fill without holes.
- **Reviewer shots (`.shots/B7g-review/`):** Captured and visually inspected 3 new 400 % (`8 px/pt`) side-by-side engine-canvas vs `pdf.js 6.5.438` renders:
  - `.shots/B7g-review/400pct-small-loops-wave.png`: 2 mm (`~5.7 pt` tall) cursive loops and long waves for ballpoint (1.5 pt), fountain (2.0 pt), and pencil (1.8 pt) on light and dark paper — smooth curves, crisp fountain tapers, zero facets/bulges/seams.
  - `.shots/B7g-review/400pct-self-crossing.png`: self-intersecting outlines across widths (0.5 pt tight double loop, 2 pt small "e", 4 pt hook, 12 pt overlapping loop) on light and dark paper — exact nonzero fill parity.
  - `.shots/B7g-review/400pct-pencil-grain-holes.png`: pencil 6 pt with grain holes ON (`bodyOnly: false`) — refit smooth outer body with every 4-vertex grain hole keeping opposite winding and rendering as a hole.

---

## 7. Checked and fine

- **Closed-contour seam & corners (`fit.ts:369-401,1348-1376,1440-1459`):** Repeated closing point stripped; contours with `< 3` distinct points return `null` (falling back cleanly); contours with corners unroll at the first corner; cornerless contours share `seamTangent()` (G1) across the start point.
- **Determinism:** Exported the same multi-pen page twice in one Node process and once in a second fresh Node process — identical SHA-256 (`671fb6c97493385e1d645b5edbeda2d5b6ddaf9f2740a049f160b0fd69aa469e`). Scratch arrays in `fit.ts:275-288` are safely overwritten/sliced before return.
- **Standard PDF operators only:** Only `m`, `l`, `c`, `h`, `f` (plus B7f's `w`, `J`, `j`, `S`, `RG`/`rg`, `gs`, `q`/`Q`, `cm`, `Do`) — nothing older PDF viewers lack.
- **Single budget constant:** Both `src/test/bench/pdf.bench.ts:260-261` and `src/features/export/pdf/budget.test.ts:458-459` read `PDF_SIZE_BUDGET` from `src/features/export/pdf/budget.ts`.

---

## 8. Unverified

- **Apple Preview (macOS) and iPad Files app / iPadOS PDFKit rendering:** **unverified** (no Mac or iPad in this Linux server environment; all PDF renders were verified in `pdf.js 6.5.438` on Chromium and WebKit).
- **Real iPad hardware export timing (8.0 s iPad budget):** **unverified** (desktop Node timing verified; iPad timing belongs to Q1 on hardware).
